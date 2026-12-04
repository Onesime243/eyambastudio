import { z } from 'zod';
import type { AppContext } from '../../context.js';
import type { WsHub, WsClient } from '../../ws/hub.js';
import { sha256 } from '../../auth/passwords.js';
import { getSessionRow, getSourceRow, sourceSettings, setSourceStatus, setStats, publishCameras, type CameraStats } from './store.js';

/**
 * Signalisation WebRTC relayée par le hub WebSocket (messages bruts `rtc.*`). Pas de SFU : le téléphone (émetteur)
 * ouvre une RTCPeerConnection par récepteur (page #/camfeed/<id> en pleine qualité, tuile d'aperçu de la régie en
 * basse résolution). Le serveur ne voit jamais le média : il authentifie, relaie et surveille.
 *
 * Téléphone → serveur : rtc.register { sessionId, token } · rtc.offer / rtc.candidate { token, sourceId, receiverId, ... }
 *                       rtc.stats { token, sourceId, width, height, fps, bitrateKbps, rttMs, packetsLost, battery, lens }
 * Serveur → téléphone : rtc.registered { state, sourceId?, label?, iceServers? } · rtc.approved · rtc.rejected · rtc.revoked ·
 *                       rtc.expired · rtc.subscribe { receiverId, quality } · rtc.unsubscribe { receiverId } · rtc.answer ·
 *                       rtc.candidate · rtc.error { code, message }
 * Récepteur → serveur : rtc.subscribe { sourceId, receiverId, quality } · rtc.unsubscribe { receiverId } · rtc.answer · rtc.candidate
 * Serveur → récepteur : rtc.subscribed { receiverId, sourceId, iceServers, online } · rtc.offer · rtc.candidate ·
 *                       rtc.ended { sourceId, receiverId, reason } · rtc.error
 */
export type IceServer = { urls: string[]; username?: string; credential?: string };
export type Quality = 'full' | 'preview';

interface PhoneBinding { sessionId: string; sourceId?: string }
interface Receiver { client: WsClient; sourceId: string; quality: Quality }

const Register = z.object({ sessionId: z.string().min(1), token: z.string().min(1) });
const PhoneEnvelope = z.object({ token: z.string().min(1), sourceId: z.string().min(1) });
const Subscribe = z.object({ sourceId: z.string().min(1), receiverId: z.string().min(1).max(80), quality: z.enum(['full', 'preview']).default('full') });
const Sdp = z.object({ receiverId: z.string().min(1).max(80), sdp: z.object({ type: z.string(), sdp: z.string().optional() }) });
const Candidate = z.object({ receiverId: z.string().min(1).max(80), candidate: z.unknown().nullable() });
const Stats = z.object({ width: z.number().int().nonnegative().optional(), height: z.number().int().nonnegative().optional(), fps: z.number().nonnegative().optional(), bitrateKbps: z.number().nonnegative().optional(), rttMs: z.number().nonnegative().optional(), packetsLost: z.number().int().nonnegative().optional(), battery: z.number().min(0).max(1).nullable().optional(), lens: z.string().max(80).optional() });

export class Signaling {
  /** Téléphones liés (après rtc.register) : client → session/source. */
  private phones = new WeakMap<WsClient, PhoneBinding>();
  private phoneBySource = new Map<string, WsClient>();
  private phoneBySession = new Map<string, WsClient>();
  /** Récepteurs abonnés, par identifiant de récepteur (choisi par le client, unique par connexion). */
  private receivers = new Map<string, Receiver>();
  private tracked = new WeakSet<WsClient>();

  constructor(private ctx: AppContext, private hub: WsHub, private iceServers: () => IceServer[]) {}

  attach(): void {
    this.hub.onRaw('rtc.register', (c, m) => this.onRegister(c, m));
    this.hub.onRaw('rtc.offer', (c, m) => this.fromPhone(c, m, 'rtc.offer', Sdp));
    this.hub.onRaw('rtc.stats', (c, m) => this.onStats(c, m));
    this.hub.onRaw('rtc.subscribe', (c, m) => this.onSubscribe(c, m));
    this.hub.onRaw('rtc.unsubscribe', (c, m) => this.onUnsubscribe(c, m));
    this.hub.onRaw('rtc.answer', (c, m) => this.fromReceiver(c, m, 'rtc.answer', Sdp));
    this.hub.onRaw('rtc.candidate', (c, m) => { if (typeof m.token === 'string') this.fromPhone(c, m, 'rtc.candidate', Candidate); else this.fromReceiver(c, m, 'rtc.candidate', Candidate); });
  }

  /* ---- utilitaires ---- */
  private error(c: WsClient, code: string, message: string) { this.hub.sendRaw(c, { type: 'rtc.error', code, message }); }
  private track(c: WsClient) {
    if (this.tracked.has(c)) return; this.tracked.add(c);
    c.ws.once('close', () => this.onClose(c));
  }
  private onClose(c: WsClient) {
    const b = this.phones.get(c);
    if (b) {
      if (this.phoneBySession.get(b.sessionId) === c) this.phoneBySession.delete(b.sessionId);
      if (b.sourceId && this.phoneBySource.get(b.sourceId) === c) {
        this.phoneBySource.delete(b.sourceId);
        for (const [rid, r] of this.receivers) if (r.sourceId === b.sourceId) this.hub.sendRaw(r.client, { type: 'rtc.ended', sourceId: b.sourceId, receiverId: rid, reason: 'phone_disconnected' });
      }
    }
    for (const [rid, r] of this.receivers) if (r.client === c) { this.receivers.delete(rid); const p = this.phoneBySource.get(r.sourceId); if (p) this.hub.sendRaw(p, { type: 'rtc.unsubscribe', receiverId: rid }); }
  }
  /** Vérifie le jeton d'appareil d'un message de téléphone ; refuse si la source est révoquée ou inconnue. */
  private authPhone(c: WsClient, m: Record<string, unknown>): { sourceId: string } | undefined {
    const env = PhoneEnvelope.safeParse(m); if (!env.success) { this.error(c, 'bad_message', 'Jeton ou source manquant.'); return undefined; }
    const row = getSourceRow(this.ctx, env.data.sourceId);
    if (!row) { this.error(c, 'unknown_source', 'Source inconnue.'); return undefined; }
    if (row.status === 'revoked') { this.error(c, 'revoked', 'Appareil révoqué.'); return undefined; }
    const hash = sourceSettings(this.ctx, row.id).deviceTokenHash;
    if (!hash || hash !== sha256(env.data.token)) { this.error(c, 'bad_token', 'Jeton d’appareil invalide.'); return undefined; }
    return { sourceId: row.id };
  }
  private authReceiver(c: WsClient): boolean {
    if (!c.auth || !c.auth.permissions.has('cameras.read')) { this.error(c, 'unauthenticated', 'Connexion avec permission cameras.read requise.'); return false; }
    return true;
  }

  /* ---- téléphone ---- */
  private onRegister(c: WsClient, m: Record<string, unknown>) {
    const p = Register.safeParse(m); if (!p.success) return this.error(c, 'bad_message', 'sessionId et token requis.');
    const s = getSessionRow(this.ctx, p.data.sessionId);
    if (!s || s.secret_hash !== sha256(p.data.token)) return this.error(c, 'bad_token', 'Session ou jeton invalide.');
    this.track(c);
    let state: string = s.state; let sourceId = s.source_id ?? undefined; let label: string | undefined;
    if (s.state === 'approved' && sourceId) {
      const src = getSourceRow(this.ctx, sourceId);
      if (!src || src.status === 'revoked') { state = 'revoked'; sourceId = undefined; } else label = src.label;
    }
    if (state === 'waiting') return this.error(c, 'not_claimed', 'Session non réclamée.');
    this.phones.set(c, { sessionId: s.id, sourceId: state === 'approved' ? sourceId : undefined });
    const prev = this.phoneBySession.get(s.id); if (prev && prev !== c) { this.hub.sendRaw(prev, { type: 'rtc.error', code: 'replaced', message: 'Un autre onglet a pris la main.' }); }
    this.phoneBySession.set(s.id, c);
    const msg: Record<string, unknown> = { type: 'rtc.registered', state };
    if (state === 'approved' && sourceId) {
      msg.sourceId = sourceId; msg.label = label; msg.iceServers = this.iceServers();
      this.bindPhoneToSource(c, sourceId);
    }
    this.hub.sendRaw(c, msg);
  }
  /** Lie un téléphone à sa source et rejoue les abonnements en attente (renégociation automatique). */
  private bindPhoneToSource(c: WsClient, sourceId: string) {
    const b = this.phones.get(c); if (b) b.sourceId = sourceId;
    const prev = this.phoneBySource.get(sourceId);
    if (prev && prev !== c) { this.hub.sendRaw(prev, { type: 'rtc.error', code: 'replaced', message: 'Un autre onglet a pris la main.' }); this.phones.delete(prev); try { prev.ws.close(); } catch { /* ignore */ } }
    this.phoneBySource.set(sourceId, c);
    if (setSourceStatus(this.ctx, sourceId, 'connecting', true)) publishCameras(this.ctx);
    for (const [rid, r] of this.receivers) if (r.sourceId === sourceId) this.hub.sendRaw(c, { type: 'rtc.subscribe', receiverId: rid, quality: r.quality });
  }
  private fromPhone(c: WsClient, m: Record<string, unknown>, type: string, schema: z.ZodTypeAny) {
    const a = this.authPhone(c, m); if (!a) return;
    const p = schema.safeParse(m); if (!p.success) return this.error(c, 'bad_message', `Message ${type} invalide.`);
    const r = this.receivers.get(p.data.receiverId);
    if (!r || r.sourceId !== a.sourceId) return this.error(c, 'unknown_receiver', 'Récepteur inconnu ou parti.');
    this.hub.sendRaw(r.client, { type, sourceId: a.sourceId, ...p.data });
  }
  private onStats(c: WsClient, m: Record<string, unknown>) {
    const a = this.authPhone(c, m); if (!a) return;
    const p = Stats.safeParse(m); if (!p.success) return this.error(c, 'bad_message', 'Statistiques invalides.');
    // Un téléphone qui envoie des statistiques est forcément lié à sa source (reconnexion sans rtc.register tolérée).
    if (this.phoneBySource.get(a.sourceId) !== c) { this.track(c); this.phones.set(c, { sessionId: this.phones.get(c)?.sessionId ?? '', sourceId: a.sourceId }); this.bindPhoneToSource(c, a.sourceId); }
    const stats: CameraStats = p.data;
    setStats(a.sourceId, stats);
    setSourceStatus(this.ctx, a.sourceId, 'online', true);
    publishCameras(this.ctx);
  }

  /* ---- récepteurs ---- */
  private onSubscribe(c: WsClient, m: Record<string, unknown>) {
    if (!this.authReceiver(c)) return;
    const p = Subscribe.safeParse(m); if (!p.success) return this.error(c, 'bad_message', 'sourceId et receiverId requis.');
    const row = getSourceRow(this.ctx, p.data.sourceId);
    if (!row || row.kind !== 'phone') return this.error(c, 'unknown_source', 'Source smartphone inconnue.');
    if (row.status === 'revoked') return this.error(c, 'revoked', 'Source révoquée.');
    const existing = this.receivers.get(p.data.receiverId);
    if (existing && existing.client !== c) return this.error(c, 'receiver_taken', 'Identifiant de récepteur déjà utilisé.');
    this.track(c);
    this.receivers.set(p.data.receiverId, { client: c, sourceId: row.id, quality: p.data.quality });
    const phone = this.phoneBySource.get(row.id);
    this.hub.sendRaw(c, { type: 'rtc.subscribed', receiverId: p.data.receiverId, sourceId: row.id, iceServers: this.iceServers(), online: !!phone });
    if (phone) this.hub.sendRaw(phone, { type: 'rtc.subscribe', receiverId: p.data.receiverId, quality: p.data.quality });
  }
  private onUnsubscribe(c: WsClient, m: Record<string, unknown>) {
    const rid = String(m.receiverId ?? ''); const r = this.receivers.get(rid);
    if (!r || r.client !== c) return;
    this.receivers.delete(rid);
    const phone = this.phoneBySource.get(r.sourceId); if (phone) this.hub.sendRaw(phone, { type: 'rtc.unsubscribe', receiverId: rid });
  }
  private fromReceiver(c: WsClient, m: Record<string, unknown>, type: string, schema: z.ZodTypeAny) {
    const p = schema.safeParse(m); if (!p.success) return this.error(c, 'bad_message', `Message ${type} invalide.`);
    const r = this.receivers.get(p.data.receiverId);
    if (!r || r.client !== c) return this.error(c, 'unknown_receiver', 'Abonnement inconnu : envoyez rtc.subscribe.');
    const phone = this.phoneBySource.get(r.sourceId);
    if (!phone) return this.error(c, 'phone_offline', 'Téléphone hors ligne.');
    this.hub.sendRaw(phone, { type, ...p.data });
  }

  /* ---- notifications de cycle de vie (appelées par le module) ---- */
  notifySession(sessionId: string, msg: Record<string, unknown>): void { const c = this.phoneBySession.get(sessionId); if (c) this.hub.sendRaw(c, msg); }
  /** Approbation : le téléphone (s'il est connecté) reçoit sa source et ses serveurs ICE, puis les abonnements en attente. */
  approved(sessionId: string, sourceId: string, label: string): void {
    const c = this.phoneBySession.get(sessionId); if (!c) return;
    this.hub.sendRaw(c, { type: 'rtc.approved', sourceId, label, iceServers: this.iceServers() });
    this.bindPhoneToSource(c, sourceId);
  }
  /** Révocation ou suppression : ferme la signalisation du téléphone et prévient les récepteurs. */
  revoked(sourceId: string, reason: 'revoked' | 'deleted' = 'revoked'): void {
    const c = this.phoneBySource.get(sourceId);
    if (c) { this.hub.sendRaw(c, { type: 'rtc.revoked', sourceId, reason }); this.phoneBySource.delete(sourceId); this.phones.delete(c); setTimeout(() => { try { c.ws.close(); } catch { /* ignore */ } }, 200).unref(); }
    for (const [rid, r] of this.receivers) if (r.sourceId === sourceId) { this.hub.sendRaw(r.client, { type: 'rtc.ended', sourceId, receiverId: rid, reason }); this.receivers.delete(rid); }
  }
  /** Perte de signal détectée par le balayage : les récepteurs affichent « signal perdu » (ils restent abonnés). */
  signalLost(sourceId: string): void { for (const [rid, r] of this.receivers) if (r.sourceId === sourceId) this.hub.sendRaw(r.client, { type: 'rtc.ended', sourceId, receiverId: rid, reason: 'signal_lost' }); }
  isPhoneConnected(sourceId: string): boolean { return this.phoneBySource.has(sourceId); }
  receiverCount(sourceId: string): number { let n = 0; for (const r of this.receivers.values()) if (r.sourceId === sourceId) n++; return n; }
}

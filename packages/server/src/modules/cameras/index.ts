import { z } from 'zod';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { sha256 } from '../../auth/passwords.js';
import { newId, nowIso, shortCode } from '../../ids.js';
import { DEMO_SEEDERS } from '../../demo.js';
import { Signaling, type IceServer } from './signaling.js';
import {
  allStats, clearStats, codeInUse, createSource, deleteSource, expiredOpenSessions, findWaitingByCode, getSessionRow, getSourceRow,
  listOpenSessions, listSources, publishCameras, publishPairing, rowToSession, setSessionState, setSourceSettings, setSourceStatus, sourceSettings, getSource,
} from './store.js';

/**
 * Module caméras et smartphones (cahier §7) : appairage par QR/code, signalisation WebRTC relayée (voir signaling.ts),
 * état des sources (`cameras`), demandes en attente (`pairing`), sources déclaratives (USB, HDMI, IP, écran, fichier),
 * serveurs ICE (STUN/TURN) et téléchargement de l'AC locale pour les téléphones.
 */

/** Délais (ms) ; modifiables avant `startServer` par les tests (`CAMERA_TIMINGS.degradedMs = 200`, etc.). */
export const CAMERA_TIMINGS = {
  pairingTtlMs: 10 * 60_000,   // validité d'une session d'appairage
  expirySweepMs: 5_000,        // balayage des sessions expirées
  degradedMs: 8_000,           // sans statistiques depuis ce délai → 'degraded'
  offlineMs: 20_000,           // puis → 'offline'
  statusSweepMs: 1_000,        // balayage des pertes de signal
};

const ICE_SETTING = 'cameras.iceServers';
const iceSecret = (i: number) => `cameras.ice.${i}.credential`;

const PairClaim = z.object({ code: z.string().trim().min(4).max(12), deviceInfo: z.object({ ua: z.string().max(300).optional(), label: z.string().max(80).optional(), platform: z.string().max(60).optional() }).default({}) });
const SourceBody = z.object({ label: z.string().trim().min(1).max(80), kind: z.enum(['usb', 'capture', 'ip', 'screen', 'file']), settings: z.object({ device: z.string().max(200).optional(), url: z.string().max(500).optional(), username: z.string().max(100).optional(), password: z.string().max(200).optional(), path: z.string().max(1000).optional(), notes: z.string().max(500).optional() }).default({}) });
const SourcePatch = z.object({ label: z.string().trim().min(1).max(80).optional(), settings: SourceBody.shape.settings.optional() });
const IceBody = z.object({ servers: z.array(z.object({ urls: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]), username: z.string().max(200).optional(), credential: z.string().max(500).optional(), keepCredential: z.boolean().optional() })).max(8) });

/** Serveurs ICE enregistrés : les `urls` et `username` dans les réglages, le secret TURN dans le coffre. */
function storedIce(ctx: AppContext): { urls: string[]; username?: string }[] { return ctx.settings.get<{ urls: string[]; username?: string }[]>(ICE_SETTING, []); }
function publicIce(ctx: AppContext) { return storedIce(ctx).map((s, i) => ({ urls: s.urls, username: s.username, hasCredential: ctx.vault.has(iceSecret(i)) })); }
/** Configuration complète pour les pairs WebRTC (transmise uniquement par le WebSocket, jamais affichée). */
function resolvedIce(ctx: AppContext): IceServer[] { return storedIce(ctx).map((s, i) => { const o: IceServer = { urls: s.urls }; if (s.username) o.username = s.username; const c = ctx.vault.get(iceSecret(i)); if (c) o.credential = c; return o; }); }

/** Limitation simple des tentatives de réclamation par adresse (codes à 6 caractères). */
const claimAttempts = new Map<string, { n: number; since: number }>();
function tooManyClaims(ip: string): boolean {
  const now = Date.now(); const e = claimAttempts.get(ip);
  if (!e || now - e.since > 10 * 60_000) { claimAttempts.set(ip, { n: 1, since: now }); return false; }
  e.n += 1; return e.n > 30;
}

let timers: NodeJS.Timeout[] = [];
/** Jetons d'appareil en attente de réclamation (mémoire seulement : un redémarrage invalide les QR affichés). */
const pendingSecrets = new Map<string, string>();

export const camerasModule: ModuleRegistrar = {
  name: 'cameras',
  register(ctx, app, hub) {
    const v1 = '/api/v1';
    const sig = new Signaling(ctx, hub, () => resolvedIce(ctx)); sig.attach();
    // Au démarrage, aucun téléphone n'est connecté : les sources smartphone repassent hors ligne.
    ctx.db.run("UPDATE camera_sources SET status = 'offline' WHERE kind = 'phone' AND status NOT IN ('offline','revoked')");

    const baseUrl = (): string => {
      const net = ctx.state.get<{ httpUrl: string; httpsUrl?: string; lanUrls: string[] }>('network');
      return net?.lanUrls?.[0] ?? net?.httpsUrl ?? `http://127.0.0.1:${ctx.cfg.httpPort}`;
    };
    const openCount = () => listOpenSessions(ctx).length;

    /* ---- appairage ---- */
    app.post(`${v1}/cameras/pair`, { preHandler: app.requirePerm('cameras.pair') }, async (req) => {
      if (openCount() >= 20) throw new HttpError(429, 'too_many_sessions', 'Trop de sessions d’appairage ouvertes.');
      let code = shortCode(); for (let i = 0; i < 5 && codeInUse(ctx, code); i++) code = shortCode();
      const secret = randomBytes(32).toString('base64url'); // jeton d'appareil remis au téléphone à la réclamation
      const id = newId(); const now = Date.now();
      ctx.db.run('INSERT INTO pairing_sessions (id, code, secret_hash, created_at, expires_at, state, created_by) VALUES (?,?,?,?,?,?,?)', id, code, sha256(secret), new Date(now).toISOString(), new Date(now + CAMERA_TIMINGS.pairingTtlMs).toISOString(), 'waiting', req.auth!.user.id);
      pendingSecrets.set(id, secret);
      const url = `${baseUrl()}/cam/?s=${encodeURIComponent(id)}&c=${code}`;
      const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
      ctx.audit.record('cameras.pair.create', { userId: req.auth!.user.id, target: id });
      publishPairing(ctx);
      return { id, code, url, qrDataUrl, expiresAt: new Date(now + CAMERA_TIMINGS.pairingTtlMs).toISOString() };
    });
    app.get(`${v1}/cameras/pairing`, { preHandler: app.requirePerm('cameras.read') }, async () => listOpenSessions(ctx));
    // Réclamation par le téléphone (sans compte) : code → jeton d'appareil, en attente d'approbation.
    app.post(`${v1}/cameras/pair/claim`, async (req) => {
      if (tooManyClaims(req.ip)) throw new HttpError(429, 'too_many_attempts', 'Trop de tentatives ; réessayez plus tard.');
      const b = PairClaim.parse(req.body); const code = b.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const s = findWaitingByCode(ctx, code);
      if (!s) throw new HttpError(404, 'bad_code', 'Code inconnu ou déjà utilisé.');
      if (s.expires_at < nowIso()) { setSessionState(ctx, s.id, 'expired'); publishPairing(ctx); throw new HttpError(410, 'expired', 'Code expiré : demandez un nouveau QR à la régie.'); }
      const secret = pendingSecrets.get(s.id); pendingSecrets.delete(s.id);
      if (!secret) throw new HttpError(410, 'expired', 'Session non réclamable (service redémarré) : demandez un nouveau QR.');
      const deviceInfo = { ua: b.deviceInfo.ua ?? req.headers['user-agent'] ?? '', label: b.deviceInfo.label ?? '', platform: b.deviceInfo.platform ?? '' };
      setSessionState(ctx, s.id, 'pending_approval', { deviceInfo });
      ctx.audit.record('cameras.pair.claim', { target: s.id, details: { platform: deviceInfo.platform, label: deviceInfo.label } });
      publishPairing(ctx);
      return { sessionId: s.id, token: secret, expiresAt: s.expires_at, state: 'pending_approval' };
    });

    const approve = (sessionId: string, label: string | undefined, userId: string) => {
      const s = getSessionRow(ctx, sessionId); if (!s) throw new HttpError(404, 'not_found', 'Session inconnue.');
      if (s.state !== 'pending_approval') throw new HttpError(409, 'bad_state', `Session en état « ${s.state} ».`);
      if (s.expires_at < nowIso()) { setSessionState(ctx, s.id, 'expired'); publishPairing(ctx); throw new HttpError(410, 'expired', 'Session expirée.'); }
      const info = rowToSession(s).deviceInfo ?? {};
      const name = (label ?? '').trim() || String(info.label ?? '').trim() || `Smartphone ${s.code}`;
      const src = createSource(ctx, { label: name, kind: 'phone', status: 'connecting', approvedAt: nowIso(), settings: { deviceTokenHash: s.secret_hash, deviceInfo: info } });
      setSessionState(ctx, s.id, 'approved', { sourceId: src.id });
      ctx.audit.record('cameras.approve', { userId, target: src.id, details: { sessionId: s.id, label: name } });
      publishPairing(ctx); publishCameras(ctx);
      sig.approved(s.id, src.id, name);
      return getSource(ctx, src.id)!;
    };
    const reject = (sessionId: string, userId: string) => {
      const s = getSessionRow(ctx, sessionId); if (!s) throw new HttpError(404, 'not_found', 'Session inconnue.');
      if (!['waiting', 'pending_approval'].includes(s.state)) throw new HttpError(409, 'bad_state', `Session en état « ${s.state} ».`);
      setSessionState(ctx, s.id, 'rejected'); pendingSecrets.delete(s.id);
      ctx.audit.record('cameras.reject', { userId, target: s.id });
      publishPairing(ctx); sig.notifySession(s.id, { type: 'rtc.rejected', sessionId: s.id });
      return { ok: true };
    };
    const revoke = (sourceId: string, userId: string) => {
      const r = getSourceRow(ctx, sourceId); if (!r) throw new HttpError(404, 'not_found', 'Source inconnue.');
      if (r.kind !== 'phone') throw new HttpError(400, 'not_phone', 'Seules les sources smartphone se révoquent ; supprimez les autres.');
      const st = sourceSettings(ctx, sourceId); delete st.deviceTokenHash; setSourceSettings(ctx, sourceId, st);
      ctx.db.run("UPDATE camera_sources SET status = 'revoked', revoked_at = ? WHERE id = ?", nowIso(), sourceId);
      ctx.db.run("UPDATE pairing_sessions SET state = 'revoked' WHERE source_id = ? AND state = 'approved'", sourceId);
      clearStats(sourceId);
      ctx.audit.record('cameras.revoke', { userId, target: sourceId });
      sig.revoked(sourceId, 'revoked'); publishPairing(ctx); publishCameras(ctx);
      return getSource(ctx, sourceId)!;
    };

    ctx.commands.register('cameras.approve', { permission: 'cameras.pair', handler: (p, a) => { const b = z.object({ sessionId: z.string(), label: z.string().max(80).optional() }).parse(p); return approve(b.sessionId, b.label, a.user.id); } });
    ctx.commands.register('cameras.reject', { permission: 'cameras.pair', handler: (p, a) => { const b = z.object({ sessionId: z.string() }).parse(p); return reject(b.sessionId, a.user.id); } });
    ctx.commands.register('cameras.revoke', { permission: 'cameras.revoke', handler: (p, a) => { const b = z.object({ sourceId: z.string() }).parse(p); return revoke(b.sourceId, a.user.id); } });
    ctx.commands.register('cameras.cancelPairing', { permission: 'cameras.pair', handler: (p, a) => { const b = z.object({ sessionId: z.string() }).parse(p); return reject(b.sessionId, a.user.id); } });

    /* ---- sources ---- */
    app.get(`${v1}/cameras`, { preHandler: app.requirePerm('cameras.read') }, async () => listSources(ctx));
    app.get(`${v1}/cameras/ice`, { preHandler: app.requirePerm('cameras.read') }, async () => ({ servers: publicIce(ctx) }));
    app.put(`${v1}/cameras/ice`, { preHandler: app.requirePerm('settings.manage') }, async (req) => {
      const b = IceBody.parse(req.body); const prev = storedIce(ctx);
      const stored = b.servers.map((s) => ({ urls: Array.isArray(s.urls) ? s.urls : [s.urls], username: s.username || undefined }));
      // Secrets : nouveau → coffre ; `keepCredential` conserve l'existant ; sinon effacé. Jamais renvoyés.
      for (let i = 0; i < 8; i++) {
        const s = b.servers[i];
        if (!s) { ctx.vault.delete(iceSecret(i)); continue; }
        if (s.credential) ctx.vault.set(iceSecret(i), s.credential); else if (!(s.keepCredential && i < prev.length)) ctx.vault.delete(iceSecret(i));
      }
      ctx.settings.set(ICE_SETTING, stored);
      ctx.audit.record('cameras.ice.update', { userId: req.auth!.user.id, details: { count: stored.length } });
      return { servers: publicIce(ctx) };
    });
    app.get(`${v1}/cameras/:id`, { preHandler: app.requirePerm('cameras.read') }, async (req) => { const { id } = req.params as { id: string }; const s = getSource(ctx, id); if (!s) throw new HttpError(404, 'not_found', 'Source inconnue.'); return s; });
    // Sources non smartphone : enregistrement déclaratif pour les scènes (le flux est géré par le moteur vidéo).
    app.post(`${v1}/cameras`, { preHandler: app.requirePerm('cameras.pair') }, async (req) => {
      const b = SourceBody.parse(req.body); const { password, ...rest } = b.settings;
      const src = createSource(ctx, { label: b.label, kind: b.kind, status: 'offline', settings: { ...rest, hasPassword: !!password } });
      if (password) ctx.vault.set(`cameras.${src.id}.password`, password);
      ctx.audit.record('cameras.create', { userId: req.auth!.user.id, target: src.id, details: { kind: b.kind, label: b.label } });
      publishCameras(ctx); return getSource(ctx, src.id)!;
    });
    app.patch(`${v1}/cameras/:id`, { preHandler: app.requirePerm('cameras.pair') }, async (req) => {
      const { id } = req.params as { id: string }; const b = SourcePatch.parse(req.body);
      const r = getSourceRow(ctx, id); if (!r) throw new HttpError(404, 'not_found', 'Source inconnue.');
      if (b.label) ctx.db.run('UPDATE camera_sources SET label = ? WHERE id = ?', b.label, id);
      if (b.settings && r.kind !== 'phone') {
        const { password, ...rest } = b.settings; const cur = sourceSettings(ctx, id);
        if (password) { ctx.vault.set(`cameras.${id}.password`, password); cur.hasPassword = true; }
        setSourceSettings(ctx, id, { ...cur, ...rest });
      }
      ctx.audit.record('cameras.update', { userId: req.auth!.user.id, target: id, details: { label: b.label } });
      publishCameras(ctx); return getSource(ctx, id)!;
    });
    app.delete(`${v1}/cameras/:id`, { preHandler: app.requirePerm('cameras.revoke') }, async (req) => {
      const { id } = req.params as { id: string }; const r = getSourceRow(ctx, id); if (!r) throw new HttpError(404, 'not_found', 'Source inconnue.');
      if (r.kind === 'phone') { sig.revoked(id, 'deleted'); ctx.db.run("UPDATE pairing_sessions SET state = 'revoked' WHERE source_id = ? AND state = 'approved'", id); }
      ctx.vault.delete(`cameras.${id}.password`);
      deleteSource(ctx, id);
      ctx.audit.record('cameras.delete', { userId: req.auth!.user.id, target: id, details: { kind: r.kind, label: r.label } });
      publishCameras(ctx); publishPairing(ctx); return { ok: true };
    });
    ctx.commands.register('cameras.rename', { permission: 'cameras.pair', handler: (p, a) => { const b = z.object({ sourceId: z.string(), label: z.string().trim().min(1).max(80) }).parse(p); if (!getSourceRow(ctx, b.sourceId)) throw new HttpError(404, 'not_found', 'Source inconnue.'); ctx.db.run('UPDATE camera_sources SET label = ? WHERE id = ?', b.label, b.sourceId); ctx.audit.record('cameras.update', { userId: a.user.id, target: b.sourceId, details: { label: b.label } }); return publishCameras(ctx); } });

    /* ---- AC locale pour les téléphones ---- */
    app.get(`${v1}/network/ca.crt`, async (_req, reply) => {
      const net = ctx.state.get<{ caPath?: string }>('network');
      if (!net?.caPath || !fs.existsSync(net.caPath)) throw new HttpError(404, 'no_ca', 'Certificat local indisponible (HTTPS non démarré).');
      reply.type('application/x-x509-ca-cert').header('content-disposition', 'attachment; filename="eyambastudio-ca.crt"');
      return reply.send(fs.readFileSync(net.caPath));
    });

    /* ---- balayages : expiration des sessions, perte de signal ---- */
    const expire = () => {
      let changed = false;
      for (const s of expiredOpenSessions(ctx)) { setSessionState(ctx, s.id, 'expired'); pendingSecrets.delete(s.id); sig.notifySession(s.id, { type: 'rtc.expired', sessionId: s.id }); changed = true; }
      if (changed) publishPairing(ctx);
    };
    const watch = () => {
      const now = Date.now(); let changed = false;
      for (const r of ctx.db.all<{ id: string; status: string }>("SELECT id, status FROM camera_sources WHERE kind = 'phone' AND status IN ('online','degraded','connecting')")) {
        const last = allStats().get(r.id)?.at;
        const age = last === undefined ? (sig.isPhoneConnected(r.id) ? 0 : Infinity) : now - last;
        if (r.status === 'online' && age > CAMERA_TIMINGS.degradedMs) { setSourceStatus(ctx, r.id, 'degraded'); sig.signalLost(r.id); changed = true; }
        else if ((r.status === 'degraded' || r.status === 'connecting') && age > CAMERA_TIMINGS.offlineMs) { setSourceStatus(ctx, r.id, 'offline'); clearStats(r.id); changed = true; }
      }
      if (changed) publishCameras(ctx);
    };
    timers = [setInterval(expire, CAMERA_TIMINGS.expirySweepMs), setInterval(watch, CAMERA_TIMINGS.statusSweepMs)];
    for (const t of timers) t.unref();

    publishCameras(ctx); publishPairing(ctx);
    DEMO_SEEDERS.push({ name: 'cameras', seed: (c) => {
      if (listSources(c).length) return { skipped: true };
      createSource(c, { label: 'Caméra USB (démo)', kind: 'usb', settings: { device: 'USB Video Device', notes: 'Source déclarative de démonstration' } });
      createSource(c, { label: 'Capture HDMI (démo)', kind: 'capture', settings: { device: 'Carte de capture HDMI' } });
      publishCameras(c); return { sources: 2 };
    } });
  },
  shutdown() { for (const t of timers) clearInterval(t); timers = []; },
};


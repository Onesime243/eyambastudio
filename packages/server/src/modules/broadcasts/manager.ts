import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import { HttpError } from '../../auth/users.js';
import type { BroadcastSession, DestinationRun, DestinationState, StreamDestination } from '@eyamba/shared';
import { chooseEncoder, type FfmpegInfo, type RelaySpec } from '../../relay/ffmpeg.js';
import { FfmpegRelay, SimulatedRelay, type Relay, type SimulatedTiming } from '../../relay/relay.js';
import { INGEST_PATH, type IngestStatus } from '../../relay/ingest.js';
import { DestinationStore, estimateUplinkKbps, type DestinationRecord, type DestinationView } from './destinations.js';

/**
 * Gestionnaire de sessions de diffusion : une session (`broadcast_sessions`) regroupe des relais par destination
 * (`destination_runs`). Publie les tranches d'état `broadcast` et `destinations`. Audit de chaque démarrage/arrêt.
 */
export type RelayMode = 'ffmpeg' | 'simulated' | 'unavailable';

export interface BroadcastSlice {
  active: boolean; rehearsal: boolean; sessionId: string | null; startedAt: string | null; serviceId: string | null;
  sending: number; running: number; simulated: boolean;
  ingest: { enabled: boolean; listening: boolean; url: string; streamPath: string; hasKey: boolean; publishing: boolean; publisher: IngestStatus['publisher']; error: string | null };
  ffmpeg: { available: boolean; version: string | null; path: string | null; encoders: string[]; error: string | null; checkedAt: string };
  relayMode: RelayMode; portraitEncoder: string;
  estimatedUplinkKbps: number; uplinkWarnAboveKbps: number; maxAttempts: number;
}

interface Run { runId: string; destination: DestinationRecord; relay: Relay; startedAt: string }
interface Session { id: string; rehearsal: boolean; serviceId: string | null; startedAt: string; startedBy: string; runs: Map<string, Run> }

export interface ManagerDeps {
  store: DestinationStore;
  ffmpeg: () => FfmpegInfo;
  ingest: () => IngestStatus;
  ingestHasKey: () => boolean;
  ingestPort: () => number;
}

export class BroadcastManager {
  private session: Session | null = null;
  /** État résiduel après session (stopped / error) jusqu'à la prochaine modification ou session. */
  private idle = new Map<string, DestinationState>();
  private publishTimer?: NodeJS.Timeout;
  private dirty = false;

  constructor(private ctx: AppContext, private deps: ManagerDeps) {}

  /* ---------- réglages ---------- */
  private setting<T>(k: string, fb: T): T { return this.ctx.settings.get<T>(k, fb); }
  get maxAttempts(): number { return Math.max(0, Math.min(1000, Number(this.setting('broadcast.maxReconnects', 20)) || 0)); }
  get uplinkWarnAboveKbps(): number { return Number(this.setting('broadcast.uplinkWarnAboveKbps', 12000)) || 12000; }
  private simulatedTiming(): SimulatedTiming { return this.setting<SimulatedTiming>('broadcast.simulatedTiming', { connectMs: 400, tickMs: 1000 }); }
  private backoff(): { baseMs: number; maxMs: number } { return this.setting('broadcast.backoff', { baseMs: 1000, maxMs: 30000 }); }

  /** Mode de relais effectif : FFmpeg si détecté (sauf réglage `broadcast.relay = simulated` en dev), sinon simulé en dev, sinon indisponible. */
  relayMode(): RelayMode {
    const pref = this.setting<'auto' | 'simulated' | 'ffmpeg'>('broadcast.relay', 'auto');
    const ff = this.deps.ffmpeg();
    if (pref === 'simulated' && this.ctx.cfg.allowSimulated) return 'simulated';
    if (ff.available) return 'ffmpeg';
    return this.ctx.cfg.allowSimulated ? 'simulated' : 'unavailable';
  }

  /* ---------- état publié ---------- */
  get active(): boolean { return this.session !== null; }
  get sessionId(): string | null { return this.session?.id ?? null; }

  destinationsView(): DestinationView[] {
    return this.deps.store.list().map((d) => {
      const run = this.session?.runs.get(d.id);
      return this.deps.store.toView(d, run ? { state: run.relay.state, lastError: run.relay.lastError, stats: run.relay.stats, simulated: run.relay.simulated, rehearsal: this.session!.rehearsal } : undefined, this.idle.get(d.id));
    });
  }

  slice(): BroadcastSlice {
    const ff = this.deps.ffmpeg(); const ing = this.deps.ingest(); const s = this.session;
    const runs = s ? [...s.runs.values()] : [];
    // estimation : destinations non arrêtées de la session, sinon toutes les destinations activées et configurées
    const activeDests = s ? runs.filter((r) => r.relay.state !== 'stopped').map((r) => r.destination) : this.deps.store.list().filter((d) => d.enabled && this.deps.store.isConfigured(d));
    return {
      active: !!s, rehearsal: s?.rehearsal ?? false, sessionId: s?.id ?? null, startedAt: s?.startedAt ?? null, serviceId: s?.serviceId ?? null,
      sending: runs.filter((r) => r.relay.state === 'sending' || r.relay.state === 'live_confirmed').length, running: runs.filter((r) => r.relay.state !== 'stopped').length,
      simulated: runs.some((r) => r.relay.simulated),
      ingest: { enabled: ing.enabled, listening: ing.listening, url: ing.url, streamPath: ing.streamPath, hasKey: this.deps.ingestHasKey(), publishing: ing.publishing, publisher: ing.publisher, error: ing.error },
      ffmpeg: { available: ff.available, version: ff.version, path: ff.path, encoders: ff.encoders, error: ff.error, checkedAt: ff.checkedAt },
      relayMode: this.relayMode(), portraitEncoder: chooseEncoder(ff, this.setting('broadcast.portraitEncoder', 'auto')),
      estimatedUplinkKbps: estimateUplinkKbps(activeDests), uplinkWarnAboveKbps: this.uplinkWarnAboveKbps, maxAttempts: this.maxAttempts,
    };
  }

  publish(): void { this.ctx.state.set('broadcast', this.slice()); this.ctx.state.set('destinations', this.destinationsView()); this.dirty = false; }
  /** Publication regroupée (les statistiques arrivent chaque seconde par relais). */
  private schedulePublish(): void {
    this.dirty = true;
    if (this.publishTimer) return;
    this.publishTimer = setTimeout(() => { this.publishTimer = undefined; if (this.dirty) this.publish(); }, 250);
    this.publishTimer.unref();
  }

  /* ---------- sessions ---------- */
  private buildSpec(d: DestinationRecord, rehearsal: boolean): RelaySpec {
    const key = this.deps.store.key(d.id);
    const bo = this.backoff();
    const outputUrl = rehearsal ? null : `${d.rtmpUrl.replace(/\/+$/, '')}/${key ?? ''}`;
    return {
      id: d.id, label: d.label, inputUrl: `rtmp://127.0.0.1:${this.deps.ingestPort()}${INGEST_PATH}`, outputUrl, orientation: d.orientation, profile: d.profile,
      portraitOffsetX: d.portraitOffsetX, encoder: chooseEncoder(this.deps.ffmpeg(), this.setting('broadcast.portraitEncoder', 'auto')), preset: this.setting('broadcast.x264Preset', 'veryfast'),
      maxAttempts: this.maxAttempts, baseBackoffMs: bo.baseMs, maxBackoffMs: bo.maxMs,
    };
  }

  private createRelay(d: DestinationRecord, rehearsal: boolean): Relay {
    const mode = this.relayMode(); const spec = this.buildSpec(d, rehearsal);
    if (mode === 'ffmpeg') return new FfmpegRelay(spec, this.deps.ffmpeg().path!, this.ctx.log.child('ffmpeg'));
    if (mode === 'simulated') return new SimulatedRelay(spec, this.simulatedTiming());
    throw this.ffmpegMissing();
  }
  /** Sans FFmpeg (et sans simulation autorisée) : refus clair, avec la marche à suivre. */
  private ffmpegMissing(): HttpError {
    return new HttpError(400, 'ffmpeg_missing', `FFmpeg est introuvable : la diffusion est impossible. ${this.deps.ffmpeg().error ?? ''} Installez FFmpeg (brew install ffmpeg / apt install ffmpeg / ffmpeg.org) ou indiquez son chemin dans le réglage tools.ffmpegPath.`.trim());
  }

  private requireConfigured(dests: DestinationRecord[]): void {
    const bad = dests.filter((d) => !this.deps.store.isConfigured(d));
    if (bad.length) throw new HttpError(400, 'unconfigured', `Destination(s) sans URL ou sans clé : ${bad.map((d) => d.label).join(', ')}.`);
  }

  private addRun(s: Session, d: DestinationRecord): Run {
    const relay = this.createRelay(d, s.rehearsal);
    const runId = newId(); const startedAt = nowIso();
    this.ctx.db.run('INSERT INTO destination_runs (id, broadcast_id, destination_id, started_at, final_state, errors, reconnects, stats) VALUES (?,?,?,?,?,?,?,?)', runId, s.id, d.id, startedAt, 'connecting', '[]', 0, '{}');
    const run: Run = { runId, destination: d, relay, startedAt };
    relay.on('state', (st, err) => {
      // l'ingest ne reçoit rien : l'erreur doit le dire clairement plutôt que de parler de la plateforme
      if ((st === 'error' || st === 'reconnecting') && !this.deps.ingest().publishing && this.deps.ingest().enabled && !relay.simulated) relay.lastError = `Aucun flux programme reçu de OBS sur l'ingest local (${err ?? 'relais arrêté'}).`;
      if (st === 'error' || st === 'reconnecting') this.ctx.log.warn(`relais ${d.label} : ${st}`, { error: relay.lastError, reconnects: relay.stats.reconnects });
      this.persistRun(run, false); this.schedulePublish();
    });
    relay.on('stats', () => this.schedulePublish());
    relay.on('log', (l) => this.ctx.log.debug(`ffmpeg[${d.label}] ${l}`));
    s.runs.set(d.id, run);
    this.idle.delete(d.id);
    relay.start();
    return run;
  }

  private persistRun(run: Run, ended: boolean): void {
    const r = run.relay;
    this.ctx.db.run('UPDATE destination_runs SET ended_at = ?, final_state = ?, errors = ?, reconnects = ?, stats = ? WHERE id = ?', ended ? nowIso() : null, r.state, j(r.errors), r.stats.reconnects, j({ bitrateKbps: r.stats.bitrateKbps, droppedFrames: r.stats.droppedFrames, durationSec: r.stats.durationSec, reconnects: r.stats.reconnects, simulated: r.simulated, rehearsal: r.rehearsal }), run.runId);
  }

  async start(opts: { userId: string; rehearsal: boolean; serviceId?: string | null; destinationIds?: string[] }): Promise<{ sessionId: string; destinations: string[]; estimatedUplinkKbps: number; rehearsal: boolean; relayMode: RelayMode }> {
    if (this.session) throw new HttpError(409, 'already_active', 'Une diffusion est déjà en cours : arrêtez-la avant d\'en démarrer une autre.');
    const all = this.deps.store.list();
    const dests = opts.destinationIds ? opts.destinationIds.map((id) => { const d = all.find((x) => x.id === id); if (!d) throw new HttpError(404, 'not_found', `Destination inconnue : ${id}`); return d; }) : all.filter((d) => d.enabled && this.deps.store.isConfigured(d));
    if (!dests.length) throw new HttpError(400, 'no_destination', 'Aucune destination activée et configurée (URL + clé).');
    this.requireConfigured(dests);
    const mode = this.relayMode();
    if (mode === 'unavailable') throw this.ffmpegMissing();
    if (mode === 'ffmpeg' && !this.deps.ingest().enabled) throw new HttpError(400, 'ingest_disabled', 'L\'ingest RTMP local est désactivé : aucun flux programme ne peut être relayé.');
    const id = newId(); const startedAt = nowIso();
    this.ctx.db.run('INSERT INTO broadcast_sessions (id, service_id, started_at, rehearsal, started_by) VALUES (?,?,?,?,?)', id, opts.serviceId ?? null, startedAt, opts.rehearsal ? 1 : 0, opts.userId);
    const s: Session = { id, rehearsal: opts.rehearsal, serviceId: opts.serviceId ?? null, startedAt, startedBy: opts.userId, runs: new Map() };
    this.session = s;
    for (const d of dests) this.addRun(s, d);
    this.ctx.audit.record('broadcast.start', { userId: opts.userId, target: id, details: { rehearsal: opts.rehearsal, destinations: dests.map((d) => ({ id: d.id, label: d.label, platform: d.platform })), relayMode: mode, serviceId: opts.serviceId ?? null } });
    this.ctx.log.info(`diffusion ${opts.rehearsal ? 'RÉPÉTITION' : 'RÉELLE'} démarrée (${mode}) : ${dests.map((d) => d.label).join(', ')}`);
    // Moteur vidéo : si un module engine expose engine.startStream, on le sollicite (optionnel, tolérant).
    const eng = this.ctx.commands.get('engine.startStream');
    if (eng && !opts.rehearsal) { try { await eng.handler({}, { user: { id: opts.userId, username: '', displayName: '', roles: [], createdAt: '', disabled: false }, permissions: new Set() }); } catch (e) { this.ctx.log.warn('engine.startStream a échoué (ignoré)', { message: (e as Error).message }); } }
    this.publish();
    return { sessionId: id, destinations: dests.map((d) => d.id), estimatedUplinkKbps: estimateUplinkKbps(dests), rehearsal: opts.rehearsal, relayMode: mode };
  }

  async stop(opts: { userId: string; reason?: string }): Promise<{ sessionId: string } | { sessionId: null }> {
    const s = this.session; if (!s) return { sessionId: null };
    for (const run of s.runs.values()) await this.endRun(run);
    this.ctx.db.run('UPDATE broadcast_sessions SET ended_at = ? WHERE id = ?', nowIso(), s.id);
    this.session = null;
    this.ctx.audit.record('broadcast.stop', { userId: opts.userId, target: s.id, details: { reason: opts.reason ?? 'operator', rehearsal: s.rehearsal } });
    this.ctx.log.info(`diffusion arrêtée (${s.id})`);
    this.publish();
    return { sessionId: s.id };
  }

  private async endRun(run: Run): Promise<void> {
    const wasError = run.relay.state === 'error' || run.relay.state === 'reconnecting';
    await run.relay.stop();
    if (wasError) run.relay.state = 'error'; // on garde l'échec visible dans l'historique
    this.persistRun(run, true);
    this.idle.set(run.destination.id, wasError ? 'error' : 'stopped');
  }

  async startDestination(opts: { userId: string; id: string; rehearsal?: boolean }): Promise<{ sessionId: string; runId: string }> {
    const d = this.deps.store.require(opts.id);
    this.requireConfigured([d]);
    if (!this.session) { const r = await this.start({ userId: opts.userId, rehearsal: opts.rehearsal ?? false, destinationIds: [d.id] }); return { sessionId: r.sessionId, runId: this.session!.runs.get(d.id)!.runId }; }
    const s = this.session; const existing = s.runs.get(d.id);
    if (existing && existing.relay.state !== 'stopped') throw new HttpError(409, 'already_running', 'Cette destination est déjà en cours.');
    if (existing) s.runs.delete(d.id);
    const run = this.addRun(s, d);
    this.ctx.audit.record('broadcast.destination.start', { userId: opts.userId, target: d.id, details: { sessionId: s.id, label: d.label, rehearsal: s.rehearsal } });
    this.publish();
    return { sessionId: s.id, runId: run.runId };
  }

  async stopDestination(opts: { userId: string; id: string }): Promise<{ sessionId: string | null; remaining: number }> {
    const s = this.session; if (!s) throw new HttpError(409, 'not_active', 'Aucune diffusion en cours.');
    const run = s.runs.get(opts.id); if (!run) throw new HttpError(404, 'not_found', 'Cette destination ne fait pas partie de la diffusion en cours.');
    await this.endRun(run); s.runs.delete(opts.id);
    this.ctx.audit.record('broadcast.destination.stop', { userId: opts.userId, target: opts.id, details: { sessionId: s.id, label: run.destination.label } });
    const remaining = [...s.runs.values()].filter((r) => r.relay.state !== 'stopped').length;
    if (remaining === 0) { await this.stop({ userId: opts.userId, reason: 'last_destination_stopped' }); return { sessionId: s.id, remaining: 0 }; }
    this.publish();
    return { sessionId: s.id, remaining };
  }

  /** Panne simulée (dev) : uniquement sur un relais simulé. */
  simulateFailure(id: string, reason?: string, outageMs = 0): void {
    const run = this.session?.runs.get(id); if (!run) throw new HttpError(404, 'not_found', 'Destination non active.');
    if (!(run.relay instanceof SimulatedRelay)) throw new HttpError(400, 'not_simulated', 'La panne simulée ne s\'applique qu\'à un relais SIMULÉ.');
    run.relay.simulateFailure(reason, outageMs);
  }

  /** Une destination modifiée perd son état résiduel. */
  forget(id: string): void { this.idle.delete(id); }
  isRunning(id: string): boolean { const r = this.session?.runs.get(id); return !!r && r.relay.state !== 'stopped'; }

  async shutdown(): Promise<void> { if (this.session) await this.stop({ userId: 'system', reason: 'shutdown' }); if (this.publishTimer) clearTimeout(this.publishTimer); }

  /* ---------- historique ---------- */
  listSessions(limit = 100): (BroadcastSession & { startedBy: string | null; runs: RunView[] })[] {
    const rows = this.ctx.db.all<{ id: string; service_id: string | null; started_at: string; ended_at: string | null; rehearsal: number; started_by: string | null }>('SELECT * FROM broadcast_sessions ORDER BY started_at DESC LIMIT ?', limit);
    return rows.map((r) => ({ id: r.id, serviceId: r.service_id, startedAt: r.started_at, endedAt: r.ended_at, rehearsal: !!r.rehearsal, startedBy: r.started_by, runs: this.listRuns(r.id) }));
  }
  listRuns(sessionId: string): RunView[] {
    const labels = new Map(this.deps.store.list().map((d) => [d.id, d]));
    return this.ctx.db.all<{ id: string; broadcast_id: string; destination_id: string; started_at: string; ended_at: string | null; final_state: DestinationState; errors: string; reconnects: number; stats: string }>('SELECT * FROM destination_runs WHERE broadcast_id = ? ORDER BY started_at', sessionId).map((r) => {
      const d = labels.get(r.destination_id);
      return { id: r.id, broadcastId: r.broadcast_id, destinationId: r.destination_id, destinationLabel: d?.label ?? '(supprimée)', platform: d?.platform ?? null, orientation: d?.orientation ?? null, startedAt: r.started_at, endedAt: r.ended_at, finalState: r.final_state, errors: pj<string[]>(r.errors, []), reconnects: Number(r.reconnects), stats: pj<RunStats>(r.stats, {}) };
    });
  }
  report(sessionId: string): { session: BroadcastSession & { startedBy: string | null }; runs: RunView[]; summary: { destinations: number; reconnects: number; errors: number; durationSec: number } } {
    const s = this.listSessions(10000).find((x) => x.id === sessionId); if (!s) throw new HttpError(404, 'not_found', 'Session inconnue.');
    const { runs, ...session } = s;
    const durationSec = session.endedAt ? Math.round((new Date(session.endedAt).getTime() - new Date(session.startedAt).getTime()) / 1000) : 0;
    return { session, runs, summary: { destinations: runs.length, reconnects: runs.reduce((a, r) => a + r.reconnects, 0), errors: runs.reduce((a, r) => a + r.errors.length, 0), durationSec } };
  }
  reportCsv(sessionId: string): string {
    const rep = this.report(sessionId);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['session', 'rehearsal', 'runId', 'destination', 'platform', 'orientation', 'startedAt', 'endedAt', 'finalState', 'reconnects', 'bitrateKbps', 'droppedFrames', 'durationSec', 'simulated', 'errors'];
    const lines = rep.runs.map((r) => [rep.session.id, rep.session.rehearsal, r.id, r.destinationLabel, r.platform, r.orientation, r.startedAt, r.endedAt, r.finalState, r.reconnects, r.stats.bitrateKbps ?? '', r.stats.droppedFrames ?? '', r.stats.durationSec ?? '', r.stats.simulated ? 'SIMULÉ' : '', r.errors.join(' | ')].map(esc).join(','));
    return [head.join(','), ...lines].join('\n') + '\n';
  }
}

export interface RunStats { bitrateKbps?: number; droppedFrames?: number; durationSec?: number; reconnects?: number; simulated?: boolean; rehearsal?: boolean }
export interface RunView extends DestinationRun { destinationLabel: string; platform: StreamDestination['platform'] | null; orientation: StreamDestination['orientation'] | null; stats: RunStats }

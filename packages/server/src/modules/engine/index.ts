import path from 'node:path';
import { EventEmitter } from 'node:events';
import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import type { WsHub } from '../../ws/hub.js';
import { HttpError } from '../../auth/users.js';
import { newId, nowIso } from '../../ids.js';
import { DEMO_SEEDERS } from '../../demo.js';
import type { AudioChannel, CameraSource, EngineStatus, Scene } from '@eyamba/shared';
import { ObsEngine, SimulatedEngine, PRESET_SCENES, guessPreset, type EngineEvent, type MediaEngine, type TransitionKind } from '../../engine/index.js';

/**
 * Module engine : moteur média (OBS réel ou simulé), scènes (preview / programme / transitions) et audio (§8).
 * Tranches publiées : `engine` (EngineStatus), `scenes` ({ list, program, preview, transition }), `audio` (AudioChannel[]).
 * Le mot de passe obs-websocket vit uniquement dans le coffre (`engine.obs.password`) : jamais renvoyé par l'API.
 */
export interface EngineSettings { kind: 'obs' | 'simulated'; host: string; port: number; autoConnect: boolean }
export interface ScenesState { list: Scene[]; program?: string; preview?: string; transition: { kind: TransitionKind; durationMs: number }; studioMode: boolean }
/** Canal audio publié : AudioChannel du domaine + référence moteur + indicateurs « appliqué dans OBS ou seulement mémorisé ». */
export interface AudioChannelState extends AudioChannel { engineRef: string; inLive: boolean; delayApplied: boolean; limiterApplied: boolean; liveMixApplied: boolean; notes: string[] }

const PASSWORD_SECRET = 'engine.obs.password';
const METER_INTERVAL_MS = 100; // ≤ 10 publications/s des vumètres
const STATS_INTERVAL_MS = 5000;
const PHONE_RE = /t[ée]l[ée]phone|phone|smartphone|mobile/i;
const CONSOLE_RE = /console|mixer|table|mixage|sono/i;

const SettingsBody = z.object({ kind: z.enum(['obs', 'simulated']), host: z.string().min(1).max(200).default('127.0.0.1'), port: z.number().int().min(1).max(65535).default(4455), autoConnect: z.boolean().default(true), password: z.string().max(500).nullable().optional() });
const SceneName = z.object({ name: z.string().min(1).max(200) });
const ChannelId = z.object({ id: z.string().min(1) });

interface Runtime { ctx: AppContext; engine?: MediaEngine; bus: EventEmitter; scenes: ScenesState; audio: AudioChannelState[] }
let runtime: Runtime | undefined;

/** Moteur courant (peut être absent si la configuration est invalide). Utilisé par recordings et broadcasts. */
export function getEngine(): MediaEngine | undefined { return runtime?.engine; }
/** Moteur connecté, sinon erreur 409 lisible. */
export function requireEngine(): MediaEngine { const e = runtime?.engine; if (!e || !e.status().connected) throw new HttpError(409, 'engine_disconnected', e?.status().lastError ?? 'Moteur vidéo non connecté : vérifiez Paramètres → Moteur vidéo.'); return e; }
/** Abonnement aux événements du moteur courant (survit au remplacement du moteur). */
export function onEngineEvent(handler: (ev: EngineEvent) => void): () => void { const bus = runtime?.bus; if (!bus) return () => { /* rien */ }; bus.on('event', handler); return () => { bus.off('event', handler); }; }
export function getScenesState(): ScenesState | undefined { return runtime?.scenes; }

function defaultSettings(ctx: AppContext): EngineSettings { return { kind: ctx.cfg.allowSimulated ? 'simulated' : 'obs', host: '127.0.0.1', port: 4455, autoConnect: true }; }
function readSettings(ctx: AppContext): EngineSettings { const s = ctx.settings.get<Partial<EngineSettings>>('engine', {}); return { ...defaultSettings(ctx), ...s }; }

export const engineModule: ModuleRegistrar = {
  name: 'engine',
  async register(ctx, app, hub: WsHub) {
    const v1 = '/api/v1';
    const log = ctx.log.child('engine');
    const rt: Runtime = { ctx, bus: new EventEmitter(), scenes: { list: [], transition: { kind: 'cut', durationMs: 300 }, studioMode: false }, audio: [] };
    runtime = rt;
    let unsubscribe: (() => void) | undefined;
    let statsTimer: NodeJS.Timeout | undefined;
    let meterTimer: NodeJS.Timeout | undefined;
    let pendingMeters: Record<string, number> | null = null;
    /** Dernier opérateur ayant demandé un changement de scène (pour attribuer l'entrée du journal). */
    let lastActor: { userId: string; at: number } | null = null;
    const applied = new Map<string, { delay: boolean; limiter: boolean; liveMix: boolean; notes: string[] }>();

    const disconnectedStatus = (kind: EngineSettings['kind'], error: string | null): EngineStatus => ({ engine: kind, simulated: kind === 'simulated', connected: false, recording: false, streaming: false, lastError: error });
    const publishStatus = () => { const s = readSettings(ctx); ctx.state.set('engine', rt.engine ? rt.engine.status() : disconnectedStatus(s.kind, 'Moteur non initialisé.')); };
    const publishScenes = () => { if (rt.engine) { const st = rt.engine.status(); rt.scenes = { ...rt.scenes, program: st.programScene, preview: st.previewScene, studioMode: !!st.studioMode }; } ctx.state.set('scenes', rt.scenes); };
    const publishAudio = () => ctx.state.set('audio', rt.audio);

    // ---- Scènes : synchronisation table `scenes` ↔ moteur ----
    const syncScenes = async () => {
      const engine = rt.engine; if (!engine || !engine.status().connected) { publishScenes(); return; }
      let list: { name: string; preset?: Scene['preset'] }[] = [];
      try { list = await engine.listScenes(); } catch (e) { log.warn('lecture des scènes impossible', (e as Error).message); }
      const now = nowIso();
      const out: Scene[] = list.map((s, i) => {
        let row = ctx.db.get<{ id: string; preset: string | null }>('SELECT id, preset FROM scenes WHERE name = ? OR engine_ref = ?', s.name, s.name);
        if (!row) { const id = newId(); ctx.db.run('INSERT INTO scenes (id, name, preset, position, engine_ref, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', id, s.name, s.preset ?? null, i, s.name, now, now); row = { id, preset: s.preset ?? null }; }
        else ctx.db.run('UPDATE scenes SET engine_ref = ?, position = ?, preset = COALESCE(preset, ?), updated_at = ? WHERE id = ?', s.name, i, s.preset ?? null, now, row.id);
        return { id: row.id, name: s.name, preset: (row.preset as Scene['preset']) ?? s.preset ?? null, sources: [] };
      });
      rt.scenes = { ...rt.scenes, list: out }; publishScenes();
    };

    // ---- Audio : synchronisation table `audio_channels` ↔ entrées du moteur ----
    const buildChannel = (row: { id: string; name: string; engine_ref: string; muted: number; gain_db: number; delay_ms: number; limiter: number; live_mix: number }, level?: number): AudioChannelState => {
      const a = applied.get(row.id) ?? { delay: row.delay_ms === 0, limiter: false, liveMix: false, notes: [] };
      return { id: row.id, name: row.name, engineRef: row.engine_ref, muted: !!row.muted, gainDb: row.gain_db, levelDb: level, delayMs: row.delay_ms, limiter: !!row.limiter, inLive: !!row.live_mix, delayApplied: a.delay, limiterApplied: a.limiter, liveMixApplied: a.liveMix, notes: a.notes };
    };
    const syncInputs = async () => {
      const engine = rt.engine; if (!engine || !engine.status().connected) { rt.audio = []; publishAudio(); return; }
      let inputs: { name: string; kind: string; muted: boolean; volumeDb: number }[] = [];
      try { inputs = await engine.listInputs(); } catch (e) { log.warn('lecture des entrées audio impossible', (e as Error).message); }
      const next: AudioChannelState[] = [];
      const hasConsole = inputs.some((i) => CONSOLE_RE.test(i.name)) || ctx.db.all<{ name: string }>('SELECT name FROM audio_channels').some((r) => CONSOLE_RE.test(r.name));
      for (const [i, inp] of inputs.entries()) {
        type Row = { id: string; name: string; engine_ref: string; muted: number; gain_db: number; delay_ms: number; limiter: number; live_mix: number };
        let row = ctx.db.get<Row>('SELECT * FROM audio_channels WHERE engine_ref = ?', inp.name);
        if (!row) {
          // Règle anti-écho (§8) : un « téléphone » est muet par défaut dès qu'une console existe (son retour est déjà dans le mix console).
          let muted = inp.muted;
          if (PHONE_RE.test(inp.name) && hasConsole && !muted) { muted = true; try { await engine.setInputMute(inp.name, true); log.info(`anti-écho : « ${inp.name} » coupé par défaut (console présente)`); } catch { /* le moteur refusera plus tard si besoin */ } }
          const id = newId();
          ctx.db.run('INSERT INTO audio_channels (id, name, engine_ref, muted, gain_db, delay_ms, limiter, live_mix, position) VALUES (?,?,?,?,?,?,?,?,?)', id, inp.name, inp.name, muted ? 1 : 0, inp.volumeDb, 0, 0, PHONE_RE.test(inp.name) ? 0 : 1, i);
          row = ctx.db.get<Row>('SELECT * FROM audio_channels WHERE id = ?', id)!;
        } else {
          // Le moteur fait foi pour muet / gain (l'opérateur peut agir dans OBS directement).
          ctx.db.run('UPDATE audio_channels SET muted = ?, gain_db = ?, position = ? WHERE id = ?', inp.muted ? 1 : 0, inp.volumeDb, i, row.id);
          row = { ...row, muted: inp.muted ? 1 : 0, gain_db: inp.volumeDb };
        }
        next.push(buildChannel(row, rt.audio.find((c) => c.id === row!.id)?.levelDb));
      }
      rt.audio = next; publishAudio();
    };
    const flushMeters = () => {
      if (!pendingMeters) return; const levels = pendingMeters; pendingMeters = null;
      if (hub.clientCount === 0) return; // personne n'écoute : inutile de publier
      let changed = false;
      rt.audio = rt.audio.map((c) => { const l = levels[c.engineRef]; if (l === undefined) return c; const r = Math.round(l * 10) / 10; if (r === c.levelDb) return c; changed = true; return { ...c, levelDb: r }; });
      if (changed) publishAudio();
    };

    // ---- Journal des scènes ----
    const logScene = (scene: string) => {
      const rec = ctx.state.get<{ active?: boolean; current?: { id: string } | null }>('recording');
      const bc = ctx.state.get<{ active?: boolean; sessionId?: string | null }>('broadcast');
      const actor = lastActor && Date.now() - lastActor.at < 3000 ? lastActor.userId : null;
      ctx.db.run('INSERT INTO scene_log (id, at, recording_id, broadcast_id, scene, user_id) VALUES (?,?,?,?,?,?)', newId(), nowIso(), rec?.active && rec.current ? rec.current.id : null, bc?.active && bc.sessionId ? bc.sessionId : null, scene, actor);
    };

    const onEvent = (ev: EngineEvent) => {
      rt.bus.emit('event', ev);
      switch (ev.type) {
        case 'connection': publishStatus(); void syncScenes().then(syncInputs); break;
        case 'sceneChanged': rt.scenes = { ...rt.scenes, program: ev.program }; logScene(ev.program); publishScenes(); publishStatus(); break;
        case 'previewChanged': rt.scenes = { ...rt.scenes, preview: ev.preview }; publishScenes(); break;
        case 'sceneListChanged': void syncScenes(); break;
        case 'inputListChanged': void syncInputs(); break;
        case 'inputMuteChanged': rt.audio = rt.audio.map((c) => c.engineRef === ev.name ? { ...c, muted: ev.muted } : c); ctx.db.run('UPDATE audio_channels SET muted = ? WHERE engine_ref = ?', ev.muted ? 1 : 0, ev.name); publishAudio(); break;
        case 'inputVolumeChanged': rt.audio = rt.audio.map((c) => c.engineRef === ev.name ? { ...c, gainDb: ev.volumeDb } : c); ctx.db.run('UPDATE audio_channels SET gain_db = ? WHERE engine_ref = ?', ev.volumeDb, ev.name); publishAudio(); break;
        case 'volumeMeters': pendingMeters = ev.levels; break;
        case 'recordState': case 'streamState': case 'exit': publishStatus(); break;
      }
    };

    // ---- Cycle de vie du moteur ----
    const buildEngine = (s: EngineSettings): MediaEngine => {
      if (s.kind === 'simulated') {
        if (!ctx.cfg.allowSimulated) throw new HttpError(400, 'simulated_forbidden', 'Le moteur simulé est interdit en mode production.');
        return new SimulatedEngine(path.join(ctx.cfg.dataDir, 'recordings'));
      }
      return new ObsEngine({ host: s.host, port: s.port, getPassword: () => ctx.vault.get(PASSWORD_SECRET), log: ctx.log.child('obs') });
    };
    const teardown = async () => {
      unsubscribe?.(); unsubscribe = undefined;
      if (rt.engine) { try { await rt.engine.disconnect(); } catch { /* ignoré */ } }
      rt.engine = undefined; rt.audio = []; rt.scenes = { ...rt.scenes, list: [], program: undefined, preview: undefined };
    };
    const install = async (s: EngineSettings, connect: boolean) => {
      await teardown();
      try { rt.engine = buildEngine(s); } catch (e) { log.warn((e as Error).message); ctx.state.set('engine', disconnectedStatus(s.kind, (e as Error).message)); publishScenes(); publishAudio(); return; }
      unsubscribe = rt.engine.on(onEvent);
      publishStatus(); publishScenes(); publishAudio();
      if (connect) { try { await rt.engine.connect(); } catch (e) { log.warn(`connexion au moteur échouée : ${(e as Error).message}`); publishStatus(); } }
    };

    // ---- Routes HTTP ----
    app.get(`${v1}/engine/settings`, { preHandler: app.requirePerm('scenes.read') }, async () => ({ ...readSettings(ctx), hasPassword: ctx.vault.has(PASSWORD_SECRET), simulatedAllowed: ctx.cfg.allowSimulated }));
    app.put(`${v1}/engine/settings`, { preHandler: app.requirePerm('settings.manage') }, async (req) => {
      const b = SettingsBody.parse(req.body);
      if (b.kind === 'simulated' && !ctx.cfg.allowSimulated) throw new HttpError(400, 'simulated_forbidden', 'Le moteur simulé est interdit en mode production.');
      const prev = readSettings(ctx);
      const next: EngineSettings = { kind: b.kind, host: b.host, port: b.port, autoConnect: b.autoConnect };
      ctx.settings.set('engine', next);
      if (b.password) ctx.vault.set(PASSWORD_SECRET, b.password); else if (b.password === null) ctx.vault.delete(PASSWORD_SECRET);
      ctx.audit.record('engine.settings', { userId: req.auth!.user.id, details: { kind: next.kind, host: next.host, port: next.port, passwordChanged: b.password !== undefined } });
      const changed = prev.kind !== next.kind || prev.host !== next.host || prev.port !== next.port || b.password !== undefined;
      if (changed || !rt.engine) await install(next, next.autoConnect);
      return { ...next, hasPassword: ctx.vault.has(PASSWORD_SECRET), simulatedAllowed: ctx.cfg.allowSimulated };
    });
    app.get(`${v1}/engine/status`, { preHandler: app.requirePerm('scenes.read') }, async () => rt.engine ? rt.engine.status() : ctx.state.get('engine'));
    app.post(`${v1}/engine/connect`, { preHandler: app.requirePerm('scenes.control') }, async (req) => {
      if (!rt.engine) await install(readSettings(ctx), false);
      if (!rt.engine) throw new HttpError(400, 'engine_invalid', 'Configuration du moteur invalide.');
      try { await rt.engine.connect(); } catch (e) { publishStatus(); throw new HttpError(502, 'engine_unreachable', (e as Error).message); }
      ctx.audit.record('engine.connect', { userId: req.auth!.user.id, details: { kind: rt.engine.kind } });
      publishStatus(); return rt.engine.status();
    });
    app.post(`${v1}/engine/disconnect`, { preHandler: app.requirePerm('scenes.control') }, async (req) => {
      if (rt.engine) await rt.engine.disconnect();
      ctx.audit.record('engine.disconnect', { userId: req.auth!.user.id });
      publishStatus(); publishScenes(); return rt.engine?.status() ?? null;
    });
    app.post(`${v1}/engine/ensure-overlays`, { preHandler: app.requirePerm('settings.manage') }, async (req) => {
      const engine = requireEngine();
      const net = ctx.state.get<{ httpUrl?: string }>('network');
      const httpUrl = net?.httpUrl ?? `http://127.0.0.1:${ctx.cfg.httpPort}`;
      const cameras = (ctx.state.get<CameraSource[]>('cameras') ?? []).map((c) => ({ id: c.id, label: c.label }));
      const r = await engine.ensureOverlaySources(httpUrl, cameras);
      ctx.audit.record('engine.ensureOverlays', { userId: req.auth!.user.id, details: r });
      await syncInputs();
      return { ...r, httpUrl };
    });
    app.get(`${v1}/scenes`, { preHandler: app.requirePerm('scenes.read') }, async () => rt.scenes);
    app.post(`${v1}/scenes/presets/apply`, { preHandler: app.requirePerm('scenes.control') }, async (req) => {
      const engine = requireEngine();
      const existing = new Set((await engine.listScenes()).map((s) => s.name.normalize('NFC')));
      const created: string[] = [];
      for (const p of PRESET_SCENES) { if (existing.has(p.name.normalize('NFC'))) continue; await engine.createScene(p.name); created.push(p.name); }
      await syncScenes();
      ctx.audit.record('scenes.presets.apply', { userId: req.auth!.user.id, details: { created } });
      return { created, scenes: rt.scenes.list };
    });

    // ---- Commandes WebSocket ----
    const cmd = ctx.commands;
    cmd.register('engine.setProgramScene', { permission: 'scenes.control', handler: async (p, a) => { const { name } = SceneName.parse(p); lastActor = { userId: a.user.id, at: Date.now() }; await requireEngine().setProgramScene(name); publishScenes(); return rt.scenes; } });
    cmd.register('engine.setPreviewScene', { permission: 'scenes.control', handler: async (p) => { const { name } = SceneName.parse(p); await requireEngine().setPreviewScene(name); publishScenes(); return rt.scenes; } });
    cmd.register('engine.transition', { permission: 'scenes.control', handler: async (p) => { const b = z.object({ kind: z.enum(['cut', 'fade']), durationMs: z.number().int().min(0).max(5000).default(300) }).parse(p); await requireEngine().transition(b.kind, b.durationMs, false); rt.scenes = { ...rt.scenes, transition: { kind: b.kind, durationMs: b.durationMs } }; ctx.settings.set('engine.transition', rt.scenes.transition); publishScenes(); return rt.scenes; } });
    cmd.register('engine.cutToPreview', { permission: 'scenes.control', handler: async (_p, a) => { const t = rt.scenes.transition; lastActor = { userId: a.user.id, at: Date.now() }; await requireEngine().transition(t.kind, t.durationMs, true); publishScenes(); return rt.scenes; } });
    const channel = (id: string): AudioChannelState => { const c = rt.audio.find((x) => x.id === id); if (!c) throw new HttpError(404, 'not_found', 'Canal audio inconnu (ou moteur déconnecté).'); return c; };
    const mark = (id: string, patch: Partial<{ delay: boolean; limiter: boolean; liveMix: boolean }>, note?: string) => { const a = applied.get(id) ?? { delay: true, limiter: false, liveMix: false, notes: [] }; const notes = note ? [...a.notes.filter((n) => !n.startsWith(note.split(':')[0])), note] : a.notes; applied.set(id, { ...a, ...patch, notes }); };
    cmd.register('audio.setMute', { permission: 'audio.control', handler: async (p, a) => { const b = ChannelId.extend({ muted: z.boolean() }).parse(p); const c = channel(b.id); await requireEngine().setInputMute(c.engineRef, b.muted); ctx.db.run('UPDATE audio_channels SET muted = ? WHERE id = ?', b.muted ? 1 : 0, c.id); rt.audio = rt.audio.map((x) => x.id === c.id ? { ...x, muted: b.muted } : x); ctx.audit.record('audio.mute', { userId: a.user.id, target: c.name, details: { muted: b.muted } }); publishAudio(); return rt.audio; } });
    cmd.register('audio.setGain', { permission: 'audio.control', handler: async (p) => { const b = ChannelId.extend({ gainDb: z.number().min(-60).max(20) }).parse(p); const c = channel(b.id); await requireEngine().setInputVolume(c.engineRef, b.gainDb); ctx.db.run('UPDATE audio_channels SET gain_db = ? WHERE id = ?', b.gainDb, c.id); rt.audio = rt.audio.map((x) => x.id === c.id ? { ...x, gainDb: b.gainDb } : x); publishAudio(); return rt.audio; } });
    cmd.register('audio.setDelay', { permission: 'audio.control', handler: async (p) => { const b = ChannelId.extend({ delayMs: z.number().int().min(0).max(20000) }).parse(p); const c = channel(b.id); ctx.db.run('UPDATE audio_channels SET delay_ms = ? WHERE id = ?', b.delayMs, c.id); const r = await requireEngine().setInputDelay(c.engineRef, b.delayMs); mark(c.id, { delay: r.applied }, r.applied ? undefined : `Délai: ${r.note ?? 'non appliqué dans le moteur'}`); rt.audio = rt.audio.map((x) => x.id === c.id ? buildChannel({ ...rowOf(c), delay_ms: b.delayMs }, x.levelDb) : x); publishAudio(); return { applied: r.applied, note: r.note, audio: rt.audio }; } });
    cmd.register('audio.setLimiter', { permission: 'audio.control', handler: async (p) => { const b = ChannelId.extend({ on: z.boolean() }).parse(p); const c = channel(b.id); ctx.db.run('UPDATE audio_channels SET limiter = ? WHERE id = ?', b.on ? 1 : 0, c.id); const r = await requireEngine().setInputLimiter(c.engineRef, b.on); mark(c.id, { limiter: r.applied }, r.applied ? undefined : `Limiteur: ${r.note ?? 'non appliqué dans le moteur'}`); rt.audio = rt.audio.map((x) => x.id === c.id ? buildChannel({ ...rowOf(c), limiter: b.on ? 1 : 0 }, x.levelDb) : x); publishAudio(); return { applied: r.applied, note: r.note, audio: rt.audio }; } });
    cmd.register('audio.setLiveMix', { permission: 'audio.control', handler: async (p) => { const b = ChannelId.extend({ inLive: z.boolean() }).parse(p); const c = channel(b.id); ctx.db.run('UPDATE audio_channels SET live_mix = ? WHERE id = ?', b.inLive ? 1 : 0, c.id); const r = await requireEngine().setInputLiveMix(c.engineRef, b.inLive); mark(c.id, { liveMix: r.applied }, r.applied ? undefined : `Mix direct: ${r.note ?? 'non appliqué dans le moteur'}`); rt.audio = rt.audio.map((x) => x.id === c.id ? buildChannel({ ...rowOf(c), live_mix: b.inLive ? 1 : 0 }, x.levelDb) : x); publishAudio(); return { applied: r.applied, note: r.note, audio: rt.audio }; } });
    const rowOf = (c: AudioChannelState) => ({ id: c.id, name: c.name, engine_ref: c.engineRef, muted: c.muted ? 1 : 0, gain_db: c.gainDb, delay_ms: c.delayMs, limiter: c.limiter ? 1 : 0, live_mix: c.inLive ? 1 : 0 });

    DEMO_SEEDERS.push({ name: 'scenes', seed: (c) => { const now = nowIso(); let n = 0; for (const [i, p] of PRESET_SCENES.entries()) { if (c.db.get('SELECT 1 AS x FROM scenes WHERE name = ?', p.name)) continue; c.db.run('INSERT INTO scenes (id, name, preset, position, engine_ref, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', newId(), p.name, p.preset, i, null, now, now); n++; } return { created: n }; } });

    // ---- Démarrage ----
    const saved = ctx.settings.get<{ kind: TransitionKind; durationMs: number } | null>('engine.transition', null); if (saved) rt.scenes.transition = saved;
    const s0 = readSettings(ctx);
    if (s0.kind === 'simulated' && !ctx.cfg.allowSimulated) { log.warn('réglage « simulé » ignoré en production : bascule sur OBS'); ctx.settings.set('engine', { ...s0, kind: 'obs' }); }
    await install(readSettings(ctx), readSettings(ctx).autoConnect);
    // Les scènes connues en base (préréglages non encore créés dans le moteur) restent listées hors connexion.
    if (!rt.engine?.status().connected) { rt.scenes = { ...rt.scenes, list: ctx.db.all('SELECT * FROM scenes ORDER BY position').map((r) => ({ id: r.id as string, name: r.name as string, preset: (r.preset as Scene['preset']) ?? guessPreset(r.name as string), sources: [] })) }; publishScenes(); }
    meterTimer = setInterval(flushMeters, METER_INTERVAL_MS); meterTimer.unref();
    statsTimer = setInterval(() => { const e = rt.engine; if (!e || !e.status().connected) return; e.getStats().then(() => publishStatus()).catch(() => { /* stats facultatives */ }); }, STATS_INTERVAL_MS); statsTimer.unref();

    engineModule.shutdown = async () => { if (meterTimer) clearInterval(meterTimer); if (statsTimer) clearInterval(statsTimer); await teardown(); if (runtime === rt) runtime = undefined; };
  },
};

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, type RunningServer } from '../../index.js';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ScenesState, AudioChannelState } from './index.js';

const PORT = 18830;
let s: RunningServer; let token: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-engine-'));
const api = (p: string, init: RequestInit = {}) => fetch(`${s.httpUrl}/api/v1${p}`, { ...init, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
const waitFor = async <T>(fn: () => T | undefined | false, ms = 3000): Promise<T> => { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v as T; if (Date.now() - t0 > ms) throw new Error('délai dépassé'); await new Promise((r) => setTimeout(r, 25)); } };

function connect(tok?: string): Promise<{ ws: WebSocket; cmd: (name: string, payload?: unknown) => Promise<unknown>; snapshot: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws`); const pending = new Map<string, { res: (v: unknown) => void; rej: (e: Error) => void }>();
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: tok, client: 'test' })));
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'snapshot') resolve({ ws, snapshot: m.state, cmd: (name, payload = {}) => new Promise((res, rej) => { const id = crypto.randomUUID(); pending.set(id, { res, rej }); ws.send(JSON.stringify({ type: 'cmd', id, name, payload })); }) }); if (m.type === 'ack') { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.result) : p.rej(new Error(`${m.error.code}: ${m.error.message}`)); } } });
    ws.on('error', reject);
  });
}

describe('engine (simulé, mode dev)', () => {
  beforeAll(async () => {
    s = await startServer({ mode: 'dev', dataDir: dir, httpPort: PORT, httpsPort: PORT + 1, tls: false, dbFile: ':memory:' });
    const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
    token = (await r.json() as { token: string }).token;
  });
  afterAll(async () => { await s.stop(); });

  it('se connecte automatiquement au moteur simulé et publie engine / scenes / audio', async () => {
    await waitFor(() => (s.ctx.state.get<ScenesState>('scenes')?.list.length ?? 0) > 0);
    const st = s.ctx.state.get<{ engine: string; connected: boolean; simulated: boolean }>('engine')!;
    expect(st.engine).toBe('simulated'); expect(st.simulated).toBe(true); expect(st.connected).toBe(true);
    const sc = s.ctx.state.get<ScenesState>('scenes')!;
    expect(sc.list.map((x) => x.name)).toContain('Plan large'); expect(sc.list.find((x) => x.name === 'Bible plein écran')?.preset).toBe('bible');
    expect(s.ctx.db.all('SELECT * FROM scenes').length).toBe(8);
    const settings = await (await api('/engine/settings')).json() as { kind: string; hasPassword: boolean; password?: string };
    expect(settings.kind).toBe('simulated'); expect(settings.hasPassword).toBe(false); expect(settings).not.toHaveProperty('password');
  });
  it('changement de scène via commande → tranche scenes + journal scene_log avec utilisateur', async () => {
    const c = await connect(token);
    const st = await c.cmd('engine.setProgramScene', { name: 'Prédicateur' }) as ScenesState;
    expect(st.program).toBe('Prédicateur');
    const rows = s.ctx.db.all<{ scene: string; user_id: string | null; recording_id: string | null }>('SELECT * FROM scene_log ORDER BY at');
    expect(rows.at(-1)?.scene).toBe('Prédicateur'); expect(rows.at(-1)?.user_id).toBeTruthy(); expect(rows.at(-1)?.recording_id).toBeNull();
    await c.cmd('engine.setPreviewScene', { name: 'Chorale' });
    await c.cmd('engine.transition', { kind: 'fade', durationMs: 500 });
    const after = await c.cmd('engine.cutToPreview') as ScenesState;
    expect(after.program).toBe('Chorale'); expect(after.preview).toBe('Prédicateur'); expect(after.transition).toEqual({ kind: 'fade', durationMs: 500 });
    await expect(c.cmd('engine.setProgramScene', { name: 'Nulle part' })).rejects.toThrow(/inconnue/);
    c.ws.close();
  });
  it('audio : mute / gain / délai / limiteur / mix direct, règle anti-écho du téléphone', async () => {
    const audio = await waitFor(() => { const a = s.ctx.state.get<AudioChannelState[]>('audio'); return a && a.length >= 3 ? a : undefined; });
    const phone = audio.find((a) => /t[ée]l[ée]phone/i.test(a.name))!; expect(phone.muted).toBe(true); expect(phone.inLive).toBe(false);
    const console_ = audio.find((a) => /console/i.test(a.name))!;
    const c = await connect(token);
    let r = await c.cmd('audio.setMute', { id: console_.id, muted: true }) as AudioChannelState[];
    expect(r.find((a) => a.id === console_.id)?.muted).toBe(true);
    r = await c.cmd('audio.setGain', { id: console_.id, gainDb: -7.5 }) as AudioChannelState[];
    expect(r.find((a) => a.id === console_.id)?.gainDb).toBe(-7.5);
    expect(s.ctx.db.get<{ gain_db: number; muted: number }>('SELECT gain_db, muted FROM audio_channels WHERE id = ?', console_.id)).toEqual({ gain_db: -7.5, muted: 1 });
    const d = await c.cmd('audio.setDelay', { id: console_.id, delayMs: 120 }) as { applied: boolean; audio: AudioChannelState[] };
    expect(d.applied).toBe(true); expect(d.audio.find((a) => a.id === console_.id)?.delayMs).toBe(120);
    const l = await c.cmd('audio.setLimiter', { id: console_.id, on: false }) as { audio: AudioChannelState[] }; expect(l.audio.find((a) => a.id === console_.id)?.limiter).toBe(false);
    const m = await c.cmd('audio.setLiveMix', { id: phone.id, inLive: true }) as { audio: AudioChannelState[] }; expect(m.audio.find((a) => a.id === phone.id)?.inLive).toBe(true);
    await expect(c.cmd('audio.setMute', { id: 'inconnu', muted: true })).rejects.toThrow(/not_found/);
    c.ws.close();
  });
  it('vumètres : niveaux dB publiés dans la tranche audio (≤ 10/s) quand un client écoute', async () => {
    const c = await connect(token);
    const levels: number[] = [];
    await waitFor(() => { const a = s.ctx.state.get<AudioChannelState[]>('audio'); const l = a?.find((x) => /console/i.test(x.name))?.levelDb; if (l !== undefined) levels.push(l); return levels.length > 0; });
    expect(levels[0]).toBeLessThanOrEqual(0); expect(levels[0]).toBeGreaterThanOrEqual(-60);
    c.ws.close();
  });
  it('sources d\'incrustation et préréglages de scènes', async () => {
    const r = await (await api('/engine/ensure-overlays', { method: 'POST' })).json() as { created: string[]; existing: string[]; httpUrl: string };
    expect(r.created).toContain('Eyamba – Paroles'); expect(r.httpUrl).toContain(`:${PORT}`);
    s.ctx.db.run('DELETE FROM scenes WHERE name = ?', 'Annonce');
    const p = await (await api('/scenes/presets/apply', { method: 'POST' })).json() as { created: string[] };
    expect(p.created).toEqual([]); // déjà toutes présentes dans le moteur simulé
    expect(s.ctx.db.all('SELECT * FROM scenes WHERE name = ?', 'Annonce').length).toBe(1); // resynchronisée
  });
  it('déconnexion / reconnexion via l\'API et permissions', async () => {
    let r = await api('/engine/disconnect', { method: 'POST' }); expect(r.status).toBe(200);
    expect(s.ctx.state.get<{ connected: boolean }>('engine')?.connected).toBe(false);
    const c = await connect(token); await expect(c.cmd('engine.setProgramScene', { name: 'Plan large' })).rejects.toThrow(/engine_disconnected/); c.ws.close();
    r = await api('/engine/connect', { method: 'POST' }); expect(r.status).toBe(200);
    expect(s.ctx.state.get<{ connected: boolean }>('engine')?.connected).toBe(true);
    const anon = await connect(); await expect(anon.cmd('engine.cutToPreview')).rejects.toThrow(/unauthenticated/); anon.ws.close();
  });
});

describe('engine en production', () => {
  let p: RunningServer; let ptoken: string; const pdir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-engine-prod-'));
  beforeAll(async () => {
    p = await startServer({ mode: 'prod', allowSimulated: false, dataDir: pdir, httpPort: PORT, httpsPort: PORT + 1, tls: false, dbFile: ':memory:' });
    const r = await fetch(`${p.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Prod', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
    ptoken = (await r.json() as { token: string }).token;
  });
  afterAll(async () => { await p.stop(); fs.rmSync(pdir, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); });
  it('refuse le moteur simulé (400 simulated_forbidden) et tente OBS avec une erreur lisible', async () => {
    const r = await fetch(`${p.httpUrl}/api/v1/engine/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${ptoken}` }, body: JSON.stringify({ kind: 'simulated', host: '127.0.0.1', port: 4455, autoConnect: false }) });
    expect(r.status).toBe(400); expect((await r.json() as { error: { code: string } }).error.code).toBe('simulated_forbidden');
    const st = p.ctx.state.get<{ engine: string; connected: boolean; simulated: boolean; lastError: string | null }>('engine')!;
    expect(st.engine).toBe('obs'); expect(st.simulated).toBe(false); expect(st.connected).toBe(false);
    expect(st.lastError).toMatch(/OBS injoignable sur ws:\/\/127\.0\.0\.1:4455/);
  });
  it('le mot de passe OBS va dans le coffre et n\'est jamais renvoyé', async () => {
    const r = await fetch(`${p.httpUrl}/api/v1/engine/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${ptoken}` }, body: JSON.stringify({ kind: 'obs', host: '127.0.0.1', port: 4455, autoConnect: false, password: 'secret-obs-1234' }) });
    expect(r.status).toBe(200); const b = await r.json() as Record<string, unknown>;
    expect(b.hasPassword).toBe(true); expect(JSON.stringify(b)).not.toContain('secret-obs');
    expect(p.ctx.vault.get('engine.obs.password')).toBe('secret-obs-1234');
    expect(JSON.stringify(p.ctx.settings.all())).not.toContain('secret-obs');
  });
});

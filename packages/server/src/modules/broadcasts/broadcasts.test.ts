import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, type RunningServer } from '../../index.js';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { StreamDestination } from '@eyamba/shared';

/**
 * Tests du module diffusion : CRUD destinations (clé jamais renvoyée, chiffrée), validation d'URL, refus sans confirm,
 * session de répétition avec relais SIMULÉ (états, stats, panne isolée), estimation de débit, historique et rapport.
 * Ports dédiés : HTTP 18840 / HTTPS 18841 / RTMP 19350.
 */
let s: RunningServer; let token: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-bc-'));
const H = (withBody: boolean) => ({ ...(withBody ? { 'content-type': 'application/json' } : {}), authorization: `Bearer ${token}` });
const api = async (method: string, p: string, body?: unknown) => { const r = await fetch(`${s.httpUrl}/api/v1${p}`, { method, headers: H(body !== undefined), body: body === undefined ? undefined : JSON.stringify(body) }); const text = await r.text(); let data: unknown = text; try { data = JSON.parse(text); } catch { /* texte brut (CSV) */ } return { status: r.status, data: data as Record<string, unknown> & { error?: { code: string; message: string } }, text }; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const untilInfo = async (fn: () => boolean, ms: number, info: () => unknown) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error(`délai dépassé : ${JSON.stringify(info())}`); await wait(15); } };
const until = (fn: () => boolean, ms = 5000) => untilInfo(fn, ms, () => s.ctx.state.get('destinations'));

beforeAll(async () => {
  s = await startServer({ mode: 'dev', dataDir: dir, httpPort: 18840, httpsPort: 18841, tls: false, dbFile: ':memory:', rtmpIngestPort: 19350 });
  const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
  token = (await r.json() as { token: string }).token;
  // relais simulé rapide et reconnexion courte pour les tests
  s.ctx.settings.set('broadcast.relay', 'simulated');
  s.ctx.settings.set('broadcast.simulatedTiming', { connectMs: 30, tickMs: 30 });
  s.ctx.settings.set('broadcast.backoff', { baseMs: 30, maxMs: 60 });
});
afterAll(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

function connect(tok?: string): Promise<{ ws: WebSocket; cmd: (name: string, payload?: unknown) => Promise<unknown>; snapshot: Record<string, unknown>; slices: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws`); const pending = new Map<string, { res: (v: unknown) => void; rej: (e: Error) => void }>(); const slices: Record<string, unknown> = {};
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: tok, client: 'test' })));
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'snapshot') { Object.assign(slices, m.state); resolve({ ws, snapshot: m.state, slices, cmd: (name, payload = {}) => new Promise((res, rej) => { const id = crypto.randomUUID(); pending.set(id, { res, rej }); ws.send(JSON.stringify({ type: 'cmd', id, name, payload })); }) }); }
      if (m.type === 'event' && String(m.name).startsWith('state.')) slices[String(m.name).slice(6)] = m.payload;
      if (m.type === 'ack') { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.result) : p.rej(new Error(`${m.error.code}: ${m.error.message}`)); } }
    });
    ws.on('error', reject);
  });
}

type Dest = StreamDestination & { simulated: boolean; rehearsal: boolean };
type Slice = { active: boolean; rehearsal: boolean; sending: number; sessionId: string | null; ingest: { url: string; hasKey: boolean; publishing: boolean; listening: boolean }; ffmpeg: { available: boolean }; relayMode: string; estimatedUplinkKbps: number; simulated: boolean };
let yt: Dest; let fb: Dest; let tk: Dest;

describe('destinations', () => {
  it('création : la clé n\'est jamais renvoyée, elle est chiffrée dans le coffre', async () => {
    const r = await api('POST', '/destinations', { label: 'YouTube test', platform: 'youtube', streamKey: 'abcd-efgh-ijkl-mnop-1234' });
    expect(r.status).toBe(200); yt = r.data as unknown as Dest;
    expect(yt.hasKey).toBe(true); expect(JSON.stringify(r.data)).not.toContain('abcd-efgh'); expect(yt.state).toBe('ready');
    expect(yt.orientation).toBe('landscape'); expect(yt.profile).toMatchObject({ width: 1920, height: 1080, fps: 30, codec: 'h264', audioCodec: 'aac' }); expect(yt.rtmpUrl).toMatch(/^rtmps?:\/\//);
    const row = s.ctx.db.get<{ ciphertext: Uint8Array }>('SELECT ciphertext FROM secrets WHERE name = ?', `destination.${yt.id}.key`)!;
    expect(row).toBeDefined(); expect(Buffer.from(row.ciphertext).toString('utf8')).not.toContain('abcd-efgh');
    expect(s.ctx.vault.get(`destination.${yt.id}.key`)).toBe('abcd-efgh-ijkl-mnop-1234');
    const list = await api('GET', '/destinations'); expect(JSON.stringify(list.data)).not.toContain('abcd-efgh');
    // sans clé → unconfigured ; portrait par défaut pour TikTok
    const t = await api('POST', '/destinations', { label: 'TikTok test', platform: 'tiktok', rtmpUrl: 'rtmp://ingest.example.invalid/live' });
    tk = t.data as unknown as Dest; expect(tk.state).toBe('unconfigured'); expect(tk.hasKey).toBe(false); expect(tk.orientation).toBe('portrait'); expect(tk.profile).toMatchObject({ width: 1080, height: 1920 });
    const f = await api('POST', '/destinations', { label: 'Facebook test', platform: 'facebook', streamKey: 'FB-KEY-0000-1111-2222', profile: { videoKbps: 6000, audioKbps: 160 } });
    fb = f.data as unknown as Dest; expect(fb.profile.videoKbps).toBe(6000);
  });
  it('validation des URL : http refusé, rtmp/rtmps acceptés', async () => {
    expect((await api('POST', '/destinations', { label: 'x', platform: 'custom', rtmpUrl: 'http://example.com/live' })).status).toBe(400);
    expect((await api('POST', '/destinations', { label: 'x', platform: 'custom', rtmpUrl: 'https://example.com/live' })).data.error?.code).toBe('invalid_url');
    expect((await api('POST', '/destinations', { label: 'x', platform: 'custom', rtmpUrl: 'rtmp://' })).status).toBe(400);
    expect((await api('POST', '/destinations/validate-url', { url: 'rtmps://live-api-s.facebook.com:443/rtmp' })).data).toEqual({ ok: true, error: null });
    expect((await api('POST', '/destinations/validate-url', { url: 'http://x' })).data.ok).toBe(false);
    expect((await api('POST', '/destinations', { label: 'x', platform: 'custom', rtmpUrl: 'rtmp://ok.example/app', streamKey: 'clé avec espace' })).status).toBe(400);
  });
  it('modification, remplacement de clé, suppression (le secret disparaît)', async () => {
    const p = await api('PATCH', `/destinations/${tk.id}`, { streamKey: 'tiktok-key-9999', label: 'TikTok portrait' });
    expect(p.status).toBe(200); tk = p.data as unknown as Dest; expect(tk.hasKey).toBe(true); expect(tk.state).toBe('ready'); expect(JSON.stringify(p.data)).not.toContain('9999');
    const c = await api('PATCH', `/destinations/${tk.id}`, { clearKey: true }); expect((c.data as unknown as Dest).hasKey).toBe(false); expect((c.data as unknown as Dest).state).toBe('unconfigured');
    await api('PATCH', `/destinations/${tk.id}`, { streamKey: 'tiktok-key-final' });
    const tmp = (await api('POST', '/destinations', { label: 'Temp', platform: 'custom', rtmpUrl: 'rtmp://h.example/a', streamKey: 'tmpkey12345' })).data as unknown as Dest;
    expect(s.ctx.vault.has(`destination.${tmp.id}.key`)).toBe(true);
    expect((await api('DELETE', `/destinations/${tmp.id}`)).status).toBe(200);
    expect(s.ctx.vault.has(`destination.${tmp.id}.key`)).toBe(false);
    expect((await api('GET', `/destinations`)).data as unknown as Dest[]).toHaveLength(3);
  });
  it('permissions : lecture seule pour un observateur', async () => {
    await api('POST', '/users', { username: 'obs', displayName: 'Obs', password: 'observateur-1234', roles: ['observer'] });
    const login = await (await fetch(`${s.httpUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'obs', password: 'observateur-1234' }) })).json() as { token: string };
    const r = await fetch(`${s.httpUrl}/api/v1/destinations`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${login.token}` }, body: JSON.stringify({ label: 'x', platform: 'custom' }) });
    expect(r.status).toBe(403);
    const k = await fetch(`${s.httpUrl}/api/v1/broadcasts/ingest/key`, { headers: { authorization: `Bearer ${login.token}` } }); expect(k.status).toBe(403);
  });
});

describe('ingest et outils', () => {
  it('tranche broadcast : ingest en écoute, clé présente mais non exposée ; clé OBS sur demande', async () => {
    const c = await connect(token); const b = c.slices.broadcast as Slice;
    expect(b.ingest.listening).toBe(true); expect(b.ingest.url).toBe('rtmp://127.0.0.1:19350/live'); expect(b.ingest.hasKey).toBe(true); expect(b.ingest.publishing).toBe(false);
    expect(JSON.stringify(b)).not.toContain('sign='); expect(b.relayMode).toBe('simulated'); expect(b.active).toBe(false);
    const k = await api('GET', '/broadcasts/ingest/key'); expect(k.status).toBe(200); expect(String(k.data.streamKey)).toMatch(/^program\?sign=\d+-[0-9a-f]{32}$/); expect(k.data.server).toBe('rtmp://127.0.0.1:19350/live');
    const audit = s.ctx.audit.list(20); expect(audit.some((a) => a.action === 'broadcast.ingestKey.reveal')).toBe(true);
    c.ws.close();
  });
  it('estimation du débit montant = somme vidéo + audio des destinations activées et configurées', async () => {
    const c = await connect(token); const b = c.slices.broadcast as Slice;
    // yt 4500+128, fb 6000+160, tk 4000+128 (toutes configurées)
    expect(b.estimatedUplinkKbps).toBe(4500 + 128 + 6000 + 160 + 4000 + 128);
    c.ws.close();
  });
});

describe('sessions', () => {
  it('refuse sans confirm:true et sans permission de publication', async () => {
    const c = await connect(token);
    await expect(c.cmd('broadcast.start', { rehearsal: true })).rejects.toThrow(/confirm_required/);
    await expect(c.cmd('broadcast.start', { rehearsal: true, confirm: false })).rejects.toThrow(/confirm_required/);
    await expect(c.cmd('broadcast.startDestination', { id: yt.id })).rejects.toThrow(/confirm_required/);
    const login = await (await fetch(`${s.httpUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'obs', password: 'observateur-1234' }) })).json() as { token: string };
    const obs = await connect(login.token);
    await expect(obs.cmd('broadcast.start', { rehearsal: true, confirm: true })).rejects.toThrow(/forbidden/);
    obs.ws.close(); c.ws.close();
    expect(s.ctx.state.get<Slice>('broadcast')!.active).toBe(false);
  });
  it('répétition SIMULÉE : états, statistiques, panne isolée, arrêt, historique et rapport', async () => {
    const c = await connect(token);
    const r = await c.cmd('broadcast.start', { rehearsal: true, confirm: true, destinationIds: [yt.id, fb.id, tk.id] }) as { sessionId: string; destinations: string[]; estimatedUplinkKbps: number; relayMode: string };
    expect(r.destinations).toHaveLength(3); expect(r.relayMode).toBe('simulated'); expect(r.estimatedUplinkKbps).toBe(14916);
    await expect(c.cmd('broadcast.start', { rehearsal: true, confirm: true })).rejects.toThrow(/already_active/);
    const dests = () => c.slices.destinations as Dest[]; const slice = () => c.slices.broadcast as Slice;
    const until = (fn: () => boolean) => untilInfo(fn, 5000, () => ({ slice: slice(), dests: dests().map((d) => [d.label, d.state, d.lastError, d.stats]) }));
    await until(() => dests().every((d) => d.state === 'sending'));
    expect(slice().active).toBe(true); expect(slice().rehearsal).toBe(true); expect(slice().sending).toBe(3); expect(slice().simulated).toBe(true);
    expect(dests().every((d) => d.simulated && d.rehearsal)).toBe(true);
    await until(() => dests().every((d) => (d.stats?.bitrateKbps ?? 0) > 0));
    expect(dests().find((d) => d.id === fb.id)!.stats!.bitrateKbps).toBeGreaterThan(5000);
    // panne simulée persistante (900 ms) sur YouTube : les autres restent en envoi, YouTube tente de se reconnecter
    await c.cmd('broadcast.simulateFailure', { destinationId: yt.id, reason: 'SIMULÉ : plateforme injoignable', outageMs: 900 });
    await until(() => ['error', 'reconnecting', 'connecting'].includes(dests().find((d) => d.id === yt.id)!.state));
    const failing = dests().find((d) => d.id === yt.id)!;
    expect(failing.lastError).toContain('injoignable');
    expect(dests().filter((d) => d.id !== yt.id).every((d) => d.state === 'sending')).toBe(true);
    expect(slice().sending).toBe(2);
    // reprise automatique après le délai borné, une fois la panne terminée
    await until(() => dests().find((d) => d.id === yt.id)!.state === 'sending');
    expect(dests().find((d) => d.id === yt.id)!.stats!.reconnects).toBeGreaterThanOrEqual(1);
    expect(dests().filter((d) => d.id !== yt.id).every((d) => d.stats!.reconnects === 0)).toBe(true);
    await until(() => slice().sending === 3);
    // arrêt d'une seule destination
    const sd = await c.cmd('broadcast.stopDestination', { id: tk.id }) as { remaining: number }; expect(sd.remaining).toBe(2);
    await until(() => dests().find((d) => d.id === tk.id)!.state === 'stopped');
    await expect(c.cmd('broadcast.stopDestination', { id: tk.id })).rejects.toThrow(/not_found/);
    // modification interdite pendant l'envoi
    expect((await api('PATCH', `/destinations/${yt.id}`, { label: 'x' })).data.error?.code).toBe('running');
    // redémarrage d'une destination dans la session
    await c.cmd('broadcast.startDestination', { id: tk.id, confirm: true });
    await until(() => dests().find((d) => d.id === tk.id)!.state === 'sending');
    const stop = await c.cmd('broadcast.stop') as { sessionId: string }; expect(stop.sessionId).toBe(r.sessionId);
    await until(() => !slice().active);
    expect(dests().every((d) => d.state === 'stopped')).toBe(true); expect(slice().sending).toBe(0);
    // historique et rapport
    const hist = (await api('GET', '/broadcasts')).data as unknown as { id: string; rehearsal: boolean; endedAt: string | null; runs: { destinationId: string; finalState: string; reconnects: number; errors: string[]; stats: { simulated: boolean } }[] }[];
    const sess = hist.find((h) => h.id === r.sessionId)!; expect(sess.rehearsal).toBe(true); expect(sess.endedAt).not.toBeNull(); expect(sess.runs).toHaveLength(4);
    const ytRun = sess.runs.find((x) => x.destinationId === yt.id)!; expect(ytRun.reconnects).toBeGreaterThanOrEqual(1); expect(ytRun.errors[0]).toContain('injoignable'); expect(ytRun.finalState).toBe('stopped'); expect(ytRun.stats.simulated).toBe(true);
    const rep = (await api('GET', `/broadcasts/${r.sessionId}/report`)).data as unknown as { summary: { destinations: number; reconnects: number } }; expect(rep.summary.destinations).toBe(4); expect(rep.summary.reconnects).toBeGreaterThanOrEqual(1);
    const csv = await api('GET', `/broadcasts/${r.sessionId}/report?format=csv`); expect(csv.text.split('\n')[0]).toContain('finalState'); expect(csv.text).toContain('SIMULÉ'); expect(csv.text).not.toContain('abcd-efgh');
    const audit = s.ctx.audit.list(50).map((a) => a.action);
    expect(audit).toContain('broadcast.start'); expect(audit).toContain('broadcast.stop'); expect(audit).toContain('broadcast.destination.stop');
    expect(JSON.stringify(s.ctx.audit.list(50))).not.toContain('abcd-efgh');
    c.ws.close();
  });
  it('refuse une destination non configurée et une liste vide', async () => {
    const c = await connect(token);
    const nk = (await api('POST', '/destinations', { label: 'Sans clé', platform: 'custom', rtmpUrl: 'rtmp://h.example/a' })).data as unknown as Dest;
    await expect(c.cmd('broadcast.start', { rehearsal: true, confirm: true, destinationIds: [nk.id] })).rejects.toThrow(/unconfigured/);
    await expect(c.cmd('broadcast.start', { rehearsal: true, confirm: true, destinationIds: ['inconnue'] })).rejects.toThrow(/not_found/);
    await api('DELETE', `/destinations/${nk.id}`);
    c.ws.close();
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, type RunningServer } from '../../index.js';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let s: RunningServer; let token: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-test-'));
beforeAll(async () => {
  s = await startServer({ mode: 'dev', dataDir: dir, httpPort: 18750, httpsPort: 18751, tls: false, dbFile: ':memory:' });
  const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
  token = (await r.json() as { token: string }).token;
});
afterAll(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

function connect(tok?: string): Promise<{ ws: WebSocket; cmd: (name: string, payload?: unknown) => Promise<unknown>; snapshot: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws`); const pending = new Map<string, { res: (v: unknown) => void; rej: (e: Error) => void }>();
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: tok, client: 'test' })));
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'snapshot') resolve({ ws, snapshot: m.state, cmd: (name, payload = {}) => new Promise((res, rej) => { const id = crypto.randomUUID(); pending.set(id, { res, rej }); ws.send(JSON.stringify({ type: 'cmd', id, name, payload })); }) }); if (m.type === 'ack') { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.result) : p.rej(new Error(`${m.error.code}: ${m.error.message}`)); } } });
    ws.on('error', reject);
  });
}

describe('projection', () => {
  it('Preview ne modifie pas Live tant que GO n\'est pas envoyé', async () => {
    const c = await connect(token);
    const live0 = (c.snapshot.projection as { live: { kind: string } }).live;
    const st = await c.cmd('projection.setPreview', { kind: 'text', body: 'Bonjour' }) as { live: { kind: string }; preview: { kind: string } };
    expect(st.preview.kind).toBe('text'); expect(st.live.kind).toBe(live0.kind);
    const st2 = await c.cmd('projection.go') as { live: { kind: string } };
    expect(st2.live.kind).toBe('text');
    c.ws.close();
  });
  it('refuse les commandes sans compte et sans permission', async () => {
    const anon = await connect();
    await expect(anon.cmd('projection.go')).rejects.toThrow(/unauthenticated/);
    expect(Object.keys(anon.snapshot)).toContain('projection'); expect(Object.keys(anon.snapshot)).not.toContain('network'); expect(Object.keys(anon.snapshot)).not.toContain('settings');
    // un événement d'état non public ne doit pas atteindre un client anonyme
    const got: string[] = []; anon.ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'event') got.push(m.name); });
    s.ctx.state.set('settings', { x: 1 }); s.ctx.state.set('overlay', { lyrics: { visible: true } }); await new Promise((r) => setTimeout(r, 100));
    expect(got).toContain('state.overlay'); expect(got).not.toContain('state.settings');
    anon.ws.close();
    const r = await fetch(`${s.httpUrl}/api/v1/users`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ username: 'obs', displayName: 'Obs', password: 'observateur-1234', roles: ['observer'] }) });
    expect(r.status).toBe(200);
    const login = await (await fetch(`${s.httpUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'obs', password: 'observateur-1234' }) })).json() as { token: string };
    const obs = await connect(login.token);
    await expect(obs.cmd('projection.go')).rejects.toThrow(/forbidden/);
    obs.ws.close();
  });
  it('verrouillage anti-erreur et annulation', async () => {
    const c = await connect(token);
    await c.cmd('projection.lock', { locked: true });
    await expect(c.cmd('projection.quick', { action: 'blank' })).rejects.toThrow(/locked/);
    await c.cmd('projection.lock', { locked: false });
    await c.cmd('projection.setLive', { kind: 'text', body: 'A' });
    await c.cmd('projection.setLive', { kind: 'text', body: 'B' });
    const st = await c.cmd('projection.undo') as { live: { body: string } };
    expect(st.live.body).toBe('A');
    c.ws.close();
  });
  it('les commandes sont idempotentes (même id → même accusé)', async () => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws`);
    await new Promise<void>((res) => { ws.on('open', () => { ws.send(JSON.stringify({ type: 'hello', token, client: 't' })); res(); }); });
    const acks: { rev: number }[] = [];
    await new Promise<void>((res) => { ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'ack') { acks.push(m); if (acks.length === 2) res(); } }); ws.send(JSON.stringify({ type: 'cmd', id: 'same-id', name: 'projection.setPreview', payload: { kind: 'blank' } })); setTimeout(() => ws.send(JSON.stringify({ type: 'cmd', id: 'same-id', name: 'projection.setPreview', payload: { kind: 'blank' } })), 50); });
    expect(acks[0].rev).toBe(acks[1].rev); ws.close();
  });
  it('les secrets du coffre sont chiffrés et masqués dans les journaux', async () => {
    s.ctx.vault.set('test.key', 'live_abcdef123456');
    const raw = s.ctx.db.get<{ ciphertext: Uint8Array }>('SELECT ciphertext FROM secrets WHERE name = ?', 'test.key')!;
    expect(Buffer.from(raw.ciphertext).toString('utf8')).not.toContain('abcdef');
    expect(s.ctx.vault.get('test.key')).toBe('live_abcdef123456');
    const { maskSecrets } = await import('../../log.js');
    expect(maskSecrets('rtmp://a.rtmp.youtube.com/live2/abcd-efgh-ijkl-mnop')).not.toContain('abcd-efgh');
    expect(maskSecrets('{"streamKey":"abcdef123456"}')).not.toContain('abcdef123456');
  });
});

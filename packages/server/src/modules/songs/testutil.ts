import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, type RunningServer } from '../../index.js';

/** Outils de test partagés par les modules chants, cultes et médias (serveur éphémère + client WebSocket). */
export interface TestServer { s: RunningServer; token: string; dir: string; api: (method: string, p: string, body?: unknown, extra?: RequestInit) => Promise<{ status: number; data: unknown; headers: Headers }>; stop: () => Promise<void> }

export async function bootServer(httpPort: number): Promise<TestServer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-test-'));
  const s = await startServer({ mode: 'dev', dataDir: dir, httpPort, httpsPort: httpPort + 1, tls: false, dbFile: ':memory:' });
  const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
  const token = (await r.json() as { token: string }).token;
  const api: TestServer['api'] = async (method, p, body, extra = {}) => {
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, ...(extra.headers as Record<string, string> ?? {}) };
    let payload: RequestInit['body'];
    if (body instanceof FormData) payload = body; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(`${s.httpUrl}/api/v1${p}`, { ...extra, method, headers, body: payload });
    const text = await res.text(); let data: unknown = text; try { data = text ? JSON.parse(text) : null; } catch { /* texte brut (CSV) */ }
    return { status: res.status, data, headers: res.headers };
  };
  return { s, token, dir, api, stop: async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

export interface WsTest { ws: WebSocket; cmd: <R = unknown>(name: string, payload?: unknown) => Promise<R>; snapshot: Record<string, unknown>; waitEvent: (name: string) => Promise<unknown> }
export function connectWs(t: TestServer, tok: string | undefined = t.token): Promise<WsTest> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${t.s.httpUrl.replace('http', 'ws')}/ws`); const pending = new Map<string, { res: (v: unknown) => void; rej: (e: Error) => void }>();
    const waiters = new Map<string, ((p: unknown) => void)[]>();
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: tok, client: 'test' })));
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'snapshot') resolve({ ws, snapshot: m.state, cmd: ((name: string, payload: unknown = {}) => new Promise((res, rej) => { const id = crypto.randomUUID(); pending.set(id, { res: res as (v: unknown) => void, rej }); ws.send(JSON.stringify({ type: 'cmd', id, name, payload })); })) as WsTest['cmd'], waitEvent: (name) => new Promise((res) => { waiters.set(name, [...(waiters.get(name) ?? []), res]); }) });
      if (m.type === 'ack') { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.result) : p.rej(new Error(`${m.error.code}: ${m.error.message}`)); } }
      if (m.type === 'event') { const w = waiters.get(m.name); if (w?.length) { waiters.set(m.name, []); for (const f of w) f(m.payload); } }
    });
    ws.on('error', reject);
  });
}

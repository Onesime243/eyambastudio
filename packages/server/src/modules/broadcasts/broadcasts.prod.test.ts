import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, type RunningServer } from '../../index.js';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Mode production sans FFmpeg : le démarrage d'une diffusion doit être refusé proprement (aucun relais simulé).
 * Ports dédiés : HTTP 18842 / HTTPS 18843 ; ingest désactivé (port 0) pour ne pas entrer en conflit avec l'autre fichier.
 */
let s: RunningServer; let token: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-bc-prod-'));
beforeAll(async () => {
  s = await startServer({ mode: 'prod', allowSimulated: false, dataDir: dir, httpPort: 18842, httpsPort: 18843, tls: false, dbFile: ':memory:', rtmpIngestPort: 0, logLevel: 'error' });
  const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Prod', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
  token = (await r.json() as { token: string }).token;
  // chemin FFmpeg volontairement invalide : la machine de test peut en avoir un dans le PATH
  s.ctx.settings.set('tools.ffmpegPath', '/chemin/inexistant/ffmpeg');
  await fetch(`${s.httpUrl}/api/v1/broadcasts/ffmpeg/detect`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
});
afterAll(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

function cmd(name: string, payload: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws`);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token, client: 'test' })));
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'snapshot') ws.send(JSON.stringify({ type: 'cmd', id: crypto.randomUUID(), name, payload })); if (m.type === 'ack') { ws.close(); m.ok ? resolve(m.result) : reject(new Error(`${m.error.code}: ${m.error.message}`)); } });
    ws.on('error', reject);
  });
}

describe('diffusion en production sans FFmpeg', () => {
  it('la tranche indique FFmpeg indisponible et aucun mode de relais', () => {
    const b = s.ctx.state.get<{ ffmpeg: { available: boolean; error: string | null }; relayMode: string; ingest: { enabled: boolean } }>('broadcast')!;
    expect(b.ffmpeg.available).toBe(false); expect(b.relayMode).toBe('unavailable'); expect(b.ingest.enabled).toBe(false);
  });
  it('broadcast.start échoue proprement avec un message clair (ffmpeg_missing), même en répétition', async () => {
    const r = await fetch(`${s.httpUrl}/api/v1/destinations`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ label: 'YT', platform: 'youtube', streamKey: 'prod-key-0000-0000' }) });
    expect(r.status).toBe(200);
    await expect(cmd('broadcast.start', { rehearsal: false, confirm: true })).rejects.toThrow(/ffmpeg_missing: FFmpeg est introuvable/);
    await expect(cmd('broadcast.start', { rehearsal: true, confirm: true })).rejects.toThrow(/ffmpeg_missing/);
    expect(s.ctx.state.get<{ active: boolean }>('broadcast')!.active).toBe(false);
    expect(s.ctx.db.all('SELECT * FROM broadcast_sessions')).toHaveLength(0);
  });
  it('la panne simulée est interdite en production', async () => {
    await expect(cmd('broadcast.simulateFailure', { destinationId: 'x' })).rejects.toThrow(/simulated_forbidden/);
  });
});

import { describe, it, expect } from 'vitest';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { NodeMediaIngest, NullIngest, probePort, signedStreamKey, INGEST_PATH } from './ingest.js';

const PORT = 19351;
const canConnect = (port: number) => new Promise<boolean>((res) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); res(true); }); s.once('error', () => res(false)); });

describe('ingest RTMP local (node-media-server)', () => {
  it('démarre et s\'arrête sur un port de test ; état publié', async () => {
    expect(await probePort(PORT)).toBe(true);
    const ing = new NodeMediaIngest({ port: PORT, secret: 'secret-de-test' });
    const changes: boolean[] = []; ing.on('change', (st) => changes.push(st.listening));
    await ing.start();
    const st = ing.status();
    expect(st.listening).toBe(true); expect(st.publishing).toBe(false); expect(st.url).toBe(`rtmp://127.0.0.1:${PORT}/live`); expect(st.streamPath).toBe('/live/program');
    expect(await canConnect(PORT)).toBe(true);
    expect(await probePort(PORT)).toBe(false);
    // un second ingest dans le même processus est refusé (configuration globale de node-media-server)
    await expect(new NodeMediaIngest({ port: PORT + 1, secret: 'x' }).start()).rejects.toThrow(/déjà actif/);
    await ing.stop();
    expect(ing.status().listening).toBe(false); expect(changes).toEqual([true, false]);
    // le port redevient libre après l'arrêt (sinon le serveur garde la main)
    for (let i = 0; i < 20 && !(await probePort(PORT)); i++) await new Promise((r) => setTimeout(r, 50));
    expect(await probePort(PORT)).toBe(true);
  });
  it('clé OBS signée : même schéma que la vérification de node-media-server', () => {
    const now = 1_800_000_000_000; const key = signedStreamKey('secret-de-test', 3600, INGEST_PATH, now);
    const m = key.match(/^program\?sign=(\d+)-([0-9a-f]{32})$/); expect(m).not.toBeNull();
    const exp = Number(m![1]); expect(exp).toBe(1_800_000_000 + 3600);
    expect(m![2]).toBe(createHash('md5').update(`/live/program-${exp}-secret-de-test`).digest('hex'));
    expect(key).not.toContain('secret-de-test');
  });
  it('ingest désactivé (port 0)', async () => { const n = new NullIngest(); await n.start(); expect(n.status().enabled).toBe(false); await n.stop(); });
});

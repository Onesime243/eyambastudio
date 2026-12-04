import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, type RunningServer } from '../../index.js';
import { CAMERA_TIMINGS } from './index.js';
import type { CameraSource, PairingSession } from '@eyamba/shared';

// Délais courts pour les tests (lus à chaque balayage ; les intervalles sont fixés au démarrage).
CAMERA_TIMINGS.pairingTtlMs = 60_000; CAMERA_TIMINGS.expirySweepMs = 40; CAMERA_TIMINGS.statusSweepMs = 40; CAMERA_TIMINGS.degradedMs = 250; CAMERA_TIMINGS.offlineMs = 600;

let s: RunningServer; let token: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-cam-test-'));
beforeAll(async () => {
  s = await startServer({ mode: 'dev', dataDir: dir, httpPort: 18820, httpsPort: 18821, tls: false, dbFile: ':memory:' });
  const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
  token = (await r.json() as { token: string }).token;
});
afterAll(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

const H = () => ({ 'content-type': 'application/json', authorization: `Bearer ${token}` });
const A = () => ({ authorization: `Bearer ${token}` });
const post = (p: string, body: unknown, auth = true) => fetch(`${s.httpUrl}/api/v1${p}`, { method: 'POST', headers: auth ? H() : { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const getJ = <T>(p: string) => fetch(`${s.httpUrl}/api/v1${p}`, { headers: H() }).then((r) => r.json() as Promise<T>);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Client WS de test : commandes avec accusé, file de messages bruts, attente typée. */
interface TestWs { ws: WebSocket; cmd: (name: string, payload?: unknown) => Promise<unknown>; next: (type: string, timeoutMs?: number) => Promise<Record<string, unknown>>; send: (m: Record<string, unknown>) => void; close: () => void }
function connect(tok?: string, kind = 'operator'): Promise<TestWs> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws?kind=${kind}`);
    const pending = new Map<string, { res: (v: unknown) => void; rej: (e: Error) => void }>();
    const queue: Record<string, unknown>[] = []; const waiters: { type: string; res: (m: Record<string, unknown>) => void }[] = [];
    const api: TestWs = {
      ws, send: (m) => ws.send(JSON.stringify(m)), close: () => ws.close(),
      cmd: (name, payload = {}) => new Promise((res, rej) => { const id = crypto.randomUUID(); pending.set(id, { res, rej }); ws.send(JSON.stringify({ type: 'cmd', id, name, payload })); }),
      next: (type, timeoutMs = 3000) => new Promise((res, rej) => {
        const i = queue.findIndex((m) => m.type === type); if (i >= 0) { const [m] = queue.splice(i, 1); return res(m); }
        const w = { type, res }; waiters.push(w);
        setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) { waiters.splice(k, 1); rej(new Error(`pas de message ${type} en ${timeoutMs} ms`)); } }, timeoutMs);
      }),
    };
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: tok, client: 'test' })));
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as Record<string, unknown>;
      if (m.type === 'snapshot') return resolve(api);
      if (m.type === 'ack') { const p = pending.get(m.id as string); if (p) { pending.delete(m.id as string); const ok = m.ok as boolean; ok ? p.res(m.result) : p.rej(new Error(`${(m.error as { code: string }).code}: ${(m.error as { message: string }).message}`)); } return; }
      if (m.type === 'event') return;
      const w = waiters.findIndex((x) => x.type === m.type); if (w >= 0) { const [x] = waiters.splice(w, 1); x.res(m); } else queue.push(m);
    });
    ws.on('error', reject);
  });
}

/** Appairage complet : crée la session, réclame avec le code, approuve ; renvoie la source et le jeton d'appareil. */
async function pairPhone(label = 'Tel test'): Promise<{ sessionId: string; deviceToken: string; source: CameraSource; op: TestWs }> {
  const pair = await (await post('/cameras/pair', {})).json() as { id: string; code: string };
  const claim = await (await post('/cameras/pair/claim', { code: pair.code, deviceInfo: { platform: 'test' } }, false)).json() as { sessionId: string; token: string };
  const op = await connect(token);
  const source = await op.cmd('cameras.approve', { sessionId: claim.sessionId, label }) as CameraSource;
  return { sessionId: claim.sessionId, deviceToken: claim.token, source, op };
}

describe('cameras : appairage', () => {
  it('crée une session avec code, URL /cam/ et QR ; la réclamation donne un jeton et passe en attente d’approbation', async () => {
    const r = await post('/cameras/pair', {}); expect(r.status).toBe(200);
    const pair = await r.json() as { id: string; code: string; url: string; qrDataUrl: string; expiresAt: string };
    expect(pair.code).toMatch(/^[A-Z2-9]{6}$/); expect(pair.url).toContain(`/cam/?s=${pair.id}&c=${pair.code}`); expect(pair.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    // le secret n'est pas stocké en clair
    const row = s.ctx.db.get<{ secret_hash: string; state: string }>('SELECT secret_hash, state FROM pairing_sessions WHERE id = ?', pair.id)!;
    expect(row.secret_hash).toMatch(/^[0-9a-f]{64}$/); expect(row.state).toBe('waiting');
    const bad = await post('/cameras/pair/claim', { code: 'ZZZZZZ' }, false); expect(bad.status).toBe(404);
    const ok = await post('/cameras/pair/claim', { code: pair.code.toLowerCase(), deviceInfo: { ua: 'TestUA', label: 'Mon tel', platform: 'iOS' } }, false); expect(ok.status).toBe(200);
    const claim = await ok.json() as { sessionId: string; token: string; state: string };
    expect(claim.sessionId).toBe(pair.id); expect(claim.token.length).toBeGreaterThan(20); expect(claim.state).toBe('pending_approval');
    const again = await post('/cameras/pair/claim', { code: pair.code }, false); expect(again.status).toBe(404); // code consommé
    const list = await getJ<PairingSession[]>('/cameras/pairing');
    expect(list.find((p) => p.id === pair.id)?.state).toBe('pending_approval'); expect(list.find((p) => p.id === pair.id)?.deviceInfo?.label).toBe('Mon tel');
    // refus
    const op = await connect(token); await op.cmd('cameras.reject', { sessionId: pair.id }); op.close();
    expect((await getJ<PairingSession[]>('/cameras/pairing')).some((p) => p.id === pair.id)).toBe(false);
  });
  it('exige la permission cameras.pair pour créer une session', async () => {
    const r = await fetch(`${s.httpUrl}/api/v1/cameras/pair`, { method: 'POST' }); expect(r.status).toBe(401);
  });
  it('approuve → source smartphone ; le téléphone s’enregistre et reçoit sa source ; révocation → rtc.revoked et refus des rtc.*', async () => {
    const { sessionId, deviceToken, source, op } = await pairPhone('Chœur');
    expect(source.kind).toBe('phone'); expect(source.label).toBe('Chœur'); expect(source.status).toBe('connecting');
    const st = s.ctx.db.get<{ settings: string }>('SELECT settings FROM camera_sources WHERE id = ?', source.id)!;
    expect(JSON.parse(st.settings).deviceTokenHash).toMatch(/^[0-9a-f]{64}$/); expect(st.settings).not.toContain(deviceToken);
    const phone = await connect(undefined, 'phone');
    phone.send({ type: 'rtc.register', sessionId, token: 'faux' });
    expect((await phone.next('rtc.error')).code).toBe('bad_token');
    phone.send({ type: 'rtc.register', sessionId, token: deviceToken });
    const reg = await phone.next('rtc.registered');
    expect(reg.state).toBe('approved'); expect(reg.sourceId).toBe(source.id); expect(reg.label).toBe('Chœur'); expect(Array.isArray(reg.iceServers)).toBe(true);
    // révocation
    const revoked = await op.cmd('cameras.revoke', { sourceId: source.id }) as CameraSource;
    expect(revoked.status).toBe('revoked');
    expect((await phone.next('rtc.revoked')).sourceId).toBe(source.id);
    const phone2 = await connect(undefined, 'phone');
    phone2.send({ type: 'rtc.offer', token: deviceToken, sourceId: source.id, receiverId: 'r1', sdp: { type: 'offer', sdp: 'v=0' } });
    expect((await phone2.next('rtc.error')).code).toBe('revoked');
    phone2.send({ type: 'rtc.stats', token: deviceToken, sourceId: source.id, fps: 30 });
    expect((await phone2.next('rtc.error')).code).toBe('revoked');
    phone2.send({ type: 'rtc.register', sessionId, token: deviceToken });
    expect((await phone2.next('rtc.registered')).state).toBe('revoked');
    const cams = await getJ<CameraSource[]>('/cameras'); expect(cams.find((c) => c.id === source.id)?.status).toBe('revoked');
    phone2.close(); op.close();
  });
  it('expire les sessions non approuvées après le délai', async () => {
    const ttl = CAMERA_TIMINGS.pairingTtlMs; CAMERA_TIMINGS.pairingTtlMs = 150;
    try {
      const pair = await (await post('/cameras/pair', {})).json() as { id: string; code: string };
      const claim = await (await post('/cameras/pair/claim', { code: pair.code }, false)).json() as { sessionId: string; token: string };
      const phone = await connect(undefined, 'phone'); phone.send({ type: 'rtc.register', sessionId: claim.sessionId, token: claim.token });
      expect((await phone.next('rtc.registered')).state).toBe('pending_approval');
      expect((await phone.next('rtc.expired', 2000)).sessionId).toBe(pair.id);
      expect(s.ctx.db.get<{ state: string }>('SELECT state FROM pairing_sessions WHERE id = ?', pair.id)!.state).toBe('expired');
      const op = await connect(token);
      await expect(op.cmd('cameras.approve', { sessionId: pair.id })).rejects.toThrow(/bad_state|expired/);
      op.close(); phone.close();
      const pair2 = await (await post('/cameras/pair', {})).json() as { id: string; code: string };
      await sleep(300);
      const late = await post('/cameras/pair/claim', { code: pair2.code }, false); expect([404, 410]).toContain(late.status);
    } finally { CAMERA_TIMINGS.pairingTtlMs = ttl; }
  });
});

describe('cameras : signalisation relayée', () => {
  it('relaie offer/answer/candidate entre un récepteur et le téléphone, et refuse un récepteur sans compte', async () => {
    const { sessionId, deviceToken, source, op } = await pairPhone('Scène');
    const phone = await connect(undefined, 'phone'); phone.send({ type: 'rtc.register', sessionId, token: deviceToken }); await phone.next('rtc.registered');
    const anon = await connect(undefined, 'operator'); anon.send({ type: 'rtc.subscribe', sourceId: source.id, receiverId: 'anon' });
    expect((await anon.next('rtc.error')).code).toBe('unauthenticated'); anon.close();
    // abonnement → le téléphone reçoit rtc.subscribe avec la qualité demandée
    op.send({ type: 'rtc.subscribe', sourceId: source.id, receiverId: 'recv-1', quality: 'preview' });
    const subd = await op.next('rtc.subscribed'); expect(subd.online).toBe(true); expect(subd.receiverId).toBe('recv-1');
    const sub = await phone.next('rtc.subscribe'); expect(sub.receiverId).toBe('recv-1'); expect(sub.quality).toBe('preview');
    phone.send({ type: 'rtc.offer', token: deviceToken, sourceId: source.id, receiverId: 'recv-1', sdp: { type: 'offer', sdp: 'v=0 offer' } });
    const offer = await op.next('rtc.offer'); expect(offer.sourceId).toBe(source.id); expect((offer.sdp as { sdp: string }).sdp).toBe('v=0 offer');
    op.send({ type: 'rtc.answer', receiverId: 'recv-1', sdp: { type: 'answer', sdp: 'v=0 answer' } });
    const answer = await phone.next('rtc.answer'); expect((answer.sdp as { sdp: string }).sdp).toBe('v=0 answer'); expect(answer.receiverId).toBe('recv-1');
    phone.send({ type: 'rtc.candidate', token: deviceToken, sourceId: source.id, receiverId: 'recv-1', candidate: { candidate: 'a=cand-phone', sdpMid: '0' } });
    expect(((await op.next('rtc.candidate')).candidate as { candidate: string }).candidate).toBe('a=cand-phone');
    op.send({ type: 'rtc.candidate', receiverId: 'recv-1', candidate: { candidate: 'a=cand-op', sdpMid: '0' } });
    expect(((await phone.next('rtc.candidate')).candidate as { candidate: string }).candidate).toBe('a=cand-op');
    // un téléphone qui se reconnecte reçoit à nouveau les abonnements en attente (renégociation)
    phone.close(); expect((await op.next('rtc.ended')).reason).toBe('phone_disconnected');
    const phoneB = await connect(undefined, 'phone'); phoneB.send({ type: 'rtc.register', sessionId, token: deviceToken }); await phoneB.next('rtc.registered');
    expect((await phoneB.next('rtc.subscribe')).receiverId).toBe('recv-1');
    // désabonnement et départ du récepteur
    op.send({ type: 'rtc.unsubscribe', receiverId: 'recv-1' }); expect((await phoneB.next('rtc.unsubscribe')).receiverId).toBe('recv-1');
    phoneB.close(); op.close();
  });
});

describe('cameras : état des sources', () => {
  it('statistiques → online, puis degraded et offline sans nouvelles ; revient online à la reprise', async () => {
    const { sessionId, deviceToken, source, op } = await pairPhone('Large');
    const phone = await connect(undefined, 'phone'); phone.send({ type: 'rtc.register', sessionId, token: deviceToken }); await phone.next('rtc.registered');
    const status = () => s.ctx.state.get<CameraSource[]>('cameras')!.find((c) => c.id === source.id)!;
    phone.send({ type: 'rtc.stats', token: deviceToken, sourceId: source.id, width: 1280, height: 720, fps: 30, bitrateKbps: 2400, rttMs: 12, packetsLost: 3, battery: 0.8, lens: 'arrière' });
    await sleep(60);
    expect(status().status).toBe('online'); expect(status().stats).toMatchObject({ width: 1280, height: 720, fps: 30, bitrateKbps: 2400, rttMs: 12, packetsLost: 3, battery: 0.8 });
    expect(status().lastSeenAt).toBeTruthy();
    await sleep(CAMERA_TIMINGS.degradedMs + 150); expect(status().status).toBe('degraded');
    await sleep(CAMERA_TIMINGS.offlineMs - CAMERA_TIMINGS.degradedMs + 150); expect(status().status).toBe('offline');
    phone.send({ type: 'rtc.stats', token: deviceToken, sourceId: source.id, fps: 25 });
    await sleep(60); expect(status().status).toBe('online');
    // renommage et suppression
    const r = await fetch(`${s.httpUrl}/api/v1/cameras/${source.id}`, { method: 'PATCH', headers: H(), body: JSON.stringify({ label: 'Large 2' }) });
    expect(((await r.json()) as CameraSource).label).toBe('Large 2');
    const d = await fetch(`${s.httpUrl}/api/v1/cameras/${source.id}`, { method: 'DELETE', headers: A() }); expect(d.status).toBe(200);
    expect((await phone.next('rtc.revoked')).reason).toBe('deleted');
    expect(status()).toBeUndefined();
    phone.close(); op.close();
  });
  it('sources déclaratives et serveurs ICE (secret TURN dans le coffre, jamais renvoyé)', async () => {
    const r = await post('/cameras', { label: 'Caméra IP nef', kind: 'ip', settings: { url: 'rtsp://10.0.0.5/stream', username: 'cam', password: 'motdepasse-cam' } });
    const src = await r.json() as CameraSource & { settings: Record<string, unknown> }; expect(src.kind).toBe('ip'); expect(src.settings.hasPassword).toBe(true); expect(JSON.stringify(src)).not.toContain('motdepasse-cam');
    expect(s.ctx.vault.get(`cameras.${src.id}.password`)).toBe('motdepasse-cam');
    const ice = await fetch(`${s.httpUrl}/api/v1/cameras/ice`, { method: 'PUT', headers: H(), body: JSON.stringify({ servers: [{ urls: 'stun:stun.example.org:3478' }, { urls: ['turn:turn.example.org:3478?transport=udp'], username: 'eglise', credential: 'secret-turn' }] }) });
    const body = await ice.json() as { servers: { urls: string[]; username?: string; hasCredential: boolean; credential?: string }[] };
    expect(body.servers[1].hasCredential).toBe(true); expect(body.servers[1].credential).toBeUndefined(); expect(JSON.stringify(body)).not.toContain('secret-turn');
    expect(JSON.stringify(s.ctx.settings.all())).not.toContain('secret-turn');
    // le téléphone reçoit la configuration complète à l'enregistrement
    const { sessionId, deviceToken, op } = await pairPhone('ICE');
    const phone = await connect(undefined, 'phone'); phone.send({ type: 'rtc.register', sessionId, token: deviceToken });
    const reg = await phone.next('rtc.registered'); const servers = reg.iceServers as { urls: string[]; credential?: string }[];
    expect(servers[1].credential).toBe('secret-turn'); phone.close(); op.close();
    const del = await fetch(`${s.httpUrl}/api/v1/cameras/${src.id}`, { method: 'DELETE', headers: A() }); expect(del.status).toBe(200);
    expect(s.ctx.vault.has(`cameras.${src.id}.password`)).toBe(false);
  });
  it('GET /network/ca.crt répond 404 sans HTTPS local', async () => {
    const r = await fetch(`${s.httpUrl}/api/v1/network/ca.crt`); expect(r.status).toBe(404);
  });
});

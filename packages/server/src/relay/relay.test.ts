import { describe, it, expect } from 'vitest';
import { backoffDelay, buildFfmpegArgs, chooseEncoder, detectFfmpeg, portraitFilter, ProgressParser, type RelaySpec } from './ffmpeg.js';
import { SimulatedRelay } from './relay.js';
import { maskSecrets } from '../log.js';

const spec = (over: Partial<RelaySpec> = {}): RelaySpec => ({
  id: 'd1', label: 'Test', inputUrl: 'rtmp://127.0.0.1:19350/live/program', outputUrl: 'rtmps://a.rtmps.youtube.com:443/live2/abcd-efgh-ijkl-mnop',
  orientation: 'landscape', profile: { width: 1920, height: 1080, fps: 30, videoKbps: 4500, audioKbps: 128, codec: 'h264', audioCodec: 'aac' },
  portraitOffsetX: 0, encoder: 'libx264', preset: 'veryfast', maxAttempts: 3, baseBackoffMs: 1000, maxBackoffMs: 30000, ...over,
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => boolean, ms = 3000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('délai dépassé'); await wait(10); } };

describe('ffmpeg : lignes de commande', () => {
  it('paysage : copie des flux vers la destination, sans ré-encodage', () => {
    const a = buildFfmpegArgs(spec());
    expect(a).toContain('-c'); expect(a[a.indexOf('-c') + 1]).toBe('copy');
    expect(a).toContain('-progress'); expect(a.at(-2)).toBe('flv'); expect(a.at(-1)).toContain('rtmps://a.rtmps.youtube.com');
    expect(a).not.toContain('-vf');
  });
  it('portrait : recadrage centré + mise à l\'échelle 1080x1920, encodeur du profil, audio AAC', () => {
    const a = buildFfmpegArgs(spec({ orientation: 'portrait', profile: { width: 1080, height: 1920, fps: 30, videoKbps: 4000, audioKbps: 128, codec: 'h264', audioCodec: 'aac' }, portraitOffsetX: 120 }));
    const vf = a[a.indexOf('-vf') + 1];
    expect(vf).toContain('crop='); expect(vf).toContain('scale=1080:1920'); expect(vf).toContain('+(120)'); expect(vf).toContain('clip(');
    expect(a[a.indexOf('-c:v') + 1]).toBe('libx264'); expect(a[a.indexOf('-b:v') + 1]).toBe('4000k'); expect(a[a.indexOf('-g') + 1]).toBe('60');
    expect(a[a.indexOf('-c:a') + 1]).toBe('aac'); expect(a[a.indexOf('-b:a') + 1]).toBe('128k');
    const vt = buildFfmpegArgs(spec({ orientation: 'portrait', encoder: 'h264_videotoolbox' }));
    expect(vt[vt.indexOf('-c:v') + 1]).toBe('h264_videotoolbox'); expect(vt).toContain('-realtime');
  });
  it('répétition : puits nul, aucune URL de plateforme', () => {
    const a = buildFfmpegArgs(spec({ outputUrl: null }));
    expect(a.slice(-3)).toEqual(['-f', 'null', '-']); expect(a.join(' ')).not.toContain('youtube');
  });
  it('la clé de flux est masquée dans la ligne journalisée', () => {
    const line = maskSecrets(buildFfmpegArgs(spec()).join(' '));
    expect(line).not.toContain('abcd-efgh-ijkl-mnop'); expect(line).toContain('rtmps://a.rtmps.youtube.com:443/live2/***');
  });
  it('filtre portrait : expressions sans étirement', () => {
    const f = portraitFilter({ width: 1080, height: 1920, fps: 30, videoKbps: 1, audioKbps: 1, codec: 'h264', audioCodec: 'aac' }, -40);
    expect(f).toMatch(/^crop=trunc\(min\(iw,ih\*1080\/1920\)\/2\)\*2:/); expect(f).toContain('+(-40)'); expect(f).toContain('format=yuv420p');
  });
  it('backoff borné 1 s, 2 s, 4 s … 30 s', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => backoffDelay(n))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(backoffDelay(0, 20, 100)).toBe(20);
  });
  it('choix d\'encodeur : préférence explicite, sinon matériel/libx264', () => {
    expect(chooseEncoder({ encoders: ['libx264'] }, 'h264_nvenc')).toBe('h264_nvenc');
    expect(chooseEncoder({ encoders: ['libx264', 'h264_nvenc'] }, 'auto')).toBe('libx264');
    expect(chooseEncoder({ encoders: [] }, 'auto')).toBe('libx264');
  });
  it('détection : chemin inexistant → indisponible avec message clair, sans exception', async () => {
    const info = await detectFfmpeg('/chemin/inexistant/ffmpeg');
    expect(info.available).toBe(false); expect(info.path).toBeNull(); expect(info.error).toMatch(/introuvable/i);
  });
});

describe('ffmpeg : analyse de la progression', () => {
  it('lit débit, images perdues et durée bloc par bloc', () => {
    const p = new ProgressParser();
    expect(p.push('frame=10\nfps=30.0\nbitrate=4502.3kbits/s\ndrop_frames=2\nout_time_us=2500000\nout_time=00:00:02.500000\nspeed=1.0x\nprog')).toEqual([]);
    const blocks = p.push('ress=continue\nframe=20\nbitrate=N/A\ndrop_frames=3\nout_time=00:01:02.000000\nprogress=end\n');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ bitrateKbps: 4502, droppedFrames: 2, outTimeSec: 2.5, fps: 30, speed: 1, progress: 'continue' });
    expect(blocks[1]).toMatchObject({ bitrateKbps: null, droppedFrames: 3, outTimeSec: 62, progress: 'end' });
  });
});

describe('relais simulé', () => {
  it('connecting → sending, statistiques, panne isolée → reconnecting → sending, arrêt → stopped', async () => {
    const r = new SimulatedRelay(spec({ baseBackoffMs: 20, maxBackoffMs: 50, maxAttempts: 5 }), { connectMs: 20, tickMs: 20 });
    const states: string[] = []; r.on('state', (s) => states.push(s));
    r.start(); expect(r.state).toBe('connecting'); expect(r.simulated).toBe(true);
    await until(() => r.state === 'sending'); await until(() => r.stats.bitrateKbps > 0);
    expect(r.stats.bitrateKbps).toBeGreaterThan(4000);
    r.simulateFailure('SIMULÉ : panne de test');
    expect(states).toContain('error'); expect(r.state).toBe('reconnecting'); expect(r.lastError).toContain('panne de test'); expect(r.stats.reconnects).toBe(1);
    await until(() => r.state === 'sending');
    expect(r.attempts).toBe(0);
    await r.stop(); expect(r.state).toBe('stopped'); expect(r.errors).toEqual(['SIMULÉ : panne de test']);
  });
  it('panne persistante : abandonne après maxAttempts et reste en error ; le compteur repart après une reprise', async () => {
    const r = new SimulatedRelay(spec({ baseBackoffMs: 5, maxBackoffMs: 5, maxAttempts: 2 }), { connectMs: 5, tickMs: 5 });
    r.start(); await until(() => r.state === 'sending');
    r.simulateFailure('p1'); await until(() => r.state === 'sending'); // panne brève : reprise, compteur remis à zéro
    expect(r.attempts).toBe(0); expect(r.stats.reconnects).toBe(1);
    r.simulateFailure('coupure', 10_000); await wait(120);
    expect(r.state).toBe('error'); expect(r.stats.reconnects).toBe(3); expect(r.attempts).toBe(3); expect(r.lastError).toBe('coupure');
    await r.stop(); expect(r.state).toBe('stopped');
  });
});

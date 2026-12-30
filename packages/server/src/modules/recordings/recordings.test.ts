import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, createContext, buildApp, WsHub } from '../../index.js';
import type { AppContext } from '../../context.js';
import type { FastifyInstance } from 'fastify';
import { engineModule } from '../engine/index.js';
import { recordingsModule, recordingBaseName, sceneLogCsv, type RecordingState, type DiskState, type RecordingView } from './index.js';
import { permissionsForRoles, type UserPublic } from '@eyamba/shared';

/** Tests sans port : modules enregistrés en mémoire, routes via app.inject, commandes via le registre. */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-rec-'));
const dbFile = path.join(dir, 'test.db');
const user: UserPublic = { id: 'u-test', username: 'video', displayName: 'Vidéo', roles: ['video'], createdAt: '', disabled: false };
const actor = { user, permissions: permissionsForRoles(['admin']) };
let ctx: AppContext; let app: FastifyInstance; let hub: WsHub;
const cmd = (name: string, payload: unknown = {}) => ctx.commands.get(name)!.handler(payload, actor);
const auth = { authorization: 'Bearer test-host-token' };
const waitFor = async (fn: () => boolean, ms = 3000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('délai dépassé'); await new Promise((r) => setTimeout(r, 25)); } };

async function boot(): Promise<void> {
  const cfg = loadConfig({ mode: 'dev', dataDir: dir, httpPort: 18830, httpsPort: 18831 });
  ctx = createContext(cfg, { dbFile }); ctx.users.hostToken = 'test-host-token';
  app = buildApp(ctx); hub = new WsHub(ctx);
  await engineModule.register(ctx, app, hub); await recordingsModule.register(ctx, app, hub); await app.ready();
  await waitFor(() => !!ctx.state.get<{ connected: boolean }>('engine')?.connected);
}
async function halt(): Promise<void> { await recordingsModule.shutdown?.(); await engineModule.shutdown?.(); hub.close(); await app.close(); ctx.db.close(); }

beforeAll(boot);
afterAll(async () => { await halt(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('recordings (moteur simulé)', () => {
  it('nom horodaté et CSV', () => {
    expect(recordingBaseName(new Date(2026, 11, 4, 9, 5))).toBe('Culte_2026-12-04_0905');
    const csv = sceneLogCsv([{ at: '2026-12-04T09:05:00Z', kind: 'scene', label: 'Plan "large"', userId: 'u' }]);
    expect(csv).toContain('horodatage;type;libelle;utilisateur'); expect(csv).toContain('"Plan ""large"""');
  });
  it('espace disque publié, FFmpeg détecté ou signalé absent', async () => {
    const d = ctx.state.get<DiskState>('disk')!; expect(d.totalBytes).toBeGreaterThan(0); expect(d.path).toBe(path.join(dir, 'recordings'));
    await waitFor(() => ctx.state.get<RecordingState>('recording')?.ffmpeg.checkedAt !== undefined);
    const rs = ctx.state.get<RecordingState>('recording')!; expect(rs.active).toBe(false); expect(typeof rs.ffmpeg.available).toBe('boolean');
  });
  it('start → fichier créé → chapitre → journal des scènes lié → stop → statut final', async () => {
    const rec = await cmd('recording.start', { serviceId: null }) as RecordingView;
    expect(rec.status).toBe('recording'); expect(rec.container).toBe('mkv'); expect(path.basename(rec.path)).toMatch(/^Culte_\d{4}-\d{2}-\d{2}_\d{4}\.mkv$/);
    expect(fs.existsSync(rec.path)).toBe(true);
    expect(ctx.state.get<RecordingState>('recording')?.active).toBe(true);
    await expect(cmd('recording.start')).rejects.toThrow(/already_recording|déjà/);
    await cmd('engine.setProgramScene', { name: 'Prédicateur' });
    const ch = await cmd('recording.chapter', { label: 'Prédication' }) as RecordingView; expect(ch.chapters[0].label).toBe('Prédication');
    await new Promise((r) => setTimeout(r, 2300));
    expect(ctx.state.get<RecordingState>('recording')?.current?.sizeBytes ?? 0).toBeGreaterThan(1000);
    const stopped = await cmd('recording.stop') as RecordingView;
    expect(['done', 'error']).toContain(stopped.status); expect(stopped.endedAt).toBeTruthy(); expect(stopped.sizeBytes).toBeGreaterThan(1000);
    const ff = ctx.state.get<RecordingState>('recording')!.ffmpeg;
    if (!ff.available) { expect(stopped.container).toBe('mkv'); expect(stopped.note).toMatch(/remux non disponible : FFmpeg absent/); }
    expect(ctx.state.get<RecordingState>('recording')?.active).toBe(false);
    const list = await app.inject({ method: 'GET', url: '/api/v1/recordings', headers: auth });
    const items = list.json() as (RecordingView & { sceneLog: { scene: string }[] })[];
    expect(items[0].id).toBe(rec.id); expect(items[0].sceneLog.map((s) => s.scene)).toContain('Prédicateur'); expect(items[0].chapters.length).toBe(1);
    const csv = await app.inject({ method: 'GET', url: `/api/v1/recordings/${rec.id}/log.csv`, headers: auth });
    expect(csv.statusCode).toBe(200); expect(csv.headers['content-type']).toContain('text/csv'); expect(csv.body).toContain('Prédicateur'); expect(csv.body).toContain('chapitre');
    await expect(cmd('recording.stop')).rejects.toThrow(/not_recording|Aucun/);
  });
  it('arrêt déclenché depuis le moteur (OBS) → clôture automatique', async () => {
    const rec = await cmd('recording.start') as RecordingView;
    await (await import('../engine/index.js')).requireEngine().stopRecord();
    await waitFor(() => ctx.state.get<RecordingState>('recording')?.active === false);
    const row = ctx.db.get<{ status: string; error: string | null }>('SELECT status, error FROM recordings WHERE id = ?', rec.id)!;
    expect(['done', 'error']).toContain(row.status);
    // Sans FFmpeg, la note explique l'absence de remux ; avec FFmpeg installé sur le poste, le remux du fichier factice peut aboutir ou échouer : seul le statut final compte.
    if (!ctx.state.get<RecordingState>('recording')!.ffmpeg.available) expect((await app.inject({ method: 'GET', url: `/api/v1/recordings/${rec.id}`, headers: auth })).json().note ?? '').toMatch(/moteur|FFmpeg/);
  });
  it('suppression : confirmation obligatoire, puis fichiers et ligne retirés', async () => {
    const items = (await app.inject({ method: 'GET', url: '/api/v1/recordings', headers: auth })).json() as RecordingView[];
    const target = items[0];
    const r1 = await app.inject({ method: 'DELETE', url: `/api/v1/recordings/${target.id}`, headers: auth }); expect(r1.statusCode).toBe(400); expect(r1.json().error.code).toBe('confirm_required');
    const r2 = await app.inject({ method: 'DELETE', url: `/api/v1/recordings/${target.id}?confirm=1`, headers: auth }); expect(r2.statusCode).toBe(200);
    expect(fs.existsSync(target.path)).toBe(false); expect(ctx.db.get('SELECT 1 AS x FROM recordings WHERE id = ?', target.id)).toBeUndefined();
    const r3 = await app.inject({ method: 'DELETE', url: `/api/v1/recordings/${target.id}?confirm=1` }); expect(r3.statusCode).toBe(401);
  });
  it('remux manuel refusé proprement sans FFmpeg, réglages persistés', async () => {
    const items = (await app.inject({ method: 'GET', url: '/api/v1/recordings', headers: auth })).json() as RecordingView[];
    const r = await app.inject({ method: 'POST', url: `/api/v1/recordings/${items[0].id}/remux`, headers: auth });
    if (!ctx.state.get<RecordingState>('recording')!.ffmpeg.available) { expect(r.statusCode).toBe(409); expect(r.json().error.code).toBe('ffmpeg_missing'); } else expect(r.statusCode).toBe(200);
    const put = await app.inject({ method: 'PUT', url: '/api/v1/recordings/settings', headers: auth, payload: { quality: 'medium', remuxToMp4: false, ffmpegPath: '/chemin/inexistant/ffmpeg' } });
    expect(put.statusCode).toBe(200); expect(put.json().quality).toBe('medium'); expect(put.json().ffmpegPath).toBe('/chemin/inexistant/ffmpeg');
    // Le chemin configuré est invalide : soit FFmpeg est absent du poste (indisponible), soit la détection retombe sur le PATH (jamais sur le chemin invalide).
    expect(put.json().ffmpeg.available ? put.json().ffmpeg.path : '/chemin/inexistant/ffmpeg').not.toBe(put.json().ffmpeg.available ? '/chemin/inexistant/ffmpeg' : '');
    // Dossier impossible sur tous les systèmes : un chemin sous un fichier existant (« /dev/null » est un simple nom de dossier sous Windows).
    const blocker = path.join(dir, 'fichier-bloquant'); fs.writeFileSync(blocker, '');
    const bad = await app.inject({ method: 'PUT', url: '/api/v1/recordings/settings', headers: auth, payload: { directory: path.join(blocker, 'impossible') } }); expect(bad.statusCode).toBe(400);
  });
  it('récupération après incident : un enregistrement laissé « recording » passe en « stopped » avec la taille réelle', async () => {
    const orphan = path.join(dir, 'recordings', 'Culte_2026-01-01_0900.mkv'); fs.writeFileSync(orphan, Buffer.alloc(12345));
    ctx.db.run("INSERT INTO recordings (id, service_id, path, started_at, status, container, chapters) VALUES ('orphan', NULL, ?, ?, 'recording', 'mkv', '[]')", orphan, new Date(Date.now() - 60000).toISOString());
    await halt(); await boot(); // simule un redémarrage du service sur la même base
    const row = ctx.db.get<{ status: string; size_bytes: number; ended_at: string | null; error: string }>('SELECT * FROM recordings WHERE id = ?', 'orphan')!;
    expect(row.status).toBe('stopped'); expect(row.size_bytes).toBe(12345); expect(row.ended_at).toBeTruthy(); expect(row.error).toMatch(/interrompu/);
    expect(ctx.state.get<RecordingState>('recording')?.active).toBe(false);
  });
});

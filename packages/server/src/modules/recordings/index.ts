import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import type { Recording } from '@eyamba/shared';
import { getEngine, requireEngine, onEngineEvent } from '../engine/index.js';

/**
 * Module recordings : enregistrement local (§9, première partie).
 * Cycle : recording → stopped → remuxing → done | error. Jamais de suppression automatique ; le MKV original est
 * toujours conservé, même après remux en MP4. Tranches publiées : `recording` { active, current, ffmpeg }, `disk`.
 */
export interface RecordingSettings { directory: string; format: 'mkv'; quality: 'high' | 'medium' | 'low'; remuxToMp4: boolean }
export interface FfmpegInfo { available: boolean; path?: string; version?: string; checkedAt: string }
export interface RecordingState { active: boolean; current: RecordingView | null; ffmpeg: FfmpegInfo }
export interface DiskState { freeBytes: number; totalBytes: number; path: string; warning: boolean; blocked: boolean; checkedAt: string }
/** Enregistrement tel que renvoyé par l'API : domaine + note lisible (ex. remux indisponible) + durée. */
export interface RecordingView extends Recording { note?: string | null; durationSec?: number | null; mp4Path?: string | null }

export const DISK_WARN_BYTES = 20 * 1024 ** 3;
export const DISK_MIN_BYTES = 2 * 1024 ** 3;
const DISK_INTERVAL_MS = 30_000;
const SIZE_INTERVAL_MS = 2000;
const REMUX_UNAVAILABLE = 'remux non disponible : FFmpeg absent';

const SettingsBody = z.object({ directory: z.string().min(1).max(500).optional(), quality: z.enum(['high', 'medium', 'low']).optional(), remuxToMp4: z.boolean().optional(), ffmpegPath: z.string().max(500).nullable().optional() });

/** Nom horodaté local : Culte_AAAA-MM-JJ_HHMM. */
export function recordingBaseName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Culte_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
/** Détection de FFmpeg : chemin réglé, puis PATH, puis emplacements usuels. Jamais bloquant. */
export async function detectFfmpeg(configured?: string | null): Promise<FfmpegInfo> {
  const candidates = [configured, 'ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg', 'C:\\ffmpeg\\bin\\ffmpeg.exe'].filter((c): c is string => !!c);
  for (const c of candidates) {
    const out = await new Promise<string | null>((res) => { try { execFile(c, ['-version'], { timeout: 5000, windowsHide: true }, (err, stdout) => res(err ? null : String(stdout))); } catch { res(null); } });
    if (out) { const m = out.match(/ffmpeg version (\S+)/); return { available: true, path: c, version: m?.[1] ?? 'inconnue', checkedAt: nowIso() }; }
  }
  return { available: false, checkedAt: nowIso() };
}
export function sceneLogCsv(rows: { at: string; kind: string; label: string; userId?: string | null }[]): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  return '\uFEFFhorodatage;type;libelle;utilisateur\r\n' + rows.map((r) => [r.at, r.kind, r.label, r.userId ?? ''].map(esc).join(';')).join('\r\n') + (rows.length ? '\r\n' : '');
}

type Row = { id: string; service_id: string | null; path: string; started_at: string; ended_at: string | null; size_bytes: number | null; status: Recording['status']; container: 'mkv' | 'mp4'; chapters: string; error: string | null };

export const recordingsModule: ModuleRegistrar = {
  name: 'recordings',
  async register(ctx, app) {
    const v1 = '/api/v1';
    const log = ctx.log.child('recordings');
    const defaults = (): RecordingSettings => ({ directory: path.join(ctx.cfg.dataDir, 'recordings'), format: 'mkv', quality: 'high', remuxToMp4: true });
    const settings = (): RecordingSettings => ({ ...defaults(), ...ctx.settings.get<Partial<RecordingSettings>>('recordings', {}) });
    let ffmpeg: FfmpegInfo = { available: false, checkedAt: nowIso() };
    let disk: DiskState = { freeBytes: 0, totalBytes: 0, path: settings().directory, warning: false, blocked: false, checkedAt: nowIso() };
    let current: Row | null = null;
    let stopping = false;
    let sizeTimer: NodeJS.Timeout | undefined;
    let diskTimer: NodeJS.Timeout | undefined;

    const toView = (r: Row): RecordingView => {
      const mp4 = r.container === 'mp4' ? r.path : null;
      const dur = r.ended_at ? Math.max(0, Math.round((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 1000)) : null;
      return { id: r.id, serviceId: r.service_id, path: r.path, startedAt: r.started_at, endedAt: r.ended_at, sizeBytes: r.size_bytes, status: r.status, container: r.container, chapters: pj(r.chapters, []), note: r.status === 'error' ? null : r.error, durationSec: dur, mp4Path: mp4 };
    };
    const getRow = (id: string): Row => { const r = ctx.db.get<Row>('SELECT * FROM recordings WHERE id = ?', id); if (!r) throw new HttpError(404, 'not_found', 'Enregistrement introuvable.'); return r; };
    const fileSize = (p: string): number | null => { try { return fs.statSync(p).size; } catch { return null; } };
    const publish = () => ctx.state.set('recording', { active: !!current, current: current ? toView(current) : null, ffmpeg } satisfies RecordingState);
    const sceneLog = (id: string) => ctx.db.all<{ at: string; scene: string; user_id: string | null }>('SELECT at, scene, user_id FROM scene_log WHERE recording_id = ? ORDER BY at', id).map((r) => ({ at: r.at, scene: r.scene, userId: r.user_id }));

    // ---- Espace disque ----
    const refreshDisk = async () => {
      const dir = settings().directory;
      try {
        fs.mkdirSync(dir, { recursive: true });
        const st = await fs.promises.statfs(dir);
        const free = Number(st.bavail) * Number(st.bsize); const total = Number(st.blocks) * Number(st.bsize);
        const next: DiskState = { freeBytes: free, totalBytes: total, path: dir, warning: free < DISK_WARN_BYTES, blocked: free < DISK_MIN_BYTES, checkedAt: nowIso() };
        if (next.warning && !disk.warning) log.warn(`espace disque faible pour les enregistrements : ${(free / 1024 ** 3).toFixed(1)} Go libres sur ${dir}`);
        disk = next;
      } catch (e) { log.warn('espace disque illisible', (e as Error).message); disk = { ...disk, path: dir, checkedAt: nowIso() }; }
      ctx.state.set('disk', disk);
    };

    // ---- Récupération après incident : tout enregistrement laissé ouvert passe en « stopped » avec la taille réelle ----
    for (const r of ctx.db.all<Row>("SELECT * FROM recordings WHERE status IN ('recording','remuxing')")) {
      const size = fileSize(r.path) ?? r.size_bytes;
      ctx.db.run("UPDATE recordings SET status = 'stopped', ended_at = COALESCE(ended_at, ?), size_bytes = ?, error = ? WHERE id = ?", nowIso(), size, r.status === 'recording' ? 'interrompu : le service a redémarré pendant l\'enregistrement' : 'remux interrompu par un redémarrage ; relancez-le manuellement', r.id);
      log.warn(`enregistrement ${r.id} récupéré après incident (${r.status} → stopped, ${size ?? '?'} octets)`);
    }

    // ---- Remux MKV → MP4 (copie des flux, sans ré-encodage) ----
    const remux = (id: string): Promise<RecordingView> => new Promise((resolve) => {
      const r = getRow(id);
      if (!ffmpeg.available || !ffmpeg.path) { ctx.db.run("UPDATE recordings SET status = 'done', error = ? WHERE id = ?", REMUX_UNAVAILABLE, id); if (current?.id === id) current = null; publish(); return resolve(toView(getRow(id))); }
      const src = r.container === 'mp4' ? r.path.replace(/\.mp4$/i, '.mkv') : r.path;
      if (!fs.existsSync(src)) { ctx.db.run("UPDATE recordings SET status = 'error', error = ? WHERE id = ?", `fichier source introuvable : ${src}`, id); publish(); return resolve(toView(getRow(id))); }
      const dest = src.replace(/\.mkv$/i, '') + '.mp4';
      ctx.db.run("UPDATE recordings SET status = 'remuxing', error = NULL WHERE id = ?", id); publish();
      log.info(`remux ${src} → ${dest}`);
      const child = spawn(ffmpeg.path, ['-y', '-hide_banner', '-loglevel', 'error', '-i', src, '-c', 'copy', '-movflags', '+faststart', dest], { windowsHide: true });
      let stderr = ''; child.stderr?.on('data', (d) => { stderr += String(d); if (stderr.length > 4000) stderr = stderr.slice(-4000); });
      const finish = (ok: boolean, why?: string) => {
        if (ok) ctx.db.run("UPDATE recordings SET status = 'done', container = 'mp4', path = ?, size_bytes = ?, error = NULL WHERE id = ?", dest, fileSize(dest) ?? fileSize(src), id);
        else ctx.db.run("UPDATE recordings SET status = 'error', error = ? WHERE id = ?", `remux échoué : ${why ?? (stderr.trim() || 'erreur FFmpeg')} (le MKV est conservé)`, id);
        publish(); resolve(toView(getRow(id)));
      };
      child.on('error', (e) => finish(false, e.message));
      child.on('close', (code) => finish(code === 0));
    });

    // ---- Démarrage / arrêt ----
    const start = async (serviceId: string | null, userId: string): Promise<RecordingView> => {
      if (current) throw new HttpError(409, 'already_recording', 'Un enregistrement est déjà en cours.');
      const engine = requireEngine();
      await refreshDisk();
      if (disk.blocked) throw new HttpError(409, 'disk_full', `Espace disque insuffisant (${(disk.freeBytes / 1024 ** 3).toFixed(1)} Go libres, 2 Go minimum) : libérez de la place avant d'enregistrer.`);
      const s = settings(); fs.mkdirSync(s.directory, { recursive: true });
      const base = recordingBaseName();
      const dirApplied = await engine.setRecordDirectory(s.directory); if (!dirApplied.applied) log.warn(`dossier d'enregistrement non appliqué dans le moteur : ${dirApplied.note ?? ''}`);
      const fmtApplied = await engine.setRecordFormat('mkv'); if (!fmtApplied.applied) log.warn(`format MKV non appliqué dans le moteur : ${fmtApplied.note ?? ''}`);
      await engine.startRecord({ filenameBase: base });
      const id = newId(); const now = nowIso();
      ctx.db.run("INSERT INTO recordings (id, service_id, path, started_at, ended_at, size_bytes, status, container, chapters, error) VALUES (?,?,?,?,NULL,NULL,'recording','mkv','[]',NULL)", id, serviceId, path.join(s.directory, `${base}.mkv`), now);
      current = getRow(id); stopping = false;
      sizeTimer = setInterval(() => { if (!current) return; const size = fileSize(current.path); if (size !== null && size !== current.size_bytes) { ctx.db.run('UPDATE recordings SET size_bytes = ? WHERE id = ?', size, current.id); current = { ...current, size_bytes: size }; publish(); } }, SIZE_INTERVAL_MS); sizeTimer.unref();
      ctx.audit.record('recording.start', { userId, target: id, details: { path: current.path, serviceId } });
      if (disk.warning) log.warn('enregistrement démarré avec moins de 20 Go libres');
      publish(); return toView(current);
    };
    /** Clôture l'enregistrement courant (arrêt demandé, arrêt depuis OBS, ou perte du moteur) puis lance le remux si possible. */
    const finalize = async (outputPath: string | null, userId: string | null, note?: string): Promise<RecordingView> => {
      const r = current; if (!r) throw new HttpError(409, 'not_recording', 'Aucun enregistrement en cours.');
      if (sizeTimer) clearInterval(sizeTimer); sizeTimer = undefined;
      const finalPath = outputPath && /\.(mkv|mp4|mov|flv|ts)$/i.test(outputPath) ? outputPath : r.path;
      const container = finalPath.toLowerCase().endsWith('.mp4') ? 'mp4' : 'mkv';
      ctx.db.run("UPDATE recordings SET status = 'stopped', ended_at = ?, path = ?, container = ?, size_bytes = ?, error = ? WHERE id = ?", nowIso(), finalPath, container, fileSize(finalPath), note ?? null, r.id);
      ctx.audit.record('recording.stop', { userId, target: r.id, details: { path: finalPath, note } });
      current = getRow(r.id); publish();
      const s = settings();
      if (container === 'mkv' && s.remuxToMp4) { const view = await remux(r.id); current = null; publish(); return view; }
      ctx.db.run("UPDATE recordings SET status = 'done' WHERE id = ?", r.id); current = null; publish();
      return toView(getRow(r.id));
    };
    const stop = async (userId: string): Promise<RecordingView> => {
      if (!current) throw new HttpError(409, 'not_recording', 'Aucun enregistrement en cours.');
      stopping = true;
      let outputPath: string | null = null;
      try { const engine = getEngine(); if (engine && engine.status().connected) outputPath = (await engine.stopRecord()).outputPath; }
      catch (e) { log.warn('arrêt côté moteur en erreur ; clôture locale', (e as Error).message); }
      finally { stopping = false; }
      return finalize(outputPath, userId);
    };
    const chapter = (label: string, userId: string): RecordingView => {
      if (!current) throw new HttpError(409, 'not_recording', 'Aucun enregistrement en cours.');
      const chapters = [...pj<{ at: string; label: string }[]>(current.chapters, []), { at: nowIso(), label }];
      ctx.db.run('UPDATE recordings SET chapters = ? WHERE id = ?', j(chapters), current.id);
      current = getRow(current.id); ctx.audit.record('recording.chapter', { userId, target: current.id, details: { label } }); publish();
      return toView(current);
    };
    // Arrêt déclenché depuis OBS (bouton OBS, fermeture) ou perte de connexion : on clôture sans rien perdre.
    const unsub = onEngineEvent((ev) => {
      if (!current || stopping) return;
      if (ev.type === 'recordState' && !ev.active) void finalize(ev.path ?? null, null, 'arrêté depuis le moteur vidéo').catch((e) => log.error('clôture après arrêt moteur', e));
      if (ev.type === 'connection' && !ev.connected) void finalize(null, null, 'connexion au moteur perdue pendant l\'enregistrement').catch((e) => log.error('clôture après perte du moteur', e));
      if (ev.type === 'exit') void finalize(null, null, 'OBS fermé pendant l\'enregistrement').catch((e) => log.error('clôture après fermeture OBS', e));
    });

    // ---- Commandes ----
    ctx.commands.register('recording.start', { permission: 'recordings.control', handler: (p, a) => { const b = z.object({ serviceId: z.string().nullable().optional() }).parse(p ?? {}); return start(b.serviceId ?? null, a.user.id); } });
    ctx.commands.register('recording.stop', { permission: 'recordings.control', handler: (_p, a) => stop(a.user.id) });
    ctx.commands.register('recording.chapter', { permission: 'recordings.control', handler: (p, a) => { const b = z.object({ label: z.string().min(1).max(200) }).parse(p); return chapter(b.label.trim(), a.user.id); } });

    // ---- Routes ----
    app.get(`${v1}/recordings`, { preHandler: app.requirePerm('recordings.read') }, async () => ctx.db.all<Row>('SELECT * FROM recordings ORDER BY started_at DESC').map((r) => ({ ...toView(r), sceneLog: sceneLog(r.id) })));
    app.get(`${v1}/recordings/settings`, { preHandler: app.requirePerm('recordings.read') }, async () => ({ ...settings(), ffmpegPath: ctx.settings.get<string | null>('tools.ffmpegPath', null), ffmpeg, disk }));
    app.put(`${v1}/recordings/settings`, { preHandler: app.requirePerm('settings.manage') }, async (req) => {
      const b = SettingsBody.parse(req.body); const s = settings();
      if (b.directory !== undefined) { const dir = path.resolve(b.directory); try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); } catch { throw new HttpError(400, 'bad_directory', 'Dossier d\'enregistrement inaccessible en écriture.'); } s.directory = dir; }
      if (b.quality) s.quality = b.quality; if (b.remuxToMp4 !== undefined) s.remuxToMp4 = b.remuxToMp4;
      ctx.settings.set('recordings', s);
      if (b.ffmpegPath !== undefined) { ctx.settings.set('tools.ffmpegPath', b.ffmpegPath); ffmpeg = await detectFfmpeg(b.ffmpegPath); }
      ctx.audit.record('recordings.settings', { userId: req.auth!.user.id, details: { ...s, ffmpegPath: b.ffmpegPath } });
      await refreshDisk(); publish();
      return { ...s, ffmpegPath: ctx.settings.get<string | null>('tools.ffmpegPath', null), ffmpeg, disk };
    });
    app.post(`${v1}/recordings/tools/detect`, { preHandler: app.requirePerm('recordings.read') }, async () => { ffmpeg = await detectFfmpeg(ctx.settings.get<string | null>('tools.ffmpegPath', null)); publish(); return ffmpeg; });
    app.get(`${v1}/recordings/:id`, { preHandler: app.requirePerm('recordings.read') }, async (req) => { const { id } = req.params as { id: string }; return { ...toView(getRow(id)), sceneLog: sceneLog(id) }; });
    app.get(`${v1}/recordings/:id/log.csv`, { preHandler: app.requirePerm('recordings.read') }, async (req, reply) => {
      const { id } = req.params as { id: string }; const r = getRow(id);
      const rows = [{ at: r.started_at, kind: 'debut', label: path.basename(r.path), userId: null as string | null }, ...sceneLog(id).map((s) => ({ at: s.at, kind: 'scene', label: s.scene, userId: s.userId })), ...pj<{ at: string; label: string }[]>(r.chapters, []).map((c) => ({ at: c.at, kind: 'chapitre', label: c.label, userId: null })), ...(r.ended_at ? [{ at: r.ended_at, kind: 'fin', label: '', userId: null }] : [])].sort((a, b) => a.at.localeCompare(b.at));
      return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${path.basename(r.path).replace(/\.[^.]+$/, '')}_journal.csv"`).send(sceneLogCsv(rows));
    });
    app.post(`${v1}/recordings/:id/remux`, { preHandler: app.requirePerm('recordings.control') }, async (req) => {
      const { id } = req.params as { id: string }; const r = getRow(id);
      if (r.status === 'recording' || r.status === 'remuxing') throw new HttpError(409, 'busy', 'Enregistrement en cours ou remux déjà lancé.');
      if (!ffmpeg.available) { ffmpeg = await detectFfmpeg(ctx.settings.get<string | null>('tools.ffmpegPath', null)); if (!ffmpeg.available) throw new HttpError(409, 'ffmpeg_missing', 'FFmpeg introuvable : installez-le ou renseignez son chemin dans les réglages.'); }
      ctx.audit.record('recording.remux', { userId: req.auth!.user.id, target: id });
      return remux(id);
    });
    app.delete(`${v1}/recordings/:id`, { preHandler: app.requirePerm('recordings.control') }, async (req) => {
      const { id } = req.params as { id: string }; const q = req.query as { confirm?: string }; const body = (req.body ?? {}) as { confirm?: boolean };
      if (q.confirm !== '1' && body.confirm !== true) throw new HttpError(400, 'confirm_required', 'Suppression irréversible : confirmez explicitement (confirm=1).');
      const r = getRow(id);
      if (r.status === 'recording' || r.status === 'remuxing' || current?.id === id) throw new HttpError(409, 'busy', 'Impossible de supprimer un enregistrement en cours.');
      const files = [r.path, r.path.replace(/\.(mp4|mkv)$/i, '.mkv'), r.path.replace(/\.(mp4|mkv)$/i, '.mp4')];
      const removed: string[] = [];
      for (const f of new Set(files)) { try { fs.unlinkSync(f); removed.push(f); } catch { /* déjà absent */ } }
      ctx.db.run('DELETE FROM scene_log WHERE recording_id = ?', id); ctx.db.run('DELETE FROM recordings WHERE id = ?', id);
      ctx.audit.record('recording.delete', { userId: req.auth!.user.id, target: id, details: { removed } });
      return { ok: true, removed };
    });

    // ---- Démarrage ----
    detectFfmpeg(ctx.settings.get<string | null>('tools.ffmpegPath', null)).then((f) => { ffmpeg = f; log.info(f.available ? `FFmpeg détecté : ${f.path} (${f.version})` : 'FFmpeg absent : les enregistrements resteront en MKV (remux manuel possible après installation)'); publish(); }).catch(() => { /* jamais bloquant */ });
    await refreshDisk(); publish();
    diskTimer = setInterval(() => { void refreshDisk(); }, DISK_INTERVAL_MS); diskTimer.unref();
    recordingsModule.shutdown = async () => { unsub(); if (diskTimer) clearInterval(diskTimer); if (sizeTimer) clearInterval(sizeTimer); };
  },
};

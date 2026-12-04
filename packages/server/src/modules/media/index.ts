import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import { HttpError } from '../../auth/users.js';
import { DEMO_SEEDERS } from '../../demo.js';
import { getChurch } from '../../http/app.js';
import type { MediaAsset } from '@eyamba/shared';
import { imageDimensions, classify } from './imageinfo.js';

/** Média avec ses étiquettes (le domaine partagé n'expose pas `tags`). */
export interface MediaAssetFull extends MediaAsset { tags: string[]; url: string }

const TagsIn = z.array(z.string().trim().min(1).max(40)).max(50);
const PatchIn = z.object({ tags: TagsIn.optional(), filename: z.string().trim().min(1).max(200).optional() });

function rowToAsset(r: Record<string, unknown>): MediaAssetFull {
  return { id: r.id as string, kind: r.kind as MediaAsset['kind'], filename: r.filename as string, path: r.path as string, mime: r.mime as string, sizeBytes: Number(r.size_bytes), width: r.width === null ? null : Number(r.width), height: r.height === null ? null : Number(r.height), durationSec: r.duration_sec === null ? null : Number(r.duration_sec), tags: pj<string[]>(r.tags, []), createdAt: r.created_at as string, url: `/api/v1/media/${r.id as string}/file` };
}
export function listMedia(ctx: AppContext, f: { kind?: string; tag?: string } = {}): MediaAssetFull[] {
  const where: string[] = []; const params: string[] = [];
  if (f.kind) { where.push('kind = ?'); params.push(f.kind); }
  if (f.tag) { where.push('EXISTS (SELECT 1 FROM json_each(media_assets.tags) WHERE value = ?)'); params.push(f.tag); }
  return ctx.db.all(`SELECT * FROM media_assets ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC`, ...params).map(rowToAsset);
}
export function getMedia(ctx: AppContext, id: string): MediaAssetFull | undefined { const r = ctx.db.get('SELECT * FROM media_assets WHERE id = ?', id); return r && rowToAsset(r); }

/** Chemin absolu sûr dans le dossier des médias (refuse toute sortie du dossier). */
function safePath(ctx: AppContext, rel: string): string {
  const root = path.resolve(ctx.cfg.dataDir, 'media'); const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) throw new HttpError(400, 'bad_path', 'Chemin de média invalide.');
  return full;
}

/** Enregistre un fichier déjà écrit dans le dossier des médias. */
export function registerMediaFile(ctx: AppContext, opts: { id: string; filename: string; ext: string; mime: string; kind: MediaAsset['kind']; tags: string[] }): MediaAssetFull {
  const rel = `${opts.id}.${opts.ext}`; const full = safePath(ctx, rel); const st = fs.statSync(full);
  let dims: { width: number; height: number } | undefined;
  if (opts.kind === 'image') { const fd = fs.openSync(full, 'r'); try { const head = Buffer.alloc(Math.min(st.size, 65_536)); fs.readSync(fd, head, 0, head.length, 0); dims = imageDimensions(head); } finally { fs.closeSync(fd); } }
  ctx.db.run('INSERT INTO media_assets (id, kind, filename, path, mime, size_bytes, width, height, duration_sec, tags, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', opts.id, opts.kind, opts.filename, rel, opts.mime, st.size, dims?.width ?? null, dims?.height ?? null, null, j(opts.tags), nowIso());
  return getMedia(ctx, opts.id)!;
}

/** Petite image PNG générée (dégradé) pour la démonstration : aucune ressource externe. */
export function demoPng(width = 320, height = 180): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; for (let x = 0; x < width; x++) { const o = y * (width * 3 + 1) + 1 + x * 3; raw[o] = Math.round(20 + 60 * (x / width)); raw[o + 1] = Math.round(30 + 40 * (y / height)); raw[o + 2] = Math.round(80 + 120 * (x / width)); } }
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export const mediaModule: ModuleRegistrar = {
  name: 'media',
  register(ctx, app) {
    const v1 = '/api/v1'; const mediaDir = path.resolve(ctx.cfg.dataDir, 'media'); fs.mkdirSync(mediaDir, { recursive: true });
    const publish = () => ctx.state.set('media', listMedia(ctx));

    app.get(`${v1}/media`, { preHandler: app.requirePerm('media.read') }, async (req) => { const q = z.object({ kind: z.enum(['image', 'video', 'audio', 'other']).optional(), tag: z.string().optional() }).parse(req.query); return listMedia(ctx, q); });
    app.get(`${v1}/media/tags`, { preHandler: app.requirePerm('media.read') }, async () => ctx.db.all<{ value: string }>('SELECT DISTINCT value FROM media_assets, json_each(media_assets.tags) ORDER BY value COLLATE NOCASE').map((r) => r.value));

    // Import multipart : chaque fichier est écrit en flux dans dataDir/media/<id>.<ext> ; le champ `tags` (JSON ou liste séparée par des virgules) s'applique à tous.
    app.post(`${v1}/media`, { preHandler: app.requirePerm('media.write') }, async (req) => {
      if (!req.isMultipart()) throw new HttpError(400, 'multipart_required', 'Envoi multipart attendu (champ « file »).');
      const written: { id: string; filename: string; ext: string; mime: string; kind: MediaAsset['kind'] }[] = []; let tags: string[] = [];
      try {
        for await (const part of req.parts()) {
          if (part.type === 'field') { if (part.fieldname === 'tags') { const v = String(part.value ?? ''); tags = TagsIn.parse(v.trim().startsWith('[') ? pj<string[]>(v, []) : v.split(',').map((t) => t.trim()).filter(Boolean)); } continue; }
          const c = classify(part.mimetype, part.filename); const id = newId(); const dest = safePath(ctx, `${id}.${c.ext}`);
          await pipeline(part.file, fs.createWriteStream(dest, { mode: 0o600 }));
          if ((part.file as { truncated?: boolean }).truncated) { fs.rmSync(dest, { force: true }); throw new HttpError(413, 'too_large', `Fichier trop volumineux : ${part.filename}`); }
          written.push({ id, filename: path.basename(part.filename).slice(0, 200) || `${id}.${c.ext}`, ext: c.ext, mime: c.mime, kind: c.kind });
        }
      } catch (e) { for (const w of written) fs.rmSync(path.join(mediaDir, `${w.id}.${w.ext}`), { force: true }); throw e; }
      if (!written.length) throw new HttpError(400, 'no_file', 'Aucun fichier reçu.');
      const assets = written.map((w) => registerMediaFile(ctx, { ...w, tags }));
      ctx.audit.record('media.import', { userId: req.auth!.user.id, details: { count: assets.length, files: assets.map((a) => a.filename) } });
      publish(); return assets;
    });

    app.get(`${v1}/media/:id`, { preHandler: app.requirePerm('media.read') }, async (req) => { const m = getMedia(ctx, (req.params as { id: string }).id); if (!m) throw new HttpError(404, 'not_found', 'Média introuvable.'); return m; });
    app.put(`${v1}/media/:id`, { preHandler: app.requirePerm('media.write') }, async (req) => {
      const { id } = req.params as { id: string }; const b = PatchIn.parse(req.body); const m = getMedia(ctx, id); if (!m) throw new HttpError(404, 'not_found', 'Média introuvable.');
      ctx.db.run('UPDATE media_assets SET tags = ?, filename = ? WHERE id = ?', j(b.tags ?? m.tags), b.filename ?? m.filename, id); publish(); return getMedia(ctx, id);
    });
    app.delete(`${v1}/media/:id`, { preHandler: app.requirePerm('media.write') }, async (req) => {
      const { id } = req.params as { id: string }; const m = getMedia(ctx, id); if (!m) throw new HttpError(404, 'not_found', 'Média introuvable.');
      ctx.db.run('DELETE FROM media_assets WHERE id = ?', id); fs.rmSync(safePath(ctx, m.path), { force: true });
      if (getChurch(ctx)?.logoAssetId === id) { ctx.db.run('UPDATE church SET logo_asset_id = NULL WHERE id = ?', 'church'); ctx.state.set('church', getChurch(ctx)); }
      ctx.audit.record('media.delete', { userId: req.auth!.user.id, target: id, details: { filename: m.filename } }); publish(); return { ok: true };
    });

    // Fichier : sans authentification (fenêtres de sortie et incrustations locales), avec prise en charge de Range pour la vidéo.
    app.get(`${v1}/media/:id/file`, async (req, reply) => {
      const m = getMedia(ctx, (req.params as { id: string }).id); if (!m) throw new HttpError(404, 'not_found', 'Média introuvable.');
      const full = safePath(ctx, m.path); if (!fs.existsSync(full)) throw new HttpError(404, 'file_missing', 'Fichier absent du disque.');
      const size = fs.statSync(full).size; const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
      reply.header('accept-ranges', 'bytes').header('cache-control', 'private, max-age=3600').type(m.mime).header('content-disposition', `inline; filename="${encodeURIComponent(m.filename)}"`);
      if (range && size > 0) {
        let start = range[1] ? Number(range[1]) : NaN; let end = range[2] ? Number(range[2]) : size - 1;
        if (Number.isNaN(start)) { start = Math.max(0, size - Number(range[2])); end = size - 1; } // suffixe : bytes=-N
        if (start >= size || end < start) { reply.status(416).header('content-range', `bytes */${size}`); return reply.send(); }
        end = Math.min(end, size - 1);
        reply.status(206).header('content-range', `bytes ${start}-${end}/${size}`).header('content-length', String(end - start + 1));
        return reply.send(fs.createReadStream(full, { start, end }));
      }
      reply.header('content-length', String(size)); return reply.send(fs.createReadStream(full));
    });

    publish();
    if (!DEMO_SEEDERS.some((d) => d.name === 'media')) DEMO_SEEDERS.push({ name: 'media', seed: (c) => ensureDemoMedia(c) });
  },
};

/** Média de démonstration : une image PNG générée localement (fond-demo.png), étiquetée « démo ». Idempotent. */
export function ensureDemoMedia(ctx: AppContext): { created: string[]; skipped: boolean } {
  if (ctx.db.get('SELECT 1 AS x FROM media_assets WHERE filename = ?', 'fond-demo.png')) return { created: [], skipped: true };
  const id = newId(); fs.mkdirSync(path.join(ctx.cfg.dataDir, 'media'), { recursive: true }); fs.writeFileSync(path.join(ctx.cfg.dataDir, 'media', `${id}.png`), demoPng());
  const a = registerMediaFile(ctx, { id, filename: 'fond-demo.png', ext: 'png', mime: 'image/png', kind: 'image', tags: ['démo', 'fond'] });
  ctx.state.set('media', listMedia(ctx));
  return { created: [a.filename], skipped: false };
}

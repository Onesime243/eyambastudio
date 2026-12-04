import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext, CommandDef } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { DEMO_SEEDERS } from '../../demo.js';
import { DEFAULT_THEME, type ProjectionState, type SlideContent, type Theme, type UserPublic, type Permission } from '@eyamba/shared';
import { parseSongFile, type ImportFormat, type ParsedSong } from './parsers.js';
import { songToSlides } from './slides.js';
import { SongIn, PlaylistIn, getSong, saveSong, deleteSong, searchSongs, listTags, findDuplicate, parsedToInput, listPlaylists, savePlaylist, recordUsage, listUsage, usageCsv, type SongDetail } from './repo.js';
import { ensureDemoSongs } from './demo.js';

export { songToSlides } from './slides.js';
export type { SongDetail, SongSummary, SongSectionFull, SongArrangementFull, Playlist } from './repo.js';

/** État « chant en cours » publié dans la tranche `songs.current`. */
export interface SongsCurrent { songId: string; title: string; slideIndex: number; slides: SlideContent[]; arrangementId: string | null; translationId: string | null; serviceId: string | null }

type Actor = { user: UserPublic; permissions: Set<Permission> };
const ProjectBody = z.object({ songId: z.string(), slideIndex: z.number().int().min(0).default(0), arrangementId: z.string().nullable().optional(), translationId: z.string().nullable().optional(), go: z.boolean().optional(), serviceId: z.string().nullable().optional() });
const ParsedSectionIn = z.object({ label: z.string(), kind: z.enum(['verse', 'chorus', 'bridge', 'pre', 'tag', 'intro', 'outro', 'other']).default('other'), lines: z.array(z.string()), slideBreaks: z.array(z.number().int()).default([]) });
const ParsedSongIn = z.object({ title: z.string().min(1), author: z.string().optional(), language: z.string().optional(), key: z.string().optional(), copyright: z.string().optional(), licenseNumber: z.string().optional(), rightsStatus: z.enum(['original', 'public_domain', 'licensed', 'unknown']).optional(), tags: z.array(z.string()).optional(), sections: z.array(ParsedSectionIn).min(1), order: z.array(z.string()).optional() });
const ImportBody = z.object({ songs: z.array(ParsedSongIn).min(1).max(500), replace: z.boolean().default(false) });
const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

export interface ImportPreviewItem { file: string; format: ImportFormat | null; song: ParsedSong | null; errors: string[]; warnings: string[]; duplicateOf: { id: string; title: string } | null }

/** Nombre de lignes par diapositive du thème actif (repli : thème par défaut). */
export function currentMaxLines(ctx: AppContext): number {
  const themeId = ctx.state.get<ProjectionState>('projection')?.themeId ?? 'default';
  return ctx.state.get<Theme[]>('themes')?.find((t) => t.id === themeId)?.maxLines ?? DEFAULT_THEME.maxLines;
}

/** Calcule les diapositives d'un chant pour un arrangement et une traduction optionnels. */
export function slidesFor(ctx: AppContext, song: SongDetail, arrangementId?: string | null, translationId?: string | null, maxLines?: number): { slides: SlideContent[]; arrangementId: string | null; translationId: string | null } {
  const arr = (arrangementId && song.arrangements.find((a) => a.id === arrangementId)) || song.arrangements.find((a) => a.isDefault) || song.arrangements[0] || null;
  const tr = translationId ? getSong(ctx, translationId) : undefined;
  if (translationId && !tr) throw new HttpError(404, 'translation_not_found', 'Traduction introuvable.');
  const slides = songToSlides(song, arr, { maxLines: maxLines ?? currentMaxLines(ctx), translation: tr ?? null });
  return { slides, arrangementId: arr?.id ?? null, translationId: tr?.id ?? null };
}

export const songsModule: ModuleRegistrar = {
  name: 'songs',
  register(ctx, app) {
    const v1 = '/api/v1';
    let current: SongsCurrent | null = null;
    const publish = () => ctx.state.set('songs.current', current);
    const call = (name: string, payload: unknown, actor: Actor) => { const d = ctx.commands.get(name); if (!d) throw new HttpError(500, 'missing_command', `Commande absente : ${name}`); return (d as CommandDef).handler(payload, actor); };

    /** Prépare la diapositive `index` du chant courant (preview + retour scène), puis GO si demandé. */
    const showSlide = async (index: number, actor: Actor, go: boolean) => {
      if (!current) throw new HttpError(409, 'no_song', 'Aucun chant en cours.');
      const i = Math.max(0, Math.min(index, current.slides.length - 1));
      current = { ...current, slideIndex: i };
      await call('projection.setPreview', current.slides[i], actor);
      const next = current.slides[i + 1] as { lines?: string[] } | undefined;
      await call('projection.setStage', { nextLines: next?.lines ?? [] }, actor);
      if (go) await call('projection.go', {}, actor);
      publish();
      return current;
    };

    ctx.commands.register('songs.project', { permission: 'projection.control', handler: async (p, actor) => {
      const b = ProjectBody.parse(p);
      const song = getSong(ctx, b.songId); if (!song) throw new HttpError(404, 'not_found', 'Chant introuvable.');
      const { slides, arrangementId, translationId } = slidesFor(ctx, song, b.arrangementId, b.translationId);
      if (!slides.length) throw new HttpError(400, 'empty_song', 'Ce chant n’a aucune diapositive (sections vides ou ordre invalide).');
      if (!current || current.songId !== song.id) recordUsage(ctx, song.id, b.serviceId ? 'service' : 'projection', b.serviceId ?? null); // une utilisation par passage à un nouveau chant
      current = { songId: song.id, title: song.title, slideIndex: 0, slides, arrangementId, translationId, serviceId: b.serviceId ?? current?.serviceId ?? null };
      if (b.go) ctx.audit.record('songs.project', { userId: actor.user.id, target: song.id, details: { title: song.title, slideIndex: b.slideIndex, serviceId: b.serviceId ?? null } });
      return showSlide(b.slideIndex, actor, !!b.go);
    } });
    ctx.commands.register('songs.next', { permission: 'projection.control', handler: (p, actor) => { const { go } = z.object({ go: z.boolean().optional() }).parse(p ?? {}); if (!current) throw new HttpError(409, 'no_song', 'Aucun chant en cours.'); return showSlide(current.slideIndex + 1, actor, !!go); } });
    ctx.commands.register('songs.prev', { permission: 'projection.control', handler: (p, actor) => { const { go } = z.object({ go: z.boolean().optional() }).parse(p ?? {}); if (!current) throw new HttpError(409, 'no_song', 'Aucun chant en cours.'); return showSlide(current.slideIndex - 1, actor, !!go); } });
    ctx.commands.register('songs.jump', { permission: 'projection.control', handler: (p, actor) => {
      const b = z.object({ sectionLabel: z.string(), go: z.boolean().optional() }).parse(p);
      if (!current) throw new HttpError(409, 'no_song', 'Aucun chant en cours.');
      const i = current.slides.findIndex((s) => s.kind === 'song' && s.sectionLabel.localeCompare(b.sectionLabel, undefined, { sensitivity: 'base' }) === 0);
      if (i < 0) throw new HttpError(404, 'section_not_found', `Section inconnue : ${b.sectionLabel}`);
      return showSlide(i, actor, !!b.go);
    } });
    ctx.commands.register('songs.clear', { permission: 'projection.control', handler: () => { current = null; publish(); return null; } });

    /* ---------- Bibliothèque ---------- */
    app.get(`${v1}/songs`, { preHandler: app.requirePerm('songs.read') }, async (req) => {
      const q = z.object({ q: z.string().optional(), tag: z.string().optional(), language: z.string().optional(), favorite: z.string().optional(), translationOf: z.string().optional(), limit: z.coerce.number().optional() }).parse(req.query);
      return searchSongs(ctx, { q: q.q, tag: q.tag, language: q.language, favorite: q.favorite === '1' || q.favorite === 'true', translationOf: q.translationOf, limit: q.limit });
    });
    app.get(`${v1}/songs/tags`, { preHandler: app.requirePerm('songs.read') }, async () => listTags(ctx));
    app.post(`${v1}/songs`, { preHandler: app.requirePerm('songs.write') }, async (req) => { const s = saveSong(ctx, SongIn.parse(req.body)); ctx.audit.record('songs.create', { userId: req.auth!.user.id, target: s.id, details: { title: s.title } }); return s; });
    app.get(`${v1}/songs/:id`, { preHandler: app.requirePerm('songs.read') }, async (req) => { const s = getSong(ctx, (req.params as { id: string }).id); if (!s) throw new HttpError(404, 'not_found', 'Chant introuvable.'); return s; });
    app.put(`${v1}/songs/:id`, { preHandler: app.requirePerm('songs.write') }, async (req) => { const { id } = req.params as { id: string }; const s = saveSong(ctx, SongIn.parse(req.body), id); ctx.audit.record('songs.update', { userId: req.auth!.user.id, target: id, details: { title: s.title } }); return s; });
    app.delete(`${v1}/songs/:id`, { preHandler: app.requirePerm('songs.write') }, async (req) => { const { id } = req.params as { id: string }; deleteSong(ctx, id); if (current?.songId === id) { current = null; publish(); } ctx.audit.record('songs.delete', { userId: req.auth!.user.id, target: id }); return { ok: true }; });
    app.post(`${v1}/songs/:id/favorite`, { preHandler: app.requirePerm('songs.write') }, async (req) => {
      const { id } = req.params as { id: string }; const b = z.object({ favorite: z.boolean().optional() }).parse(req.body ?? {});
      const cur = ctx.db.get<{ favorite: number }>('SELECT favorite FROM songs WHERE id = ?', id); if (!cur) throw new HttpError(404, 'not_found', 'Chant introuvable.');
      const fav = b.favorite ?? !cur.favorite; ctx.db.run('UPDATE songs SET favorite = ? WHERE id = ?', fav ? 1 : 0, id); return { id, favorite: fav };
    });
    app.get(`${v1}/songs/:id/slides`, { preHandler: app.requirePerm('songs.read') }, async (req) => {
      const { id } = req.params as { id: string }; const q = z.object({ arrangementId: z.string().optional(), translationId: z.string().optional(), maxLines: z.coerce.number().int().min(1).max(20).optional() }).parse(req.query);
      const s = getSong(ctx, id); if (!s) throw new HttpError(404, 'not_found', 'Chant introuvable.');
      return slidesFor(ctx, s, q.arrangementId, q.translationId, q.maxLines);
    });

    /* ---------- Import : prévisualisation (multipart ou JSON) puis validation ---------- */
    app.post(`${v1}/songs/import/preview`, { preHandler: app.requirePerm('songs.write') }, async (req) => {
      const files: { name: string; data: Buffer; format?: ImportFormat }[] = [];
      if (req.isMultipart()) {
        for await (const part of req.parts({ limits: { fileSize: MAX_IMPORT_BYTES, files: 50 } })) {
          if (part.type !== 'file') continue;
          const data = await part.toBuffer(); if ((part.file as { truncated?: boolean }).truncated) throw new HttpError(413, 'too_large', `Fichier trop volumineux : ${part.filename}`);
          files.push({ name: part.filename, data });
        }
      } else {
        const b = z.object({ files: z.array(z.object({ name: z.string(), text: z.string().optional(), base64: z.string().optional(), format: z.enum(['txt', 'markdown', 'csv', 'openlyrics', 'pptx']).optional() })).min(1).max(50) }).parse(req.body);
        for (const f of b.files) { const data = f.base64 ? Buffer.from(f.base64, 'base64') : Buffer.from(f.text ?? '', 'utf8'); if (data.length > MAX_IMPORT_BYTES) throw new HttpError(413, 'too_large', `Fichier trop volumineux : ${f.name}`); files.push({ name: f.name, data, format: f.format }); }
      }
      if (!files.length) throw new HttpError(400, 'no_file', 'Aucun fichier reçu.');
      const items: ImportPreviewItem[] = [];
      for (const f of files) {
        try {
          const r = parseSongFile(f.name, f.data, f.format);
          if (!r.songs.length) { items.push({ file: f.name, format: r.format, song: null, errors: r.errors.length ? r.errors : ['Aucun chant reconnu.'], warnings: r.warnings, duplicateOf: null }); continue; }
          r.songs.forEach((song, i) => items.push({ file: r.songs.length > 1 ? `${f.name} #${i + 1}` : f.name, format: r.format, song, errors: [], warnings: i === 0 ? r.warnings : [], duplicateOf: findDuplicate(ctx, song) ?? null }));
        } catch (e) { items.push({ file: f.name, format: null, song: null, errors: [(e as Error).message], warnings: [], duplicateOf: null }); }
      }
      return { items };
    });
    app.post(`${v1}/songs/import`, { preHandler: app.requirePerm('songs.write') }, async (req) => {
      const b = ImportBody.parse(req.body);
      const result: { created: { id: string; title: string }[]; replaced: { id: string; title: string }[]; skipped: { title: string; duplicateOf: { id: string; title: string } }[]; errors: { title: string; message: string }[] } = { created: [], replaced: [], skipped: [], errors: [] };
      for (const p of b.songs) {
        try {
          const dup = findDuplicate(ctx, p);
          if (dup && !b.replace) { result.skipped.push({ title: p.title, duplicateOf: dup }); continue; }
          const input = parsedToInput(p);
          if (dup) { const prev = getSong(ctx, dup.id)!; input.translationOf = prev.translationOf; input.favorite = prev.favorite; const s = saveSong(ctx, input, dup.id); result.replaced.push({ id: s.id, title: s.title }); }
          else { const s = saveSong(ctx, input); result.created.push({ id: s.id, title: s.title }); }
        } catch (e) { result.errors.push({ title: p.title, message: (e as Error).message }); }
      }
      ctx.audit.record('songs.import', { userId: req.auth!.user.id, details: { created: result.created.length, replaced: result.replaced.length, skipped: result.skipped.length, errors: result.errors.length } });
      return result;
    });

    /* ---------- Listes de lecture ---------- */
    app.get(`${v1}/songs/playlists`, { preHandler: app.requirePerm('songs.read') }, async () => listPlaylists(ctx));
    app.post(`${v1}/songs/playlists`, { preHandler: app.requirePerm('songs.write') }, async (req) => savePlaylist(ctx, PlaylistIn.parse(req.body)));
    app.put(`${v1}/songs/playlists/:id`, { preHandler: app.requirePerm('songs.write') }, async (req) => savePlaylist(ctx, PlaylistIn.parse(req.body), (req.params as { id: string }).id));
    app.delete(`${v1}/songs/playlists/:id`, { preHandler: app.requirePerm('songs.write') }, async (req) => { const r = ctx.db.run('DELETE FROM playlists WHERE id = ?', (req.params as { id: string }).id); if (!r.changes) throw new HttpError(404, 'not_found', 'Liste introuvable.'); return { ok: true }; });

    /* ---------- Utilisations (rapports de licence) ---------- */
    app.get(`${v1}/songs/usage`, { preHandler: app.requirePerm('songs.read') }, async (req) => { const q = z.object({ from: z.string().optional(), to: z.string().optional() }).parse(req.query); return listUsage(ctx, q.from, q.to); });
    app.get(`${v1}/songs/usage/export`, { preHandler: app.requirePerm('songs.read') }, async (req, reply) => {
      const q = z.object({ from: z.string().optional(), to: z.string().optional() }).parse(req.query);
      reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="utilisations-chants-${q.from ?? 'debut'}-${q.to ?? 'fin'}.csv"`);
      return '﻿' + usageCsv(listUsage(ctx, q.from, q.to));
    });

    publish();
    if (!DEMO_SEEDERS.some((d) => d.name === 'songs')) DEMO_SEEDERS.push({ name: 'songs', seed: (c) => ensureDemoSongs(c) });
  },
};

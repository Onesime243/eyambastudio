import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import { HttpError } from '../../auth/users.js';
import type { Song, SongSection } from '@eyamba/shared';
import { duplicateKey, normalizeText, type ParsedSong } from './parsers.js';

/** Types internes du module (le domaine partagé ne connaît ni favoris, ni traductions, ni coupures). */
export interface SongSectionFull extends SongSection { slideBreaks: number[] }
export interface SongArrangementFull { id: string; songId: string; name: string; order: string[]; isDefault: boolean }
export interface SongSummary extends Song { favorite: boolean; translationOf: string | null; sectionCount: number; firstLine: string }
export interface SongDetail extends Song { favorite: boolean; translationOf: string | null; translations: { id: string; title: string; language: string }[]; sections: SongSectionFull[]; arrangements: SongArrangementFull[] }
export interface Playlist { id: string; name: string; songIds: string[]; createdAt: string; updatedAt: string }

export const SECTION_KINDS = ['verse', 'chorus', 'bridge', 'pre', 'tag', 'intro', 'outro', 'other'] as const;
export const RIGHTS = ['original', 'public_domain', 'licensed', 'unknown'] as const;
export const SectionIn = z.object({ id: z.string().optional(), label: z.string().trim().min(1).max(80), kind: z.enum(SECTION_KINDS).default('verse'), lines: z.array(z.string().max(500)).max(400), slideBreaks: z.array(z.number().int().min(0)).default([]) });
export const ArrangementIn = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(80).default('Ordre'), order: z.array(z.string().max(80)).max(200), isDefault: z.boolean().default(false) });
export const SongIn = z.object({
  title: z.string().trim().min(1).max(200), author: z.string().trim().max(200).nullable().optional(), language: z.string().trim().min(2).max(8).default('fr'),
  tags: z.array(z.string().trim().min(1).max(40)).max(50).default([]), key: z.string().trim().max(12).nullable().optional(), copyright: z.string().trim().max(300).nullable().optional(),
  licenseNumber: z.string().trim().max(60).nullable().optional(), rightsStatus: z.enum(RIGHTS).default('unknown'), translationOf: z.string().nullable().optional(), favorite: z.boolean().optional(),
  sections: z.array(SectionIn).min(1).max(100), arrangements: z.array(ArrangementIn).max(20).default([]),
});
export type SongInput = z.infer<typeof SongIn>;

interface SongRow { id: string; title: string; author: string | null; language: string; tags: string; key: string | null; copyright: string | null; license_number: string | null; rights_status: Song['rightsStatus']; translation_of: string | null; favorite: number; created_at: string; updated_at: string }

function rowToSong(r: SongRow): Song & { favorite: boolean; translationOf: string | null } {
  return { id: r.id, title: r.title, author: r.author, language: r.language, tags: pj<string[]>(r.tags, []), key: r.key, copyright: r.copyright, licenseNumber: r.license_number, rightsStatus: r.rights_status, createdAt: r.created_at, updatedAt: r.updated_at, favorite: !!r.favorite, translationOf: r.translation_of };
}

export function getSong(ctx: AppContext, id: string): SongDetail | undefined {
  const r = ctx.db.get<SongRow>('SELECT * FROM songs WHERE id = ?', id); if (!r) return undefined;
  const sections = ctx.db.all('SELECT * FROM song_sections WHERE song_id = ? ORDER BY position', id).map((s) => ({ id: s.id as string, songId: id, label: s.label as string, kind: s.kind as SongSection['kind'], position: Number(s.position), lines: pj<string[]>(s.lines, []), slideBreaks: pj<number[]>(s.slide_breaks, []) }));
  const arrangements = ctx.db.all('SELECT * FROM song_arrangements WHERE song_id = ? ORDER BY is_default DESC, name', id).map((a) => ({ id: a.id as string, songId: id, name: a.name as string, order: pj<string[]>(a.order, []), isDefault: !!a.is_default }));
  // Famille linguistique : le chant d'origine et toutes ses traductions (sauf le chant lui-même).
  const root = r.translation_of ?? id;
  const translations = ctx.db.all('SELECT id, title, language FROM songs WHERE (id = ? OR translation_of = ?) AND id <> ? ORDER BY language', root, root, id).map((t) => ({ id: t.id as string, title: t.title as string, language: t.language as string }));
  return { ...rowToSong(r), translations, sections, arrangements };
}

/** Réindexe le chant dans songs_fts (titre, auteur, paroles). */
function reindex(ctx: AppContext, id: string): void {
  ctx.db.run('DELETE FROM songs_fts WHERE song_id = ?', id);
  const r = ctx.db.get<SongRow>('SELECT * FROM songs WHERE id = ?', id); if (!r) return;
  const lyrics = ctx.db.all<{ lines: string }>('SELECT lines FROM song_sections WHERE song_id = ? ORDER BY position', id).flatMap((s) => pj<string[]>(s.lines, [])).join('\n');
  ctx.db.run('INSERT INTO songs_fts (title, author, lyrics, song_id) VALUES (?,?,?,?)', r.title, r.author ?? '', lyrics, id);
}

/** Crée ou remplace entièrement un chant (sections et arrangements inclus) dans une transaction. */
export function saveSong(ctx: AppContext, input: SongInput, existingId?: string): SongDetail {
  const now = nowIso(); const id = existingId ?? newId();
  if (input.translationOf) {
    if (input.translationOf === id) throw new HttpError(400, 'self_translation', 'Un chant ne peut pas être sa propre traduction.');
    if (!ctx.db.get('SELECT 1 AS x FROM songs WHERE id = ?', input.translationOf)) throw new HttpError(404, 'translation_not_found', 'Chant d’origine de la traduction introuvable.');
  }
  const labels = input.sections.map((s) => s.label);
  const seen = new Set<string>(); for (const l of labels) { const k = l.toLowerCase(); if (seen.has(k)) throw new HttpError(400, 'duplicate_label', `Libellé de section en double : « ${l} ».`); seen.add(k); }
  let arrangements = input.arrangements.map((a) => ({ ...a, order: a.order.filter((o) => labels.some((l) => l.localeCompare(o, undefined, { sensitivity: 'base' }) === 0)) }));
  if (!arrangements.length) arrangements = [{ name: 'Ordre', order: labels, isDefault: true }];
  if (!arrangements.some((a) => a.isDefault)) arrangements[0].isDefault = true;
  ctx.db.transaction(() => {
    if (existingId) {
      const r = ctx.db.run('UPDATE songs SET title = ?, author = ?, language = ?, tags = ?, key = ?, copyright = ?, license_number = ?, rights_status = ?, translation_of = ?, favorite = COALESCE(?, favorite), updated_at = ? WHERE id = ?',
        input.title, input.author ?? null, input.language, j(input.tags), input.key ?? null, input.copyright ?? null, input.licenseNumber ?? null, input.rightsStatus, input.translationOf ?? null, input.favorite === undefined ? null : (input.favorite ? 1 : 0), now, id);
      if (!r.changes) throw new HttpError(404, 'not_found', 'Chant introuvable.');
      ctx.db.run('DELETE FROM song_sections WHERE song_id = ?', id); ctx.db.run('DELETE FROM song_arrangements WHERE song_id = ?', id);
    } else {
      ctx.db.run('INSERT INTO songs (id, title, author, language, tags, key, copyright, license_number, rights_status, translation_of, favorite, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, input.title, input.author ?? null, input.language, j(input.tags), input.key ?? null, input.copyright ?? null, input.licenseNumber ?? null, input.rightsStatus, input.translationOf ?? null, input.favorite ? 1 : 0, now, now);
    }
    input.sections.forEach((s, i) => ctx.db.run('INSERT INTO song_sections (id, song_id, label, kind, position, lines, slide_breaks) VALUES (?,?,?,?,?,?,?)', s.id && !existingId ? s.id : newId(), id, s.label, s.kind, i, j(s.lines), j([...new Set(s.slideBreaks.filter((b) => b > 0 && b < s.lines.length))].sort((a, b) => a - b))));
    let defaultSet = false;
    for (const a of arrangements) { const isDef = a.isDefault && !defaultSet; if (isDef) defaultSet = true; ctx.db.run('INSERT INTO song_arrangements (id, song_id, name, "order", is_default) VALUES (?,?,?,?,?)', newId(), id, a.name, j(a.order), isDef ? 1 : 0); }
    reindex(ctx, id);
  });
  return getSong(ctx, id)!;
}

export function deleteSong(ctx: AppContext, id: string): void {
  const r = ctx.db.run('DELETE FROM songs WHERE id = ?', id); if (!r.changes) throw new HttpError(404, 'not_found', 'Chant introuvable.');
  ctx.db.run('DELETE FROM songs_fts WHERE song_id = ?', id);
}

/** Requête FTS5 sûre : chaque mot devient un préfixe entre guillemets (AND implicite). */
export function ftsQuery(q: string): string {
  return q.split(/\s+/).map((w) => w.replace(/["*]/g, '').trim()).filter(Boolean).map((w) => `"${w}"*`).join(' ');
}

export function searchSongs(ctx: AppContext, f: { q?: string; tag?: string; language?: string; favorite?: boolean; translationOf?: string; limit?: number }): SongSummary[] {
  const where: string[] = []; const params: (string | number)[] = [];
  if (f.q?.trim()) { const fq = ftsQuery(f.q); if (fq) { where.push('s.id IN (SELECT song_id FROM songs_fts WHERE songs_fts MATCH ?)'); params.push(fq); } }
  if (f.language) { where.push('s.language = ?'); params.push(f.language); }
  if (f.favorite) where.push('s.favorite = 1');
  if (f.translationOf) { where.push('s.translation_of = ?'); params.push(f.translationOf); }
  if (f.tag) { where.push(`EXISTS (SELECT 1 FROM json_each(s.tags) WHERE value = ?)`); params.push(f.tag); }
  const sql = `SELECT s.*, (SELECT COUNT(*) FROM song_sections x WHERE x.song_id = s.id) AS section_count, (SELECT lines FROM song_sections x WHERE x.song_id = s.id ORDER BY position LIMIT 1) AS first_lines FROM songs s ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.title COLLATE NOCASE LIMIT ?`;
  params.push(Math.min(f.limit ?? 500, 2000));
  return ctx.db.all<SongRow & { section_count: number; first_lines: string }>(sql, ...params).map((r) => ({ ...rowToSong(r), sectionCount: Number(r.section_count), firstLine: pj<string[]>(r.first_lines, [])[0] ?? '' }));
}

export function listTags(ctx: AppContext): string[] {
  return ctx.db.all<{ value: string }>('SELECT DISTINCT value FROM songs, json_each(songs.tags) ORDER BY value COLLATE NOCASE').map((r) => r.value);
}

/** Recherche un doublon : même titre normalisé et mêmes deux premières lignes (ou même titre si pas de paroles comparables). */
export function findDuplicate(ctx: AppContext, song: ParsedSong): { id: string; title: string } | undefined {
  const key = duplicateKey(song);
  for (const r of ctx.db.all<{ id: string; title: string }>('SELECT id, title FROM songs')) {
    if (normalizeText(r.title) !== key.title) continue;
    const lines = ctx.db.all<{ lines: string }>('SELECT lines FROM song_sections WHERE song_id = ? ORDER BY position', r.id).flatMap((s) => pj<string[]>(s.lines, []));
    const head = normalizeText(lines.filter((l) => l.trim()).slice(0, 2).join(' '));
    if (head === key.head || !key.head || !head) return { id: r.id, title: r.title };
  }
  return undefined;
}

/** Convertit une structure importée en entrée de sauvegarde (arrangement par défaut = « Ordre » du fichier, sinon l'ordre des sections). */
export function parsedToInput(p: ParsedSong): SongInput {
  return SongIn.parse({
    title: p.title, author: p.author ?? null, language: p.language ?? 'fr', tags: p.tags ?? [], key: p.key ?? null, copyright: p.copyright ?? null, licenseNumber: p.licenseNumber ?? null,
    rightsStatus: p.rightsStatus ?? (p.licenseNumber ? 'licensed' : 'unknown'),
    sections: p.sections.map((s) => ({ label: s.label, kind: s.kind, lines: s.lines, slideBreaks: s.slideBreaks ?? [] })),
    arrangements: p.order?.length ? [{ name: 'Ordre', order: p.order, isDefault: true }] : [],
  });
}

/* ---------- Listes de lecture ---------- */
export const PlaylistIn = z.object({ name: z.string().trim().min(1).max(120), songIds: z.array(z.string()).max(500).default([]) });
const rowToPlaylist = (r: Record<string, unknown>): Playlist => ({ id: r.id as string, name: r.name as string, songIds: pj<string[]>(r.song_ids, []), createdAt: r.created_at as string, updatedAt: r.updated_at as string });
export function listPlaylists(ctx: AppContext): Playlist[] { return ctx.db.all('SELECT * FROM playlists ORDER BY name COLLATE NOCASE').map(rowToPlaylist); }
export function savePlaylist(ctx: AppContext, input: z.infer<typeof PlaylistIn>, id?: string): Playlist {
  const now = nowIso(); const ids = input.songIds.filter((s) => ctx.db.get('SELECT 1 AS x FROM songs WHERE id = ?', s));
  if (id) { const r = ctx.db.run('UPDATE playlists SET name = ?, song_ids = ?, updated_at = ? WHERE id = ?', input.name, j(ids), now, id); if (!r.changes) throw new HttpError(404, 'not_found', 'Liste introuvable.'); }
  else { id = newId(); ctx.db.run('INSERT INTO playlists (id, name, song_ids, created_at, updated_at) VALUES (?,?,?,?,?)', id, input.name, j(ids), now, now); }
  return rowToPlaylist(ctx.db.get('SELECT * FROM playlists WHERE id = ?', id)!);
}

/* ---------- Utilisations (rapports de licence) ---------- */
export function recordUsage(ctx: AppContext, songId: string, context: 'projection' | 'broadcast' | 'service', serviceId?: string | null): void {
  ctx.db.run('INSERT INTO song_usage (id, song_id, service_id, at, context) VALUES (?,?,?,?,?)', newId(), songId, serviceId ?? null, nowIso(), context);
}
export interface UsageRow { at: string; songId: string; title: string; author: string | null; licenseNumber: string | null; copyright: string | null; rightsStatus: string; context: string; serviceId: string | null; serviceTitle: string | null }
export function listUsage(ctx: AppContext, from?: string, to?: string): UsageRow[] {
  const where: string[] = []; const params: string[] = [];
  if (from) { where.push('u.at >= ?'); params.push(from.length === 10 ? `${from}T00:00:00.000Z` : from); }
  if (to) { where.push('u.at <= ?'); params.push(to.length === 10 ? `${to}T23:59:59.999Z` : to); }
  return ctx.db.all(`SELECT u.at, u.song_id, u.context, u.service_id, s.title, s.author, s.license_number, s.copyright, s.rights_status, sv.title AS service_title FROM song_usage u JOIN songs s ON s.id = u.song_id LEFT JOIN services sv ON sv.id = u.service_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.at DESC`, ...params)
    .map((r) => ({ at: r.at as string, songId: r.song_id as string, title: r.title as string, author: (r.author as string) ?? null, licenseNumber: (r.license_number as string) ?? null, copyright: (r.copyright as string) ?? null, rightsStatus: r.rights_status as string, context: r.context as string, serviceId: (r.service_id as string) ?? null, serviceTitle: (r.service_title as string) ?? null }));
}
export function usageCsv(rows: UsageRow[]): string {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = ['date,titre,auteur,licence,copyright,droits,contexte,culte'];
  for (const r of rows) lines.push([r.at, r.title, r.author, r.licenseNumber, r.copyright, r.rightsStatus, r.context, r.serviceTitle].map(esc).join(','));
  return lines.join('\n') + '\n';
}

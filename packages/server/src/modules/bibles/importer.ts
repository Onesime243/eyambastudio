import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { nowIso } from '../../ids.js';
import { BOOK_BY_ID, registerBookAliases } from '@eyamba/shared';
import { detectFormat, parseBible, type BibleFormat, type ParseResult } from './parsers/index.js';
import { getEdition, manifestIds, type EditionRow } from './manifest.js';
import { JsonEdition } from './parsers/json.js';

/** Taille maximale d'un fichier importé (une Bible complète en USFM ou JSON pèse quelques Mo). */
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;

/** Métadonnées fournies par l'opérateur à l'import (formulaire) ; prioritaires sur celles lues dans le fichier. */
export const ImportMeta = JsonEdition.extend({ editionId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i).optional(), format: z.enum(['usfm', 'usx', 'osis', 'json', 'csv']).optional(), isDemo: z.boolean().optional(), verifiedAt: z.string().max(40).optional() });
export type ImportMeta = z.infer<typeof ImportMeta>;

export interface ImportResult { edition: EditionRow; verseCount: number; bookCount: number; report: ParseResult['report'] }

const toRights = (v: boolean | 'unknown' | undefined, fallback: string): string => v === undefined ? fallback : v === 'unknown' ? 'unknown' : v ? 'true' : 'false';

/**
 * Analyse puis importe un fichier en une transaction : l'édition est créée ou mise à jour, les versets précédents
 * remplacés, l'index FTS alimenté, les alias de noms de livres enregistrés. En cas d'erreur d'analyse, rien n'est écrit.
 */
export function importBibleText(ctx: AppContext, opts: { content: Buffer | string; filename?: string; meta: ImportMeta; userId?: string }): ImportResult {
  const buf = typeof opts.content === 'string' ? Buffer.from(opts.content, 'utf8') : opts.content;
  if (buf.length > MAX_IMPORT_BYTES) throw new HttpError(413, 'too_large', `Fichier trop volumineux (maximum ${Math.round(MAX_IMPORT_BYTES / 1048576)} Mo).`);
  if (buf.length === 0) throw new HttpError(400, 'empty_file', 'Fichier vide.');
  const text = buf.toString('utf8');
  const format: BibleFormat | undefined = opts.meta.format ?? detectFormat(opts.filename, text.slice(0, 4000));
  if (!format) throw new HttpError(400, 'unknown_format', 'Format non reconnu : attendu USFM, USX, OSIS, JSON ou CSV (voir docs/bible.md).');
  const parsed = parseBible(format, text);
  if (parsed.report.errors.length) throw new HttpError(400, 'parse_error', `Import refusé (${format.toUpperCase()}) : ${parsed.report.errors[0]}`);
  // Identifiant : formulaire > fichier > dérivé du nom de fichier.
  const fromFile = parsed.edition;
  const editionId = (opts.meta.editionId ?? opts.meta.id ?? fromFile.id ?? slugify(opts.filename?.replace(/\.[a-z0-9]+$/i, '') ?? '')).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(editionId)) throw new HttpError(400, 'bad_edition_id', 'Identifiant d\'édition manquant ou invalide (lettres, chiffres, . _ -).');
  const existing = getEdition(ctx, editionId);
  if (existing?.status === 'blocked' && opts.meta.projectionAllowed !== true) throw new HttpError(403, 'rights', `L'édition « ${existing.title} » est bloquée dans le manifeste (droits non obtenus) : import refusé.`);
  const title = opts.meta.title ?? fromFile.title ?? existing?.title; if (!title) throw new HttpError(400, 'missing_title', 'Titre de l\'édition manquant.');
  const now = nowIso();
  const verseCount = ctx.db.transaction(() => {
    if (existing) {
      ctx.db.run('UPDATE bible_editions SET language = ?, variant = ?, title = ?, abbreviation = ?, canon = ?, source = ?, license = ?, attribution = ?, projection_allowed = ?, broadcast_allowed = ?, offline_allowed = ?, notes = ?, status = ?, installed_at = ?, is_demo = ?, verified_at = ? WHERE id = ?',
        opts.meta.language ?? fromFile.language ?? existing.language, opts.meta.variant ?? fromFile.variant ?? existing.variant ?? null, title, opts.meta.abbreviation ?? fromFile.abbreviation ?? existing.abbreviation, opts.meta.canon ?? fromFile.canon ?? existing.canon,
        opts.meta.source ?? fromFile.source ?? existing.source, opts.meta.license ?? fromFile.license ?? existing.license, opts.meta.attribution ?? fromFile.attribution ?? existing.attribution,
        toRights(opts.meta.projectionAllowed ?? fromFile.projectionAllowed, rightsStr(existing.projectionAllowed)), toRights(opts.meta.broadcastAllowed ?? fromFile.broadcastAllowed, rightsStr(existing.broadcastAllowed)), toRights(opts.meta.offlineAllowed ?? fromFile.offlineAllowed, rightsStr(existing.offlineAllowed)),
        opts.meta.notes ?? fromFile.notes ?? existing.notes ?? null, 'installed', now, opts.meta.isDemo ? 1 : existing.isDemo ? 1 : 0, opts.meta.verifiedAt ?? existing.verifiedAt ?? null, editionId);
    } else {
      ctx.db.run('INSERT INTO bible_editions (id, language, variant, title, abbreviation, canon, source, license, attribution, projection_allowed, broadcast_allowed, offline_allowed, verified_at, status, notes, installed_at, verse_count, is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,\'installed\',?,?,0,?)',
        editionId, opts.meta.language ?? fromFile.language ?? 'und', opts.meta.variant ?? fromFile.variant ?? null, title, opts.meta.abbreviation ?? fromFile.abbreviation ?? editionId.toUpperCase().slice(0, 12), opts.meta.canon ?? fromFile.canon ?? 'protestant',
        opts.meta.source ?? fromFile.source ?? (opts.filename ? `Import local : ${opts.filename}` : 'Import local'), opts.meta.license ?? fromFile.license ?? '', opts.meta.attribution ?? fromFile.attribution ?? '',
        toRights(opts.meta.projectionAllowed ?? fromFile.projectionAllowed, 'unknown'), toRights(opts.meta.broadcastAllowed ?? fromFile.broadcastAllowed, 'unknown'), toRights(opts.meta.offlineAllowed ?? fromFile.offlineAllowed, 'unknown'),
        opts.meta.verifiedAt ?? null, opts.meta.notes ?? fromFile.notes ?? null, now, opts.meta.isDemo ? 1 : 0);
    }
    ctx.db.run('DELETE FROM verses WHERE edition_id = ?', editionId);
    ctx.db.run('DELETE FROM verses_fts WHERE edition_id = ?', editionId);
    ctx.db.run('DELETE FROM bible_books WHERE edition_id = ?', editionId);
    const insVerse = ctx.db.db.prepare('INSERT INTO verses (edition_id, book_id, chapter, verse, text) VALUES (?,?,?,?,?)');
    const insFts = ctx.db.db.prepare('INSERT INTO verses_fts (text, edition_id, book_id, chapter, verse) VALUES (?,?,?,?,?)');
    const chapters = new Map<string, number>();
    for (const v of parsed.verses) { insVerse.run(editionId, v.bookId, v.chapter, v.verse, v.text); insFts.run(v.text, editionId, v.bookId, v.chapter, v.verse); chapters.set(v.bookId, Math.max(chapters.get(v.bookId) ?? 0, v.chapter)); }
    const insBook = ctx.db.db.prepare('INSERT INTO bible_books (edition_id, book_id, position, name, short_name, chapter_count) VALUES (?,?,?,?,?,?)');
    for (const b of parsed.books) {
      const info = BOOK_BY_ID[b.bookId]; const lang = (opts.meta.language ?? fromFile.language ?? existing?.language ?? 'fr').toLowerCase();
      const name = b.name ?? (lang.startsWith('en') ? info?.en : info?.fr) ?? b.bookId;
      insBook.run(editionId, b.bookId, info?.order ?? 999, name, b.shortName ?? null, chapters.get(b.bookId) ?? 0);
      registerBookAliases(b.bookId, [name, ...(b.shortName ? [b.shortName] : []), ...b.aliases]);
    }
    ctx.db.run('UPDATE bible_editions SET verse_count = ? WHERE id = ?', parsed.verses.length, editionId);
    return parsed.verses.length;
  });
  ctx.audit.record('bibles.import', { userId: opts.userId, target: editionId, details: { format, verseCount, books: parsed.books.length, warnings: parsed.report.warnings.length, filename: opts.filename } });
  return { edition: getEdition(ctx, editionId)!, verseCount, bookCount: parsed.books.length, report: parsed.report };
}

/** Désinstalle une édition : supprime versets, livres et index ; conserve la fiche (statut `not_installed`). */
export function uninstallEdition(ctx: AppContext, id: string, userId?: string): EditionRow {
  const e = getEdition(ctx, id); if (!e) throw new HttpError(404, 'not_found', 'Édition inconnue.');
  ctx.db.transaction(() => {
    ctx.db.run('DELETE FROM verses WHERE edition_id = ?', id); ctx.db.run('DELETE FROM verses_fts WHERE edition_id = ?', id); ctx.db.run('DELETE FROM bible_books WHERE edition_id = ?', id);
    ctx.db.run('DELETE FROM verse_mappings WHERE from_edition = ? OR to_edition = ?', id, id);
    // Une édition importée localement (hors manifeste) disparaît ; une édition du manifeste redevient « non installée » ou « à vérifier ».
    if (!manifestIds.has(id)) ctx.db.run('DELETE FROM bible_editions WHERE id = ?', id);
    else ctx.db.run('UPDATE bible_editions SET status = ?, installed_at = NULL, verse_count = 0 WHERE id = ?', e.projectionAllowed === 'unknown' ? 'to_verify' : 'not_installed', id);
  });
  ctx.audit.record('bibles.uninstall', { userId, target: id, details: { title: e.title, verseCount: e.verseCount } });
  return getEdition(ctx, id) ?? { ...e, status: 'not_installed', verseCount: 0, installedAt: undefined };
}

/** Réenregistre au démarrage les alias de noms de livres des éditions installées (l'index d'alias vit en mémoire). */
export function reloadBookAliases(ctx: AppContext): void {
  for (const r of ctx.db.all<{ book_id: string; name: string; short_name: string | null }>('SELECT book_id, name, short_name FROM bible_books')) registerBookAliases(r.book_id, [r.name, ...(r.short_name ? [r.short_name] : [])]);
}

const rightsStr = (v: boolean | 'unknown'): string => v === 'unknown' ? 'unknown' : v ? 'true' : 'false';
function slugify(s: string): string { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64); }

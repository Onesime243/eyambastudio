import type { AppContext } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { BOOK_BY_ID, formatReference, parseReference, type ParsedReference, type Verse } from '@eyamba/shared';
import { getEdition, type EditionRow } from './manifest.js';

/** Nombre maximal de versets renvoyés pour une plage (une lecture de chapitre long reste couverte). */
export const MAX_RANGE = 200;

export interface BookSummary { bookId: string; name: string; shortName?: string; chapterCount: number; position: number; testament: 'OT' | 'NT' | 'DC' }

export function listBooks(ctx: AppContext, editionId: string): BookSummary[] {
  return ctx.db.all<{ book_id: string; name: string; short_name: string | null; chapter_count: number; position: number }>('SELECT book_id, name, short_name, chapter_count, position FROM bible_books WHERE edition_id = ? ORDER BY position', editionId)
    .map((r) => ({ bookId: r.book_id, name: r.name, shortName: r.short_name ?? undefined, chapterCount: Number(r.chapter_count), position: Number(r.position), testament: BOOK_BY_ID[r.book_id]?.testament ?? 'NT' }));
}

/** Chapitres d'un livre avec le nombre de versets (utile pour la navigation). */
export function listChapters(ctx: AppContext, editionId: string, bookId: string): { chapter: number; verseCount: number }[] {
  return ctx.db.all<{ chapter: number; n: number }>('SELECT chapter, COUNT(*) AS n FROM verses WHERE edition_id = ? AND book_id = ? GROUP BY chapter ORDER BY chapter', editionId, bookId).map((r) => ({ chapter: Number(r.chapter), verseCount: Number(r.n) }));
}

/** Analyse une référence ou lève une erreur 400 lisible. */
export function requireReference(ref: string | undefined): ParsedReference {
  if (!ref || !ref.trim()) throw new HttpError(400, 'bad_reference', 'Référence manquante.');
  const p = parseReference(ref); if (!p) throw new HttpError(400, 'bad_reference', `Référence illisible : « ${ref} » (exemples : Jn 3:16, Jean 3.16-18, Ps 23).`);
  return p;
}

/** Bornes (chapitre, verset) d'une référence : chapitre entier si aucun verset n'est précisé. */
export function bounds(ref: ParsedReference): { c1: number; v1: number; c2: number; v2: number } {
  const c1 = ref.chapter; const v1 = ref.verseStart ?? 1;
  const c2 = ref.chapterEnd ?? ref.chapter; const v2 = ref.verseEnd ?? (ref.verseStart ? ref.verseStart : 9999);
  return { c1, v1, c2, v2 };
}

export function getVerses(ctx: AppContext, editionId: string, ref: ParsedReference, limit = MAX_RANGE): Verse[] {
  const b = bounds(ref);
  return ctx.db.all<{ book_id: string; chapter: number; verse: number; text: string }>(
    'SELECT book_id, chapter, verse, text FROM verses WHERE edition_id = ? AND book_id = ? AND (chapter > ? OR (chapter = ? AND verse >= ?)) AND (chapter < ? OR (chapter = ? AND verse <= ?)) ORDER BY chapter, verse LIMIT ?',
    editionId, ref.bookId, b.c1, b.c1, b.v1, b.c2, b.c2, b.v2, limit,
  ).map((r) => ({ editionId, bookId: r.book_id, chapter: Number(r.chapter), verse: Number(r.verse), text: r.text }));
}

export function requireInstalled(ctx: AppContext, editionId: string): EditionRow {
  const e = getEdition(ctx, editionId); if (!e) throw new HttpError(404, 'not_found', `Édition inconnue : ${editionId}`);
  if (e.status !== 'installed') throw new HttpError(409, 'not_installed', `L'édition « ${e.title} » n'est pas installée.`);
  return e;
}

/** Verset suivant ou précédent dans l'ordre canonique de l'édition (change de chapitre et de livre si nécessaire). */
export function adjacentVerse(ctx: AppContext, editionId: string, bookId: string, chapter: number, verse: number, dir: 1 | -1): { bookId: string; chapter: number; verse: number } | undefined {
  const r = dir === 1
    ? ctx.db.get<{ book_id: string; chapter: number; verse: number }>('SELECT v.book_id, v.chapter, v.verse FROM verses v JOIN bible_books b ON b.edition_id = v.edition_id AND b.book_id = v.book_id WHERE v.edition_id = ? AND (b.position > (SELECT position FROM bible_books WHERE edition_id = ? AND book_id = ?) OR (v.book_id = ? AND (v.chapter > ? OR (v.chapter = ? AND v.verse > ?)))) ORDER BY b.position, v.chapter, v.verse LIMIT 1', editionId, editionId, bookId, bookId, chapter, chapter, verse)
    : ctx.db.get<{ book_id: string; chapter: number; verse: number }>('SELECT v.book_id, v.chapter, v.verse FROM verses v JOIN bible_books b ON b.edition_id = v.edition_id AND b.book_id = v.book_id WHERE v.edition_id = ? AND (b.position < (SELECT position FROM bible_books WHERE edition_id = ? AND book_id = ?) OR (v.book_id = ? AND (v.chapter < ? OR (v.chapter = ? AND v.verse < ?)))) ORDER BY b.position DESC, v.chapter DESC, v.verse DESC LIMIT 1', editionId, editionId, bookId, bookId, chapter, chapter, verse);
  return r ? { bookId: r.book_id, chapter: Number(r.chapter), verse: Number(r.verse) } : undefined;
}

/** Nom du livre tel qu'enregistré dans l'édition (sinon nom français/anglais du référentiel). */
export function bookName(ctx: AppContext, editionId: string, bookId: string, locale: 'fr' | 'en'): string {
  const r = ctx.db.get<{ name: string }>('SELECT name FROM bible_books WHERE edition_id = ? AND book_id = ?', editionId, bookId);
  return r?.name ?? (locale === 'en' ? BOOK_BY_ID[bookId]?.en : BOOK_BY_ID[bookId]?.fr) ?? bookId;
}

/** Référence lisible avec le nom de livre de l'édition (ex. « Yoane 3.16-18 » pour une édition en lingala). */
export function formatRefForEdition(ctx: AppContext, editionId: string, ref: ParsedReference, locale: 'fr' | 'en' = 'fr'): string {
  const generic = formatReference(ref, locale); const name = bookName(ctx, editionId, ref.bookId, locale);
  const info = BOOK_BY_ID[ref.bookId]; const genericName = locale === 'en' ? info?.en : info?.fr;
  return genericName && generic.startsWith(genericName) ? name + generic.slice(genericName.length) : generic;
}

/** Convertit une saisie libre en expression FTS5 sûre : chaque mot entre guillemets (AND implicite), préfixe `*` conservé. */
export function ftsQuery(q: string): string | undefined {
  const words = q.replace(/[^\p{L}\p{N}\s*'’-]/gu, ' ').split(/\s+/).map((w) => w.trim()).filter(Boolean).slice(0, 12);
  if (!words.length) return undefined;
  return words.map((w) => { const prefix = w.endsWith('*'); const core = w.replace(/\*/g, '').replace(/"/g, ''); return core ? `"${core}"${prefix ? '*' : ''}` : ''; }).filter(Boolean).join(' ');
}

export interface SearchHit extends Verse { marked: string; rank: number; reference: string }

/** Recherche plein texte hors ligne (FTS5, sans diacritiques). Les marqueurs \u0001/\u0002 encadrent les termes trouvés. */
export function searchVerses(ctx: AppContext, q: string, opts: { editionId?: string; limit?: number; locale?: 'fr' | 'en' } = {}): SearchHit[] {
  const expr = ftsQuery(q); if (!expr) return [];
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
  const rows = opts.editionId
    ? ctx.db.all('SELECT edition_id, book_id, chapter, verse, text, highlight(verses_fts, 0, char(1), char(2)) AS marked, bm25(verses_fts) AS rank FROM verses_fts WHERE verses_fts MATCH ? AND edition_id = ? ORDER BY rank LIMIT ?', expr, opts.editionId, limit)
    : ctx.db.all('SELECT f.edition_id, f.book_id, f.chapter, f.verse, f.text, highlight(verses_fts, 0, char(1), char(2)) AS marked, bm25(verses_fts) AS rank FROM verses_fts f JOIN bible_editions e ON e.id = f.edition_id WHERE verses_fts MATCH ? AND e.status = \'installed\' ORDER BY rank LIMIT ?', expr, limit);
  return rows.map((r) => {
    const v: Verse = { editionId: r.edition_id as string, bookId: r.book_id as string, chapter: Number(r.chapter), verse: Number(r.verse), text: r.text as string };
    return { ...v, marked: r.marked as string, rank: Number(r.rank), reference: formatRefForEdition(ctx, v.editionId, { bookId: v.bookId, chapter: v.chapter, verseStart: v.verse, raw: '' }, opts.locale ?? 'fr') };
  });
}

export interface CompareRow { chapter: number; verse: number; a: string | null; b: string | null; bRef?: { chapter: number; verse: number }; missing: 'a' | 'b' | null; mapped: boolean }
export interface CompareResult { reference: string; a: { edition: EditionRow; reference: string }; b: { edition: EditionRow; reference: string }; rows: CompareRow[]; warnings: string[] }

/**
 * Comparaison de deux éditions sur une même référence. Un verset absent de l'une des éditions est marqué `missing`
 * (canon ou versification différents). Si `verse_mappings` contient une correspondance a → b, elle est appliquée et
 * signalée (`mapped`) ; sinon les numéros identiques sont supposés correspondre, sans aucun réalignement implicite.
 */
export function compareEditions(ctx: AppContext, ref: ParsedReference, aId: string, bId: string, locale: 'fr' | 'en' = 'fr'): CompareResult {
  const a = requireInstalled(ctx, aId); const b = requireInstalled(ctx, bId);
  const va = getVerses(ctx, aId, ref); const vb = getVerses(ctx, bId, ref);
  const warnings: string[] = [];
  const bMap = new Map(vb.map((v) => [`${v.chapter}.${v.verse}`, v.text]));
  const rows: CompareRow[] = [];
  const seenB = new Set<string>();
  for (const v of va) {
    const m = ctx.db.get<{ to_book: string; to_chapter: number; to_verse: number }>('SELECT to_book, to_chapter, to_verse FROM verse_mappings WHERE from_edition = ? AND from_book = ? AND from_chapter = ? AND from_verse = ? AND to_edition = ?', aId, v.bookId, v.chapter, v.verse, bId);
    let bText: string | null = null; let bRef: CompareRow['bRef']; let mapped = false;
    if (m) {
      mapped = true; bRef = { chapter: Number(m.to_chapter), verse: Number(m.to_verse) };
      const r = ctx.db.get<{ text: string }>('SELECT text FROM verses WHERE edition_id = ? AND book_id = ? AND chapter = ? AND verse = ?', bId, m.to_book, m.to_chapter, m.to_verse);
      bText = r?.text ?? null; if (m.to_book === v.bookId) seenB.add(`${m.to_chapter}.${m.to_verse}`);
    } else { bText = bMap.get(`${v.chapter}.${v.verse}`) ?? null; seenB.add(`${v.chapter}.${v.verse}`); }
    rows.push({ chapter: v.chapter, verse: v.verse, a: v.text, b: bText, bRef, missing: bText === null ? 'b' : null, mapped });
  }
  for (const v of vb) if (!seenB.has(`${v.chapter}.${v.verse}`)) rows.push({ chapter: v.chapter, verse: v.verse, a: null, b: v.text, missing: 'a', mapped: false });
  rows.sort((x, y) => x.chapter - y.chapter || x.verse - y.verse);
  const missingB = rows.filter((r) => r.missing === 'b').length; const missingA = rows.filter((r) => r.missing === 'a').length;
  if (va.length === 0) warnings.push(`Aucun verset pour cette référence dans « ${a.title} » (livre absent du canon ou non importé).`);
  if (vb.length === 0) warnings.push(`Aucun verset pour cette référence dans « ${b.title} » (livre absent du canon ou non importé).`);
  if (missingB && vb.length) warnings.push(`${missingB} verset(s) sans correspondance dans « ${b.title } » : versification différente, aucune table de correspondance disponible.`);
  if (missingA && va.length) warnings.push(`${missingA} verset(s) de « ${b.title} » sans équivalent dans « ${a.title} ».`);
  if (rows.some((r) => r.mapped)) warnings.push('Correspondance de versification appliquée (verse_mappings).');
  return { reference: formatReference(ref, locale), a: { edition: a, reference: formatRefForEdition(ctx, aId, ref, locale) }, b: { edition: b, reference: formatRefForEdition(ctx, bId, ref, locale) }, rows, warnings };
}

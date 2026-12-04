import { BOOK_BY_ID } from '@eyamba/shared';
import { resolveBookId } from '../bookCodes.js';

/** Métadonnées d'édition pouvant être lues dans le fichier importé (facultatives, complétées par l'appelant). */
export interface ParsedEditionMeta {
  id?: string; title?: string; abbreviation?: string; language?: string; variant?: string;
  canon?: 'protestant' | 'catholic' | 'orthodox' | 'other'; source?: string; license?: string; attribution?: string;
  projectionAllowed?: boolean | 'unknown'; broadcastAllowed?: boolean | 'unknown'; offlineAllowed?: boolean | 'unknown'; notes?: string;
}
export interface ParsedVerse { bookId: string; chapter: number; verse: number; text: string }
export interface ParsedBook { bookId: string; name?: string; shortName?: string; aliases: string[] }
export interface ParseReport {
  format: 'usfm' | 'usx' | 'osis' | 'json' | 'csv';
  errors: string[]; warnings: string[];
  skippedLines: number; unknownBooks: string[]; duplicates: number; emptyVerses: number;
}
export interface ParseResult { edition: ParsedEditionMeta; books: ParsedBook[]; verses: ParsedVerse[]; report: ParseReport }

const MAX_MESSAGES = 60;

/**
 * Accumulateur commun aux analyseurs : dédoublonne les versets, ignore les livres inconnus, borne le nombre de messages
 * du rapport (les compteurs restent exacts).
 */
export class ParseCollector {
  readonly edition: ParsedEditionMeta = {};
  readonly report: ParseReport;
  private books = new Map<string, ParsedBook>();
  private verses = new Map<string, ParsedVerse>();
  private unknown = new Set<string>();
  constructor(format: ParseReport['format']) { this.report = { format, errors: [], warnings: [], skippedLines: 0, unknownBooks: [], duplicates: 0, emptyVerses: 0 }; }

  error(msg: string): void { if (this.report.errors.length < MAX_MESSAGES) this.report.errors.push(msg); }
  warn(msg: string): void { if (this.report.warnings.length < MAX_MESSAGES) this.report.warnings.push(msg); }
  skip(where: string, why: string): void { this.report.skippedLines += 1; this.warn(`${where} : ${why}`); }

  /** Résout un livre ; mémorise les codes inconnus (une seule fois chacun). */
  book(raw: string, where: string): string | undefined {
    const id = resolveBookId(raw);
    if (!id) { if (!this.unknown.has(raw)) { this.unknown.add(raw); this.report.unknownBooks.push(raw); this.warn(`${where} : livre inconnu « ${raw} », ignoré`); } return undefined; }
    if (!this.books.has(id)) this.books.set(id, { bookId: id, aliases: [] });
    return id;
  }
  bookName(bookId: string, kind: 'name' | 'short' | 'alias', value: string): void {
    const v = value.replace(/\s+/g, ' ').trim(); if (!v) return;
    const b = this.books.get(bookId) ?? { bookId, aliases: [] }; this.books.set(bookId, b);
    if (kind === 'name' && !b.name) b.name = v; else if (kind === 'short' && !b.shortName) b.shortName = v;
    if (!b.aliases.includes(v)) b.aliases.push(v);
  }
  verse(bookId: string, chapter: number, verse: number, text: string, where: string): void {
    const t = cleanText(text);
    if (!Number.isInteger(chapter) || chapter < 1 || !Number.isInteger(verse) || verse < 1) { this.skip(where, `numéro de chapitre/verset invalide (${chapter}:${verse})`); return; }
    if (!t) { this.report.emptyVerses += 1; this.skip(where, `verset vide ${bookId} ${chapter}:${verse}`); return; }
    const key = `${bookId}.${chapter}.${verse}`;
    if (this.verses.has(key)) { this.report.duplicates += 1; this.warn(`${where} : verset dupliqué ${bookId} ${chapter}:${verse} (première occurrence conservée)`); return; }
    this.verses.set(key, { bookId, chapter, verse, text: t });
  }
  result(): ParseResult {
    const verses = [...this.verses.values()].sort((a, b) => (BOOK_BY_ID[a.bookId]?.order ?? 999) - (BOOK_BY_ID[b.bookId]?.order ?? 999) || a.chapter - b.chapter || a.verse - b.verse);
    const books = [...this.books.values()].filter((b) => verses.some((v) => v.bookId === b.bookId)).sort((a, b) => (BOOK_BY_ID[a.bookId]?.order ?? 999) - (BOOK_BY_ID[b.bookId]?.order ?? 999));
    if (verses.length === 0) this.error('Aucun verset exploitable dans le fichier.');
    return { edition: this.edition, books, verses, report: this.report };
  }
}

/** Nettoyage du texte d'un verset : espaces insécables et retours à la ligne compactés, bornes rognées. */
export function cleanText(s: string): string { return s.replace(/[  ~]/g, ' ').replace(/\s+/g, ' ').trim(); }

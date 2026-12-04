import type { BibleEditionManifest, Verse, SlideContent } from '@eyamba/shared';

/** Types de l'API du module Bible (miroir de packages/server/src/modules/bibles). */
export type EditionInfo = BibleEditionManifest & { isDemo: boolean };
export interface BookSummary { bookId: string; name: string; shortName?: string; chapterCount: number; position: number; testament: 'OT' | 'NT' | 'DC' }
export interface ChapterSummary { chapter: number; verseCount: number }
export interface RefShape { bookId: string; chapter: number; verseStart?: number; verseEnd?: number; chapterEnd?: number }
export interface VersesResponse { edition: EditionInfo; reference: string; ref: RefShape; verses: Verse[] }
export interface SearchHit extends Verse { marked: string; rank: number; reference: string }
export interface SearchResponse { reference?: { ref: RefShape; formatted: string; editionId: string; verses: Verse[] }; results: SearchHit[] }
export interface CompareRow { chapter: number; verse: number; a: string | null; b: string | null; bRef?: { chapter: number; verse: number }; missing: 'a' | 'b' | null; mapped: boolean }
export interface CompareResult { reference: string; a: { edition: EditionInfo; reference: string }; b: { edition: EditionInfo; reference: string }; rows: CompareRow[]; warnings: string[] }
export interface PreparedItem { id: string; ref: string; editionId: string; secondaryEditionId?: string; label?: string }
export interface Favorite { id: string; reference: string; editionId: string | null; label: string | null; shared: boolean; createdAt: string }
export interface HistoryItem { id: string; reference: string; editionId: string | null; at: string }
export interface LastProjected { editionId: string; secondaryEditionId?: string; bookId: string; chapter: number; verse: number; verseEnd?: number; reference?: string }
export interface ProjectResult { slide: Extract<SlideContent, { kind: 'verse' }>; warnings: string[]; last: LastProjected }
export interface ImportReport { format: string; errors: string[]; warnings: string[]; skippedLines: number; unknownBooks: string[]; duplicates: number; emptyVerses: number }
export interface ImportResponse { ok: boolean; edition: EditionInfo; verseCount: number; bookCount: number; report: ImportReport }
export interface BiblesResponse { editions: EditionInfo[]; last?: LastProjected; maxImportBytes: number; importDir: string }

/** Référence machine (identifiant OSIS) comprise par l'analyseur du serveur : « John 3:16-18 ». */
export function refString(bookId: string, chapter: number, start?: number, end?: number): string {
  if (!start) return `${bookId} ${chapter}`;
  return end && end !== start ? `${bookId} ${chapter}:${start}-${end}` : `${bookId} ${chapter}:${start}`;
}
export const isInstalled = (e?: EditionInfo): boolean => e?.status === 'installed';

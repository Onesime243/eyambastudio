import { parseUsfm } from './usfm.js';
import { parseUsx } from './usx.js';
import { parseOsis } from './osis.js';
import { parseJson } from './json.js';
import { parseCsv } from './csv.js';
import type { ParseResult, ParseReport } from './types.js';

export type BibleFormat = ParseReport['format'];
export type { ParseResult, ParseReport, ParsedVerse, ParsedBook, ParsedEditionMeta } from './types.js';
export { parseUsfm, parseUsx, parseOsis, parseJson, parseCsv };

/** Détecte le format d'après l'extension puis le contenu (les premiers octets). Retourne undefined si indécidable. */
export function detectFormat(filename: string | undefined, head: string): BibleFormat | undefined {
  const ext = (filename ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const h = head.replace(/^\uFEFF/, '').trimStart();
  if (ext === 'usfm' || ext === 'sfm' || ext === 'ptx' || ext === 'usfm3') return 'usfm';
  if (ext === 'usx') return 'usx';
  if (ext === 'json') return 'json';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'osis') return 'osis';
  if (ext === 'xml' || h.startsWith('<')) { if (/<usx[\s>]/i.test(h) || /<book\s+code=/i.test(h)) return 'usx'; if (/<osis[\s>]|osisID=/i.test(h)) return 'osis'; return undefined; }
  if (h.startsWith('\\id ') || h.startsWith('\\id\t')) return 'usfm';
  if (h.startsWith('{')) return 'json';
  if (/^[^\n]*\b(book|livre)\b[^\n]*\b(chapter|chapitre)\b/i.test(h)) return 'csv';
  return undefined;
}

export function parseBible(format: BibleFormat, content: string): ParseResult {
  switch (format) {
    case 'usfm': return parseUsfm(content);
    case 'usx': return parseUsx(content);
    case 'osis': return parseOsis(content);
    case 'json': return parseJson(content);
    case 'csv': return parseCsv(content);
  }
}

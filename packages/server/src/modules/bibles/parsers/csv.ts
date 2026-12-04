import { ParseCollector, type ParseResult } from './types.js';

/**
 * Format CSV : en-tête obligatoire `book,chapter,verse,text` (ordre libre, casse ignorée ; alias livre/chapitre/verset/texte
 * acceptés). Séparateur détecté (`,` `;` ou tabulation), champs entre guillemets avec `""` pour un guillemet et retours
 * à la ligne autorisés dans les champs cités. `book` accepte un identifiant OSIS, un code USFM ou un nom connu.
 */
const HEADER_ALIASES: Record<string, 'book' | 'chapter' | 'verse' | 'text'> = {
  book: 'book', livre: 'book', book_id: 'book', bookid: 'book', osis: 'book', code: 'book',
  chapter: 'chapter', chapitre: 'chapter', ch: 'chapter', chap: 'chapter',
  verse: 'verse', verset: 'verse', v: 'verse', vs: 'verse',
  text: 'text', texte: 'text', content: 'text', contenu: 'text',
};

/** Lit les enregistrements CSV (tableau de champs par ligne) avec le séparateur donné. */
export function readCsvRecords(src: string, sep: string): { fields: string[]; line: number }[] {
  const out: { fields: string[]; line: number }[] = [];
  let fields: string[] = []; let cur = ''; let quoted = false; let line = 1; let recLine = 1; let i = 0;
  const s = src.replace(/^\uFEFF/, '');
  const endField = () => { fields.push(cur); cur = ''; };
  const endRecord = () => { endField(); if (fields.some((f) => f.trim() !== '')) out.push({ fields, line: recLine }); fields = []; recLine = line; };
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i += 2; continue; } quoted = false; i++; continue; }
      if (c === '\n') line++;
      cur += c; i++; continue;
    }
    if (c === '"' && cur.trim() === '') { quoted = true; cur = ''; i++; continue; }
    if (c === sep) { endField(); i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { line++; endRecord(); i++; continue; }
    cur += c; i++;
  }
  if (cur !== '' || fields.length) endRecord();
  return out;
}

export function detectSeparator(firstLine: string): string {
  const counts = [',', ';', '\t'].map((sep) => ({ sep, n: firstLine.split(sep).length - 1 }));
  counts.sort((a, b) => b.n - a.n); return counts[0].n > 0 ? counts[0].sep : ',';
}

export function parseCsv(input: string): ParseResult {
  const col = new ParseCollector('csv');
  const firstLine = input.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const sep = detectSeparator(firstLine);
  const records = readCsvRecords(input, sep);
  if (records.length === 0) { col.error('Fichier CSV vide.'); return col.result(); }
  const header = records[0].fields.map((h) => HEADER_ALIASES[h.trim().toLowerCase()]);
  const idx = { book: header.indexOf('book'), chapter: header.indexOf('chapter'), verse: header.indexOf('verse'), text: header.indexOf('text') };
  const missing = (Object.keys(idx) as (keyof typeof idx)[]).filter((k) => idx[k] < 0);
  if (missing.length) { col.error(`En-tête CSV invalide : colonnes manquantes ${missing.join(', ')} (attendu : book,chapter,verse,text).`); return col.result(); }
  for (const rec of records.slice(1)) {
    const where = `ligne ${rec.line}`;
    const f = rec.fields; if (f.length < header.length) { col.skip(where, `${f.length} champ(s) au lieu de ${header.length}`); continue; }
    const chapter = Number(f[idx.chapter].trim()); const verse = Number(f[idx.verse].trim());
    if (!Number.isInteger(chapter) || !Number.isInteger(verse)) { col.skip(where, `chapitre/verset non numérique « ${f[idx.chapter]} » « ${f[idx.verse]} »`); continue; }
    const id = col.book(f[idx.book], where); if (!id) { col.report.skippedLines += 1; continue; }
    col.verse(id, chapter, verse, f[idx.text], where);
  }
  return col.result();
}

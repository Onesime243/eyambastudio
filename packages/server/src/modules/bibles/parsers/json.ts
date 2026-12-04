import { z } from 'zod';
import { ParseCollector, type ParseResult } from './types.js';

/**
 * Format JSON documenté (docs/bible.md) :
 * { "edition": { id, title, abbreviation, language, variant?, canon?, source?, license?, attribution?,
 *                projectionAllowed?, broadcastAllowed?, offlineAllowed?, notes? },
 *   "books"?: [{ "id": "John", "name": "Jean", "shortName"?: "Jn", "aliases"?: ["Yoane"] }],
 *   "verses": [{ "book": "John", "chapter": 3, "verse": 16, "text": "…" }] }
 * `book` accepte un identifiant OSIS, un code USFM ou un nom connu.
 */
const Rights = z.union([z.boolean(), z.literal('unknown')]).optional();
export const JsonEdition = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i).optional(), title: z.string().min(1).max(200).optional(), abbreviation: z.string().max(20).optional(),
  language: z.string().max(40).optional(), variant: z.string().max(80).optional(), canon: z.enum(['protestant', 'catholic', 'orthodox', 'other']).optional(),
  source: z.string().max(500).optional(), license: z.string().max(500).optional(), attribution: z.string().max(500).optional(),
  projectionAllowed: Rights, broadcastAllowed: Rights, offlineAllowed: Rights, notes: z.string().max(2000).optional(),
}).strict();
const JsonBook = z.object({ id: z.string().min(1), name: z.string().max(120).optional(), shortName: z.string().max(40).optional(), aliases: z.array(z.string().max(120)).max(20).optional() });
const JsonVerse = z.object({ book: z.string().min(1), chapter: z.number().int().min(1).max(200), verse: z.number().int().min(1).max(500), text: z.string().max(10000) });
const JsonFile = z.object({ edition: JsonEdition.optional(), books: z.array(JsonBook).max(100).optional(), verses: z.array(z.unknown()).min(1) });

export function parseJson(input: string): ParseResult {
  const col = new ParseCollector('json');
  let data: unknown;
  try { data = JSON.parse(input.replace(/^\uFEFF/, '')); } catch (e) { col.error(`JSON illisible : ${(e as Error).message}`); return col.result(); }
  const parsed = JsonFile.safeParse(data);
  if (!parsed.success) { for (const i of parsed.error.issues.slice(0, 20)) col.error(`${i.path.join('.') || '(racine)'} : ${i.message}`); return col.result(); }
  Object.assign(col.edition, parsed.data.edition ?? {});
  for (const b of parsed.data.books ?? []) {
    const id = col.book(b.id, `books[${b.id}]`); if (!id) continue;
    if (b.name) col.bookName(id, 'name', b.name); if (b.shortName) col.bookName(id, 'short', b.shortName); for (const a of b.aliases ?? []) col.bookName(id, 'alias', a);
  }
  parsed.data.verses.forEach((raw, i) => {
    const v = JsonVerse.safeParse(raw);
    if (!v.success) { col.skip(`verses[${i}]`, v.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join(' ; ')); return; }
    const id = col.book(v.data.book, `verses[${i}]`); if (!id) { col.report.skippedLines += 1; return; }
    col.verse(id, v.data.chapter, v.data.verse, v.data.text, `verses[${i}]`);
  });
  return col.result();
}

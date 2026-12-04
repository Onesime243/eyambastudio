import { ParseCollector, type ParseResult } from './types.js';
import { tokenizeXml } from './xml.js';

/**
 * Analyseur OSIS (XML). Les versets peuvent être des éléments englobants (<verse osisID="Gen.1.1">…</verse>)
 * ou des jalons (<verse sID="Gen.1.1"/> … <verse eID="Gen.1.1"/>). Le livre et le chapitre sont lus dans l'osisID
 * du verset, ce qui rend l'analyse robuste aux fichiers sans <div type="book">.
 * <note>, <figure>, <head> et les <title> (sauf le titre du livre, enregistré comme nom) sont supprimés.
 * L'en-tête (<work><title>, <rights>, xml:lang) alimente les métadonnées proposées à l'opérateur.
 */
const DROP = new Set(['note', 'figure', 'head', 'index', 'milestone', 'teiHeader']);

export function parseOsis(input: string): ParseResult {
  const col = new ParseCollector('osis');
  let bookId: string | undefined; let chapter = 0; let verse = 0; let buf = '';
  let dropDepth = 0; let inHeader = false; let headerPath: string[] = [];
  let titleDepth = 0; let bookTitle = ''; let bookTitleWanted = false; // premier <title> d'un <div type="book"> = nom du livre
  const stack: string[] = [];
  let line = 1;
  const where = () => `ligne ${line}`;
  const flush = () => { if (bookId && chapter && verse) col.verse(bookId, chapter, verse, buf, where()); buf = ''; verse = 0; };
  /** Décompose « Gen.1.1 » (première référence si plusieurs). */
  const splitId = (id: string | undefined) => { const first = (id ?? '').trim().split(/\s+/)[0] ?? ''; const parts = first.split('.'); return { book: parts[0] ?? '', chapter: Number(parts[1]), verse: Number(parts[2]), multiple: (id ?? '').trim().includes(' ') }; };

  for (const tok of tokenizeXml(input, (msg, l) => col.warn(`ligne ${l} : ${msg}`))) {
    line = tok.line;
    if (tok.type === 'text') {
      if (inHeader) { const leaf = headerPath[headerPath.length - 1]; const t = tok.text.trim(); if (t) { if (leaf === 'title' && headerPath.includes('work')) col.edition.title ??= t; else if (leaf === 'rights') col.edition.license = [col.edition.license, t].filter(Boolean).join(' '); else if (leaf === 'publisher') col.edition.source ??= t; } continue; }
      if (dropDepth > 0) continue;
      if (titleDepth > 0) { if (bookTitleWanted) bookTitle += tok.text; continue; }
      if (verse) buf += tok.text;
      continue;
    }
    if (tok.type === 'close') {
      const open = stack.pop();
      if (inHeader) { headerPath.pop(); if (open === 'header') { inHeader = false; headerPath = []; } continue; }
      if (open && DROP.has(open)) { dropDepth = Math.max(0, dropDepth - 1); continue; }
      if (open === 'title') { titleDepth = Math.max(0, titleDepth - 1); if (bookTitleWanted && titleDepth === 0) { if (bookId && bookTitle.trim()) col.bookName(bookId, 'name', bookTitle); bookTitleWanted = false; bookTitle = ''; } continue; }
      if (open === 'verse' && verse) flush();
      if (open === 'l' || open === 'lg' || open === 'p' || open === 'lb' || open === 'div') { if (verse) buf += ' '; }
      continue;
    }
    const { name, attrs, selfClosing } = tok;
    if (inHeader) { if (!selfClosing) { stack.push(name); headerPath.push(name); } continue; }
    if (name === 'header') { if (!selfClosing) { stack.push(name); inHeader = true; headerPath = ['header']; } continue; }
    if (name === 'osisText') { if (attrs['xml:lang']) col.edition.language ??= attrs['xml:lang']; if (attrs.osisIDWork) col.edition.abbreviation ??= attrs.osisIDWork; if (!selfClosing) stack.push(name); continue; }
    if (DROP.has(name)) { if (!selfClosing) { stack.push(name); dropDepth += 1; } continue; }
    if (dropDepth > 0) { if (!selfClosing) stack.push(name); continue; }
    if (name === 'div' && attrs.type === 'book') {
      flush(); const id = (attrs.osisID ?? '').split('.')[0]; bookId = id ? col.book(id, where()) : undefined; if (!id) col.skip(where(), '<div type="book"> sans osisID');
      chapter = 0; bookTitleWanted = true; bookTitle = ''; if (!selfClosing) stack.push(name); continue;
    }
    if (name === 'title') { if (!selfClosing) { stack.push(name); titleDepth += 1; } continue; }
    if (name === 'chapter') {
      if (attrs.eID !== undefined) { flush(); continue; }
      flush(); const p = splitId(attrs.osisID ?? attrs.sID); if (p.book) { const b = col.book(p.book, where()); if (b) bookId = b; }
      if (Number.isInteger(p.chapter) && p.chapter > 0) chapter = p.chapter; else if (attrs.n && /^\d+$/.test(attrs.n)) chapter = Number(attrs.n); else col.skip(where(), `chapitre sans numéro lisible « ${attrs.osisID ?? attrs.sID ?? ''} »`);
      bookTitleWanted = false; if (!selfClosing) stack.push(name); continue;
    }
    if (name === 'verse') {
      if (attrs.eID !== undefined) { flush(); continue; }
      flush(); const p = splitId(attrs.osisID ?? attrs.sID);
      if (!p.book || !Number.isInteger(p.chapter) || !Number.isInteger(p.verse)) { col.skip(where(), `verset sans osisID lisible « ${attrs.osisID ?? attrs.sID ?? ''} »`); if (!selfClosing) stack.push(name); continue; }
      const b = col.book(p.book, where()); if (!b) { if (!selfClosing) stack.push(name); continue; }
      bookId = b; chapter = p.chapter; verse = p.verse; buf = '';
      if (p.multiple) col.warn(`${where()} : osisID multiple « ${attrs.osisID} » enregistré sous ${b} ${p.chapter}:${p.verse}`);
      bookTitleWanted = false; if (!selfClosing) stack.push(name); continue;
    }
    if (name === 'lb' || name === 'l' || name === 'lg' || name === 'p') { if (verse) buf += ' '; }
    if (!selfClosing) stack.push(name); // <w>, <q>, <seg>, <transChange>, <divineName>, <hi>, <reference>… : texte conservé
  }
  flush();
  const r = col.result();
  if (r.verses.length === 0 && !bookId && r.report.unknownBooks.length === 0) col.error('Aucun verset OSIS (osisID) trouvé : ce fichier ne semble pas être de l\'OSIS.');
  return col.result();
}

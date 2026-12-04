import { ParseCollector, type ParseResult } from './types.js';
import { tokenizeXml } from './xml.js';

/**
 * Analyseur USX (XML de Paratext, versions 2 et 3). Plusieurs livres peuvent être concaténés dans un même fichier.
 * Pris en charge : <book code>, <chapter number|sid|eid>, <verse number|sid|eid>, <para style> (en-têtes h/toc1-3/mt,
 * titres de section ignorés, paragraphes et poésie conservés), <char> (texte conservé), <note>/<figure> (supprimés).
 */
const IGNORED_PARA = /^(s\d?|sr|r|sp|ms\d?|mr|d|rem|ide|usfm|sts|restore|cl|cp|ca|mte\d?|imt\d?|is\d?|ip|ipi|im|imi|ipq|imq|ipr|iq\d?|ib|ili\d?|iot|io\d?|iex|imte\d?|ie|periph|toca\d|qa|esb|esbe|cat|ef|ex|lit|sd\d?|mt\d?|h\d?|toc\d)$/;
/** Éléments dont le texte est supprimé : notes, figures, encadrés, et le contenu de <book> (ligne \\id). */
const DROP_ELEMENTS = new Set(['note', 'figure', 'sidebar', 'book']);

export function parseUsx(input: string): ParseResult {
  const col = new ParseCollector('usx');
  let bookId: string | undefined; let chapter = 0; let verse = 0; let buf = '';
  let dropDepth = 0; // profondeur d'éléments dont le texte est supprimé
  let paraDrop = false; let paraKind = ''; let paraText = '';
  const stack: string[] = [];
  let line = 1;
  const where = () => `ligne ${line}`;
  const flush = () => { if (bookId && chapter && verse) col.verse(bookId, chapter, verse, buf, where()); buf = ''; verse = 0; };
  const endPara = () => {
    if (bookId && paraText.trim()) {
      if (paraKind === 'h' || /^h\d$/.test(paraKind) || paraKind === 'toc2') col.bookName(bookId, 'name', paraText);
      else if (paraKind === 'toc3') col.bookName(bookId, 'short', paraText);
      else if (paraKind === 'toc1' || /^mt\d?$/.test(paraKind)) col.bookName(bookId, 'alias', paraText);
    }
    paraDrop = false; paraKind = ''; paraText = '';
  };
  const chapterOf = (s: string | undefined): number | undefined => { const m = s?.match(/^(?:\S+\s+)?(\d+)/); return m ? Number(m[1]) : undefined; };

  for (const tok of tokenizeXml(input, (msg, l) => col.warn(`ligne ${l} : ${msg}`))) {
    line = tok.line;
    if (tok.type === 'text') {
      if (dropDepth > 0) continue;
      if (paraDrop) { paraText += tok.text; continue; }
      if (verse) buf += tok.text; // le texte hors verset (titres de chapitre, blancs) est ignoré sans bruit
      continue;
    }
    if (tok.type === 'close') {
      const open = stack.pop();
      if (open && DROP_ELEMENTS.has(open)) dropDepth = Math.max(0, dropDepth - 1);
      if (open === 'para') { if (paraDrop) endPara(); else if (verse) buf += ' '; }
      if (open === 'verse' && verse) flush(); // USX 2 : <verse> englobant (rare) ; USX 3 utilise des jalons sid/eid
      continue;
    }
    // ouverture
    const { name, attrs, selfClosing } = tok;
    if (name === 'book') { flush(); endPara(); const code = attrs.code ?? ''; bookId = code ? col.book(code, where()) : undefined; if (!code) col.skip(where(), '<book> sans attribut code'); chapter = 0; if (!selfClosing) { stack.push(name); dropDepth += 1; } continue; }
    if (DROP_ELEMENTS.has(name)) { if (!selfClosing) { stack.push(name); dropDepth += 1; } continue; }
    if (name === 'chapter') {
      if (attrs.eid !== undefined) { flush(); continue; }
      flush(); const n = attrs.number !== undefined ? Number(attrs.number) : chapterOf(attrs.sid);
      if (n && Number.isInteger(n)) chapter = n; else col.skip(where(), `numéro de chapitre illisible « ${attrs.number ?? attrs.sid ?? ''} »`);
      if (!selfClosing) stack.push(name); continue;
    }
    if (name === 'verse') {
      if (attrs.eid !== undefined) { flush(); continue; }
      flush();
      const raw = attrs.number ?? attrs.sid?.split(':').pop() ?? '';
      const m = raw.match(/^(\d+)[a-z]?(?:\s*[-–,]\s*(\d+)[a-z]?)?/);
      if (!m) col.skip(where(), `numéro de verset illisible « ${raw} »`);
      else if (!bookId || !chapter) col.skip(where(), !bookId ? 'verset hors de tout livre' : 'verset hors de tout chapitre');
      else { verse = Number(m[1]); if (m[2]) col.warn(`${where()} : plage de versets ${m[1]}-${m[2]} enregistrée sous le verset ${m[1]}`); buf = ''; }
      if (!selfClosing) stack.push(name); continue;
    }
    if (name === 'para') {
      const style = attrs.style ?? 'p';
      if (IGNORED_PARA.test(style)) { paraDrop = true; paraKind = style; paraText = ''; }
      else if (verse) buf += ' ';
      if (!selfClosing) stack.push(name); else endPara();
      continue;
    }
    if (name === 'optbreak') { if (verse) buf += ' '; continue; }
    if (!selfClosing) stack.push(name); // <char>, <ref>, <cell>, <row>, <table>, <usx>… : texte conservé
  }
  flush(); endPara();
  const r = col.result();
  if (r.verses.length === 0 && !bookId && r.report.unknownBooks.length === 0) col.error('Aucun élément <book> trouvé : ce fichier ne semble pas être du USX.');
  return col.result();
}

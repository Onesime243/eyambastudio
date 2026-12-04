import { ParseCollector, type ParseResult } from './types.js';

/**
 * Analyseur USFM (Unified Standard Format Markers) sans dépendance.
 * Pris en charge : \id, \c, \v (y compris plages « 1-2 » rapportées en avertissement), \h, \toc1/\toc2/\toc3, \mt,
 * paragraphes et poésie (\p \q1 \m …) qui prolongent le verset courant, marqueurs de caractères (\w \nd \add \wj …)
 * dont le texte est conservé, notes (\f … \f*), références croisées (\x … \x*) et figures (\fig … \fig*) supprimées.
 * Les titres de section (\s \r \ms \d \sp …) ne font pas partie du texte des versets.
 */

/** Marqueurs de caractères dont le contenu est supprimé (jusqu'au marqueur de fermeture). */
const DROP_CHAR = new Set(['f', 'fe', 'x', 'fig', 'rq', 'va', 'vp', 'ca', 'cp', 'ef', 'ex', 'jmp', 'ndx', 'pro', 'rb']);
/** Marqueurs de caractères dont le contenu est conservé. */
const KEEP_CHAR = new Set(['w', 'nd', 'add', 'wj', 'qs', 'it', 'bd', 'bdit', 'sc', 'em', 'k', 'tl', 'sls', 'bk', 'pn', 'qt', 'sig', 'no', 'dc', 'png', 'addpn', 'lit', 'qac', 'wg', 'wh', 'wa', 'litl', 'lik', 'liv', 'xt', 'fv', 'fr', 'ft', 'fq', 'fqa', 'fk', 'fl', 'fw', 'fp', 'fdc', 'fm', 'xo', 'xk', 'xq', 'xot', 'xnt', 'xdc', 'sup']);
/** Marqueurs de paragraphe : le texte qui suit prolonge le verset en cours. */
const PARA = /^(p|m|po|pr|cls|pmo|pm|pmc|pmr|pi\d?|mi|nb|pc|ph\d?|q\d?|qr|qc|qm\d?|qd|b|lh|lf|li\d?|lim\d?|tr|th\d?|thr\d?|tc\d?|tcr\d?|pb)$/;
/** Marqueurs de ligne dont le contenu n'est pas un texte de verset (titres, remarques, en-têtes). */
const IGNORE_LINE = /^(s\d?|sr|r|sp|ms\d?|mr|d|rem|ide|usfm|sts|restore|cl|cp|ca|mte\d?|imt\d?|is\d?|ip|ipi|im|imi|ipq|imq|ipr|iq\d?|ib|ili\d?|iot|io\d?|iex|imte\d?|ie|periph|toca\d|qa|esb|esbe|cat|ef|ex|lit|sd\d?)$/;
/** Marqueurs d'en-tête conservés comme noms de livre (texte jusqu'à la fin de la ligne). */
const HEADER = /^(h|h\d|toc1|toc2|toc3|mt|mt\d)$/;

type Mode = 'verse' | 'ignore' | 'id' | 'c' | 'v' | 'header';

export function parseUsfm(input: string): ParseResult {
  const col = new ParseCollector('usfm');
  const text = input.replace(/^\uFEFF/, '');
  let bookId: string | undefined; let chapter = 0; let verse = 0;
  let buf = ''; // texte du verset courant
  const st: { mode: Mode } = { mode: 'ignore' }; // objet : évite le rétrécissement de type de TypeScript dans les boucles
  let header = ''; let headerKind = '';
  const charStack: { name: string; kind: 'keep' | 'drop' }[] = []; // marqueurs de caractères ouverts (notes imbriquées, \w dans \f …)
  let lineNo = 0;
  const where = () => `ligne ${lineNo}`;
  const flush = () => { if (bookId && chapter && verse) col.verse(bookId, chapter, verse, buf, where()); buf = ''; verse = 0; };
  const flushHeader = () => {
    if (bookId && header.trim()) {
      const kind = headerKind === 'h' || headerKind.startsWith('h') ? 'name' : headerKind === 'toc2' ? 'name' : headerKind === 'toc3' ? 'short' : 'alias';
      col.bookName(bookId, kind, header);
    }
    header = ''; st.mode = 'ignore';
  };

  for (const rawLine of text.split(/\r?\n/)) {
    lineNo += 1;
    const line = rawLine.replace(/\/\//g, ' '); // « // » = saut de ligne facultatif
    if (st.mode === 'header') flushHeader();
    else if (st.mode === 'id' || st.mode === 'c' || st.mode === 'v') { col.skip(where(), `marqueur \\${st.mode} sans valeur`); st.mode = 'ignore'; }
    else if (st.mode === 'ignore' && line.trim() && !line.trimStart().startsWith('\\') && !(bookId && chapter && verse)) col.report.skippedLines += 1;
    // tokenisation : marqueurs \xxx, \+xxx, \xxx* ; le reste est du texte
    for (const tok of line.split(/(\\\+?[a-zA-Z]+\d*\*?)/)) {
      if (!tok) continue;
      if (tok.startsWith('\\')) {
        const closing = tok.endsWith('*'); const name = tok.slice(1, closing ? -1 : undefined).replace(/^\+/, '');
        if (closing) { const i = charStack.map((c) => c.name).lastIndexOf(name); if (i >= 0) charStack.length = i; continue; } // ferme aussi les marqueurs implicites (\fr \ft \xo \xt…)
        if (DROP_CHAR.has(name)) { charStack.push({ name, kind: 'drop' }); continue; }
        if (KEEP_CHAR.has(name)) { charStack.push({ name, kind: 'keep' }); continue; }
        if (charStack.length) charStack.length = 0; // marqueur de ligne : les marqueurs de caractères non fermés sont abandonnés
        if (name === 'id') { flush(); bookId = undefined; chapter = 0; st.mode = 'id'; continue; }
        if (name === 'c') { flush(); st.mode = 'c'; continue; }
        if (name === 'v') { flush(); st.mode = 'v'; continue; }
        if (HEADER.test(name)) { flush(); st.mode = 'header'; headerKind = name; header = ''; continue; }
        if (PARA.test(name)) { st.mode = bookId && chapter && verse ? 'verse' : 'ignore'; if (st.mode === 'verse') buf += ' '; continue; }
        if (IGNORE_LINE.test(name)) { st.mode = 'ignore'; continue; } // titre/remarque : le verset reprend au prochain \p ou \q
        col.warn(`${where()} : marqueur \\${name} non reconnu, ignoré`); st.mode = 'ignore'; continue;
      }
      // texte
      if (charStack.length) {
        if (charStack.some((c) => c.kind === 'drop')) continue;
        const t = tok.replace(/\|.*$/, ''); // attributs \w mot|lemma="…"\w*
        if (st.mode === 'verse') buf += t; else if (st.mode === 'header') header += t;
        continue;
      }
      switch (st.mode) {
        case 'id': { const code = tok.trim().split(/\s+/)[0] ?? ''; bookId = code ? col.book(code, where()) : undefined; if (!code) col.skip(where(), '\\id sans code de livre'); st.mode = 'ignore'; break; }
        case 'c': { const m = tok.trim().match(/^(\d+)/); if (m) chapter = Number(m[1]); else col.skip(where(), `numéro de chapitre illisible « ${tok.trim()} »`); st.mode = 'ignore'; break; }
        case 'v': {
          const m = tok.match(/^\s*(\d+)[a-z]?(?:\s*[-–]\s*(\d+)[a-z]?)?\s*(.*)$/s);
          if (!m || !bookId || !chapter) { col.skip(where(), !bookId ? 'verset hors de tout livre (\\id manquant ou inconnu)' : !chapter ? 'verset hors de tout chapitre (\\c manquant)' : `numéro de verset illisible « ${tok.trim()} »`); st.mode = 'ignore'; break; }
          verse = Number(m[1]); if (m[2]) col.warn(`${where()} : plage de versets ${m[1]}-${m[2]} enregistrée sous le verset ${m[1]}`);
          buf = m[3] ?? ''; st.mode = 'verse'; break;
        }
        case 'header': header += tok; break;
        case 'verse': buf += tok; break;
        default: break;
      }
    }
    if (st.mode === 'verse') buf += ' ';
  }
  if (st.mode === 'header') flushHeader();
  flush();
  const res = col.result();
  if (res.verses.length === 0 && res.report.unknownBooks.length === 0 && !bookId) col.error('Aucun marqueur \\id trouvé : ce fichier ne semble pas être du USFM.');
  return col.result();
}

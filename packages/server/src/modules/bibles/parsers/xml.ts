/**
 * Tokeniseur XML minimal (sans dépendance) suffisant pour USX et OSIS : balises ouvrantes/fermantes/auto-fermantes,
 * attributs, texte avec entités, commentaires, CDATA, instructions de traitement et DOCTYPE ignorés.
 * Il ne valide pas le document : les analyseurs appelants signalent les incohérences qu'ils rencontrent.
 */
export type XmlToken =
  | { type: 'open'; name: string; attrs: Record<string, string>; selfClosing: boolean; line: number }
  | { type: 'close'; name: string; line: number }
  | { type: 'text'; text: string; line: number };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e.startsWith('#x')) { const cp = parseInt(e.slice(2), 16); return Number.isFinite(cp) ? String.fromCodePoint(cp) : m; }
    if (e.startsWith('#')) { const cp = parseInt(e.slice(1), 10); return Number.isFinite(cp) ? String.fromCodePoint(cp) : m; }
    return ENTITIES[e] ?? m;
  });
}

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

/** Itère sur les jetons du document. `onError` est appelé pour une balise malformée (le reste est ignoré jusqu'au prochain `>`). */
export function* tokenizeXml(src: string, onError?: (msg: string, line: number) => void): Generator<XmlToken> {
  const s = src.replace(/^\uFEFF/, ''); let i = 0; let line = 1;
  const countLines = (from: number, to: number) => { for (let k = from; k < to; k++) if (s.charCodeAt(k) === 10) line++; };
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { const t = s.slice(i); if (t.trim()) yield { type: 'text', text: decodeEntities(t), line }; break; }
    if (lt > i) { const t = s.slice(i, lt); if (t.trim() || t.includes(' ')) yield { type: 'text', text: decodeEntities(t), line }; countLines(i, lt); }
    if (s.startsWith('<!--', lt)) { const end = s.indexOf('-->', lt + 4); const stop = end < 0 ? s.length : end + 3; countLines(lt, stop); i = stop; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const end = s.indexOf(']]>', lt + 9); const stop = end < 0 ? s.length : end; yield { type: 'text', text: s.slice(lt + 9, stop), line }; countLines(lt, stop); i = end < 0 ? s.length : end + 3; continue; }
    if (s.startsWith('<?', lt) || s.startsWith('<!', lt)) { const end = s.indexOf('>', lt); const stop = end < 0 ? s.length : end + 1; countLines(lt, stop); i = stop; continue; }
    const gt = findTagEnd(s, lt);
    if (gt < 0) { onError?.('balise non terminée', line); break; }
    const inner = s.slice(lt + 1, gt).trim();
    const startLine = line; countLines(lt, gt + 1); i = gt + 1;
    if (inner.startsWith('/')) { yield { type: 'close', name: inner.slice(1).trim(), line: startLine }; continue; }
    const selfClosing = inner.endsWith('/');
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const m = body.match(/^([^\s/>]+)\s*([\s\S]*)$/);
    if (!m) { onError?.(`balise illisible « ${inner.slice(0, 30)} »`, startLine); continue; }
    yield { type: 'open', name: m[1], attrs: parseAttrs(m[2] ?? ''), selfClosing, line: startLine };
  }
}

/** Trouve la fin d'une balise en respectant les guillemets des attributs. */
function findTagEnd(s: string, from: number): number {
  let q: string | null = null;
  for (let k = from + 1; k < s.length; k++) {
    const c = s[k];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '>') return k;
  }
  return -1;
}

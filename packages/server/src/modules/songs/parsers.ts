import { readZipFiles } from './zip.js';

/**
 * Analyseurs d'import de chants (TXT, Markdown + frontmatter, CSV, OpenLyrics XML, PPTX textuel).
 * Fonctions pures : aucune écriture en base ; le module `index.ts` valide et enregistre après prévisualisation.
 */
export type SectionKind = 'verse' | 'chorus' | 'bridge' | 'pre' | 'tag' | 'intro' | 'outro' | 'other';
export type RightsStatus = 'original' | 'public_domain' | 'licensed' | 'unknown';
export interface ParsedSection { label: string; kind: SectionKind; lines: string[]; slideBreaks: number[] }
export interface ParsedSong {
  title: string; author?: string; language?: string; key?: string; copyright?: string; licenseNumber?: string; rightsStatus?: RightsStatus; tags?: string[];
  sections: ParsedSection[]; order?: string[];
}
export type ImportFormat = 'txt' | 'markdown' | 'csv' | 'openlyrics' | 'pptx';
export interface ParseResult { format: ImportFormat; songs: ParsedSong[]; errors: string[]; warnings: string[] }

/* ---------- Utilitaires ---------- */

const HEADER_RE = /^\s*\[?\s*(couplet|strophe|verse|vers|refrain|chorus|ch(?:œ|oe)ur|pont|bridge|pr[ée]-?(?:refrain|chorus)|pre-?chorus|tag|coda|intro(?:duction)?|outro|final(?:e)?|fin)\s*(\d+)?\s*\]?\s*:?\s*$/i;

/** Reconnaît un en-tête de section (« Couplet 1 », « Refrain: », « [Chorus] », « Verse 2 »). */
export function parseHeader(line: string): { label: string; kind: SectionKind; number?: number } | undefined {
  const m = HEADER_RE.exec(line); if (!m) return undefined;
  const word = m[1].toLowerCase(); const number = m[2] ? Number(m[2]) : undefined;
  const kind = kindOfWord(word);
  const label = line.trim().replace(/^\[|\]$/g, '').replace(/:\s*$/, '').replace(/\s+/g, ' ').trim();
  return { label, kind, number };
}
function kindOfWord(word: string): SectionKind {
  if (/^(couplet|strophe|verse|vers)$/.test(word)) return 'verse';
  if (/^(refrain|chorus|chœur|choeur)$/.test(word)) return 'chorus';
  if (/^(pont|bridge)$/.test(word)) return 'bridge';
  if (/^(pr[ée]-?refrain|pr[ée]-?chorus|pre-?chorus)$/.test(word)) return 'pre';
  if (/^(tag|coda)$/.test(word)) return 'tag';
  if (/^intro(duction)?$/.test(word)) return 'intro';
  if (/^(outro|finale?|fin)$/.test(word)) return 'outro';
  return 'other';
}

/** Codes courts acceptés pour une section dans un ordre (« C1, R, P » ou « V1, C, B »). */
export function shortCodes(section: { label: string; kind: SectionKind }, index: number): string[] {
  const n = /(\d+)\s*$/.exec(section.label)?.[1] ?? '';
  const codes: string[] = [];
  switch (section.kind) {
    case 'verse': codes.push(`V${n}`, `C${n}`, `S${n}`); break;
    case 'chorus': codes.push(`R${n}`, `C${n}`, `CH${n}`); break;
    case 'bridge': codes.push(`B${n}`, `P${n}`); break;
    case 'pre': codes.push(`PC${n}`, `PR${n}`, `PRE${n}`); break;
    case 'tag': codes.push(`T${n}`, `TAG${n}`); break;
    case 'intro': codes.push(`I${n}`, `INTRO${n}`); break;
    case 'outro': codes.push(`O${n}`, `OUTRO${n}`, `E${n}`); break;
    default: codes.push(`X${index + 1}`);
  }
  return codes;
}

/**
 * Résout les jetons d'un ordre vers les libellés réels des sections. La lettre « C » est ambiguë (Couplet en français,
 * Chorus en anglais) : on tranche selon le style des en-têtes du chant (« Couplet » → français).
 */
export function resolveOrder(tokens: string[], sections: { label: string; kind: SectionKind }[]): { order: string[]; unresolved: string[] } {
  const frenchStyle = sections.some((s) => /^(couplet|strophe|refrain|pont)/i.test(s.label));
  const order: string[] = []; const unresolved: string[] = [];
  for (const raw of tokens) {
    const tok = raw.trim(); if (!tok) continue;
    const exact = sections.find((s) => s.label.localeCompare(tok, undefined, { sensitivity: 'base' }) === 0);
    if (exact) { order.push(exact.label); continue; }
    const code = tok.toUpperCase().replace(/\s+/g, '');
    const candidates = sections.map((s, i) => ({ s, codes: shortCodes(s, i) })).filter((c) => c.codes.includes(code));
    let pick = candidates[0]?.s;
    if (candidates.length > 1 && /^C\d*$/.test(code)) pick = candidates.find((c) => c.s.kind === (frenchStyle ? 'verse' : 'chorus'))?.s ?? pick;
    if (pick) order.push(pick.label); else unresolved.push(tok);
  }
  return { order, unresolved };
}

export const splitLines = (s: string): string[] => s.replace(/\r\n?/g, '\n').split('\n');
const trimLines = (lines: string[]): string[] => { const out = lines.map((l) => l.replace(/\s+$/, '')); while (out.length && !out[0].trim()) out.shift(); while (out.length && !out[out.length - 1].trim()) out.pop(); return out; };

/** Découpe un bloc de paroles en sections (en-têtes reconnus ou sections automatiques « Couplet n »). */
export function sectionsFromLyrics(text: string): ParsedSection[] {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((b) => trimLines(b.split('\n'))).filter((b) => b.length);
  const sections: ParsedSection[] = []; let auto = 0; let pending: ParsedSection | null = null;
  for (const block of blocks) {
    const h = parseHeader(block[0]);
    if (h) {
      const s: ParsedSection = { label: h.label, kind: h.kind, lines: block.slice(1), slideBreaks: [] };
      sections.push(s); pending = s.lines.length ? null : s; // en-tête seul sur son bloc : le bloc suivant lui appartient
      continue;
    }
    if (pending) { pending.lines = block; pending = null; continue; }
    auto += 1; sections.push({ label: `Couplet ${auto}`, kind: 'verse', lines: block, slideBreaks: [] });
  }
  return sections.filter((s) => s.lines.length);
}

const META_RE = /^(titre|title|auteur|author|langue|language|lang|tonalit[ée]|key|copyright|droits|licence|license|ccli|licenseNumber|tags|mots-cl[ée]s)\s*[:=]\s*(.+)$/i;
function applyMeta(song: ParsedSong, key: string, value: string): boolean {
  const k = key.toLowerCase(); const v = value.trim(); if (!v) return true;
  if (['titre', 'title'].includes(k)) song.title = v;
  else if (['auteur', 'author'].includes(k)) song.author = v;
  else if (['langue', 'language', 'lang'].includes(k)) song.language = v.toLowerCase().slice(0, 8);
  else if (['tonalité', 'tonalite', 'key'].includes(k)) song.key = v;
  else if (k === 'copyright') song.copyright = v;
  else if (['licence', 'license', 'ccli', 'licensenumber'].includes(k)) song.licenseNumber = v;
  else if (['droits', 'rights', 'rightsstatus'].includes(k)) song.rightsStatus = parseRights(v);
  else if (['tags', 'mots-clés', 'mots-cles'].includes(k)) song.tags = v.replace(/^\[|\]$/g, '').split(/[,;]/).map((t) => t.trim()).filter(Boolean);
  else return false;
  return true;
}
function parseRights(v: string): RightsStatus {
  const s = v.toLowerCase();
  if (/origin/.test(s)) return 'original'; if (/public|domaine|domain/.test(s)) return 'public_domain'; if (/licen/.test(s)) return 'licensed'; return 'unknown';
}

/* ---------- TXT ---------- */

export function parseTxt(text: string, name = 'Sans titre'): ParseResult {
  const warnings: string[] = []; const song: ParsedSong = { title: baseName(name), sections: [] };
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((b) => trimLines(b.split('\n'))).filter((b) => b.length);
  if (!blocks.length) return { format: 'txt', songs: [], errors: ['Fichier vide.'], warnings };
  // Premier bloc : titre seul, ou métadonnées « Clé: valeur ».
  const first = blocks[0];
  if (!parseHeader(first[0])) {
    if (first.length === 1) { song.title = first[0].trim(); blocks.shift(); }
    else if (first.every((l) => META_RE.test(l))) { for (const l of first) { const m = META_RE.exec(l)!; applyMeta(song, m[1], m[2]); } blocks.shift(); }
    else if (META_RE.test(first[0]) && /^(titre|title)/i.test(first[0])) { for (const l of first) { const m = META_RE.exec(l); if (m) applyMeta(song, m[1], m[2]); else warnings.push(`Ligne de métadonnée ignorée : « ${l} »`); } blocks.shift(); }
  }
  song.sections = sectionsFromLyrics(blocks.map((b) => b.join('\n')).join('\n\n'));
  if (!song.sections.length) return { format: 'txt', songs: [], errors: ['Aucune parole trouvée.'], warnings };
  return { format: 'txt', songs: [song], errors: [], warnings };
}

/* ---------- Markdown + frontmatter YAML simple ---------- */

export function parseMarkdown(text: string, name = 'Sans titre'): ParseResult {
  const warnings: string[] = []; const errors: string[] = [];
  let body = text.replace(/\r\n?/g, '\n'); const song: ParsedSong = { title: baseName(name), sections: [] };
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (fm) {
    for (const line of fm[1].split('\n')) {
      const m = /^([\w-]+)\s*:\s*(.*)$/.exec(line.trim()); if (!m) { if (line.trim()) warnings.push(`Frontmatter : ligne ignorée « ${line.trim()} »`); continue; }
      const val = m[2].trim().replace(/^["']|["']$/g, '');
      if (!applyMeta(song, m[1], val)) warnings.push(`Frontmatter : clé inconnue « ${m[1]} »`);
    }
    body = body.slice(fm[0].length);
  }
  const lines = body.split('\n'); let orderTokens: string[] | undefined;
  let current: ParsedSection | null = null; let pendingBreak = false; let hasTitleHeading = false;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const h1 = /^#\s+(.+)$/.exec(line); if (h1) { if (!fm?.[1].match(/^title\s*:/m) && !hasTitleHeading) song.title = h1[1].trim(); hasTitleHeading = true; continue; }
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      const label = h2[1].trim();
      if (/^(ordre|order|s[ée]quence)$/i.test(label)) { current = null; orderTokens = []; continue; }
      const h = parseHeader(label); current = { label: h ? h.label : label, kind: h ? h.kind : 'other', lines: [], slideBreaks: [] }; song.sections.push(current); pendingBreak = false; continue;
    }
    if (orderTokens && !current) { if (line.trim()) orderTokens.push(...line.split(/[,\s→>-]+/)); continue; }
    if (!current) { if (line.trim()) warnings.push(`Texte hors section ignoré : « ${line.trim().slice(0, 40)} »`); continue; }
    if (!line.trim()) { if (current.lines.length) pendingBreak = true; continue; }
    if (pendingBreak) { current.slideBreaks.push(current.lines.length); pendingBreak = false; }
    current.lines.push(line.replace(/^\s*[-*]\s+/, ''));
  }
  song.sections = song.sections.filter((s) => s.lines.length || (warnings.push(`Section vide ignorée : « ${s.label} »`), false));
  if (orderTokens?.length) { const r = resolveOrder(orderTokens, song.sections); song.order = r.order; for (const u of r.unresolved) warnings.push(`Ordre : jeton inconnu « ${u} »`); }
  if (!song.sections.length) errors.push('Aucune section « ## » trouvée.');
  return { format: 'markdown', songs: errors.length ? [] : [song], errors, warnings };
}

/* ---------- CSV ---------- */

/** Analyseur CSV (RFC 4180 : guillemets, retours à la ligne dans les champs, séparateur , ou ;). */
export function parseCsvRows(text: string): string[][] {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const firstLine = src.split('\n')[0] ?? ''; const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = []; let field = ''; let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c; continue; }
    if (c === '"') { quoted = true; continue; }
    if (c === sep) { row.push(field); field = ''; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim()));
}

export function parseCsv(text: string): ParseResult {
  const rows = parseCsvRows(text); const errors: string[] = []; const warnings: string[] = [];
  if (rows.length < 2) return { format: 'csv', songs: [], errors: ['CSV vide ou sans ligne de données (en-tête attendu : title,author,language,lyrics).'], warnings };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iTitle = col(['title', 'titre']); const iAuthor = col(['author', 'auteur']); const iLang = col(['language', 'langue', 'lang']); const iLyrics = col(['lyrics', 'paroles', 'texte']);
  const iKey = col(['key', 'tonalite', 'tonalité']); const iCopy = col(['copyright']); const iLic = col(['license', 'licence', 'ccli']); const iTags = col(['tags']); const iRights = col(['rights', 'droits']);
  if (iTitle < 0 || iLyrics < 0) return { format: 'csv', songs: [], errors: ['Colonnes requises absentes : title et lyrics.'], warnings };
  const songs: ParsedSong[] = [];
  rows.slice(1).forEach((r, n) => {
    const title = (r[iTitle] ?? '').trim(); const lyrics = r[iLyrics] ?? '';
    if (!title) { warnings.push(`Ligne ${n + 2} : titre vide, ignorée.`); return; }
    const sections = sectionsFromLyrics(lyrics);
    if (!sections.length) { warnings.push(`Ligne ${n + 2} (« ${title} ») : paroles vides, ignorée.`); return; }
    const s: ParsedSong = { title, sections };
    if (iAuthor >= 0 && r[iAuthor]?.trim()) s.author = r[iAuthor].trim();
    if (iLang >= 0 && r[iLang]?.trim()) s.language = r[iLang].trim().toLowerCase();
    if (iKey >= 0 && r[iKey]?.trim()) s.key = r[iKey].trim();
    if (iCopy >= 0 && r[iCopy]?.trim()) s.copyright = r[iCopy].trim();
    if (iLic >= 0 && r[iLic]?.trim()) s.licenseNumber = r[iLic].trim();
    if (iRights >= 0 && r[iRights]?.trim()) s.rightsStatus = parseRights(r[iRights]);
    if (iTags >= 0 && r[iTags]?.trim()) s.tags = r[iTags].split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
    songs.push(s);
  });
  if (!songs.length) errors.push('Aucun chant exploitable dans le CSV.');
  return { format: 'csv', songs, errors, warnings };
}

/* ---------- OpenLyrics XML ---------- */

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e: string) => {
    const l = e.toLowerCase();
    if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'amp') return '&'; if (l === 'quot') return '"'; if (l === 'apos') return "'";
    if (l.startsWith('#x')) return String.fromCodePoint(parseInt(l.slice(2), 16));
    if (l.startsWith('#')) return String.fromCodePoint(parseInt(l.slice(1), 10));
    return m;
  });
}
const tagText = (xml: string, tag: string): string | undefined => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(xml); return m ? decodeEntities(m[1].replace(/<[^>]+>/g, '').trim()) : undefined; };
const attr = (tag: string, name: string): string | undefined => { const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag) ?? new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, 'i').exec(tag); return m ? decodeEntities(m[1]) : undefined; };

/** Libellé lisible à partir d'un nom OpenLyrics (v1 → Verse 1, c → Chorus, b → Bridge, p → Pre-chorus, t → Tag, i → Intro, e → Outro). */
export function openLyricsLabel(name: string): { label: string; kind: SectionKind } {
  const m = /^([a-z]+)(\d*)([a-z]?)$/i.exec(name.trim()); if (!m) return { label: name, kind: 'other' };
  const n = m[2] ? ` ${m[2]}` : ''; const sub = m[3] ? m[3].toUpperCase() : '';
  switch (m[1].toLowerCase()) {
    case 'v': return { label: `Verse${n}${sub}`, kind: 'verse' };
    case 'c': return { label: `Chorus${n}${sub}`, kind: 'chorus' };
    case 'b': return { label: `Bridge${n}${sub}`, kind: 'bridge' };
    case 'p': return { label: `Pre-chorus${n}${sub}`, kind: 'pre' };
    case 't': return { label: `Tag${n}${sub}`, kind: 'tag' };
    case 'i': return { label: `Intro${n}${sub}`, kind: 'intro' };
    case 'e': case 'o': return { label: `Outro${n}${sub}`, kind: 'outro' };
    default: return { label: name, kind: 'other' };
  }
}

export function parseOpenLyrics(xml: string, name = 'Sans titre'): ParseResult {
  const warnings: string[] = []; const errors: string[] = [];
  if (!/<song[\s>]/i.test(xml)) return { format: 'openlyrics', songs: [], errors: ['Élément <song> absent : ce n’est pas un fichier OpenLyrics.'], warnings };
  const song: ParsedSong = { title: tagText(xml, 'title') ?? baseName(name), sections: [] };
  const author = tagText(xml, 'author'); if (author) song.author = author;
  const copyright = tagText(xml, 'copyright'); if (copyright) song.copyright = copyright;
  const ccli = tagText(xml, 'ccliNo'); if (ccli) song.licenseNumber = ccli;
  const key = tagText(xml, 'key'); if (key) song.key = key;
  const themes = [...xml.matchAll(/<theme(?:\s[^>]*)?>([\s\S]*?)<\/theme>/gi)].map((m) => decodeEntities(m[1].trim())).filter(Boolean); if (themes.length) song.tags = themes;
  const songTag = /<song[^>]*>/i.exec(xml)?.[0] ?? ''; const xmlLang = attr(songTag, 'xml:lang'); if (xmlLang) song.language = xmlLang.slice(0, 2).toLowerCase();
  let firstLang: string | undefined;
  for (const vm of xml.matchAll(/<verse(\s[^>]*)?>([\s\S]*?)<\/verse>/gi)) {
    const open = `<verse${vm[1] ?? ''}>`; const vname = attr(open, 'name') ?? `v${song.sections.length + 1}`; const lang = attr(open, 'lang');
    if (lang) { if (!firstLang) { firstLang = lang; song.language ??= lang.slice(0, 2).toLowerCase(); } else if (lang !== firstLang) { warnings.push(`Strophe « ${vname} » en langue ${lang} ignorée (importez-la comme traduction séparée).`); continue; } }
    const { label, kind } = openLyricsLabel(vname);
    const section: ParsedSection = { label, kind, lines: [], slideBreaks: [] };
    const linesBlocks = [...vm[2].matchAll(/<lines(?:\s[^>]*)?>([\s\S]*?)<\/lines>/gi)].map((m) => m[1]);
    for (const block of linesBlocks) {
      const ls = block.replace(/<chord[^>]*\/?>/gi, '').replace(/<\/chord>/gi, '').replace(/<comment[^>]*>[\s\S]*?<\/comment>/gi, '').split(/<br\s*\/?>/i).map((l) => decodeEntities(l.replace(/<[^>]+>/g, '')).trim()).filter(Boolean);
      if (!ls.length) continue;
      if (section.lines.length) section.slideBreaks.push(section.lines.length); // chaque <lines> = une diapositive
      section.lines.push(...ls);
    }
    if (section.lines.length) song.sections.push(section); else warnings.push(`Strophe « ${vname} » vide ignorée.`);
  }
  const vo = tagText(xml, 'verseOrder');
  if (vo) { const r = resolveOrder(vo.split(/\s+/).map((t) => openLyricsLabel(t).label), song.sections); song.order = r.order; for (const u of r.unresolved) warnings.push(`verseOrder : « ${u} » inconnu.`); }
  if (!song.sections.length) errors.push('Aucune strophe <verse> avec du texte.');
  return { format: 'openlyrics', songs: errors.length ? [] : [song], errors, warnings };
}

/* ---------- PPTX textuel ---------- */

export function parsePptx(buf: Buffer, name = 'Sans titre'): ParseResult {
  const warnings: string[] = [];
  let files: Map<string, Buffer>;
  try { files = readZipFiles(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n) || n === 'docProps/core.xml'); } catch (e) { return { format: 'pptx', songs: [], errors: [(e as Error).message], warnings }; }
  const slides = [...files.keys()].filter((n) => n.startsWith('ppt/slides/')).sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  if (!slides.length) return { format: 'pptx', songs: [], errors: ['Aucune diapositive (ppt/slides/slideN.xml) dans ce fichier.'], warnings };
  const core = files.get('docProps/core.xml')?.toString('utf8'); const docTitle = core ? tagText(core, 'dc:title') : undefined;
  const song: ParsedSong = { title: docTitle || baseName(name), sections: [] };
  slides.forEach((f, i) => {
    const xml = files.get(f)!.toString('utf8');
    // Chaque paragraphe <a:p> devient une ligne ; les segments <a:t> d'un même paragraphe sont concaténés.
    const lines: string[] = [];
    for (const p of xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)) {
      const text = [...p[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => decodeEntities(m[1])).join('').trim();
      if (text) lines.push(text);
    }
    if (lines.length) song.sections.push({ label: `Diapo ${i + 1}`, kind: 'other', lines, slideBreaks: [] }); else warnings.push(`Diapositive ${i + 1} sans texte ignorée.`);
  });
  if (!song.sections.length) return { format: 'pptx', songs: [], errors: ['Aucun texte dans les diapositives.'], warnings };
  warnings.push('PPTX : les diapositives sont importées telles quelles (sections « Diapo N ») ; renommez-les dans l’éditeur.');
  return { format: 'pptx', songs: [song], errors: [], warnings };
}

/* ---------- Détection et point d'entrée ---------- */

export function detectFormat(name: string, data: Buffer): ImportFormat {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (data.length >= 2 && data[0] === 0x50 && data[1] === 0x4b) return 'pptx';
  if (ext === 'pptx') return 'pptx';
  if (ext === 'xml' || ext === 'ol') return 'openlyrics';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'csv') return 'csv';
  if (ext === 'txt') { const head = data.subarray(0, 2048).toString('utf8'); if (/^---\n/.test(head) || /^##\s/m.test(head)) return 'markdown'; return 'txt'; }
  const head = data.subarray(0, 4096).toString('utf8').replace(/^﻿/, '');
  if (/^\s*<\?xml/.test(head) || /<song[\s>]/.test(head)) return 'openlyrics';
  if (/^---\n/.test(head) || /^##\s/m.test(head)) return 'markdown';
  const firstLine = head.split('\n')[0] ?? ''; if (/(^|[,;])\s*(title|titre)\s*([,;]|$)/i.test(firstLine) && /(^|[,;])\s*(lyrics|paroles)\s*([,;]|$)/i.test(firstLine)) return 'csv';
  return 'txt';
}

export function parseSongFile(name: string, data: Buffer, format?: ImportFormat): ParseResult {
  const fmt = format ?? detectFormat(name, data);
  const text = () => data.toString('utf8').replace(/^﻿/, '');
  switch (fmt) {
    case 'pptx': return parsePptx(data, name);
    case 'openlyrics': return parseOpenLyrics(text(), name);
    case 'markdown': return parseMarkdown(text(), name);
    case 'csv': return parseCsv(text());
    default: return parseTxt(text(), name);
  }
}

export function baseName(name: string): string { return name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Sans titre'; }

/** Clé de dédoublonnage : titre normalisé (sans accents ni ponctuation) + deux premières lignes. */
export function normalizeText(s: string): string { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
export function duplicateKey(song: { title: string; sections: { lines: string[] }[] }): { title: string; head: string } {
  const lines = song.sections.flatMap((s) => s.lines).filter((l) => l.trim()).slice(0, 2);
  return { title: normalizeText(song.title), head: normalizeText(lines.join(' ')) };
}

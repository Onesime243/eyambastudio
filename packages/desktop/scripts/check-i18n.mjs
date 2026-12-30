#!/usr/bin/env node
/**
 * Contrôle i18n de l'interface opérateur (packages/desktop) :
 *  (a) fr/<module>.json et en/<module>.json ont exactement les mêmes clés ;
 *  (b) chaque clé utilisée dans le code (`t('module.cle')`, ternaires de clés, préfixes dynamiques t(`module.x.${y}`))
 *      existe dans le dictionnaire français ; les préfixes dynamiques doivent figurer dans DYNAMIC_PREFIXES ;
 *  (c) littéraux suspects dans les composants : texte accentué hors commentaires, phrase en texte JSX, attributs
 *      title / placeholder / aria-label / alt / label codés en dur.
 * Sortie : liste des problèmes, code de retour 1 s'il y en a. Les clés définies mais jamais utilisées sont signalées
 * à titre indicatif (pas une erreur : certaines sont composées dynamiquement).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const I18N = join(SRC, 'i18n');
const LOCALES = ['fr', 'en'];

/** Préfixes autorisés pour les appels dynamiques t(`prefix${expr}`) : le préfixe doit exister dans les dictionnaires. */
const DYNAMIC_PREFIXES = [
  'common.role.', 'common.nav.', 'common.auth.feature.', 'common.status.', 'common.home.check.', 'common.settings.tab.',
  'engine.scenes.preset.', 'cameras.kind.', 'cameras.status.', 'broadcast.platform.', 'broadcast.orientation.', 'broadcast.relay.mode.',
  'media.kind.', 'recordings.status.', 'services.type.', 'services.status.', 'songs.kind.', 'songs.rights.', 'songs.',
  'bible.nav.', 'bible.edition.', 'settings.displays.role.',
];
/** Appels t(<variable>) acceptés : la clé vient d'une structure (ex. stateBadge().key). */
const VARIABLE_CALLS = ['s.key', 'b.key', 'badge.key', 'x.key'];
/** Textes JSX en dur tolérés : noms propres, identifiants techniques. */
const ALLOWED_TEXT = ['Mission Charismatique Les Affranchis', 'Onesime Mbulayi', 'OBS Studio (GPL-2.0), FFmpeg', 'AGPL-3.0-only', 'EYAMBASTUDIO', 'PGM / PVW', 'H.264 / AAC', 'h264 / aac'];

const errors = []; const infos = [];
const err = (file, line, msg) => errors.push(`${relative(ROOT, file)}:${line}: ${msg}`);

/* ---------- (a) dictionnaires ---------- */
const dicts = Object.fromEntries(LOCALES.map((l) => [l, {}]));
const keysByModule = {};
for (const locale of LOCALES) {
  const dir = join(I18N, locale);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const mod = basename(f, '.json'); let json;
    try { json = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (e) { err(join(dir, f), 1, `JSON invalide : ${e.message}`); continue; }
    keysByModule[mod] ??= {}; keysByModule[mod][locale] = new Set(Object.keys(json));
    for (const [k, v] of Object.entries(json)) {
      if (typeof v !== 'string') err(join(dir, f), 1, `valeur non textuelle pour « ${k} »`);
      if (!v.trim()) err(join(dir, f), 1, `valeur vide pour « ${k} »`);
      dicts[locale][`${mod}.${k}`] = v;
    }
  }
}
for (const [mod, per] of Object.entries(keysByModule)) {
  for (const locale of LOCALES) if (!per[locale]) err(join(I18N, locale, `${mod}.json`), 1, `module absent en ${locale}`);
  const [a, b] = LOCALES.map((l) => per[l] ?? new Set());
  for (const k of a) if (!b.has(k)) err(join(I18N, 'en', `${mod}.json`), 1, `clé manquante en anglais : ${mod}.${k}`);
  for (const k of b) if (!a.has(k)) err(join(I18N, 'fr', `${mod}.json`), 1, `clé manquante en français : ${mod}.${k}`);
  // mêmes variables {x} des deux côtés
  for (const k of a) if (b.has(k)) {
    const vars = (l) => new Set((dicts[l][`${mod}.${k}`].match(/\{\w+\}/g) ?? []).sort());
    const va = [...vars('fr')].join(','), vb = [...vars('en')].join(',');
    if (va !== vb) err(join(I18N, 'en', `${mod}.json`), 1, `variables différentes pour ${mod}.${k} : fr {${va}} / en {${vb}}`);
  }
}
const allKeys = new Set(Object.keys(dicts.fr));

/* ---------- parcours des sources ---------- */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name); const st = statSync(p);
    if (st.isDirectory()) { if (p !== I18N) walk(p, out); continue; }
    const ext = extname(name);
    if (!['.ts', '.tsx'].includes(ext) || name.endsWith('.d.ts') || /\.test\.tsx?$/.test(name)) continue;
    out.push(p);
  }
  return out;
}
const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;
/** Retire les commentaires (blocs, lignes « // », fins de ligne «  // … ») en conservant les numéros de ligne. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, (m) => ' '.repeat(m.length))
    .replace(/[ \t]\/\/ .*$/gm, (m) => ' '.repeat(m.length));
}
/** Argument complet d'un appel ouvert à `start` (index juste après la parenthèse ouvrante), parenthèses et chaînes équilibrées. */
function callArg(src, start) {
  let depth = 1; let i = start; let q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '\'' || c === '"' || c === '`') { q = c; continue; }
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') { depth--; if (depth === 0) return src.slice(start, i); }
  }
  return src.slice(start);
}

const used = new Set();
for (const file of walk(SRC)) {
  const raw = readFileSync(file, 'utf8'); const src = stripComments(raw);
  /* (b) appels t(...) */
  const re = /(?<![\w.$])(t|tr)\(/g; let m; // `tr` : alias de `t` importé hors hook (helpers non-React)
  while ((m = re.exec(src))) {
    const arg = callArg(src, m.index + m[0].length); const line = lineOf(src, m.index);
    const firstArg = arg.split(/,(?![^(]*\))/)[0].trim();
    const lit = /^(['"])([^'"]+)\1$/.exec(firstArg);
    const tpl = /^`([^`$]*)\$\{/.exec(firstArg);
    const tplStatic = /^`([^`$]+)`$/.exec(firstArg);
    if (lit) { used.add(lit[2]); if (!allKeys.has(lit[2])) err(file, line, `clé inconnue : ${lit[2]}`); continue; }
    if (tplStatic) { used.add(tplStatic[1]); if (!allKeys.has(tplStatic[1])) err(file, line, `clé inconnue : ${tplStatic[1]}`); continue; }
    if (tpl) {
      const prefix = tpl[1];
      if (!DYNAMIC_PREFIXES.includes(prefix)) err(file, line, `préfixe dynamique non déclaré dans DYNAMIC_PREFIXES : ${prefix}`);
      else { let any = false; for (const k of allKeys) if (k.startsWith(prefix)) { any = true; used.add(k); } if (!any) err(file, line, `aucune clé ne commence par ${prefix}`); }
      continue;
    }
    const literals = [...firstArg.matchAll(/'([a-z]+\.[A-Za-z0-9_.]+)'/g)].map((x) => x[1]);
    if (literals.length) { for (const k of literals) { used.add(k); if (!allKeys.has(k)) err(file, line, `clé inconnue : ${k}`); } continue; }
    if (!VARIABLE_CALLS.includes(firstArg)) err(file, line, `appel t() non analysable : t(${firstArg})`);
  }
  /* (c) littéraux suspects */
  const accent = /[àâäçéèêëîïôöûùüÿœÀÂÄÇÉÈÊËÎÏÔÖÛÙÜŸŒ]/;
  src.split('\n').forEach((l, i) => { if (accent.test(l)) err(file, i + 1, `texte accentué en dur : ${l.trim().slice(0, 100)}`); });
  if (file.endsWith('.tsx')) {
    const phrase = /[A-Za-z]{2,}[  ][A-Za-z]{2,}/;
    const allowed = (s) => ALLOWED_TEXT.some((a) => s.includes(a));
    // texte entre une fin de balise (ou une expression `{…}`) et la balise / expression suivante ; on écarte ce qui ressemble à du code
    const textRe = /(?<![=\-])[>}]([^<>{}]+)(?=[<{])/g; const codeLike = /[;=()'"\n`]/;
    while ((m = textRe.exec(src))) { const s = m[1].trim(); if (s && !codeLike.test(m[1]) && phrase.test(s) && !allowed(s)) err(file, lineOf(src, m.index), `texte JSX en dur : « ${s.slice(0, 80)} »`); }
    const attrRe = /\b(title|placeholder|aria-label|alt|label)=(["'])([^"']*)\2/g;
    while ((m = attrRe.exec(src))) { const s = m[3]; if (s && (phrase.test(s) || accent.test(s)) && !allowed(s)) err(file, lineOf(src, m.index), `attribut ${m[1]} en dur : « ${s.slice(0, 80)} »`); }
  }
}

/* ---------- clés jamais référencées (indicatif) ---------- */
const unused = [...allKeys].filter((k) => !used.has(k)).sort();
if (unused.length) infos.push(`${unused.length} clé(s) définie(s) mais non référencée(s) statiquement : ${unused.join(', ')}`);

const nModules = Object.keys(keysByModule).length;
console.log(`i18n : ${nModules} module(s), ${allKeys.size} clé(s) fr, ${Object.keys(dicts.en).length} clé(s) en, ${used.size} clé(s) référencée(s).`);
for (const i of infos) console.log(`info : ${i}`);
if (errors.length) { console.error(`\n${errors.length} problème(s) :`); for (const e of errors) console.error(' - ' + e); process.exit(1); }
console.log('OK : dictionnaires alignés, clés résolues, aucun littéral suspect.');

#!/usr/bin/env node
/* Construit les guides illustrés (FR et EN) : captures d'écran -> HTML -> PDF cliquable.
 *   node scripts/docs/build-guide.mjs [--capture] [--lang fr,en]
 * Prérequis pour --capture : service local (port 8750) et interface (port 8760) démarrés avec les données de démonstration
 * (`pnpm demo:seed` puis `pnpm dev:desktop` ou `pnpm server start --mode dev` + `pnpm --filter @eyamba/desktop dev`).
 * Sans --capture, les images déjà présentes dans docs/guide/img/<lang>/ sont utilisées. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const capture = args.includes('--capture');
const langs = (args.includes('--lang') ? args[args.indexOf('--lang') + 1] : 'fr,en').split(',');
const uiUrl = process.env.EYAMBA_UI_URL || 'http://127.0.0.1:8760/';
const electron = path.join(root, 'packages/desktop/node_modules/.bin/electron');
const tools = path.join(root, 'scripts/docs/electron-tools.cjs');
const guideDir = path.join(root, 'docs/guide');
const buildDir = path.join(guideDir, 'build');
fs.mkdirSync(buildDir, { recursive: true });

const TITLES = { fr: 'Eyambastudio — Guide complet (français)', en: 'Eyambastudio — Complete guide (English)' };
const FILES = { fr: 'Eyambastudio_Guide_FR.pdf', en: 'Eyambastudio_Guide_EN.pdf' };

function run(cmd, a, opts = {}) { return execFileSync(cmd, a, { stdio: 'inherit', env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' }, ...opts }); }

for (const lang of langs) {
  const imgDir = path.join(guideDir, 'img', lang);
  if (capture) {
    fs.rmSync(imgDir, { recursive: true, force: true }); fs.mkdirSync(imgDir, { recursive: true });
    run(electron, [tools, 'capture', uiUrl, imgDir, lang, 'dark']);
    // Réduction à 1440 px de large (les captures sont en 2x sur écran Retina) pour limiter la taille du dépôt et des PDF.
    if (process.platform === 'darwin') for (const f of fs.readdirSync(imgDir)) execFileSync('sips', ['--resampleWidth', '1440', path.join(imgDir, f)], { stdio: 'ignore' });
  }
  const md = path.join(guideDir, `guide_${lang}.md`);
  const html = path.join(buildDir, `guide_${lang}.html`);
  // Markdown -> HTML (python-markdown : table des matières, tableaux, blocs de code, listes de définitions).
  const py = `
import markdown, sys, re, pathlib
src = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
body = markdown.markdown(src, extensions=['toc', 'tables', 'fenced_code', 'attr_list', 'sane_lists', 'md_in_html'], extension_configs={'toc': {'toc_depth': '1-3', 'title': sys.argv[4]}})
tpl = pathlib.Path(sys.argv[3]).read_text(encoding='utf-8')
pathlib.Path(sys.argv[2]).write_text(tpl.replace('{{TITLE}}', sys.argv[5]).replace('{{LANG}}', sys.argv[6]).replace('{{BODY}}', body), encoding='utf-8')
`;
  run('python3', ['-I', '-c', py, md, html, path.join(guideDir, 'template.html'), lang === 'fr' ? 'Sommaire' : 'Contents', TITLES[lang], lang]);
  // Les images sont référencées relativement au dossier docs/guide : on copie le HTML à côté pour l'impression.
  const printable = path.join(guideDir, `.print_${lang}.html`);
  fs.copyFileSync(html, printable);
  const pdf = path.join(guideDir, FILES[lang]);
  try { run(electron, [tools, 'pdf', printable, pdf]); } finally { fs.rmSync(printable, { force: true }); }
  // Plan (signets) et métadonnées : Chromium n'écrit pas de plan, on le reconstruit depuis le sommaire HTML.
  run('python3', ['-I', path.join(root, 'scripts/docs/add_outline.py'), html, pdf, TITLES[lang], 'Mission Charismatique Les Affranchis — Mica Church · Onesime Mbulayi']);
}
console.log('Guides construits dans docs/guide/');

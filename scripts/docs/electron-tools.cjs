/* Outils de documentation pilotés par Electron (aucune dépendance supplémentaire).
 *   electron scripts/docs/electron-tools.cjs capture <url-ui> <dossier-sortie> <locale> [theme]
 *       -> ouvre l'interface, se connecte avec le compte démo, parcourt les écrans listés dans SHOTS et enregistre des PNG.
 *   electron scripts/docs/electron-tools.cjs pdf <entrée.html> <sortie.pdf>
 *       -> imprime un HTML en PDF A4 avec plan (signets) et liens cliquables.
 * Usage prévu : scripts/docs/build-guide.mjs. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const [mode, a1, a2, a3, a4] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Liste des captures : nom de fichier, route (hash), clic optionnel sur un bouton (texte, insensible à la casse), thème optionnel. */
const SHOTS = [
  { name: '01_connexion', route: '/', beforeLogin: true },
  { name: '01b_recuperation', route: '/', beforeLogin: true, clickSelector: '.auth-card .link-btn' },
  { name: '02_accueil', route: '/' },
  { name: '02b_accueil_clair', route: '/', theme: 'light' },
  { name: '03_cultes', route: '/services' },
  { name: '04_bible', route: '/bible' },
  { name: '05_chants', route: '/songs' },
  { name: '06_medias', route: '/media' },
  { name: '07_cameras', route: '/cameras' },
  { name: '08_regie', route: '/control' },
  { name: '09_diffusion', route: '/broadcast' },
  { name: '10_enregistrements', route: '/recordings' },
  { name: '11_param_eglise', route: '/settings/church' },
  { name: '12_param_comptes', route: '/settings/users' },
  { name: '13_param_ecrans', route: '/settings/displays' },
  { name: '14_param_moteur', route: '/settings/engine' },
  { name: '15_param_reseau', route: '/settings/network' },
  { name: '16_param_sauvegardes', route: '/settings/backups' },
  { name: '17_param_journal', route: '/settings/audit' },
  { name: '18_param_apparence', route: '/settings/appearance' },
  { name: '19_a_propos', route: '/settings/about' },
];

async function capture(uiUrl, outDir, locale, theme = 'dark') {
  fs.mkdirSync(outDir, { recursive: true });
  const win = new BrowserWindow({ width: 1440, height: 900, show: true, focusable: false, webPreferences: { backgroundThrottling: false, partition: `docs-${Date.now()}` } }); // session en mémoire : aucun cookie conservé
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const waitFor = async (selector, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(`!!document.querySelector(${JSON.stringify(selector)})`)) return true; await sleep(150); } throw new Error(`attente dépassée : ${selector}`); };
  const shot = async (name) => { await sleep(700); const img = await wc.capturePage(); fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG()); console.log('capture', name); };

  await win.loadURL(uiUrl + '#/');
  await js(`localStorage.setItem('eyamba.locale', ${JSON.stringify(locale)}); localStorage.setItem('eyamba.theme', ${JSON.stringify(theme)}); sessionStorage.removeItem('eyamba.token');`);
  // Rechargement complet (un loadURL identique serait traité comme une navigation de fragment, sans relire localStorage).
  await new Promise((r) => { wc.once('did-finish-load', r); wc.reloadIgnoringCache(); });
  await waitFor('.auth-card, .shell');

  // Pont de bureau simulé pour illustrer la récupération de compte (le jeton hôte vient du dossier de données de démonstration).
  if (process.env.EYAMBA_DOC_HOST_TOKEN) await js(`window.eyamba = { info: async () => ({ hostToken: ${JSON.stringify(process.env.EYAMBA_DOC_HOST_TOKEN)} }) }; undefined`);
  for (const s of SHOTS.filter((x) => x.beforeLogin)) {
    if (s.clickSelector) { await js(`document.querySelector(${JSON.stringify(s.clickSelector)})?.click(); undefined`); await sleep(900); }
    await shot(s.name);
    if (s.clickSelector) { await js(`document.querySelector('.modal-backdrop .btn.ghost, .modal-backdrop .btn')?.click(); undefined`); await sleep(400); }
  }

  // Connexion avec le compte de démonstration (données locales uniquement).
  const user = process.env.EYAMBA_DOC_USER || 'admin'; const pass = process.env.EYAMBA_DOC_PASS || 'demo-admin-2026';
  await js(`(() => { const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    const inputs = document.querySelectorAll('.auth-card input'); set(inputs[0], ${JSON.stringify(user)}); set(inputs[1], ${JSON.stringify(pass)}); })()`);
  await sleep(200);
  await js(`document.querySelector('.auth-card button[type=submit]').click()`);
  await waitFor('.shell');

  for (const s of SHOTS.filter((x) => !x.beforeLogin)) {
    if (s.theme) await js(`localStorage.setItem('eyamba.theme', ${JSON.stringify(s.theme)}); document.documentElement.dataset.theme = ${JSON.stringify(s.theme)}; document.documentElement.style.colorScheme = ${JSON.stringify(s.theme)};`);
    await js(`location.hash = ${JSON.stringify('#' + s.route)}`);
    await sleep(900);
    if (s.click) await js(`(() => { const b = [...document.querySelectorAll('button, a')].find((x) => x.textContent.trim().toLowerCase().includes(${JSON.stringify(s.click.toLowerCase())})); if (b) b.click(); })()`);
    await shot(s.name);
    if (s.theme) await js(`localStorage.setItem('eyamba.theme', ${JSON.stringify(theme)}); document.documentElement.dataset.theme = ${JSON.stringify(theme)}; document.documentElement.style.colorScheme = ${JSON.stringify(theme)};`);
  }
  win.close();
}

async function pdf(input, output) {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.resolve(input));
  await sleep(800);
  const data = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, generateDocumentOutline: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 }, displayHeaderFooter: false });
  fs.writeFileSync(output, data);
  console.log('pdf', output, Math.round(data.length / 1024), 'Ko');
  win.close();
}

app.whenReady().then(async () => {
  try {
    if (mode === 'capture') await capture(a1, a2, a3 || 'fr', a4 || 'dark');
    else if (mode === 'pdf') await pdf(a1, a2);
    else throw new Error('mode inconnu : capture | pdf');
    app.exit(0);
  } catch (e) { console.error(e); app.exit(1); }
});

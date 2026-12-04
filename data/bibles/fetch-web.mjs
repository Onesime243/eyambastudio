#!/usr/bin/env node
/**
 * Récupération manuelle de la World English Bible (WEB) depuis eBible.org et import dans Eyambastudio.
 *
 * À exécuter VOLONTAIREMENT par l'opérateur, le service local étant démarré :
 *   node data/bibles/fetch-web.mjs [--url URL_ZIP] [--server http://127.0.0.1:8750] [--token JETON] [--id en-web] [--yes]
 *
 * Ce que fait le script, dans l'ordre :
 *  1. télécharge l'archive USFM (par défaut https://ebible.org/Scriptures/engwebp_usfm.zip — identifiant et URL à confirmer sur ebible.org) ;
 *  2. lit l'archive sans dépendance (zip « stored » ou « deflate ») et AFFICHE la notice de droits (copr.htm / README) ;
 *  3. vérifie que la notice mentionne le domaine public (« public domain ») et demande une confirmation explicite ;
 *  4. concatène les fichiers USFM et les envoie à l'API locale (POST /api/v1/bibles/import, multipart) avec les métadonnées.
 * Rien n'est exécuté depuis l'archive ; aucune donnée n'est envoyée ailleurs que vers eBible.org (téléchargement) et le service local.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline/promises';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const URL_ZIP = opt('--url', 'https://ebible.org/Scriptures/engwebp_usfm.zip');
const SERVER = opt('--server', process.env.EYAMBA_SERVER ?? 'http://127.0.0.1:8750');
const EDITION_ID = opt('--id', 'en-web');
const MAX_BYTES = 100 * 1024 * 1024;
const AUTO_YES = args.includes('--yes');

function defaultDataDir() {
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Eyambastudio');
  if (process.platform === 'win32') return path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Eyambastudio');
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, '.local', 'share'), 'eyambastudio');
}

/** Lecteur ZIP minimal : répertoire central → entrées { name, data }. ZIP64 non pris en charge (inutile ici). */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('archive ZIP invalide (fin de répertoire central introuvable)');
  const count = buf.readUInt16LE(eocd + 10); let off = buf.readUInt32LE(eocd + 16); const entries = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('entrée de répertoire central invalide');
    const method = buf.readUInt16LE(off + 10); const csize = buf.readUInt32LE(off + 20); const usize = buf.readUInt32LE(off + 24);
    const n = buf.readUInt16LE(off + 28); const m = buf.readUInt16LE(off + 30); const c = buf.readUInt16LE(off + 32); const local = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + n);
    const ln = buf.readUInt16LE(local + 26); const lm = buf.readUInt16LE(local + 28); const start = local + 30 + ln + lm;
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (data === null) console.warn(`  (entrée ${name} : méthode de compression ${method} non prise en charge, ignorée)`);
    else if (data.length !== usize) console.warn(`  (entrée ${name} : taille inattendue)`);
    if (data) entries.push({ name, data });
    off += 46 + n + m + c;
  }
  return entries;
}

const stripHtml = (s) => s.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/h\d>|<\/li>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();

async function resolveToken(rl) {
  if (opt('--token')) return opt('--token');
  if (process.env.EYAMBA_TOKEN) return process.env.EYAMBA_TOKEN;
  const hostTokenFile = path.join(process.env.EYAMBA_DATA_DIR ?? defaultDataDir(), 'host.token');
  try { const t = fs.readFileSync(hostTokenFile, 'utf8').trim(); if (t) { console.log(`Jeton du poste de régie lu dans ${hostTokenFile}.`); return t; } } catch { /* pas de jeton hôte : connexion par compte */ }
  const username = await rl.question('Identifiant Eyambastudio (compte avec la permission bibles.import) : ');
  const password = await rl.question('Mot de passe (saisie visible) : ');
  const r = await fetch(`${SERVER}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, client: 'fetch-web.mjs' }) });
  if (!r.ok) throw new Error(`connexion refusée (${r.status})`);
  return (await r.json()).token;
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`Téléchargement de ${URL_ZIP} …`);
    const res = await fetch(URL_ZIP, { headers: { 'user-agent': 'eyambastudio-fetch-web/1.0' } });
    if (!res.ok) throw new Error(`téléchargement impossible (${res.status} ${res.statusText}) — vérifiez l'URL sur https://ebible.org/`);
    const zipBuf = Buffer.from(await res.arrayBuffer());
    if (zipBuf.length > MAX_BYTES) throw new Error('archive trop volumineuse');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-web-')); fs.writeFileSync(path.join(tmp, 'archive.zip'), zipBuf);
    console.log(`Archive reçue (${(zipBuf.length / 1048576).toFixed(1)} Mo), copie dans ${tmp}`);
    const entries = readZip(zipBuf);
    const usfm = entries.filter((e) => /\.(usfm|sfm)$/i.test(e.name)).sort((a, b) => a.name.localeCompare(b.name));
    if (!usfm.length) throw new Error('aucun fichier USFM dans l\'archive');
    const notice = entries.find((e) => /copr\.htm$/i.test(e.name)) ?? entries.find((e) => /(copyright|licen[cs]e|readme)/i.test(e.name));
    const noticeText = notice ? stripHtml(notice.data.toString('utf8')) : '';
    console.log('\n================ NOTICE DE DROITS (extraite de l\'archive) ================');
    console.log(noticeText || '(aucune notice trouvée dans l\'archive : vérifiez les droits sur ebible.org avant de continuer)');
    console.log('===========================================================================\n');
    const publicDomain = /public\s+domain/i.test(noticeText);
    console.log(publicDomain ? 'La notice mentionne « public domain ».' : 'ATTENTION : la notice ne mentionne pas « public domain ».');
    let rights = 'unknown'; let verifiedAt;
    const answer = AUTO_YES && publicDomain ? 'oui' : (await rl.question('Confirmez-vous, après lecture, que cette notice autorise la projection en assemblée, la diffusion et le stockage hors ligne ? (oui/non) ')).trim().toLowerCase();
    if (answer === 'oui' || answer === 'o' || answer === 'yes' || answer === 'y') { rights = 'true'; verifiedAt = new Date().toISOString(); }
    else {
      const anyway = (await rl.question('Importer quand même avec des droits INCONNUS (avertissement à chaque projection) ? (oui/non) ')).trim().toLowerCase();
      if (!(anyway === 'oui' || anyway === 'o' || anyway === 'yes' || anyway === 'y')) { console.log('Import annulé.'); return; }
    }
    const token = await resolveToken(rl);
    const combined = Buffer.concat(usfm.flatMap((e) => [e.data, Buffer.from('\n')]));
    console.log(`${usfm.length} fichier(s) USFM, ${(combined.length / 1048576).toFixed(1)} Mo → import dans ${SERVER} (édition ${EDITION_ID}) …`);
    const fd = new FormData();
    fd.append('editionId', EDITION_ID); fd.append('title', 'World English Bible'); fd.append('abbreviation', 'WEB'); fd.append('language', 'en'); fd.append('format', 'usfm');
    fd.append('source', `eBible.org — ${URL_ZIP}`); fd.append('license', publicDomain ? 'Public domain (notice eBible.org lue le ' + new Date().toISOString().slice(0, 10) + ')' : 'Voir notice eBible.org');
    fd.append('attribution', 'World English Bible (WEB) — public domain, eBible.org');
    fd.append('projectionAllowed', rights); fd.append('broadcastAllowed', rights); fd.append('offlineAllowed', rights); if (verifiedAt) fd.append('verifiedAt', verifiedAt);
    fd.append('file', new Blob([combined]), 'web.usfm');
    const r = await fetch(`${SERVER}/api/v1/bibles/import`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-eyamba-client': 'fetch-web.mjs' }, body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(`import refusé : ${data?.error?.code} — ${data?.error?.message}`);
    console.log(`Import terminé : ${data.verseCount} versets, ${data.bookCount} livres, ${data.report.warnings.length} avertissement(s), ${data.report.unknownBooks.length} livre(s) inconnu(s) ignoré(s).`);
    if (data.report.warnings.length) console.log('Premiers avertissements :\n  ' + data.report.warnings.slice(0, 10).join('\n  '));
    console.log(`Statut : ${data.edition.status} ; droits de projection : ${data.edition.projectionAllowed}.`);
    fs.rmSync(tmp, { recursive: true, force: true });
  } finally { rl.close(); }
}

main().catch((e) => { console.error(`Erreur : ${e.message}`); process.exit(1); });

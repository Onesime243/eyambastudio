#!/usr/bin/env node
/**
 * Test fumée de l'application empaquetée (après `pnpm dist:mac` / `dist:win` / `dist:linux`) :
 * lance l'exécutable non signé de packages/desktop/release/<plateforme>-unpacked avec un dossier de données temporaire
 * et des ports dédiés, vérifie /api/v1/system (JSON), / (UI compilée) et /cam/ (PWA caméra), puis ferme l'application
 * et s'assure que le service local s'est arrêté avec elle.
 * Variables : EYAMBA_SMOKE_HTTP (8890), EYAMBA_SMOKE_HTTPS (8891), EYAMBA_SMOKE_RTMP (19460), EYAMBA_SMOKE_APP (chemin de l'exécutable).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE = path.join(ROOT, 'packages', 'desktop', 'release');
const HTTP = Number(process.env.EYAMBA_SMOKE_HTTP ?? 8890), HTTPS = Number(process.env.EYAMBA_SMOKE_HTTPS ?? 8891), RTMP = Number(process.env.EYAMBA_SMOKE_RTMP ?? 19460);
const BASE = `http://127.0.0.1:${HTTP}`;

function findApp() {
  if (process.env.EYAMBA_SMOKE_APP) return process.env.EYAMBA_SMOKE_APP;
  const candidates = process.platform === 'darwin'
    ? [`mac-${process.arch}`, 'mac', 'mac-universal'].map((d) => path.join(RELEASE, d, 'Eyambastudio.app', 'Contents', 'MacOS', 'Eyambastudio'))
    : process.platform === 'win32' ? [path.join(RELEASE, 'win-unpacked', 'Eyambastudio.exe')] : [path.join(RELEASE, 'linux-unpacked', 'eyambastudio')];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error(`Exécutable empaqueté introuvable :\n${candidates.join('\n')}`);
  return found;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(p) { try { const r = await fetch(`${BASE}${p}`, { signal: AbortSignal.timeout(3000) }); return { status: r.status, text: await r.text() }; } catch (e) { return { status: 0, text: String(e) }; } }
const fail = (m) => { console.error(`[smoke] ÉCHEC : ${m}`); process.exitCode = 1; };

async function main() {
  if ((await get('/api/v1/system')).status) throw new Error(`le port ${HTTP} est déjà occupé : choisissez EYAMBA_SMOKE_HTTP`);
  const app = findApp();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-smoke-'));
  console.log(`[smoke] application : ${app}\n[smoke] données : ${dataDir}\n[smoke] ports : HTTP ${HTTP}, HTTPS ${HTTPS}, RTMP ${RTMP}`);
  const env = { ...process.env, EYAMBA_DATA_DIR: dataDir, EYAMBA_HTTP_PORT: String(HTTP), EYAMBA_HTTPS_PORT: String(HTTPS), EYAMBA_RTMP_PORT: String(RTMP) };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(app, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; process.stdout.write(`  | ${d}`); }); child.stderr.on('data', (d) => { out += d; process.stderr.write(`  | ${d}`); });
  let exited = null; child.on('exit', (code, sig) => { exited = { code, sig }; });

  let sys = null;
  for (let i = 0; i < 200 && !exited; i++) { const r = await get('/api/v1/system'); if (r.status === 200) { sys = r; break; } await sleep(250); }
  if (!sys) { fail(`le service local ne répond pas sur ${BASE} (sortie : ${exited ? JSON.stringify(exited) : 'en cours'})`); }
  else {
    const j = JSON.parse(sys.text);
    console.log(`[smoke] GET /api/v1/system → ${sys.status} ${JSON.stringify({ name: j.name, version: j.version, mode: j.mode, needsSetup: j.needsSetup, vaultProvider: j.vaultProvider })}`);
    if (j.name !== 'Eyambastudio' || j.mode !== 'prod') fail('réponse /api/v1/system inattendue (nom ou mode)');
    const ui = await get('/'); console.log(`[smoke] GET / → ${ui.status} (${ui.text.length} octets, ${/<div id="root">/.test(ui.text) ? 'UI React détectée' : 'pas de #root'})`);
    if (ui.status !== 200 || !/<div id="root">/.test(ui.text)) fail('l\'UI compilée n\'est pas servie sur /');
    const cam = await get('/cam/'); console.log(`[smoke] GET /cam/ → ${cam.status} (${cam.text.length} octets, ${/<html/i.test(cam.text) ? 'HTML' : 'pas de HTML'})`);
    if (cam.status !== 200 || !/<html/i.test(cam.text)) fail('la PWA caméra n\'est pas servie sur /cam/');
    for (const f of ['host.token', 'vault.key', 'eyambastudio.db', path.join('tls', 'server.crt'), path.join('logs', 'server.log')]) if (!fs.existsSync(path.join(dataDir, f))) fail(`fichier de données absent : ${f}`);
  }

  // Fermeture propre : SIGTERM (→ app.quit, le service enfant est arrêté par before-quit) ; Windows : taskkill de l'arbre.
  if (!exited) {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* déjà fermé */ } }
    else child.kill('SIGTERM');
    for (let i = 0; i < 40 && !exited; i++) await sleep(250);
    if (!exited) { child.kill('SIGKILL'); fail('l\'application ne s\'est pas fermée sur SIGTERM'); }
  }
  await sleep(1500);
  const after = await get('/api/v1/system');
  console.log(`[smoke] après fermeture : /api/v1/system → ${after.status === 0 ? 'injoignable (service arrêté)' : `encore joignable (${after.status})`}`);
  if (after.status !== 0) fail('le service local tourne encore après la fermeture de l\'application');
  if (!process.env.EYAMBA_SMOKE_KEEP) fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(process.exitCode ? '[smoke] ÉCHEC' : '[smoke] OK : application empaquetée fonctionnelle');
}
main().catch((e) => { console.error(`[smoke] ${e.message}`); process.exit(1); });

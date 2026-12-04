#!/usr/bin/env node
/**
 * Prépare une copie plate du service local pour l'empaquetage Electron :
 *   packages/desktop/staging/server/{dist, node_modules, package.json}
 * Les node_modules pnpm du dépôt sont des liens symboliques (inutilisables dans extraResources) ; `pnpm deploy` avec
 * node-linker=hoisted produit de vrais dossiers, @eyamba/shared (workspace) compris. Les fichiers inutiles (sources TS,
 * .bin, lock) sont retirés, puis la copie est vérifiée : aucun lien symbolique, cli.js et @eyamba/shared/dist présents.
 * Usage : node scripts/deploy-server.mjs [dossier cible]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.resolve(process.argv[2] ?? path.join(ROOT, 'packages', 'desktop', 'staging', 'server'));
const serverDist = path.join(ROOT, 'packages', 'server', 'dist', 'cli.js');
if (!fs.existsSync(serverDist)) { console.error(`Serveur non construit : ${serverDist} absent (pnpm build).`); process.exit(1); }

fs.rmSync(TARGET, { recursive: true, force: true });
fs.mkdirSync(path.dirname(TARGET), { recursive: true });
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
console.log(`[deploy-server] pnpm deploy → ${TARGET}`);
execFileSync(pnpm, ['--filter', '@eyamba/server', 'deploy', '--prod', '--legacy', '--config.node-linker=hoisted', TARGET], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });

// Nettoyage : sources TypeScript, configs, exécutables .bin (liens symboliques), lock interne
for (const rel of ['src', 'tsconfig.json', 'vitest.config.ts', path.join('node_modules', '.bin'), path.join('node_modules', '.pnpm'), path.join('node_modules', '.modules.yaml'), path.join('node_modules', '@eyamba', 'shared', 'src'), path.join('node_modules', '@eyamba', 'shared', 'tsconfig.json'), path.join('node_modules', '@eyamba', 'shared', 'vitest.config.ts')]) fs.rmSync(path.join(TARGET, rel), { recursive: true, force: true });
// Cartes de source et fichiers de déclaration : inutiles à l'exécution
const prune = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) prune(p); else if (/\.(map|d\.ts)$/.test(e.name)) fs.rmSync(p); } };
prune(path.join(TARGET, 'dist')); prune(path.join(TARGET, 'node_modules', '@eyamba', 'shared', 'dist'));

// Vérifications
const links = [];
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isSymbolicLink()) links.push(p); else if (e.isDirectory()) walk(p); } };
walk(TARGET);
if (links.length) { console.error(`[deploy-server] liens symboliques restants :\n${links.join('\n')}`); process.exit(1); }
for (const rel of [path.join('dist', 'cli.js'), path.join('node_modules', '@eyamba', 'shared', 'dist', 'index.js'), path.join('node_modules', 'fastify', 'package.json'), path.join('node_modules', 'node-media-server', 'package.json')]) {
  if (!fs.existsSync(path.join(TARGET, rel))) { console.error(`[deploy-server] fichier manquant : ${rel}`); process.exit(1); }
}
let bytes = 0; const sum = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) sum(p); else bytes += fs.statSync(p).size; } }; sum(TARGET);
console.log(`[deploy-server] OK : ${fs.readdirSync(path.join(TARGET, 'node_modules')).length} paquets, ${(bytes / 1024 / 1024).toFixed(1)} Mo, aucun lien symbolique`);

#!/usr/bin/env node
// Inventaire des licences des dépendances de production (SBOM léger : docs/sbom.csv + docs/licences_dependances.md).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seen = new Map();
function readPkg(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return undefined; } }
function resolveDep(fromDir, name) {
  const real = fs.realpathSync(fromDir);
  for (const cand of [path.join(fromDir, 'node_modules', name), path.join(real, 'node_modules', name), path.join(real, '..', name), path.join(real, '..', '..', name), path.join(root, 'node_modules', name)]) if (fs.existsSync(path.join(cand, 'package.json'))) return cand;
  return undefined;
}
function visit(dir) {
  const j = readPkg(dir); if (!j) return; const k = `${j.name}@${j.version}`; if (seen.has(k)) return;
  const lic = typeof j.license === 'string' ? j.license : (j.license?.type ?? (Array.isArray(j.licenses) ? j.licenses.map((l) => l.type).join('/') : 'INCONNUE'));
  seen.set(k, { name: j.name, version: j.version, license: j.private ? 'interne (AGPL-3.0-only)' : lic, homepage: j.homepage ?? (typeof j.repository === 'string' ? j.repository : j.repository?.url ?? '') });
  for (const dep of Object.keys({ ...(j.dependencies ?? {}), ...(j.optionalDependencies ?? {}) })) { const d = resolveDep(dir, dep); if (d) visit(d); else seen.set(`${dep}@?`, { name: dep, version: '?', license: 'NON INSTALLÉE (optionnelle ?)', homepage: '' }); }
}
for (const pkg of ['shared', 'server', 'desktop', 'mobile']) visit(path.join(root, 'packages', pkg));
const rows = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(path.join(root, 'docs', 'sbom.csv'), ['nom,version,licence,site', ...rows.map((r) => `${r.name},${r.version},${r.license},${r.homepage}`)].join('\n') + '\n');
const byLic = {}; for (const r of rows) (byLic[r.license] ??= []).push(`${r.name}@${r.version}`);
const flagged = rows.filter((r) => /GPL|INCONNUE|NON INSTALL/.test(r.license) && !r.license.startsWith('interne'));
const md = ['# Inventaire des licences (dépendances de production, transitives incluses)', '', `Généré le ${new Date().toISOString().slice(0, 10)} par \`node scripts/licences.mjs\` — ${rows.length} paquets. Détail : docs/sbom.csv.`, '',
  flagged.length ? `**À examiner** (copyleft, inconnue ou absente) : ${flagged.map((r) => `${r.name}@${r.version} (${r.license})`).join(', ')}` : '**Aucune licence copyleft ni inconnue parmi les dépendances JavaScript.**', '',
  'Programmes externes appelés par réseau ou ligne de commande, jamais liés au code : OBS Studio (GPL-2.0), FFmpeg (LGPL-2.1 ou GPL selon la compilation), Electron (MIT, binaire distribué avec l\'application), Node.js (MIT).', '',
  ...Object.entries(byLic).sort().map(([l, ps]) => `## ${l} (${ps.length})\n\n${ps.join(', ')}\n`)].join('\n');
fs.writeFileSync(path.join(root, 'docs', 'licences_dependances.md'), md);
console.log(`${rows.length} paquets ; licences : ${Object.keys(byLic).join(' | ')}`);

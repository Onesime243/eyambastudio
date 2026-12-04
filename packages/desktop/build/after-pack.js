// Hook electron-builder `afterPack` (CommonJS, exécuté par electron-builder lui-même).
// macOS : sans certificat Apple, electron-builder laisse l'application non signée ; une signature *ad hoc* scellée
// (`codesign --sign -`) est appliquée pour que le bundle soit cohérent (obligatoire sur Apple Silicon, et évite le message
// « endommagé » dû à des ressources modifiées après la signature d'origine d'Electron). Ce n'est pas une notarisation.
// Toutes plateformes : vérifie que le service local et ses dépendances ont bien été copiés dans les ressources.
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

module.exports = async function afterPack(context) {
  const { appOutDir, electronPlatformName, packager } = context;
  const productFilename = packager.appInfo.productFilename;
  const resources = electronPlatformName === 'darwin'
    ? path.join(appOutDir, `${productFilename}.app`, 'Contents', 'Resources')
    : path.join(appOutDir, 'resources');
  for (const rel of [['server', 'dist', 'cli.js'], ['server', 'node_modules', 'fastify', 'package.json'], ['server', 'node_modules', '@eyamba', 'shared', 'dist', 'index.js'], ['web', 'index.html'], ['mobile', 'index.html']]) {
    const p = path.join(resources, ...rel);
    if (!fs.existsSync(p)) throw new Error(`[after-pack] ressource manquante : ${p} (lancer pnpm dist:prepare)`);
  }
  if (electronPlatformName === 'darwin' && process.env.EYAMBA_SKIP_ADHOC_SIGN !== '1') {
    const app = path.join(appOutDir, `${productFilename}.app`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
    console.log(`[after-pack] signature ad hoc appliquée : ${app}`);
  }
};

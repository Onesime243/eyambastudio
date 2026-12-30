# Installation d'Eyambastudio (macOS et Windows)

Eyambastudio se distribue sous forme d'installateurs produits par `electron-builder` : une image disque **DMG** pour macOS (Apple Silicon et Intel) et un installateur **NSIS** pour Windows 64 bits. Chaque installateur contient l'application de bureau (Electron), le service local (API, WebSocket, pages de sortie), l'interface opérateur compilée et la page caméra pour téléphones (`/cam/`). Rien d'autre n'est nécessaire pour la projection, la Bible, les chants et le conducteur de culte ; OBS Studio et FFmpeg s'installent à part pour la vidéo, l'enregistrement et la multidiffusion.

> Les installateurs ne sont **ni signés ni notarisés** (aucun certificat Apple Developer ni certificat de signature Windows n'est utilisé). macOS et Windows affichent donc un avertissement au premier lancement ; la procédure pour passer outre est décrite ci-dessous. Téléchargez uniquement depuis la page *Releases* du dépôt officiel et vérifiez la somme SHA-256 publiée (`SHA256SUMS.txt`).

## 1. Prérequis

| Élément | macOS | Windows |
| --- | --- | --- |
| Système | macOS 12 (Monterey) ou plus récent, Apple Silicon (M1 et suivants) ou Intel | Windows 10 (1809) ou 11, 64 bits |
| Mémoire / disque | 4 Go de RAM ; 400 Mo pour l'application, plus l'espace des enregistrements | idem |
| Réseau | Wi-Fi local pour les téléphones-caméras ; régie en Ethernet de préférence (`docs/reseau.md`) | idem |
| Vidéo (optionnel) | OBS Studio ≥ 30 avec obs-websocket activé | idem |
| Multidiffusion / remux MP4 (optionnel) | FFmpeg | FFmpeg |

Aucune installation de Node.js n'est nécessaire : le service local s'exécute avec le moteur Node intégré à Electron.

## 2. Installation sur macOS (DMG)

1. Téléchargez le DMG correspondant à votre Mac : `Eyambastudio-<version>-mac-arm64.dmg` (Apple Silicon : M1, M2, M3, M4…) ou `Eyambastudio-<version>-mac-x64.dmg` (Intel). Menu Apple → *À propos de ce Mac* indique la puce.
2. Ouvrez le DMG et glissez **Eyambastudio** vers le dossier **Applications**.
3. Premier lancement, application non notarisée :
   - **macOS 12 à 14** : dans le Finder, faites un **clic droit (ou Contrôle-clic) sur Eyambastudio → Ouvrir**, puis confirmez **Ouvrir** dans la boîte de dialogue. Un double-clic ordinaire afficherait seulement « impossible d'ouvrir, car le développeur ne peut pas être vérifié ».
   - **macOS 15 (Sequoia) et plus récent** : double-cliquez une première fois (le message « non ouvert » apparaît), puis allez dans **Réglages Système → Confidentialité et sécurité**, descendez jusqu'à la mention d'Eyambastudio et cliquez **Ouvrir quand même**, puis authentifiez-vous.
   - Alternative en ligne de commande (retire l'attribut de quarantaine) : `xattr -dr com.apple.quarantine /Applications/Eyambastudio.app`.
   Cette validation n'est demandée qu'une fois par version installée.
4. À la première ouverture, macOS peut demander l'accès à la **caméra**, au **microphone** et au **réseau local** (pour OBS et les téléphones) : acceptez selon vos besoins.
5. Si le pare-feu macOS est activé (Réglages Système → Réseau → Coupe-feu), autorisez les connexions entrantes pour Eyambastudio lorsque la question est posée, sinon les téléphones ne pourront pas se connecter sur le port 8751.

L'archive `Eyambastudio-<version>-mac-<arch>.zip` contient la même application, sans l'image disque (utile pour un déploiement par script).

## 3. Installation sur Windows (NSIS, 64 bits)

1. Téléchargez `Eyambastudio-Setup-<version>-x64.exe`.
2. Lancez-le. **SmartScreen** affiche « Windows a protégé votre ordinateur » car l'exécutable n'est pas signé : cliquez **Informations complémentaires**, puis **Exécuter quand même**. Si votre navigateur a bloqué le téléchargement, choisissez « Conserver » dans sa liste de téléchargements.
3. L'assistant (en français ou en anglais) permet de choisir le dossier d'installation (par défaut `%LOCALAPPDATA%\Programs\Eyambastudio`, installation pour l'utilisateur courant, sans droits administrateur). Des raccourcis sont créés sur le Bureau et dans le menu Démarrer.
4. **Pare-feu Windows** : au premier lancement, Windows demande si Eyambastudio peut communiquer sur les réseaux **privés** : cochez *Réseaux privés* et validez. Sans cette autorisation, les téléphones-caméras ne joignent pas la régie (ports 8751 HTTPS et 1935 RTMP). Si la question n'est pas apparue : *Paramètres → Confidentialité et sécurité → Pare-feu Windows → Autoriser une application via le pare-feu → Modifier les paramètres → Autoriser une autre application* et choisissez `Eyambastudio.exe`. Le réseau de l'église doit être déclaré « privé » dans Windows, pas « public ».
5. Les permissions de fichiers Unix (`host.token`, `vault.key` en mode 0600) n'existent pas sous Windows : ces fichiers sont protégés par les ACL du profil utilisateur (`%APPDATA%`), accessibles uniquement à votre compte Windows. Le trousseau macOS n'est pas disponible : la clé du coffre est toujours le fichier `vault.key`.

## Identifiant ou mot de passe oublié

Sur l'écran de connexion, le lien **Mot de passe oublié ? Créer un compte** ouvre la récupération de compte. Elle fonctionne uniquement dans l'application installée sur l'ordinateur de régie (le poste détient le jeton hôte `host.token` de son dossier de données) ; depuis un navigateur du réseau, elle est refusée. On y voit la liste des comptes et leurs rôles, on réinitialise un mot de passe (10 caractères minimum) ou on crée un nouvel administrateur. Chaque opération est consignée dans le journal d'audit (auteur « Poste de régie »). Protégez donc la session de l'ordinateur de régie (verrouillage, compte utilisateur dédié) : qui y a accès contrôle l'application.

## 4. Ports utilisés

| Port | Protocole | Usage | Exposition |
| --- | --- | --- | --- |
| 8750 | HTTP | API et interface opérateur, fenêtres de sortie | boucle locale seulement (127.0.0.1) |
| 8751 | HTTPS | Téléphones-caméras (`/cam/`), certificat local | réseau local |
| 1935 | RTMP | Ingest du programme OBS vers le relais FFmpeg | boucle locale seulement |

Ils se changent par les variables `EYAMBA_HTTP_PORT`, `EYAMBA_HTTPS_PORT`, `EYAMBA_RTMP_PORT` (voir `.env.example`), à définir dans l'environnement avant de lancer l'application. Si le port 8750 est déjà pris, l'application affiche « Le service local ne répond pas » : libérez le port ou changez-le.

## 5. Dossier de données

Tout ce qui appartient à l'église reste dans un seul dossier, sauvegardable tel quel :

| Système | Dossier |
| --- | --- |
| macOS | `~/Library/Application Support/Eyambastudio` |
| Windows | `%APPDATA%\Eyambastudio` (soit `C:\Users\<nom>\AppData\Roaming\Eyambastudio`) |
| Linux | `~/.local/share/eyambastudio` (ou `$XDG_DATA_HOME/eyambastudio`) |

Contenu : `eyambastudio.db` (base SQLite : comptes, Bibles importées, chants, cultes, réglages, coffre chiffré), `vault.key` (clé du coffre, sauf trousseau macOS avec `EYAMBA_KEYCHAIN=1`), `tls/` (autorité et certificat locaux pour les téléphones), `media/`, `recordings/`, `backups/`, `imports/`, `logs/` (`server.log`, `service.log`), `host.token` (jeton de session de l'application de bureau, régénéré à chaque démarrage) et `browser/` (profil Chromium d'Electron : cache, aucune donnée métier). La variable `EYAMBA_DATA_DIR` permet de choisir un autre emplacement (disque externe, par exemple).

## 6. OBS Studio et FFmpeg (installés séparément)

- **OBS Studio** (montage vidéo, scènes, enregistrement) : https://obsproject.com/download. Activez *Outils → Paramètres du serveur WebSocket* et notez le port (4455) et le mot de passe, à saisir dans Eyambastudio (`docs/obs_et_enregistrement.md`). Sans OBS, l'application fonctionne pour la projection, la Bible et les chants ; les fonctions vidéo indiquent « moteur injoignable ».
- **FFmpeg** (multidiffusion, remux MP4) : https://ffmpeg.org/download.html. macOS : `brew install ffmpeg` (détecté dans `/opt/homebrew/bin` ou `/usr/local/bin`, même lancé depuis le Finder). Windows : décompressez une version « release essentials » (par exemple gyan.dev ou BtbN) et, soit ajoutez `bin\` au `PATH`, soit placez-la dans `C:\ffmpeg\bin\ffmpeg.exe`, soit indiquez le chemin complet dans *Réglages → Outils → Chemin de FFmpeg*. Sans FFmpeg, les enregistrements restent en MKV et la diffusion vers les plateformes est impossible (`docs/diffusion_plateformes.md`).

## 7. Mise à jour

Installez simplement la nouvelle version par-dessus l'ancienne (DMG : remplacer dans Applications ; Windows : relancer l'installateur). Le dossier de données est conservé et les migrations de base s'appliquent au démarrage ; faites une sauvegarde (*Réglages → Sauvegardes* ou copie du dossier) avant toute mise à jour majeure. Il n'y a pas de mise à jour automatique : consultez la page *Releases*.

## 8. Désinstallation

- **macOS** : quittez Eyambastudio, puis glissez `/Applications/Eyambastudio.app` dans la corbeille. Pour supprimer aussi les données : `~/Library/Application Support/Eyambastudio` (et l'entrée « Eyambastudio » dans Trousseau d'accès si `EYAMBA_KEYCHAIN=1` a été utilisé).
- **Windows** : *Paramètres → Applications → Applications installées → Eyambastudio → Désinstaller* (ou `Uninstall Eyambastudio.exe` dans le dossier d'installation). Le dossier `%APPDATA%\Eyambastudio` **n'est pas supprimé** par le désinstallateur : effacez-le à la main si vous ne voulez rien conserver.

## 9. Construire les installateurs depuis les sources

Prérequis : Node.js 24, pnpm 10 (`corepack enable`), Git. Sur ce dépôt :

```bash
pnpm install
pnpm dist:prepare      # construit shared, server, mobile, desktop puis copie à plat le serveur (packages/desktop/staging/server)
pnpm dist:mac          # macOS : DMG + ZIP arm64 et x64 → packages/desktop/release/
pnpm dist:win          # Windows : installateur NSIS x64 (à exécuter sous Windows)
pnpm dist:linux        # Linux : AppImage x64 (optionnel)
pnpm dist:smoke        # test fumée de l'application empaquetée (ports 8890/8891/19460, dossier temporaire)
pnpm icons             # régénère packages/desktop/build/icon.{png,icns,ico} (sans dépendance)
```

Points de conception :
- Le service local est lancé par Electron avec `ELECTRON_RUN_AS_NODE=1` (Node 24 intégré, `node:sqlite` disponible) depuis `Contents/Resources/server` (macOS) ou `resources\server` (Windows) ; l'interface compilée est dans `resources/web`, la page caméra dans `resources/mobile`. Ces dossiers sont hors `app.asar` car le service est un processus Node ordinaire.
- `scripts/deploy-server.mjs` utilise `pnpm deploy --prod --legacy --config.node-linker=hoisted` pour obtenir de vrais dossiers `node_modules` (les liens symboliques pnpm sont inutilisables dans `extraResources`) ; `@eyamba/shared` y est inclus.
- Aucune signature : `CSC_IDENTITY_AUTO_DISCOVERY=false`. Sur Apple Silicon, electron-builder appose une signature *ad hoc* (obligatoire pour exécuter un binaire arm64) ; elle ne vaut pas notarisation.
- L'installateur Windows **ne peut pas** être construit sur macOS sans Wine : il est produit par GitHub Actions (`.github/workflows/release.yml`, exécuteur `windows-latest`). Un tag `vX.Y.Z` poussé sur le dépôt construit les deux plateformes, exécute le test fumée sur chacune et attache les fichiers à une *Release* GitHub ; le déclenchement manuel (*Actions → Release → Run workflow*) produit seulement des artefacts téléchargeables.

## 10. Limites connues

- Installateurs non signés : avertissements Gatekeeper et SmartScreen à chaque nouvelle version ; certains antivirus d'entreprise bloquent les exécutables non signés (ajouter une exception).
- **Windows n'a pas été testé sur un poste physique** par l'auteur de ces installateurs (construction et test fumée uniquement dans le CI GitHub). Les points à confirmer sur une vraie machine : autorisation du pare-feu, connexion des téléphones en HTTPS, lancement d'OBS/FFmpeg, second écran de projection, arrêt propre du service à la fermeture (sous Windows, le processus est terminé sans phase d'arrêt : `host.token` peut subsister dans le dossier de données, il est régénéré au démarrage suivant).
- Le DMG Intel (x64) est construit sur Apple Silicon sans avoir été exécuté sur un Mac Intel.
- Pas de mise à jour automatique, pas de version Linux officielle (AppImage construit à la demande).
- Une seule instance de l'application par poste (seconde ouverture : la fenêtre existante est mise au premier plan).

---

## English summary

Eyambastudio ships as an unsigned, non-notarized **macOS DMG** (Apple Silicon `mac-arm64`, Intel `mac-x64`) and an unsigned **Windows 64-bit NSIS installer** (`Eyambastudio-Setup-<version>-x64.exe`). Each package bundles the Electron desktop app, the local service (run with Electron's built-in Node, `ELECTRON_RUN_AS_NODE=1`), the compiled operator UI and the phone camera PWA (`/cam/`). OBS Studio (https://obsproject.com) and FFmpeg (https://ffmpeg.org) are separate optional installs for video mixing, recording remux and multistreaming.

- **macOS first launch**: drag the app to Applications, then right-click → **Open** (macOS 12-14) or, on macOS 15+, System Settings → Privacy & Security → **Open Anyway**; or run `xattr -dr com.apple.quarantine /Applications/Eyambastudio.app`. Allow incoming connections if the firewall asks.
- **Windows first launch**: SmartScreen → **More info** → **Run anyway**. Allow the app on **private** networks in the Windows Firewall prompt so phones can reach ports 8751 (HTTPS) and 1935 (RTMP). Unix file modes (0600) are not applied on Windows; files live under the user's `%APPDATA%` profile. The macOS keychain provider is unavailable; the vault key is the `vault.key` file.
- **Ports**: 8750 HTTP (loopback only), 8751 HTTPS (LAN), 1935 RTMP (loopback). Override with `EYAMBA_HTTP_PORT`, `EYAMBA_HTTPS_PORT`, `EYAMBA_RTMP_PORT`.
- **Data folder**: macOS `~/Library/Application Support/Eyambastudio`, Windows `%APPDATA%\Eyambastudio`, Linux `~/.local/share/eyambastudio` (override with `EYAMBA_DATA_DIR`). Contains the SQLite database, vault key, local TLS material, media, recordings, backups, logs and the Electron browser profile (`browser/`).
- **Update**: install the new version over the old one; data is kept and migrated. **Uninstall**: trash the app (macOS) or use Settings → Apps (Windows); the data folder is never deleted automatically.
- **Build from source**: `pnpm install && pnpm dist:prepare && pnpm dist:mac` (or `dist:win` on Windows). The Windows installer cannot be built on macOS without Wine: it is built by GitHub Actions (`.github/workflows/release.yml`) on `windows-latest`, which also runs the packaged-app smoke test; pushing a `v*` tag publishes a GitHub Release.
- **Known limits**: no code signing, no auto-update, Windows validated only through CI (not on a physical PC), Intel DMG built on Apple Silicon without being run on an Intel Mac, single instance per computer.

# Eyambastudio

Régie audiovisuelle locale pour églises : préparation du culte, Bible multilingue, chants, projection salle et retour scène, caméras (dont smartphones), montage vidéo en direct via OBS, enregistrement local et multidiffusion. Fonctionne sans Internet ; aucun compte cloud requis.

> État : version 0.1 de développement. Les parties validées, simulées et restant à recetter sur matériel réel sont listées dans `docs/recette.md` et `docs/01_audit_phase1.md`. Ne considérez rien comme « en direct » que l'interface ne confirme pas explicitement.

## Prérequis
- Node.js ≥ 22.5 (24 recommandé) et pnpm 10 (`corepack enable`).
- Pour la vidéo : OBS Studio ≥ 30 avec le serveur obs-websocket activé (`docs/obs_et_enregistrement.md`).
- Pour la multidiffusion et le remux MP4 : FFmpeg dans le PATH (`docs/diffusion_plateformes.md`).
- Pour les téléphones : réseau Wi-Fi local, régie en Ethernet de préférence (`docs/reseau.md`).

## Installation et lancement
```bash
pnpm install
pnpm --filter @eyamba/shared build && pnpm --filter @eyamba/server build && pnpm --filter @eyamba/mobile build
```
Application de bureau en développement (service local + interface React rechargée à chaud + Electron) :
```bash
pnpm dev:desktop
```
Service local seul (API, WebSocket, pages de sortie, téléphones), sans Electron :
```bash
pnpm server start --mode dev
```
Données de démonstration (mode développeur, comptes `admin` / `demo-admin-2026`, `projection` / `demo-projection`, `video` / `demo-video-2026`) :
```bash
pnpm demo:seed
```
Construction complète : `pnpm build`. Installateurs : voir la section « Installateurs » ci-dessous.

Variables d'environnement : `EYAMBA_MODE` (`dev`|`prod`, défaut `prod`), `EYAMBA_DATA_DIR`, `EYAMBA_HTTP_PORT` (8750), `EYAMBA_HTTPS_PORT` (8751), `EYAMBA_RTMP_PORT` (1935), `EYAMBA_KEYCHAIN=1` (clé du coffre dans le trousseau macOS), `EYAMBA_LOG_LEVEL`. Exemple sans secret : `.env.example`.

Dossier de données (par défaut) : macOS `~/Library/Application Support/Eyambastudio`, Windows `%APPDATA%\Eyambastudio`, Linux `~/.local/share/eyambastudio` : base SQLite, coffre, certificats, médias, enregistrements, sauvegardes, journaux.

## Installateurs
Versions installables, sans Node.js à installer (le service local tourne avec le Node intégré à Electron) : image disque **DMG** macOS (Apple Silicon `mac-arm64` et Intel `mac-x64`) et installateur **NSIS** Windows 64 bits. Ils sont produits sans signature ni notarisation : au premier lancement, macOS exige **clic droit → Ouvrir** (macOS 15 : Réglages Système → Confidentialité et sécurité → *Ouvrir quand même*) et Windows SmartScreen **Informations complémentaires → Exécuter quand même**. Procédure complète, pare-feu, dossier de données, OBS/FFmpeg, désinstallation : `docs/installation.md`.
```bash
pnpm dist:prepare   # build de tous les paquets + copie plate du serveur (packages/desktop/staging/server)
pnpm dist:mac       # DMG + ZIP arm64 et x64 dans packages/desktop/release/ (macOS uniquement)
pnpm dist:win       # installateur NSIS x64 (sous Windows ; sinon par GitHub Actions)
pnpm dist:smoke     # test fumée de l'application empaquetée
```
L'installateur Windows est construit par le workflow `.github/workflows/release.yml` (exécuteur `windows-latest`) : un tag `vX.Y.Z` publie une *Release* GitHub avec les DMG, ZIP, `.exe` et `SHA256SUMS.txt` ; le lancement manuel du workflow produit des artefacts seulement.

## Documentation et guides illustrés
Guides complets avec captures d'écran, sommaire et signets cliquables : `docs/guide/Eyambastudio_Guide_FR.pdf` (français) et `docs/guide/Eyambastudio_Guide_EN.pdf` (English). Sources Markdown dans `docs/guide/`, régénération (captures via Electron, PDF via `printToPDF`) :
```bash
pnpm docs:guide:capture   # avec le service (8750) et l'interface (8760) démarrés sur les données de démonstration
```
L'interface est bilingue **français / anglais** (bouton FR/EN, `Paramètres → Apparence`) et propose un **thème sombre** et un **thème clair** (bouton ☾/☀). Contrôle des traductions : `pnpm --filter @eyamba/desktop i18n:check`.

## Comptes, identifiant et mot de passe
Les comptes sont locaux (pas d'adresse e-mail). Identifiant ou mot de passe oublié : lien **Mot de passe oublié ? Créer un compte** sur l'écran de connexion, disponible uniquement dans l'application installée sur l'ordinateur de régie (jeton hôte), journalisé.

## À propos
Eyambastudio est développé pour aider les églises à faibles revenus à bien faire leurs cultes. Conçu par **Mission Charismatique Les Affranchis — Mica Church**. Développé par **Onesime Mbulayi**. Page *Paramètres → À propos* dans l'application.

## Structure
- `packages/shared` : types, rôles/permissions, contrat WebSocket, livres bibliques et analyse de références.
- `packages/server` : service local (Fastify, `ws`, `node:sqlite` + FTS5), modules `bibles`, `songs`, `services`, `media`, `displays`, `projection`, `cameras`, `engine` (OBS/simulé), `recordings`, `broadcasts` (ingest RTMP + relais FFmpeg).
- `packages/desktop` : Electron (fenêtres de sortie par écran) + interface opérateur React.
- `packages/mobile` : page caméra PWA servie sous `/cam/`.
- `docs/` : architecture, ADR, manuel opérateur, réseau, OBS, diffusion, sécurité, licences, recette. `data/` : manifeste des Bibles, fixtures et chants de démonstration originaux.

## Tests
```bash
pnpm -r typecheck && pnpm -r test
```
CI : `.github/workflows/ci.yml` (Ubuntu, macOS, Windows).

## Ce qui est validé et ce qui ne l'est pas
- Validé sur le poste de développement : service local, comptes et rôles, coffre, projection Preview/Live, sorties salle et retour scène, Bible (import, recherche, comparaison, projection), chants (import multi-formats, diapositives, retour scène), conducteur de culte, médias, appairage et signalisation caméra, moteur **simulé**, enregistrement et diffusion **simulés**, 118 tests automatisés, Electron (détection d'écran, fenêtre principale).
- Non validé faute de matériel : OBS réel, FFmpeg réel, téléphones réels, second écran, comptes de plateformes, performances. Détail et procédures : `docs/recette.md`.
- Aucun texte biblique n'est embarqué ; aucune traduction n'est présumée libre. Les données de démonstration sont originales ou explicitement fictives.

## Licence
AGPL-3.0-only pour le code d'Eyambastudio. Dépendances : `docs/licences_dependances.md`. OBS Studio et FFmpeg sont des programmes séparés, non distribués avec ce dépôt.

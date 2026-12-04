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
Construction complète et installateurs (après validation) : `pnpm build` puis `pnpm --filter @eyamba/desktop dist`.

Variables d'environnement : `EYAMBA_MODE` (`dev`|`prod`, défaut `prod`), `EYAMBA_DATA_DIR`, `EYAMBA_HTTP_PORT` (8750), `EYAMBA_HTTPS_PORT` (8751), `EYAMBA_RTMP_PORT` (1935), `EYAMBA_KEYCHAIN=1` (clé du coffre dans le trousseau macOS), `EYAMBA_LOG_LEVEL`. Exemple sans secret : `.env.example`.

Dossier de données (par défaut) : macOS `~/Library/Application Support/Eyambastudio`, Windows `%APPDATA%\Eyambastudio`, Linux `~/.local/share/eyambastudio` : base SQLite, coffre, certificats, médias, enregistrements, sauvegardes, journaux.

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

# Phase 1 — Audit, choix et blocages identifiés

Date : 2026-12-04. Poste de référence de développement : MacBook Pro Apple M5 Pro, 18 cœurs, macOS 27.2, un seul écran intégré (3456×2234).

## Outils disponibles / absents sur le poste
| Outil | État | Conséquence |
|---|---|---|
| Node 24.21, pnpm 10 | présent | pile JavaScript complète, `node:sqlite` avec FTS5 vérifié |
| Rust / cargo | absent | Tauri écarté (ADR-001) ; Electron retenu |
| OBS Studio | absent | adaptateur obs-websocket écrit d'après la spécification v5, validé uniquement avec l'adaptateur simulé ; **recette réelle à faire** |
| FFmpeg / ffprobe | absent | relais multidiffusion et remux MP4 validés en simulé ; **à installer** (`brew install ffmpeg`, `winget install ffmpeg`, `apt install ffmpeg`) |
| mkcert | absent | AC locale générée par l'application (`selfsigned`) ; pas besoin de mkcert |
| Smartphones iOS/Android | non disponibles pendant le développement | parcours WebRTC testé entre navigateurs de bureau ; **recette sur appareils réels à faire** |
| Second écran / projecteur | absent | fenêtres de sortie testées avec des écrans déclarés ; **recette à deux écrans à faire** |

## Sources bibliques et droits (résumé ; détail dans docs/bible.md et data/bibles/manifest.json)
- Aucune traduction n'est embarquée : l'application est livrée avec un **manifeste** des éditions (statut, licence, droits de projection/diffusion/hors-ligne, date de vérification) et des importateurs USFM/USX/OSIS/JSON/CSV.
- Candidats libres à confirmer auprès de la source officielle : World English Bible (eBible.org, domaine public déclaré), King James Version (domaine public hors Royaume-Uni, où subsiste une prérogative de la Couronne), Louis Segond 1910 (domaine public ; vérifier l'édition exacte importée).
- Éditions sous droits (Segond 21, NBS, Semeur, TOB, Bible de Jérusalem, NFC, NIV, ESV, NKJV, NLT) : accès uniquement par licence d'éditeur, API.Bible (clé et conditions) ou Digital Bible Library ; projection publique et diffusion vidéo font l'objet de conditions distinctes à vérifier.
- Lingala, Kikongo (variantes Kikongo / Kituba-Kikongo ya Leta), Tshiluba : disponibilité et droits **non présumés** ; à identifier auprès de l'Alliance biblique de la RDC, de la Société biblique et de eBible.org/DBL.
- Une édition de démonstration au texte explicitement fictif permet de tester la mise en page sans inventer de texte biblique.

## Chants
- Aucun catalogue de chants protégés n'est fourni. Les chants de démonstration sont des textes originaux. Droits de projection et de retransmission sont des champs distincts ; un export d'utilisation (CSV) sert aux rapports de licence.

## Plateformes de diffusion
- RTMP/RTMPS personnalisé : chemin standard et testable. YouTube Live et Facebook Live fournissent une clé RTMP ; TikTok LIVE et Instagram Live ne garantissent pas d'accès RTMP à tous les comptes. Aucune automatisation d'interface web. Détail : docs/diffusion_plateformes.md.

## Dépendances
- 214 paquets de production transitifs, tous MIT/ISC/BSD/Apache/BlueOak, sauf `node-forge` (BSD-3-Clause **ou** GPL-2.0 : licence BSD retenue). Inventaire : docs/licences_dependances.md, docs/sbom.csv (`node scripts/licences.mjs`).
- Programmes externes non liés : OBS Studio (GPL-2.0), FFmpeg (LGPL/GPL), Electron (MIT).

## Blocages / décisions reportées
1. Validation OBS réelle, FFmpeg réel, téléphones réels, deux écrans physiques : nécessitent du matériel ; procédures dans docs/recette.md.
2. Téléchargement de la World English Bible : script fourni (`data/bibles/fetch-web.mjs`), à exécuter par l'utilisateur après lecture de la licence affichée par eBible.org.
3. Comptes de plateformes : aucun identifiant n'a été demandé ni supposé ; saisie sécurisée par l'utilisateur.

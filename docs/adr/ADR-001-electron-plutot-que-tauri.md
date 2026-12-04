# ADR-001 : Electron plutôt que Tauri pour l'application de bureau

Date : 2026-12-04 · Statut : accepté

## Contexte
Le cahier des charges demande une application de bureau Windows/macOS/Linux avec interface React/TypeScript, des fenêtres plein écran indépendantes sur plusieurs moniteurs, la réception WebRTC de smartphones et le pilotage d'OBS. Le choix devait suivre un prototype technique.

## Prototype réalisé
- Détection des écrans, fenêtres de sortie plein écran par écran, événements branchement/débranchement : `packages/desktop/electron/main.ts` (API `screen`, `BrowserWindow`).
- Réception WebRTC : la fenêtre Electron (Chromium) et la source navigateur d'OBS (CEF) sont toutes deux des pairs WebRTC complets.
- Poste de développement : macOS sans chaîne Rust (`cargo` absent) ; Node 24 présent.

## Décision
Electron 45 pour la coquille de bureau, avec le service local dans un **processus Node séparé** (`ELECTRON_RUN_AS_NODE`) : l'interface ne porte aucune logique métier ni secret ; le service est aussi utilisable seul (`pnpm server`).

## Conséquences
- (+) Chromium uniforme sur les trois systèmes : WebRTC, `getDisplayMedia`, polices Unicode, fenêtres multiples, pas de dépendance à la WebView du système (WKWebView/WebView2 varient sur WebRTC et le plein écran multi-moniteurs).
- (+) Aucun module natif : `node:sqlite` est intégré à Node ≥ 22.5 ; pas de recompilation pour Electron.
- (−) Empreinte mémoire plus élevée qu'avec Tauri (≈ 150–250 Mo de plus) et installateurs plus lourds (≈ 100 Mo).
- (−) Il faut suivre les mises à jour de sécurité d'Electron (calendrier : une version majeure toutes les 8 semaines).
- Réversibilité : l'UI est une application web ordinaire et le service est indépendant ; un portage Tauri reste possible si la chaîne Rust devient disponible et après validation du multi-écrans.

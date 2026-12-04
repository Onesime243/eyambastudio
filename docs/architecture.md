# Architecture d'Eyambastudio (conventions pour les contributeurs)

## Vue d'ensemble
- `packages/shared` : types TypeScript du domaine, rôles/permissions (RBAC), contrat WebSocket, livres bibliques et analyseur de références. **Ne pas modifier `domain.ts`** sans accord : chaque module ajoute ses types internes dans son propre dossier.
- `packages/server` : service local Node (Fastify 5 + `ws` + `node:sqlite` avec FTS5). Entrée `src/index.ts` (`startServer`), CLI `src/cli.ts`.
  - `src/context.ts` : `AppContext` partagé (`cfg`, `db`, `log`, `vault`, `users`, `audit`, `state`, `commands`, `settings`).
  - `src/modules/<module>/index.ts` : chaque module exporte un `ModuleRegistrar { name, register(ctx, app, hub), shutdown? }`. Routes HTTP sous `/api/v1/...`, commandes WebSocket via `ctx.commands.register('module.action', { permission, handler })`.
  - `src/db/migrations/*.ts` : schéma complet déjà écrit (001 à 007). Ajouter une migration `008_...` uniquement si indispensable, jamais modifier une migration existante.
  - `src/demo.ts` : `DEMO_SEEDERS.push({ name, seed })` depuis `register()` pour fournir des données de démonstration **originales** (jamais d'œuvre protégée, jamais de texte biblique inventé).
- `packages/desktop` : Electron (`electron/main.ts` : lance le service, détecte les écrans, ouvre les fenêtres de sortie) + UI React (`src/`). Routage par fragment (`#/bible`, `#/output/<displayId>`, `#/overlay/lyrics`, `#/camfeed/<sourceId>`).
- `packages/mobile` : page caméra PWA servie sous `/cam/` par le service local (HTTPS obligatoire pour `getUserMedia`).

## État temps réel
- `ctx.state.set('<tranche>', valeur)` publie `state.<tranche>` (révision incrémentée) ; le client reçoit un `snapshot` à la connexion et met à jour `store` (`useSlice('<tranche>')` côté React).
- Tranches convenues : `church`, `network`, `displays`, `projection`, `themes`, `overlay`, `engine` (EngineStatus), `scenes` ({ list, program, preview }), `audio` (AudioChannel[]), `recording` ({ active, current }), `disk` ({ freeBytes, totalBytes, path }), `cameras` (CameraSource[]), `pairing` (PairingSession[]), `destinations` (StreamDestination[]), `broadcast` ({ active, rehearsal, sending, sessionId }), `media` (MediaAsset[]), `service` ({ serviceId, currentItemId }), `bibles` (BibleEditionManifest[]).
- Les clients non authentifiés (fenêtres de sortie, incrustations) ne reçoivent que : `projection`, `theme(s)`, `engine`, `overlay`, `church`, `clock`.
- Commandes : `wsClient.command('module.action', payload)` côté UI → `ack` avec `rev` ou erreur `{ code, message }`. Les commandes sont idempotentes par `id`.
- Messages bruts (signalisation WebRTC) : `hub.onRaw('rtc.offer', (client, msg) => ...)` côté serveur, `wsClient.onRaw(...)` / `wsClient.sendRaw(...)` côté UI.

## Sécurité
- HTTP : `app.requirePerm('x.y')` en `preHandler`. Les requêtes modifiantes via cookie exigent l'en-tête `X-Eyamba-Client` (déjà envoyé par `api.ts`).
- Secrets (clés de flux, mots de passe OBS) : **uniquement** `ctx.vault.set/get` ; jamais dans `settings`, les journaux, les exports ni les réponses API (`hasKey: true` suffit). `maskSecrets()` masque les URL RTMP.
- Imports : valider avec `zod`, limiter la taille, refuser les chemins hors du dossier de données (`path.resolve` + préfixe).
- Audit : `ctx.audit.record('module.action', { userId, target, details })` pour toute action sensible.

## Mode développeur vs production
- `ctx.cfg.mode` : `dev` autorise les adaptateurs **simulés** (`ctx.cfg.allowSimulated`), qui doivent être étiquetés `simulated: true` dans l'état et « SIMULÉ » dans l'UI. En `prod`, une configuration simulée est refusée (`HttpError 400 'simulated_forbidden'`).
- Ne jamais afficher « en direct / publié » sans confirmation réelle de la plateforme ou du processus de relais.

## UI
- Kit : `src/components/ui.tsx` (`Button`, `Panel`, `Badge`, `Field`, `Modal`, `ConfirmButton`, `toast`, `useLoad`, `Empty`, `ErrorText`). Styles dans `src/styles.css` (classes `.panel .btn .badge .list-item .tbl .grid.cols-N`).
- i18n : `const { t } = useT()` et clés `monmodule.cle` déclarées dans `src/i18n/fr/monmodule.json` et `src/i18n/en/monmodule.json` (français obligatoire, anglais souhaité).
- API : `get/post/patch/put/del` de `src/lib/api.ts` (préfixe `/api/v1` ajouté).
- Projection : préparer une diapositive = `wsClient.command('projection.setPreview', slideContent)` ; `ProjectionPanel` fournit GO / Noir / Effacer / Logo. Retour scène : `projection.setStage({ nextLines })`.
- Jamais la couleur seule pour un état : toujours un texte ou un symbole (`Badge` l'applique).

## Tests
- Serveur : vitest, `startServer({ mode: 'dev', dataDir: <tmp>, httpPort: <port dédié>, httpsPort: <port+1>, tls: false, dbFile: ':memory:' })`. Voir `src/modules/projection/projection.test.ts` pour l'exemple (connexion WS, commandes, jeton).
- Exécuter uniquement ses tests : `pnpm --filter @eyamba/server exec vitest run src/modules/<module>` ; typage : `pnpm -r typecheck`.

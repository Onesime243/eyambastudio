# OBS, scènes, audio et enregistrement local

Ce document couvre le moteur média d'Eyambastudio (OBS Studio piloté par obs-websocket v5, ou adaptateur simulé en mode
développeur), les scènes et transitions, l'audio (cahier §8), l'enregistrement local (§9, première partie) et la vue Régie (§11).
Il se termine par la **procédure de validation réelle** : OBS et FFmpeg n'étaient pas installés sur la machine de
développement, tout ce qui les concerne a été testé avec l'adaptateur simulé et doit être rejoué avec un vrai OBS.

## 1. Prérequis

| Élément | Exigence |
|---|---|
| OBS Studio | **≥ 30** (obs-websocket 5 est intégré ; inutile d'installer un plugin). |
| obs-websocket | Version **5.x**, activé (voir §2). Le protocole 4.x n'est pas pris en charge. |
| Mode studio | Activé dans OBS (bouton *Mode studio* en bas à droite) : indispensable pour Preview / Programme. |
| FFmpeg | Facultatif. S'il est présent (PATH ou réglage *Chemin de FFmpeg*), les MKV sont convertis en MP4 après l'arrêt (`-c copy`, sans ré-encodage). |
| Réseau | OBS tourne normalement **sur le même poste** que le service (`127.0.0.1:4455`). Un autre poste du réseau local fonctionne aussi (renseigner son adresse). |

## 2. Activer obs-websocket dans OBS

1. OBS → **Outils → Paramètres du serveur WebSocket**.
2. Cocher **Activer le serveur WebSocket**. Port par défaut **4455**.
3. Cocher **Activer l'authentification** et noter (ou générer) le mot de passe.
4. Dans Eyambastudio : **Paramètres → Moteur vidéo** → moteur *OBS Studio*, hôte, port, mot de passe → *Enregistrer* → *Connecter*.
   Le mot de passe est rangé dans le coffre chiffré (`engine.obs.password`) ; l'API ne renvoie jamais que `hasPassword: true`.
5. Vérifier l'état : « Connecté », version `OBS x.y · obs-websocket 5.z`, PGM / PVW.

Reconnexion automatique : en cas de coupure (OBS fermé, redémarré), le service réessaie avec un délai croissant
1 s → 2 s → 4 s → 8 s → 16 s → 30 s (plafond) tant que la connexion est souhaitée. L'erreur affichée est lisible :
« OBS injoignable sur ws://127.0.0.1:4455 », « Mot de passe obs-websocket refusé », etc.

## 3. Scènes et sources recommandées

Le cahier prévoit huit scènes ; le bouton **Créer les scènes recommandées** (ou `POST /api/v1/scenes/presets/apply`) crée
celles qui manquent dans OBS. Les noms peuvent être adaptés : le préréglage est deviné d'après le nom (accents et casse ignorés).

| Scène | Préréglage | Contenu suggéré |
|---|---|---|
| Plan large | `wide` | caméra fixe de la salle |
| Prédicateur | `preacher` | caméra serrée + bandeau (source *Eyamba – Bandeau*) |
| Chorale | `choir` | caméra chorale + paroles incrustées |
| Écran partagé | `split` | caméra + capture de la projection |
| Bible plein écran | `bible` | source navigateur `#/overlay/lyrics` (verset) sur fond ou capture d'écran de la projection |
| Paroles incrustées | `lyrics` | caméra + *Eyamba – Paroles* |
| Annonce | `announcement` | image / vidéo d'annonce |
| Attente | `waiting` | logo, compte à rebours |

**Sources d'incrustation** (bouton *Créer les sources d'incrustation dans OBS*, ou `POST /api/v1/engine/ensure-overlays`) :
sources navigateur 1920×1080 à fond transparent, créées une seule fois (mise à jour de l'URL si elles existent) :

- `Eyamba – Paroles` → `http://127.0.0.1:8750/#/overlay/lyrics` (paroles ou verset courant, pilotés par `overlay.set`)
- `Eyamba – Bandeau` → `/#/overlay/lowerthird`
- `Eyamba – Logo` → `/#/overlay/logo`
- `Eyamba – Caméra <label>` → `/#/camfeed/<id>` pour chaque caméra appairée (réception WebRTC dans OBS)

Elles sont ajoutées à la scène *Paroles incrustées* (les caméras à la première scène) ; glissez-les ensuite dans les autres
scènes avec **Ajouter → Source existante**. Les sources navigateur ne portent pas d'audio utile : elles n'apparaissent pas
dans les tranches audio.

### Preview / Programme, transitions

- Tranche d'état `scenes` : `{ list, program, preview, transition: { kind, durationMs }, studioMode }`.
- Commandes WebSocket (`scenes.control`) : `engine.setProgramScene { name }`, `engine.setPreviewScene { name }`
  (active le mode studio si besoin), `engine.transition { kind: 'cut' | 'fade', durationMs }` (règle la transition courante),
  `engine.cutToPreview` (take : `TriggerStudioModeTransition`).
- Les transitions sont retrouvées **par type** (`cut_transition`, `fade_transition`) car leurs noms sont localisés dans OBS
  (« Coupure », « Fondu »).
- Chaque passage au programme (même déclenché dans OBS) écrit une ligne dans `scene_log` avec l'enregistrement et la diffusion
  en cours (`recording_id`, `broadcast_id`) et l'opérateur si la demande vient d'Eyambastudio.
- Vue Régie : clic = preview, double-clic ou Entrée = programme, **F1–F8** = programme direct, **T** = take, **R** = enregistrement.

## 4. Audio (§8)

Tranche `audio` : `AudioChannel[]` (+ `engineRef`, `inLive`, `delayApplied`, `limiterApplied`, `liveMixApplied`, `notes`).
Les vumètres (`InputVolumeMeters`, abonnement `eventSubscriptions` dédié) sont publiés **au plus 10 fois par seconde**, et
seulement lorsqu'un client est connecté. Niveau = crête post-fader convertie en dB (plancher −60 dB).

| Commande (`audio.control`) | Effet dans OBS | Si OBS refuse |
|---|---|---|
| `audio.setMute { id, muted }` | `SetInputMute` | erreur renvoyée |
| `audio.setGain { id, gainDb }` | `SetInputVolume` (dB, −60 à +20) | erreur renvoyée |
| `audio.setDelay { id, delayMs }` | filtre **« Eyamba – Délai audio »** (`async_delay_filter`, `delay_ms`), désactivé à 0 ms | mémorisé, marqué « non appliqué » |
| `audio.setLimiter { id, on }` | filtre **« Eyamba – Limiteur »** (`limiter_filter`, seuil −6 dB, relâchement 60 ms) | mémorisé, marqué « non appliqué » |
| `audio.setLiveMix { id, inLive }` | `SetInputAudioTracks` : piste 1 = toujours, **piste 2 = direct** | mémorisé, marqué « non appliqué » |

Convention de pistes : **piste 1 = enregistrement**, **piste 2 = direct**. Dans OBS : *Paramètres → Sortie → (mode avancé)
→ Flux : piste audio 2* et *Enregistrement : piste 1* (ou 1 + 2 pour garder les deux mix dans le MKV).

**Règle anti-écho** : à la découverte d'une entrée nommée « téléphone » (ou *phone*, *mobile*), elle est coupée par défaut
si une entrée « console » (ou *mixer*, *table*, *sono*) existe, et exclue du mix direct : le retour du téléphone est déjà
dans le mix de la console. L'opérateur peut la réactiver.

## 5. Enregistrement local (§9)

- Dossier par défaut : `<dossier de données>/recordings` (modifiable, vérifié en écriture). Conteneur **MKV** (résiste aux
  coupures), nom **`Culte_AAAA-MM-JJ_HHMM.mkv`** (heure locale). Le service pousse dossier (`SetRecordDirectory`), format
  (`RecFormat2 = mkv`) et nom (`Output/FilenameFormatting`) dans le profil OBS avant `StartRecord` ; si OBS refuse l'un
  d'eux, c'est journalisé mais l'enregistrement démarre quand même avec les réglages d'OBS.
- Commandes (`recordings.control`) : `recording.start { serviceId? }`, `recording.stop`, `recording.chapter { label }`.
  Raccourci **R** dans la Régie (confirmation obligatoire au démarrage et à l'arrêt).
- Cycle : `recording → stopped → remuxing → done | error`. Taille rafraîchie toutes les 2 s. Chapitres horodatés dans la
  colonne `chapters`. Journal des scènes lié par `recording_id`.
- **Remux** : si FFmpeg est trouvé (réglage `tools.ffmpegPath`, PATH, ou emplacements usuels, détecté au démarrage avec sa
  version), `ffmpeg -i culte.mkv -c copy -movflags +faststart culte.mp4`. Le MKV est **toujours conservé**. Sans FFmpeg :
  statut `done` en MKV avec la note « remux non disponible : FFmpeg absent » ; remux manuel possible plus tard (bouton *Remux MP4*).
- **Espace disque** (tranche `disk`, `fs.statfs` toutes les 30 s) : avertissement sous **20 Go**, **refus de démarrer sous 2 Go**.
- **Arrêt depuis OBS** ou perte de connexion pendant l'enregistrement : clôture automatique avec note.
- **Récupération après incident** : au démarrage, tout enregistrement laissé en `recording`/`remuxing` passe en `stopped`
  avec la taille réelle du fichier.
- **Jamais de suppression automatique.** `DELETE /api/v1/recordings/:id?confirm=1` est explicite, irréversible, journalisé,
  et retire le MKV et le MP4.
- API : `GET /api/v1/recordings` (liste + chapitres + journal des scènes), `GET /:id`, `GET /:id/log.csv` (UTF-8 BOM,
  `;`), `POST /:id/remux`, `GET/PUT /recordings/settings`, `POST /recordings/tools/detect`.

## 6. Vue Régie (§11)

Disposition : sources caméra à gauche (`CameraSourcesPanel compact` + multiview), Preview / Programme du moteur au centre
avec, dessous et clairement séparée, la **projection salle (indépendante)** (`ProjectionPanel compact`), scènes et audio en
bas, destinations et enregistrement à droite.

**Multiview — choix retenu** : chaque vignette est une `<iframe src="#/camfeed/<id>">`, donc une réception WebRTC complète
par caméra (décodage vidéo supplémentaire par flux). La mosaïque est donc **désactivée par défaut** (liste simple des caméras
avec leur état) ; l'opérateur l'active à la demande et elle est **limitée à 4 flux** en ligne. Sur un poste modeste, laisser
la liste et surveiller les caméras dans OBS.

## 7. Moteur simulé (mode développeur)

`EYAMBA_MODE=dev` (ou `EYAMBA_ALLOW_SIMULATED=1`) autorise le moteur *Simulé* : huit scènes du cahier, trois entrées audio
(console, micro, téléphone — ce dernier muet par défaut), vumètres animés, statistiques factices, enregistrement qui écrit
réellement un `.mkv` factice croissant (4 Ko toutes les 2 s) dans `recordings/`. Partout étiqueté `simulated: true` et
« SIMULÉ » dans l'UI. En production, `PUT /api/v1/engine/settings { kind: 'simulated' }` renvoie `400 simulated_forbidden`
et un réglage simulé hérité bascule sur OBS.

## 8. Procédure de validation réelle (à exécuter avec OBS et FFmpeg installés)

Ces points n'ont **pas** pu être vérifiés sur la machine de développement (ni OBS ni FFmpeg disponibles). Les tests
automatiques (`pnpm --filter @eyamba/server exec vitest run src/modules/engine src/modules/recordings src/engine`) couvrent la
logique avec le moteur simulé ; rejouer ce qui suit avec un vrai OBS ≥ 30, mode studio activé.

1. **Connexion** : mauvais mot de passe → message « Mot de passe obs-websocket refusé » ; bon mot de passe → version affichée.
   Fermer OBS → état « Déconnecté », erreur lisible ; rouvrir OBS → reconnexion automatique sous 30 s.
2. **Scènes** : *Créer les scènes recommandées* → les huit scènes apparaissent dans OBS et dans la grille. Renommer une scène
   dans OBS → la grille suit (`SceneListChanged`). Changer de scène dans OBS → PGM suit, ligne `scene_log` ajoutée.
3. **Transitions** : Cut puis Fondu 500 ms depuis la Régie ; vérifier dans OBS que la transition courante et sa durée changent
   (noms localisés « Coupure » / « Fondu » retrouvés par type). T = take.
4. **Incrustations** : *Créer les sources d'incrustation* → quatre sources navigateur (+ une par caméra) visibles dans OBS,
   fond transparent, paroles affichées quand `overlay.set { lyrics: { visible: true } }`.
5. **Audio** : vumètres qui bougent (vérifier que `InputVolumeMeters` arrive : nécessite l'abonnement haut débit, déjà
   demandé à la connexion) ; muet / gain reflétés dans le mélangeur OBS et inversement ; délai → filtre « Eyamba – Délai audio »
   créé avec `delay_ms` ; limiteur → filtre « Eyamba – Limiteur » ; mix direct → pistes 1/2 dans *Propriétés audio avancées*.
   Vérifier les identifiants de filtres (`async_delay_filter`, `limiter_filter`) sur la version d'OBS utilisée.
6. **Enregistrement** : ENR → fichier `Culte_…mkv` dans le dossier réglé (vérifier que `SetRecordDirectory` et
   `FilenameFormatting` ont été appliqués ; sinon OBS garde ses propres réglages et le chemin réel est récupéré à l'arrêt via
   `StopRecord.outputPath`). Chapitre, journal, arrêt → remux MP4 par FFmpeg, MKV conservé. Arrêter depuis OBS → clôture.
   Couper le service pendant un enregistrement → au redémarrage, statut `stopped` avec la taille réelle.
7. **Disque** : simuler un volume presque plein (ou abaisser temporairement les seuils dans `recordings/index.ts`) → avertissement
   puis refus.
8. **Clé de profil `RecFormat2`** : à confirmer sur la version d'OBS cible (OBS 30/31 : `Output/RecFormat2` en mode simple,
   `AdvOut/RecFormat2` en mode avancé). En cas de refus, le format reste celui réglé dans OBS.

## 9. Limites connues

- Le flux « OBS direct » (`startStream/stopStream`) envoie vers le profil de flux configuré **dans OBS** ; Eyambastudio ne
  modifie pas la clé de flux OBS (voir le module broadcasts pour les destinations relayées).
- Une seule instance OBS à la fois ; pas de bascule à chaud d'un OBS à un autre sans déconnexion.
- Les sources navigateur créées pointent vers l'URL HTTP locale (`http://127.0.0.1:<port>`) : si le service change de port,
  relancer *Créer les sources d'incrustation* (l'URL est mise à jour).
- Le remux ne ré-encode pas : si OBS enregistre dans un codec non compatible MP4 (ex. certains réglages audio), FFmpeg échoue
  → statut `error` avec le message, MKV conservé.
- La qualité (« haute / moyenne / basse ») est mémorisée mais n'est pas (encore) poussée dans les réglages d'encodage d'OBS :
  réglez le débit dans OBS.

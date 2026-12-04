# Diffusion et multidiffusion : plateformes, profils, recette

Module `packages/server/src/modules/broadcasts` + `packages/server/src/relay` (cahier §9). Ce document décrit comment obtenir
les paramètres de chaque plateforme, les profils recommandés, les limites connues et la procédure de recette réelle.
Les informations « plateformes » sont celles connues au moment de l'implémentation (décembre 2026) : **à vérifier dans la
documentation officielle avant chaque saison de diffusion**, aucune plateforme ne garantit un accès RTMP universel.

## 1. Architecture (rappel)

```
OBS ──(1 flux programme, RTMP)──▶ ingest local node-media-server  rtmp://127.0.0.1:<rtmpIngestPort>/live/program
                                        │
                                        ├─▶ ffmpeg -c copy ─────────────▶ YouTube (paysage, RTMPS)
                                        ├─▶ ffmpeg -c copy ─────────────▶ Facebook (paysage, RTMPS)
                                        ├─▶ ffmpeg crop+scale+x264 ─────▶ TikTok (portrait 1080×1920)
                                        └─▶ ffmpeg crop+scale+x264 ─────▶ Instagram (portrait 1080×1920)
```

- OBS est configuré **une seule fois** : Paramètres → Flux → Service « Personnalisé », Serveur = URL d'ingest affichée dans
  la vue Diffusion, Clé de flux = clé affichée sur demande (signée, dérivée du secret du coffre `broadcast.ingestKey`).
  Le secret ne quitte jamais le coffre ; « Régénérer la clé » invalide l'ancienne (OBS à reconfigurer).
- Un processus FFmpeg **par destination** : la panne de l'un n'affecte pas les autres. Reconnexion avec délai borné
  1 s, 2 s, 4 s … 30 s, au plus `broadcast.maxReconnects` tentatives (20 par défaut) par incident.
- États exacts : `unconfigured`, `ready`, `connecting`, `sending`, `live_confirmed`, `error`, `reconnecting`, `stopped`.
  `live_confirmed` n'est **jamais** affiché aujourd'hui : aucune plateforme n'est interrogée ; l'UI dit « envoi de données,
  publication non confirmée ». Si OBS cesse d'envoyer ou si Internet tombe, les relais passent en `error` puis
  `reconnecting` et l'UI affiche « les spectateurs ne reçoivent plus le flux ».
- Mode répétition : relais vers un puits nul (`-f null -`) ou relais SIMULÉ en mode développeur ; **aucune donnée** ne
  part vers une plateforme. Les clés ne sont jamais affichées, journalisées (`maskSecrets`) ni exportées (`hasKey`).

### Réglages (`settings`)
| Clé | Défaut | Rôle |
|---|---|---|
| `tools.ffmpegPath` | `null` (PATH) | Chemin explicite de FFmpeg |
| `broadcast.relay` | `auto` | `simulated` force le relais SIMULÉ (dev uniquement) |
| `broadcast.portraitEncoder` | `auto` | `libx264`, `h264_videotoolbox` (macOS), `h264_nvenc`… |
| `broadcast.x264Preset` | `veryfast` | Preset libx264 pour le portrait |
| `broadcast.maxReconnects` | `20` | Tentatives max par incident |
| `broadcast.backoff` | `{ baseMs: 1000, maxMs: 30000 }` | Délais de reconnexion |
| `broadcast.uplinkWarnAboveKbps` | `12000` | Seuil d'avertissement de débit montant |

### API et commandes
- HTTP : `GET/POST /api/v1/destinations`, `PATCH/DELETE /api/v1/destinations/:id` (`streamKey` en entrée seulement,
  `clearKey:true` pour effacer), `POST /destinations/reorder`, `POST /destinations/validate-url`, `GET /destinations/platforms`,
  `GET /broadcasts`, `GET /broadcasts/status`, `GET /broadcasts/:id/report[?format=csv]`, `GET /broadcasts/ingest/key`
  (permission `broadcasts.configure`, audité), `POST /broadcasts/ffmpeg/detect`.
- WebSocket : `broadcast.start { rehearsal, destinationIds?, serviceId?, confirm:true }` (`broadcasts.publish`),
  `broadcast.stop`, `broadcast.startDestination { id, rehearsal?, confirm:true }`, `broadcast.stopDestination { id }`
  (`broadcasts.control`), `broadcast.simulateFailure { destinationId, reason?, outageMs? }` (dev), `broadcast.rotateIngestKey`,
  `broadcast.detectFfmpeg`.
- Tranches d'état : `broadcast` (session, ingest, ffmpeg, mode de relais, débit estimé) et `destinations` (états + stats).

## 2. Matrice des plateformes

| Plateforme | Obtention URL + clé (à vérifier dans la doc officielle) | Orientation | Profil recommandé | Remarques / limites |
|---|---|---|---|---|
| **YouTube Live** | YouTube Studio → Mise en ligne en direct → Flux : « URL du flux » (`rtmp://a.rtmp.youtube.com/live2` ou `rtmps://a.rtmps.youtube.com:443/live2`) + « Clé de flux ». La chaîne doit être **activée pour le direct** (vérification, délai de 24 h la première fois). | Paysage | 1920×1080, 30 ips, 4 500–6 000 kbit/s H.264 High, AAC 128 kbit/s, GOP 2 s | API officielle (YouTube Live Streaming API, OAuth) possible plus tard pour créer l'événement et lire l'état « live » (→ `live_confirmed`). Non implémenté. |
| **Facebook Live** | Page ou profil → Live Producer (« Diffuser avec un logiciel de streaming ») : « URL du serveur » (`rtmps://live-api-s.facebook.com:443/rtmp/`) + « Clé de flux » (clé persistante possible dans les paramètres). RTMPS obligatoire. | Paysage | 1920×1080, 30 ips, 4 000 kbit/s (max annoncé ≈ 4 Mbit/s en 1080p), AAC 128 kbit/s, GOP 2 s | Durée max par direct (8 h au moment de l'écriture). Graph API « Live Video » (OAuth) possible plus tard. Non implémenté. |
| **TikTok LIVE** | Accès « serveur RTMP » (TikTok LIVE Studio sur PC, ou paramètre « Diffuser depuis un logiciel ») **réservé aux comptes éligibles** (seuil d'abonnés / région). TikTok fournit « Server URL » + « Stream key ». | Portrait 9:16 | 1080×1920, 30 ips, 3 000–5 000 kbit/s, AAC 128 kbit/s | Aucune clé RTMP garantie pour tous les comptes ; pas d'API publique de diffusion. Vérifier les conditions de **diffusion simultanée** (certains programmes l'interdisent). |
| **Instagram Live** | « Live Producer » (instagram.com/live/producer, bureau) si disponible sur le compte : « URL du flux » + « Clé de flux ». Lancer le direct sur la page Instagram une fois le flux reçu. | Portrait 9:16 | 1080×1920, 30 ips, 3 500 kbit/s, AAC 128 kbit/s | Accès non garanti (déploiement progressif) ; clé à usage unique par direct ; durée limitée. Pas d'API. Le direct ne démarre que sur l'action manuelle dans Instagram. |
| **RTMP/RTMPS personnalisé** | Fourni par l'exploitant (relais distant, CDN, serveur de test node-media-server/nginx-rtmp). | Au choix | Comme la source (copie) | Sert aux tests de recette et au relais distant (voir §4). |

Règles communes : aucune automatisation de l'interface web des plateformes (interdite par leurs conditions), aucun
OAuth à ce stade. Le **chemin standard** est la saisie sécurisée de l'URL et de la clé fournies par la plateforme ; la
clé est chiffrée dans le coffre (`destination.<id>.key`).

### Profils
- **Paysage (copie)** : le flux programme OBS est relayé tel quel (`-c copy`). Réglez OBS en 1920×1080 30 ips, H.264,
  débit CBR 4 500–6 000 kbit/s, intervalle d'images clés 2 s, AAC 128–160 kbit/s : c'est ce que reçoivent YouTube/Facebook.
- **Portrait (transcodage)** : recadrage centré au ratio cible (décalage horizontal réglable par destination,
  jamais d'étirement), mise à l'échelle 1080×1920, ré-encodage H.264 (libx264 `veryfast` + `zerolatency`, ou
  `h264_videotoolbox` sur macOS), AAC. Les textes projetés (versets, paroles) restent lisibles si la scène OBS est composée
  en pensant à la zone centrale 9:16 (voir les scènes « portrait » dans le moteur vidéo).

## 3. Bande passante
Estimation affichée = somme (vidéo + audio) des destinations actives, **hors marge**. Exemple : 4 destinations × 5 Mbit/s
≈ 20 Mbit/s. Règle de terrain : connexion montante stable ≥ 1,5 × l'estimation, filaire, sans autre usage lourd.
Au-delà de `broadcast.uplinkWarnAboveKbps` (12 Mbit/s par défaut), l'UI conseille un **relais distant** : un seul envoi
depuis l'église vers un serveur RTMP dans le nuage (destination « personnalisée »), qui redistribue vers les plateformes
(nginx-rtmp, node-media-server relay, service de restream). Le module peut alors n'avoir qu'une destination locale.

## 4. Procédure de recette réelle (FFmpeg et OBS requis)
Prérequis : FFmpeg installé (`ffmpeg -version`), OBS, deux serveurs RTMP de test (ex. `npx node-media-server` sur une
autre machine du réseau et un VPS), comptes de plateforme **autorisés** par l'église pour les tests réels.

1. **Ingest** : démarrer Eyambastudio, ouvrir Diffusion → copier Serveur + Clé → OBS Paramètres → Flux → Personnalisé.
   Démarrer le flux dans OBS : le bandeau doit passer à « OBS envoie le flux programme » avec dimensions/ips.
2. **Répétition** : créer 2 destinations personnalisées (serveurs de test), activer « Mode répétition », Démarrer.
   Attendu : états `connecting` → `sending`, débits ≈ profil, aucune donnée sur les serveurs de test (puits nul).
3. **Deux destinations réelles de test** : désactiver la répétition, Démarrer → vérifier la réception sur les deux
   serveurs RTMP de test (lecture `ffplay rtmp://…`), stats cohérentes (débit, images perdues ≈ 0), rapport en fin de session.
4. **Quatre destinations réelles** (YouTube, Facebook, TikTok si éligible, Instagram si accessible) : vérifier sur chaque
   plateforme la réception, le cadrage portrait (TikTok/Instagram) et la lisibilité des textes ; mesurer le débit montant.
5. **Panne d'une destination** : couper la clé d'une destination côté plateforme (ou arrêter un serveur de test) ;
   attendu : cette destination seule passe `error` → `reconnecting` (délais 1, 2, 4 … 30 s), les autres restent `sending` ;
   rétablir : retour à `sending`, compteur de reconnexions incrémenté, erreur conservée dans le rapport.
6. **Arrêt d'OBS** : arrêter le flux dans OBS ; attendu : bandeau « OBS n'envoie pas de flux », toutes les destinations
   `error`/`reconnecting` avec le message « Aucun flux programme reçu de OBS », reprise automatique au redémarrage d'OBS.
7. **Coupure Internet** : débrancher la liaison 30 s ; attendu : destinations `reconnecting`, bannière « les spectateurs
   ne reçoivent plus le flux » ; reprise après rebranchement ; au-delà de `maxReconnects`, état `error` final et rapport.
8. **Audit** : vérifier dans Paramètres → Audit les événements `broadcast.start/stop`, `broadcast.destination.*`,
   `destinations.*`, `broadcast.ingestKey.reveal`, sans aucune clé en clair ; vérifier `logs/server.log` (URL masquées `/***`).

Points à valider sur matériel réel (non testables ici, FFmpeg/OBS absents) : option `-rw_timeout` sur l'entrée RTMP,
comportement de `-c copy` avec les métadonnées OBS (`onMetaData`), disponibilité de `h264_videotoolbox`, charge CPU avec
deux transcodages portrait simultanés (prévoir un poste 6 cœurs ou plus, ou un seul portrait + relais distant).

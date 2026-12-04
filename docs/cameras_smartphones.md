# Caméras et smartphones (module `cameras`, cahier §7)

Un smartphone devient une caméra de la régie : il ouvre la page `/cam/` servie en HTTPS par le service local, s'appaire par QR ou code, puis envoie sa vidéo en WebRTC **directement** vers les récepteurs (page `#/camfeed/<id>` utilisée comme source navigateur OBS, tuile d'aperçu de la vue Caméras). Le service local ne relaie que la **signalisation** (messages `rtc.*` sur le WebSocket) : il ne voit jamais le média et il n'y a pas de SFU.

## Parcours

1. **Régie** — Vue *Caméras* › « Ajouter un smartphone » : `POST /api/v1/cameras/pair` crée une session (code court à 6 caractères, validité 10 min) et affiche QR + code + adresse `https://<ip-régie>:8751/cam/?s=<session>&c=<code>`.
2. **Téléphone** — scanne le QR (ou ouvre l'adresse et saisit le code) → `POST /api/v1/cameras/pair/claim { code, deviceInfo }` (sans compte). Le service répond avec un **jeton d'appareil** opaque (stocké haché côté serveur ; côté téléphone dans `localStorage` pour survivre à un rechargement). La session passe en `pending_approval`.
3. **Téléphone** — autorise caméra + micro, choisit l'objectif (`enumerateDevices`, avant/arrière), la qualité (720p/1080p) et la cadence (15/30 i/s), puis « Démarrer l'envoi ». Le micro est **coupé par défaut** (prévention d'écho dans la salle).
4. **Régie** — la demande apparaît dans « Demandes en attente » (nom proposé, plateforme, navigateur) : *Approuver* (commande WS `cameras.approve { sessionId, label }`) crée la source `kind: 'phone'` ; *Refuser* la rejette. Le téléphone est prévenu immédiatement (`rtc.approved` / `rtc.rejected`).
5. **Envoi** — chaque récepteur s'abonne (`rtc.subscribe`) ; le téléphone crée une `RTCPeerConnection` par récepteur : pleine qualité pour `#/camfeed`, aperçu réduit (`scaleResolutionDownBy 3`, 350 kbit/s, 15 i/s via `setParameters`) pour la tuile de la régie. Statistiques toutes les 3 s (`rtc.stats`) : résolution, i/s, débit, RTT, pertes, batterie, objectif.
6. **Révocation** — « Révoquer » (`cameras.revoke { sourceId }`) : le jeton est invalidé, la signalisation fermée, le téléphone affiche « Appareil révoqué », les récepteurs reçoivent `rtc.ended`. Toute tentative ultérieure avec l'ancien jeton est refusée (`rtc.error revoked`).

## États d'une source smartphone

| État | Signification |
| --- | --- |
| `connecting` | approuvée, téléphone lié, aucune statistique reçue encore |
| `online` | statistiques reçues il y a moins de 8 s |
| `degraded` | plus de statistiques depuis 8 s (les récepteurs affichent « signal perdu ») |
| `offline` | plus rien depuis 20 s, ou téléphone parti ; revient `online` dès la reprise |
| `revoked` | jeton invalidé par la régie ; à supprimer ou ré-appairer |

Reconnexion : le téléphone reconnecte son WebSocket avec repli exponentiel (0,5 → 8 s) et se ré-enregistre ; le serveur lui rejoue les abonnements en attente, ce qui relance la négociation. Les récepteurs recréent une connexion sur échec ICE (nouvel identifiant de récepteur) et se réabonnent à chaque ouverture du WebSocket.

## Récepteurs

- **`#/camfeed/<sourceId>`** : fond noir, `<video>` plein écran (autoplay, muet), bandeau discret « signal perdu — reconnexion… » et image de secours (nom de la source). Prévue comme **source navigateur OBS** 1920×1080 (« Copier l'URL OBS » dans la tuile) ou fenêtre Electron. Authentification : jeton hôte si la page tourne dans Electron (`window.eyamba`), sinon jeton de session ; dans OBS, un petit formulaire de connexion s'affiche la première fois (bouton « Interagir » de la source navigateur). La permission requise est `cameras.read`.
- **Vue Caméras** : tuiles avec aperçu basse résolution (désactivable d'un clic pour économiser le téléphone), état, résolution, débit, latence, batterie, pertes, objectif ; actions *Révoquer*, *Renommer*, *Copier l'URL OBS*, *Ouvrir le flux*.
- **Vue Régie** : `CameraSourcesPanel` (liste compacte avec état et alerte batterie faible).

## Sources non smartphone

USB, capture HDMI/SDI, caméra IP, écran, fichier : enregistrement **déclaratif** (`POST /api/v1/cameras { label, kind, settings }`) pour les référencer dans les scènes ; le flux lui-même est géré par le moteur vidéo (OBS). Le mot de passe d'une caméra IP part dans le coffre (`cameras.<id>.password`) et n'est jamais renvoyé (`hasPassword: true`).

## API et commandes

| Route / commande | Permission | Rôle |
| --- | --- | --- |
| `POST /api/v1/cameras/pair` | `cameras.pair` | crée une session → `{ id, code, url, qrDataUrl, expiresAt }` |
| `POST /api/v1/cameras/pair/claim` | aucune (téléphone) | `{ code, deviceInfo }` → `{ sessionId, token, expiresAt }` ; 30 tentatives / 10 min / adresse |
| `GET /api/v1/cameras/pairing` | `cameras.read` | sessions en cours (`waiting`, `pending_approval`) |
| `GET /api/v1/cameras`, `GET /api/v1/cameras/:id` | `cameras.read` | sources (avec `stats` vivantes) |
| `POST /api/v1/cameras` | `cameras.pair` | source déclarative |
| `PATCH /api/v1/cameras/:id` | `cameras.pair` | `{ label, settings }` |
| `DELETE /api/v1/cameras/:id` | `cameras.revoke` | supprime (révoque d'abord un smartphone) |
| `GET` / `PUT /api/v1/cameras/ice` | `cameras.read` / `settings.manage` | serveurs ICE ; le secret TURN va au coffre, l'API ne renvoie que `hasCredential` |
| `GET /api/v1/network/ca.crt` | aucune | AC locale (`application/x-x509-ca-cert`) à installer sur les téléphones |
| WS `cameras.approve { sessionId, label? }` | `cameras.pair` | approuve → crée la source |
| WS `cameras.reject` / `cameras.cancelPairing { sessionId }` | `cameras.pair` | refuse / annule |
| WS `cameras.revoke { sourceId }` | `cameras.revoke` | révoque immédiatement |
| WS `cameras.rename { sourceId, label }` | `cameras.pair` | renomme |

Tranches d'état : `cameras` (`CameraSource[]` avec `stats`) et `pairing` (`PairingSession[]` en cours). Journal d'audit : `cameras.pair.create`, `cameras.pair.claim`, `cameras.approve`, `cameras.reject`, `cameras.revoke`, `cameras.create`, `cameras.update`, `cameras.delete`, `cameras.ice.update`.

## Protocole de signalisation `rtc.*` (messages bruts WebSocket)

Téléphone (`/ws?kind=phone`, sans compte ; chaque message porte `token` + `sourceId` une fois approuvé) :

| Sens | Message |
| --- | --- |
| → | `rtc.register { sessionId, token }` |
| ← | `rtc.registered { state, sourceId?, label?, iceServers? }` · `rtc.approved { sourceId, label, iceServers }` · `rtc.rejected` · `rtc.expired` · `rtc.revoked { sourceId, reason }` |
| ← | `rtc.subscribe { receiverId, quality: 'full' \| 'preview' }` · `rtc.unsubscribe { receiverId }` |
| → | `rtc.offer { token, sourceId, receiverId, sdp }` · `rtc.candidate { token, sourceId, receiverId, candidate }` |
| ← | `rtc.answer { receiverId, sdp }` · `rtc.candidate { receiverId, candidate }` |
| → | `rtc.stats { token, sourceId, width, height, fps, bitrateKbps, rttMs, packetsLost, battery, lens }` |
| ← | `rtc.error { code, message }` (`bad_token`, `revoked`, `unknown_receiver`, `replaced`, …) |

Récepteur (client authentifié, `cameras.read`) :

| Sens | Message |
| --- | --- |
| → | `rtc.subscribe { sourceId, receiverId, quality }` · `rtc.unsubscribe { receiverId }` |
| ← | `rtc.subscribed { receiverId, sourceId, iceServers, online }` · `rtc.offer { sourceId, receiverId, sdp }` · `rtc.candidate` · `rtc.ended { sourceId, receiverId, reason: 'phone_disconnected' \| 'signal_lost' \| 'revoked' \| 'deleted' }` · `rtc.error` |
| → | `rtc.answer { receiverId, sdp }` · `rtc.candidate { receiverId, candidate }` |

ICE : par défaut `iceServers: []` (candidats hôtes du réseau local uniquement). Un STUN/TURN se configure dans la vue Caméras (réglage `cameras.iceServers`, secret dans le coffre) et n'est transmis aux pairs que par le WebSocket.

## Limites connues (iOS et Android)

- **Veille et arrière-plan** : dès que l'écran se verrouille, qu'une autre application passe devant ou que l'onglet n'est plus visible, iOS et Android **coupent la caméra**. La page demande un *wake lock* (`navigator.wakeLock`, iOS ≥ 16.4, Chrome Android) et le re-demande au retour ; à défaut, régler « verrouillage automatique : jamais » et garder la page au premier plan. Au retour au premier plan, la page réacquiert la piste et la remplace sans renégociation.
- **Appels et notifications** : un appel entrant interrompt la capture ; passer le téléphone en « Ne pas déranger » / mode avion + Wi-Fi.
- **Chauffe et batterie** : l'encodage 1080p30 chauffe l'appareil et vide la batterie en 1 à 2 h ; brancher le téléphone, préférer 720p30 ou 1080p15, retirer la coque. Un téléphone chaud baisse de lui-même la cadence.
- **Permissions** : HTTPS obligatoire (`getUserMedia`) ; sur iOS, seul Safari (ou un navigateur basé sur WebKit) accède à la caméra ; refuser une fois la permission impose de la rétablir dans Réglages › Safari. Le micro peut être refusé : l'envoi continue en vidéo seule.
- **Objectifs** : iOS n'expose pas toujours les objectifs (ultra grand-angle, télé) via `enumerateDevices` ; le zoom optique n'est pas pilotable. Android expose en général plusieurs caméras arrière.
- **Débit et qualité** : `setParameters` (plafond de débit, réduction d'échelle) est pris en charge par Safari iOS 15+ et Chrome Android ; si l'appel échoue, le flux part sans contrainte.
- **PWA** : un manifeste suffit (ajout à l'écran d'accueil) ; pas de service worker, donc pas de fonctionnement hors ligne ni en arrière-plan (impossible de toute façon pour la caméra).
- **Mode sans échec** : si le service redémarre, les QR affichés deviennent invalides (le secret non réclamé n'est gardé qu'en mémoire) ; les appareils déjà approuvés se reconnectent avec leur jeton.

## Capacité et mesure à réaliser

Capacité initiale visée : **2 à 4 smartphones simultanés** en 720p30 sur un Wi-Fi 5 GHz dédié, chacun avec deux récepteurs (OBS + aperçu). Chaque téléphone encode un flux par récepteur ; limiter les aperçus actifs (bouton « Aperçus en pause ») quand ils ne servent pas.

Cette implémentation **n'a pas été testée sur téléphone réel** (pas de matériel disponible dans l'environnement de développement). Procédure de validation à exécuter sur site :

1. Régie en Ethernet, point d'accès Wi-Fi 5/6 GHz dédié, un iPhone (Safari) et un Android (Chrome).
2. Installer l'AC locale (voir `docs/reseau.md`) ou accepter l'avertissement, ouvrir le QR, appairer, approuver.
3. Vérifier dans OBS (source navigateur `#/camfeed/<id>`, 1920×1080) : image, latence « glass-to-glass » (filmer un chronomètre : viser < 300 ms sur LAN), stabilité 30 min.
4. Noter débit, RTT, pertes, batterie et température après 15, 30 et 60 min pour 720p30 puis 1080p30 ; verrouiller l'écran, recevoir un appel, changer d'objectif, couper/rétablir le Wi-Fi : la reprise doit être automatique, l'état doit passer `degraded` → `offline` → `online`.
5. Monter à 2, 3 puis 4 téléphones ; consigner la charge CPU de la régie et le débit cumulé (≈ 2,5 Mbit/s par téléphone en 720p + 0,35 par aperçu) ; fixer la capacité réelle dans ce document.
6. Tester la révocation (le téléphone doit afficher « Appareil révoqué » en moins de 2 s) et l'expiration du code après 10 min.

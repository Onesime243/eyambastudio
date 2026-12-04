# Réseau local, HTTPS et téléphones

Le service local écoute en **HTTP sur 127.0.0.1:8750** (UI de régie, OBS sur le même poste) et en **HTTPS sur 0.0.0.0:8751** (téléphones et autres postes du réseau local, certificat signé par une AC locale générée au premier démarrage dans `<dossier de données>/tls/`). Le média WebRTC circule **directement** entre téléphones et récepteurs en **UDP** sur des ports éphémères ; seule la signalisation passe par le service.

## Règles d'or

1. **Ne jamais exposer le service sur Internet** : pas de redirection de port sur la box, pas de DMZ, pas de tunnel. Les comptes sont locaux, le TLS est auto-signé, la page `/cam/` n'a pas de compte : tout est conçu pour un réseau de salle fermé.
2. **Wi-Fi dédié** à la régie et aux téléphones-caméras : bande **5 GHz** (ou 6 GHz / Wi-Fi 6E) avec un SSID réservé, mot de passe propre, sans les téléphones de l'assemblée. Désactiver l'*isolation des clients* (AP isolation) et le *band steering* agressif ; canal fixe si possible ; point d'accès placé en vue directe des caméras.
3. **Régie en Ethernet** (le poste qui héberge le service, OBS et les sorties écran). Le Wi-Fi est réservé aux téléphones.
4. Pare-feu du poste de régie : autoriser les connexions entrantes vers **8751/TCP** (HTTPS + WebSocket) et le trafic **UDP entrant/sortant** (WebRTC, plage éphémère ≥ 1024) sur l'interface du réseau local uniquement. Le port 8750/TCP reste en loopback.
5. Pas de STUN/TURN par défaut : les pairs se découvrent par leurs adresses locales. Un serveur TURN n'est utile que si le réseau isole les clients (impossible à corriger) ; il se configure dans la vue Caméras (le secret va au coffre).

## Capacité indicative

| Scénario | Débit montant par téléphone | Total pour 4 téléphones |
| --- | --- | --- |
| 720p30, OBS seul | ≈ 2,5 Mbit/s | ≈ 10 Mbit/s |
| 720p30 + aperçu régie | ≈ 2,9 Mbit/s | ≈ 12 Mbit/s |
| 1080p30 + aperçu régie | ≈ 4,9 Mbit/s | ≈ 20 Mbit/s |

Un point d'accès 5 GHz correct tient cela sans difficulté ; le facteur limitant est plutôt la **chauffe des téléphones** et les interférences 2,4 GHz (à proscrire). Valider sur place avec le mode opératoire de `docs/cameras_smartphones.md`.

## Certificat : installer l'AC locale sur les téléphones

Les navigateurs mobiles exigent HTTPS pour la caméra. Deux options :

- **Accepter l'avertissement** à la première visite (Safari iOS : « Afficher les détails » → « Visiter ce site web » ; Chrome Android : « Paramètres avancés » → « Continuer »). Simple mais à refaire après certains redémarrages, et l'icône « non sécurisé » reste affichée.
- **Installer l'AC locale** « Eyambastudio Local CA » (fichier `tls/ca.crt`, téléchargeable sur le réseau à `https://<ip-régie>:8751/api/v1/network/ca.crt`, chemin affiché dans *Paramètres › Réseau et téléphones*). Plus aucun avertissement ensuite.

### iOS (profil de configuration)

1. Sur l'iPhone, ouvrir `https://<ip-régie>:8751/api/v1/network/ca.crt` dans **Safari** (accepter l'avertissement une fois) → « Autoriser » le téléchargement du profil.
2. Réglages › **Profil téléchargé** → Installer (code de l'appareil).
3. Réglages › Général › Informations › **Réglages des certificats** → activer la confiance totale pour « Eyambastudio Local CA ».
4. Recharger `https://<ip-régie>:8751/cam/` : le cadenas est fermé.

### Android

1. Télécharger `ca.crt` avec Chrome (ou le transférer par câble / partage).
2. Paramètres › Sécurité › Chiffrement et identifiants › **Installer un certificat** › *Certificat CA* → choisir le fichier (Android prévient qu'un certificat CA permet d'inspecter le trafic : normal pour une AC locale).
3. Chrome accepte ensuite le site sans avertissement. Les navigateurs qui ignorent le magasin utilisateur (Firefox) demandent une installation dans leurs propres réglages.

### Hôtes couverts

Le certificat serveur couvre `localhost`, `127.0.0.1`, le nom de la machine, `<machine>.local` et les adresses IPv4 détectées au démarrage (variable `EYAMBA_LAN_HOST` pour forcer une adresse). Si l'adresse de la régie change (DHCP), le certificat est régénéré au démarrage suivant : **réserver une adresse fixe** à la régie sur le point d'accès.

## Dépannage

| Symptôme | Cause probable | Action |
| --- | --- | --- |
| Le QR mène à une page inaccessible | téléphone sur un autre réseau, pare-feu bloque 8751, régie sans adresse LAN | vérifier le SSID, ouvrir 8751/TCP, lire *Paramètres › Réseau* |
| Avertissement de certificat à chaque fois | AC non installée ou adresse IP changée | installer l'AC, réserver l'IP |
| « Cette page doit être ouverte en HTTPS » | adresse `http://` ou port 8750 depuis le téléphone | utiliser `https://…:8751/cam/` |
| Code refusé | code expiré (10 min), déjà utilisé, ou service redémarré | demander un nouveau QR |
| Approuvé mais `connecting` sans image | UDP bloqué, isolation AP, VPN actif sur le téléphone | couper le VPN, désactiver l'isolation, en dernier recours configurer un TURN |
| Image puis `degraded` / « signal perdu » | écran verrouillé, application en arrière-plan, Wi-Fi faible | garder la page au premier plan, rapprocher du point d'accès, 720p |
| Latence > 1 s | 2,4 GHz, point d'accès saturé, aperçus inutiles actifs | passer en 5 GHz, mettre les aperçus en pause |
| OBS affiche « Connexion requise » | source navigateur sans jeton | bouton « Interagir » de la source → se connecter une fois |
| Son en écho dans la salle | micro du téléphone actif | laisser le micro coupé (par défaut) ou couper la piste audio dans OBS |

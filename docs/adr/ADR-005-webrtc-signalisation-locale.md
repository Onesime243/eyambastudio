# ADR-005 : Caméras smartphones en WebRTC avec signalisation locale, sans SFU

Date : 2026-12-04 · Statut : accepté

## Contexte
2 à 4 smartphones doivent envoyer leur caméra à la régie sur le réseau local, sans compte cloud, depuis un navigateur mobile (iOS Safari, Android Chrome), avec appairage approuvé par l'opérateur et révocation immédiate.

## Décision
- Le téléphone ouvre une page web (PWA servie par le service local en HTTPS) et établit une connexion WebRTC **directe** vers le récepteur (page `/#/camfeed/<id>` chargée par OBS ou par Eyambastudio). La signalisation (offre/réponse/ICE) transite par le WebSocket du service.
- Pas de SFU ni de serveur média : sur un réseau local, le pair-à-pair suffit et évite tout module natif. Un aperçu basse résolution pour la régie est une seconde connexion pair-à-pair à débit réduit.
- Un serveur TURN/STUN est configurable pour les réseaux qui bloquent le trafic direct ; ses identifiants vont dans le coffre.
- HTTPS obligatoire : AC locale installable sur les téléphones ou acceptation de l'avertissement.

## Conséquences
- Chaque récepteur supplémentaire coûte un flux encodé au téléphone (chauffe, batterie) : deux récepteurs au plus par téléphone (OBS pleine qualité + aperçu régie).
- Les limites des navigateurs mobiles (veille, arrière-plan, objectifs) ne sont pas contournables ; une application native pourra être ajoutée.
- Latence attendue sous 1 s en bonnes conditions, à mesurer sur matériel réel.

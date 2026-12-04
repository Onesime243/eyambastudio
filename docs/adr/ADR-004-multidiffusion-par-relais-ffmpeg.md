# ADR-004 : Multidiffusion par ingest RTMP local et relais FFmpeg par destination

Date : 2026-12-04 · Statut : accepté

## Contexte
OBS ne gère nativement qu'une sortie de flux. Il faut diffuser vers plusieurs destinations (YouTube, Facebook, TikTok, Instagram, RTMP personnalisé), en paysage et en portrait, avec isolation des pannes et statistiques par destination.

## Décision
- OBS envoie **un** flux programme vers un ingest RTMP local (`node-media-server`, port 1935 par défaut, clé d'ingest aléatoire stockée dans le coffre).
- Pour chaque destination, un processus FFmpeg indépendant relaie (`-c copy`, paysage) ou transcode (composition portrait 9:16 à recadrage contrôlé). Panne, reconnexion (backoff borné) et statistiques sont gérées par destination.
- Un relais distant (serveur autorisé) reste possible en remplaçant les destinations par une seule destination « relais » : il économise le débit montant local mais exige Internet.
- Sans FFmpeg installé, la diffusion est refusée en production ; en mode développeur un relais simulé, étiqueté, exerce les états et l'interface.

## Conséquences
- FFmpeg (LGPL/GPL selon la compilation) est un programme externe appelé par ligne de commande, jamais lié : il doit être installé par l'utilisateur (Homebrew, winget, apt) ; son chemin est configurable.
- Le transcodage portrait coûte du CPU/GPU : encodeur matériel privilégié (VideoToolbox, NVENC, QSV) lorsqu'il existe.
- Le statut « envoi de données » n'implique pas « visible par les spectateurs » : la confirmation de publication par la plateforme n'est pas disponible via RTMP et l'interface le dit explicitement.

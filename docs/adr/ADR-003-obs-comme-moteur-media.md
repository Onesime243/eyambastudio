# ADR-003 : OBS Studio (obs-websocket v5) comme moteur média de la première version

Date : 2026-12-04 · Statut : accepté

## Contexte
Mixage de scènes, capture (UVC, HDMI, NDI, navigateur), encodage matériel, enregistrement MKV et diffusion RTMP sont des problèmes résolus par OBS Studio (GPL-2.0, multiplateforme). Réécrire un encodeur n'est pas raisonnable.

## Décision
- Eyambastudio pilote OBS via `obs-websocket` 5 (intégré à OBS ≥ 28) : scènes, mode studio, transitions, entrées audio, enregistrement, flux, statistiques.
- Les incrustations (paroles, bandeaux, logo) et les caméras smartphones sont fournies à OBS comme **sources navigateur** pointant vers le service local (`/#/overlay/...`, `/#/camfeed/<id>`).
- La projection salle reste rendue par Eyambastudio dans ses propres fenêtres : indépendance totale avec le programme vidéo.
- Un adaptateur `MediaEngine` isole OBS ; un adaptateur **simulé** (mode développeur uniquement, étiqueté) permet de développer et tester sans OBS. En production, la configuration simulée est refusée.

## Conséquences
- OBS doit être installé et configuré par l'utilisateur (procédure dans `docs/obs_et_enregistrement.md`). OBS n'étant pas installé sur le poste de développement, l'adaptateur réel est écrit d'après la spécification obs-websocket 5 et doit être validé sur matériel réel (voir `docs/recette.md`).
- Licences : OBS (GPL-2.0) est un programme séparé, piloté par réseau ; aucune liaison de code. `obs-websocket-js` est MIT.
- Évolutions possibles : SRT/NDI via OBS ; remplacement du moteur par un pipeline FFmpeg/GStreamer derrière la même interface.

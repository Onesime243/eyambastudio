# Rapport de recette (critères du cahier des charges §15)

Date : 2026-12-04. Poste : MacBook Pro M5 Pro, macOS 27.2, Node 24.21, un seul écran, sans OBS, FFmpeg ni smartphone. Légende : ✅ vérifié (tests automatisés et/ou navigateur sur ce poste) · 🟡 vérifié avec un adaptateur **simulé** (logique logicielle uniquement) · ⬜ non réalisable ici ; procédure fournie. **Aucun chiffre de performance n'est garanti : les mesures sont à faire sur le matériel de référence de l'église.**

| # | Critère | Statut | Preuve / procédure |
|---|---|---|---|
| 1 | Rechercher et projeter une référence sans Internet ; changer de traduction ; attribution visible | ✅ avec l'édition de démonstration (texte fictif) ; ⬜ avec une édition réelle | Navigateur : « Jean 3.16-17 » → aperçu → Ctrl+Entrée → LIVE affiche texte, référence, nom d'édition. Tests `bibles.test.ts` (import, recherche FTS, comparaison, refus si droits = false). Procédure réelle : importer WEB/KJV/LSG via `data/bibles/fetch-web.mjs` ou un fichier USFM autorisé, couper le Wi-Fi, répéter. |
| 2 | Importer un chant Markdown, réordonner, afficher le refrain et le retour scène | ✅ | Tests `parsers.test.ts` (Markdown + Ordre), `songs.test.ts` (réordonnancement, projection). Navigateur : refrain projeté en LIVE, retour scène (#/output/role:stage) affiche le refrain et la « Suite ». |
| 3 | Deux écrans ; Preview ≠ Live ; débrancher/rebrancher sans crash | ✅ logique (test `projection.test.ts` : setPreview ne change pas Live avant GO ; écrans déclarés par l'API, rôle conservé, `connected` bascule) ; ⬜ physique | Electron détecte l'écran intégré et le synchronise (vérifié : `display-1 Built-in Retina Display`). Procédure : brancher un projecteur, Paramètres → Écrans → rôle « Salle », débrancher/rebrancher : la fenêtre se ferme puis rouvre, le service continue. |
| 4 | iPhone et Android réels via QR ; commutation ; perte Wi-Fi et reconnexion | 🟡 appairage, signalisation, états online→degraded→offline→online testés (`cameras.test.ts`) ; ⬜ appareils réels | docs/cameras_smartphones.md § validation. |
| 5 | Enregistrement de 90 min ; lecture, son, synchronisation, intégrité | 🟡 cycle start → fichier → chapitres → stop → statut, récupération après incident, refus sous 2 Go (`recordings.test.ts`, moteur simulé) ; ⬜ OBS/FFmpeg réels | docs/obs_et_enregistrement.md § validation. |
| 6 | Deux destinations RTMP de test puis quatre réelles ; panne isolée | 🟡 répétition simulée : 3 destinations en envoi, panne provoquée sur « YouTube (démo) » → `reconnecting` pendant que les autres restent `sending` (navigateur + `broadcasts.test.ts`) ; ⬜ FFmpeg et comptes réels | docs/diffusion_plateformes.md § recette (ingest local + `ffmpeg` réel vers deux serveurs RTMP de test, puis comptes autorisés). |
| 7 | Couper Internet pendant un enregistrement : projection et fichier continuent | ✅ par construction : projection et enregistrement ne dépendent d'aucune ressource réseau (service local, fichiers locaux) ; relais en `reconnecting` avec bannière « les spectateurs ne reçoivent plus le flux » (simulé) ; ⬜ test physique | Débrancher la box pendant un enregistrement réel ; vérifier la fenêtre de sortie et la croissance du fichier MKV. |
| 8 | Aucun secret dans journaux/exports/dépôt ; rôles ; révocation caméra ; restauration de sauvegarde | ✅ tests : coffre chiffré (ciphertext vérifié), clés jamais renvoyées (`hasKey`), `maskSecrets` sur URL RTMP/JSON, permissions observateur refusées (HTTP + WS), révocation → `rtc.error revoked`, `.gitignore` exclut base/coffre/.env ; sauvegarde `VACUUM INTO` testée via l'API | Restauration : procédure dans Paramètres → Sauvegardes et README. |
| 9 | Mesures CPU/GPU, mémoire, latence, images perdues, débit, dérive audio | ⬜ | À mesurer sur le matériel de référence : statistiques OBS (`GetStats`) et des relais affichées dans l'interface ; objectifs initiaux (projection < 200 ms p95, 1080p30 stable, latence mobile < 1 s) non vérifiés. |

## Tests automatisés (sortie réelle du 2026-12-04)
`pnpm -r typecheck` : shared, server, desktop (Electron + UI), mobile sans erreur. `pnpm -r test` : serveur 16 fichiers, **118 tests réussis** (projection, utilisateurs/RBAC/coffre, bibles, chants, cultes, médias, caméras, moteur simulé, enregistrements, diffusion dev et prod, relais, ingest RTMP) ; shared 6 tests. `pnpm build` : tous les paquets construits.

## Vérifications dans le navigateur (Vite + service local, mode dev, données de démonstration)
Connexion, accueil (liste de contrôle), Bible, Chants, Cultes, Médias, Caméras, Régie, Diffusion, Enregistrements, Paramètres (Église, Comptes, Écrans, Moteur, Réseau, Sauvegardes, Journal), sorties salle et retour scène. Aucune erreur console en fonctionnement nominal.

## Ce qui reste à valider sur site (bloquant pour une mise en production)
1. OBS réel : connexion, scènes, sources navigateur, transitions, vumètres, enregistrement, flux vers l'ingest.
2. FFmpeg réel : relais paysage `-c copy`, transcodage portrait, remux MP4.
3. Smartphones iOS et Android : appairage, qualité, latence, chauffe, reconnexion.
4. Deux écrans physiques et projecteur.
5. Comptes de plateformes (YouTube, Facebook ; TikTok et Instagram selon disponibilité d'une clé RTMP).
6. Mesures de performance et test de 90 minutes.

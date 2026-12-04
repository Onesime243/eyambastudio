# ADR-006 : Secrets, authentification locale, RBAC et exposition réseau

Date : 2026-12-04 · Statut : accepté

- Comptes locaux (scrypt), sessions à durée limitée (jeton opaque haché), cookie `HttpOnly SameSite=Strict` pour l'UI, `Bearer` pour les outils ; en-tête `X-Eyamba-Client` exigé sur les requêtes modifiantes par cookie (anti-CSRF).
- RBAC : cinq rôles (administrateur, projection, vidéo, audio, observateur) → permissions fines (`packages/shared/src/roles.ts`) vérifiées côté HTTP et WebSocket. Publication et démarrage de diffusion exigent `broadcasts.publish` et une confirmation explicite.
- Le processus de bureau s'authentifie par un jeton hôte (fichier 0600 régénéré à chaque démarrage).
- Secrets (clés de flux, mots de passe OBS/TURN) : coffre AES-256-GCM ; jamais dans les réponses API, les journaux (`maskSecrets`), les exports ni Git.
- Réseau : HTTP sur loopback uniquement ; HTTPS local sur le LAN ; aucune ouverture vers Internet, aucune télémétrie. Les caméras ne sont jamais exposées publiquement.
- Imports : validation `zod`, limites de taille, chemins confinés au dossier de données.

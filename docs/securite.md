# Sécurité et confidentialité

- **Comptes locaux** : mots de passe hachés (scrypt N=16384), politique de 10 caractères minimum, sessions à durée limitée (12 h par défaut, `EYAMBA_SESSION_TTL_H`), révocation à la désactivation du compte ou au changement de mot de passe.
- **RBAC** : rôles administrateur, projection, vidéo, audio, observateur ; permissions vérifiées sur chaque route HTTP et chaque commande WebSocket. Le dernier administrateur ne peut être retiré.
- **Coffre de secrets** : AES-256-GCM dans SQLite, clé maître dans `vault.key` (0600) ou le trousseau macOS (`EYAMBA_KEYCHAIN=1`). Clés de flux, mots de passe OBS et TURN n'apparaissent jamais dans les réponses, les journaux (`maskSecrets`), les exports, l'interface (après saisie) ni Git (`.gitignore` exclut `var/`, `*.db`, `.env`).
- **Réseau** : HTTP sur 127.0.0.1 uniquement (UI de régie) ; HTTPS sur le LAN avec AC locale pour les téléphones ; aucune connexion sortante initiée par l'application sauf les relais RTMP configurés ; aucune télémétrie. Ne jamais rediriger les ports sur la box. Caméras jamais exposées publiquement.
- **Appairage** : code court à expiration (10 min), approbation par l'opérateur, jeton d'appareil haché, révocation immédiate.
- **CSRF/XSS** : cookie `HttpOnly SameSite=Strict`, en-tête `X-Eyamba-Client` requis pour les mutations par cookie, React échappe le contenu ; les textes importés sont affichés comme texte, jamais injectés en HTML.
- **Imports** : validation `zod`, limites de taille (50 Mo JSON, 2 Go fichiers médias), chemins confinés au dossier de données, formats analysés par des lecteurs maison sans exécution de code.
- **Journal d'audit** : actions sensibles horodatées avec l'utilisateur ; exportable, sans secret.
- **Sauvegardes** : `VACUUM INTO` cohérent, rétention manuelle ; la clé du coffre se sauvegarde séparément. Chiffrement du dossier de données par le système (FileVault/BitLocker) recommandé.
- **Personnes filmées** : prévoir l'information des fidèles et le consentement des représentants légaux pour les mineurs, selon la loi locale ; l'application ne diffuse rien sans action explicite et confirmée d'un utilisateur autorisé.

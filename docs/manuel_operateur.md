# Manuel de l'opérateur (français)

Eyambastudio se pilote depuis une seule interface sombre, utilisable à 1280×720 et plus. Navigation à gauche (Ctrl/Cmd+1 … 0) : Accueil, Cultes, Bible, Chants, Médias, Caméras, Régie, Diffusion, Enregistrements, Paramètres. Les actions critiques (GO, démarrer la diffusion, enregistrer, supprimer) demandent une confirmation et affichent un état en texte, jamais une couleur seule.

## 1. Première configuration
1. Lancez l'application : l'assistant demande le nom de l'église, la langue, le fuseau et crée le premier administrateur (mot de passe de 10 caractères minimum).
2. Paramètres → Comptes : créez les comptes des bénévoles avec leurs rôles (projection, vidéo, audio, observateur ; une personne peut cumuler).
3. Paramètres → Écrans : branchez le projecteur et le retour scène, cliquez « Identifier les écrans », puis affectez les rôles Salle, Retour scène, Aperçu. Les fenêtres de sortie s'ouvrent en plein écran ; un écran débranché garde son rôle et reprend au rebranchement.
4. Paramètres → Moteur vidéo : choisissez OBS (hôte, port 4455, mot de passe obs-websocket), connectez, puis « Créer les sources d'incrustation » et « Créer les scènes recommandées ». Le mode SIMULÉ n'existe qu'en mode développeur et n'envoie aucune image réelle.
5. Paramètres → Réseau : notez l'adresse HTTPS pour les téléphones et, si vous voulez éviter l'avertissement de certificat, installez l'AC locale sur chaque téléphone (docs/reseau.md).

## 2. Préparer un culte
- Cultes → Nouveau culte (ou « Créer un culte » depuis un modèle). Ajoutez des éléments : chant, verset (référence libre), média, annonce, texte libre, compte à rebours, noir, logo, scène vidéo. Glissez-déposez pour réordonner ; notes privées et durées sont facultatives. Enregistrez comme modèle pour les dimanches suivants.
- Chants → Importer : TXT, Markdown (format du cahier : `## Couplet 1`, `## Refrain`, `## Ordre` avec `C1, R, C1, R`), CSV, OpenLyrics, PPTX texte. Une prévisualisation montre sections et erreurs avant validation ; les doublons sont signalés. Renseignez droits et numéro de licence : l'export d'utilisation (Chants → Rapport d'utilisation) sert aux déclarations.
- Bible → Éditions : importez une édition autorisée (USFM, USX, OSIS, JSON, CSV). L'édition « Démonstration » contient un texte fictif, uniquement pour tester la mise en page. Une édition absente est marquée « non installée », jamais remplacée. Les droits de projection/diffusion s'affichent en badge.
- Médias : importez images et vidéos ; définissez le logo de l'église dans Paramètres → Église.

## 3. Pendant le culte : projection salle
- Bible : tapez `Jn 3:16-18`, `Jean 3.16` ou des mots ; Entrée = aperçu, Ctrl/Cmd+Entrée = projeter, ← → verset précédent/suivant. Comparez deux traductions (côte à côte ou superposées) ; les écarts de versification sont signalés sans alignement forcé.
- Chants : ouvrez le chant, « Chant en cours » : clic = aperçu, double-clic = projeter, chiffres 1-9 = sauter à une section, ← → PgUp PgDn = naviguer, Entrée = GO. Les lignes suivantes partent automatiquement au retour scène.
- Panneau Preview / Live (présent partout) : **GO** (Espace ou F5) envoie l'aperçu en direct ; **Noir** (B), **Effacer** (C), **Logo** (L) ; **Annuler** (Ctrl/Cmd+Maj+Z) revient à la sortie précédente ; **Verrou** empêche toute modification de la sortie. Rien ne change sur l'écran public avant GO.
- Cultes → Piloter : suivez le conducteur, « Suivant » projette l'élément suivant selon son type ; l'état passe prêt → en cours → terminé.

## 4. Caméras et smartphones
- Caméras → « Ajouter un smartphone » : montrez le QR (ou dictez le code à 6 caractères et l'adresse). Sur le téléphone : ouvrir la page, autoriser caméra/micro, choisir objectif et qualité, attendre l'approbation. Approuvez avec un nom (« Chorale », « Prédicateur »).
- Le micro du téléphone est coupé par défaut (évite l'écho si une console audio existe). L'écran du téléphone doit rester allumé et l'application au premier plan ; Wi-Fi 5/6 GHz dédié, régie en Ethernet.
- Chaque source a une URL `#/camfeed/<id>` à utiliser comme source navigateur dans OBS. « Révoquer » coupe immédiatement.
- Déclarez les webcams USB, cartes HDMI, caméras IP et partages d'écran pour les référencer dans les scènes (la capture elle-même se fait dans OBS).

## 5. Régie vidéo
Disposition : sources à gauche, Preview/Program du moteur au centre avec, en dessous, la projection salle (indépendante), scènes et audio en bas, destinations et enregistrement à droite. Scènes : clic = PVW, double-clic ou F1–F8 = PGM, Cut / Fondu (durée réglable), T = take. Audio : vumètres, gain, muet, délai de synchronisation, limiteur, « dans le mix live ». Incrustations OBS : paroles, verset, bandeau prédicateur / référence, logo (Paramètres → Moteur vidéo → sources d'incrustation ; activation depuis la régie).

## 6. Enregistrement
Régie → ENR (ou Enregistrements) : confirmation, nom horodaté, MKV résistant aux coupures, espace disque surveillé (avertissement sous 20 Go, refus sous 2 Go). « Chapitre » ajoute un repère ; chaque changement de scène est journalisé (export CSV). À l'arrêt, remux MP4 automatique si FFmpeg est installé (le MKV est conservé). Rien n'est supprimé sans votre confirmation explicite.

## 7. Diffusion
- Diffusion → « Ajouter une destination » : plateforme, orientation (paysage 16:9 ou portrait 9:16), profil (1080p30, 4–6 Mbit/s par défaut), URL RTMP/RTMPS et clé fournies par la plateforme (la clé n'est jamais réaffichée).
- Configurez OBS pour envoyer vers l'ingest local affiché en haut de la page (bouton « Afficher la clé » puis copier) ; l'état « OBS envoie / n'envoie pas de flux » le confirme.
- **Mode répétition** (coché par défaut) : tout se déroule sans publier. Pour un direct réel : décochez, « Démarrer la diffusion », confirmez la liste des destinations. Chaque destination a ses propres états (prête, connexion, envoi, erreur, reconnexion, arrêtée) et statistiques ; la panne de l'une n'arrête pas les autres. « Envoi de données » ne garantit pas que la plateforme publie : vérifiez sur la plateforme.
- Débit montant estimé affiché (quatre flux de 5 Mbit/s ≈ 20 Mbit/s hors marge) ; au-delà de votre connexion, réduisez les profils ou utilisez un relais distant autorisé.
- Si Internet tombe : la projection et l'enregistrement continuent ; les destinations passent en reconnexion et l'interface indique que les spectateurs ne reçoivent plus le flux.

## 8. Clôturer
Arrêter la diffusion, arrêter l'enregistrement, Cultes → Terminer. Enregistrements → ouvrir le dossier ; Cultes → rapport technique et exports ; Paramètres → Journal (audit) et Sauvegardes (sauvegarde immédiate de la base).

## 9. Dépannage rapide
| Symptôme | Vérifier |
|---|---|
| Bandeau « Déconnecté du service local » | le service tourne (relancer l'application) ; journaux dans le dossier de données `logs/server.log` |
| Fenêtre de sortie noire | rôle de l'écran (Paramètres → Écrans), état « Noir » actif, verrou |
| Téléphone « connexion impossible » | même Wi-Fi, adresse HTTPS exacte, avertissement de certificat accepté ou AC installée, code expiré (10 min) |
| OBS injoignable | OBS lancé, serveur WebSocket activé (Outils → Paramètres du serveur WebSocket), port 4455, mot de passe |
| Destination en erreur | URL/clé, FFmpeg installé, OBS envoie bien vers l'ingest, connexion Internet |

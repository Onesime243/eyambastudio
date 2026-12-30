<div class="cover" markdown="1">
<div class="logo">E</div>

# Eyambastudio
<div class="sub">Guide complet de la régie audiovisuelle pour églises — projection, caméras, régie vidéo, enregistrement et diffusion</div>

<div class="meta">Version 0.2 · Décembre 2026 · Application conçue par Mission Charismatique Les Affranchis (Mica Church) · Développée par Onesime Mbulayi · Licence AGPL-3.0</div>
</div>

<div class="toc" markdown="1">
[TOC]
</div>

## 1. Présentation

Eyambastudio est une régie audiovisuelle complète, **gratuite et locale**, développée pour aider les églises à faibles revenus à bien préparer et conduire leurs cultes. Elle a été conçue par **Mission Charismatique Les Affranchis — Mica Church** et développée par **Onesime Mbulayi**.

Avec un seul ordinateur, un projecteur et quelques smartphones, une équipe de bénévoles peut :

- préparer le **conducteur du culte** (chants, versets, annonces, vidéos, compte à rebours) ;
- projeter la **Bible** en plusieurs traductions et les **paroles des chants** sur l'écran de la salle, avec un retour scène pour les musiciens ;
- utiliser des **smartphones comme caméras** sans fil, sur le Wi-Fi de l'église ;
- faire le **montage vidéo en direct** (scènes, incrustations de paroles et de versets) avec OBS Studio ;
- **enregistrer** le culte sur le disque local ;
- **diffuser** simultanément vers YouTube, Facebook, TikTok, Instagram ou tout service RTMP.

> Tout fonctionne **sans Internet** et **sans compte en ligne**. Internet n'est nécessaire que pour la diffusion vers les plateformes. Les données (comptes, chants, Bibles, enregistrements) restent sur l'ordinateur de l'église.

### Ce qu'il faut savoir avant de commencer

| Élément | Rôle | Obligatoire ? |
|---|---|---|
| Eyambastudio | Préparation, projection, caméras, pilotage, enregistrement, diffusion | Oui |
| OBS Studio (gratuit) | Moteur vidéo : mélange des caméras, scènes, incrustations | Pour la vidéo seulement |
| FFmpeg (gratuit) | Relais vers plusieurs plateformes et conversion MP4 | Pour la diffusion seulement |
| Second écran (projecteur, TV) | Écran de la salle et retour scène | Pour la projection |
| Smartphones | Caméras sans fil | Facultatif |

L'interface existe en **français** et en **anglais**, en **mode sombre** (par défaut, adapté à une régie dans la pénombre) et en **mode clair**.

## 2. Installation

Les installateurs se trouvent dans la page *Releases* du dépôt GitHub du projet. Le guide d'installation détaillé est dans `docs/installation.md`.

### macOS

1. Téléchargez le fichier `Eyambastudio-<version>-mac-arm64.dmg` (Apple Silicon) ou `Eyambastudio-<version>-mac-x64.dmg` (Intel), ouvrez-le et glissez **Eyambastudio** dans *Applications*.
2. Au premier lancement, macOS peut refuser l'ouverture car l'application n'est pas notarisée : faites **clic droit → Ouvrir**, puis confirmez.
3. Autorisez l'accès au réseau local si macOS le demande (nécessaire pour les téléphones).

### Windows

1. Téléchargez `Eyambastudio-Setup-<version>-x64.exe` et lancez-le.
2. Si SmartScreen affiche un avertissement, cliquez **Informations complémentaires → Exécuter quand même**.
3. Au premier démarrage, acceptez la demande du **pare-feu Windows** pour les réseaux privés : sans cela, les smartphones ne pourront pas se connecter.

### OBS Studio et FFmpeg

- **OBS Studio** : téléchargez-le sur obsproject.com. Dans OBS, activez le serveur WebSocket (*Outils → Paramètres du serveur WebSocket*), notez le port (4455) et le mot de passe.
- **FFmpeg** : macOS `brew install ffmpeg` ; Windows : téléchargez une version « release » sur ffmpeg.org et ajoutez le dossier `bin` au PATH, ou indiquez son chemin dans *Paramètres → Moteur vidéo*. Eyambastudio détecte FFmpeg automatiquement.

### Dossier de données

| Système | Emplacement |
|---|---|
| macOS | `~/Library/Application Support/Eyambastudio` |
| Windows | `%APPDATA%\Eyambastudio` |
| Linux | `~/.local/share/eyambastudio` |

Il contient la base de données, le coffre des secrets, les certificats, les médias importés, les enregistrements, les sauvegardes et les journaux. **Sauvegardez ce dossier** régulièrement (ou utilisez *Paramètres → Sauvegardes*).

## 3. Premier démarrage

Au premier lancement, un assistant demande le **nom de l'église**, la **langue**, le **fuseau horaire** et crée le **premier compte administrateur** (mot de passe de 10 caractères minimum). Conservez ce mot de passe en lieu sûr : il n'y a pas de récupération par e-mail.

![Écran de connexion](img/fr/01_connexion.png)
*L'écran de connexion. Le sélecteur de langue est en haut à droite.*

Ensuite, chaque bénévole se connecte avec son compte local. Les comptes sont créés par un administrateur (voir le chapitre Paramètres). L'identifiant est celui choisi à la création du compte : ce n'est **pas** une adresse e-mail.

### Mot de passe oublié, identifiant perdu

Le lien **Mot de passe oublié ? Créer un compte**, sous le bouton de connexion, ouvre la récupération de compte. Elle n'est possible que depuis l'application installée sur l'ordinateur de régie (pas depuis un téléphone ni un autre PC du réseau) : qui a accès à cet ordinateur a déjà accès aux données.

![Récupération de compte](img/fr/01b_recuperation.png)
*La récupération de compte : liste des comptes existants, réinitialisation ou création d'un administrateur.*

1. La liste des **comptes existants** s'affiche avec leurs rôles : vous retrouvez l'identifiant oublié.
2. **Réinitialiser le mot de passe** : saisissez deux fois un nouveau mot de passe (10 caractères minimum). Les sessions ouvertes de ce compte sont fermées.
3. **Créer un compte administrateur** : si aucun compte ne convient, créez-en un nouveau avec tous les droits.
4. L'identifiant est reporté dans le formulaire de connexion : entrez le nouveau mot de passe.

Chaque récupération est consignée dans *Paramètres → Journal* (auteur « Poste de régie »).

> **Version de démonstration.** En mode développeur, `pnpm demo:seed` crée une église fictive avec les comptes `admin` / `demo-admin-2026`, `projection` / `demo-projection` et `video` / `demo-video-2026`. Ces comptes n'existent pas dans une installation normale.

## 4. Tour de l'interface

![Accueil](img/fr/02_accueil.png)
*L'accueil : liste de vérification avant le culte et accès rapides.*

### La barre supérieure

De gauche à droite : le nom de l'église, puis les **états en temps réel** :

- **Connecté / Déconnecté** : liaison avec le service local. Si « Déconnecté » apparaît, relancez l'application.
- **Moteur** : OBS connecté ou non. « SIMULÉ » signifie qu'aucune image réelle n'est produite (mode développeur uniquement).
- **ENR** : un enregistrement est en cours.
- **LIVE / RÉPÉTITION** : une diffusion est en cours (réelle ou en répétition).

À droite : le nom de l'utilisateur et ses rôles, le bouton **FR / EN** (langue), le bouton **☾ / ☀** (thème sombre ou clair) et **Se déconnecter**.

### Le menu de gauche

| Page | Raccourci | Usage |
|---|---|---|
| Accueil | Ctrl/Cmd+1 | Vérifications avant le culte |
| Cultes | Ctrl/Cmd+2 | Conducteurs et modèles |
| Bible | Ctrl/Cmd+3 | Recherche, comparaison, projection |
| Chants | Ctrl/Cmd+4 | Bibliothèque et projection des paroles |
| Médias | Ctrl/Cmd+5 | Images, vidéos, logo |
| Caméras | Ctrl/Cmd+6 | Smartphones et autres sources |
| Régie | Ctrl/Cmd+7 | Scènes, audio, enregistrement, destinations |
| Diffusion | Ctrl/Cmd+8 | Plateformes et multidiffusion |
| Enregistrements | Ctrl/Cmd+9 | Fichiers enregistrés |
| Paramètres | Ctrl/Cmd+0 | Configuration |

### Thème clair et thème sombre

![Accueil en mode clair](img/fr/02b_accueil_clair.png)
*Le même écran en mode clair.*

Le thème se change d'un clic (☾ / ☀) dans la barre supérieure ou dans *Paramètres → Apparence* (sombre, clair ou automatique selon le système). Les **fenêtres de sortie** (écran de la salle, retour scène) restent toujours noires : le thème ne concerne que l'écran de l'opérateur.

### Règles communes à toute l'interface

- **Rien ne change sur l'écran public avant GO.** Tout passe d'abord en *Preview*.
- Les actions critiques (GO, démarrer une diffusion, enregistrer, supprimer) demandent une **confirmation**.
- Chaque état est écrit en toutes lettres (« PRÊTE », « HORS LIGNE », « SIMULÉ »…) : jamais une couleur seule.

## 5. Paramètres

Les paramètres sont réservés aux administrateurs, sauf *Apparence* et *À propos*.

### Église

![Paramètres : Église](img/fr/11_param_eglise.png)

Nom affiché, langue par défaut, fuseau horaire, couleur principale et **logo** (utilisé par le bouton *Logo* de la projection et par l'incrustation OBS).

### Comptes et rôles

![Paramètres : Comptes](img/fr/12_param_comptes.png)

Créez un compte par bénévole et attribuez un ou plusieurs rôles :

| Rôle | Peut |
|---|---|
| Administrateur | Tout, y compris les comptes, les écrans, le moteur et les sauvegardes |
| Projection | Bible, chants, médias, cultes, projection salle et retour scène |
| Vidéo | Caméras, scènes, enregistrement, diffusion |
| Audio | Mixage audio du moteur |
| Observateur | Lecture seule (utile pour un écran de contrôle) |

Un compte peut être désactivé sans être supprimé. Chaque action importante est consignée dans le *Journal*.

### Écrans

![Paramètres : Écrans](img/fr/13_param_ecrans.png)

Branchez le projecteur et, si vous en avez un, l'écran de retour scène. Cliquez **Identifier les écrans** : un numéro s'affiche sur chacun. Attribuez ensuite les rôles **Salle**, **Retour scène** ou **Aperçu**. Les fenêtres de sortie s'ouvrent automatiquement en plein écran. Un écran débranché garde son rôle et reprend au rebranchement.

### Moteur vidéo (OBS)

![Paramètres : Moteur vidéo](img/fr/14_param_moteur.png)

1. Choisissez **OBS**, indiquez l'hôte (`127.0.0.1` si OBS tourne sur le même ordinateur), le port **4455** et le mot de passe obs-websocket.
2. Cliquez **Connecter**. L'état passe à « Connecté ».
3. **Créer les sources d'incrustation** ajoute dans OBS les sources navigateur pour les paroles, le verset, le bandeau et le logo.
4. **Créer les scènes recommandées** crée les scènes Plan large, Prédicateur, Chorale, Écran partagé, Bible plein écran, Paroles incrustées, Annonce, Attente.

Le chemin de FFmpeg se règle aussi ici si la détection automatique échoue.

### Réseau et téléphones

![Paramètres : Réseau](img/fr/15_param_reseau.png)

Cette page montre l'**adresse HTTPS** à ouvrir sur les téléphones (par exemple `https://192.168.1.10:8751/cam/`) et permet de télécharger le **certificat de l'autorité locale**. Installer ce certificat sur les téléphones évite l'avertissement de sécurité du navigateur. Conseils : Wi-Fi 5 GHz dédié à la régie, ordinateur de régie en Ethernet.

### Sauvegardes

![Paramètres : Sauvegardes](img/fr/16_param_sauvegardes.png)

**Sauvegarder maintenant** crée une copie datée de la base de données dans le dossier `backups`. Faites-le après chaque préparation de culte importante et avant une mise à jour.

### Journal

![Paramètres : Journal](img/fr/17_param_journal.png)

Le journal d'audit liste qui a fait quoi et quand (connexions, projections, diffusions, suppressions). Il est exportable en CSV.

### Apparence et À propos

![Paramètres : Apparence](img/fr/18_param_apparence.png)

Langue de l'interface et thème. La page *À propos* rappelle l'origine du projet, la version installée et les licences.

![À propos](img/fr/19_a_propos.png)

## 6. Préparer un culte

### Cultes (conducteurs)

![Cultes](img/fr/03_cultes.png)

1. **Nouveau culte** ou **Créer depuis un modèle**.
2. Ajoutez des éléments : chant, verset (référence libre), média, annonce, texte libre, compte à rebours, noir, logo, scène vidéo.
3. Glissez-déposez pour réordonner ; ajoutez des notes privées et des durées si vous le souhaitez.
4. **Enregistrer comme modèle** pour réutiliser la structure les dimanches suivants.

### Chants

![Chants](img/fr/05_chants.png)

- **Nouveau chant** : titre, auteur, langue, étiquettes, paroles par sections (`Couplet 1`, `Refrain`, `Pont`…) et ordre de projection.
- **Importer** : fichiers TXT, Markdown, CSV, OpenLyrics ou PowerPoint (texte). Une prévisualisation montre les sections détectées et les erreurs avant validation ; les doublons sont signalés.
- Renseignez les **droits** (domaine public, licence CCLI ou autre, autorisation de l'auteur). Le **Rapport d'utilisation** liste les chants projetés sur une période, pour vos déclarations.
- **Listes** : regroupez les chants par thème ou par équipe de louange. L'étoile marque un favori.

Format Markdown reconnu à l'import :

```
# Louons le Seigneur
## Couplet 1
Louons le Seigneur, célébrons-le
## Refrain
Il est bon, il est avec nous
## Ordre
C1, R, C1, R
```

### Bible

![Bible](img/fr/04_bible.png)

- **Éditions…** : importez une traduction autorisée (formats USFM, USX, OSIS, JSON ou CSV). Aucun texte biblique n'est fourni avec l'application ; l'édition « Démonstration » contient un texte fictif, uniquement pour tester la mise en page.
- Tapez une référence (`Jn 3:16-18`, `Jean 3.16`, `Ps 23`) ou des mots à rechercher.
- Choisissez une **édition secondaire** pour comparer deux traductions côte à côte.
- Les versets choisis vont dans la **liste préparée** ; **Historique** et **Favoris** gardent les passages déjà utilisés.

### Médias

![Médias](img/fr/06_medias.png)

Importez images (JPG, PNG) et vidéos (MP4, WebM). Un média se projette comme n'importe quel élément : aperçu, puis GO. Les vidéos peuvent être lues en boucle.

## 7. Pendant le culte : la projection

Le panneau **Preview / Live** est présent sur les pages Bible, Chants, Médias et Régie.

| Bouton | Raccourci | Effet |
|---|---|---|
| **GO** | Espace ou F5 | Envoie l'aperçu sur l'écran de la salle |
| Noir | B | Écran noir (les musiciens gardent le retour scène) |
| Effacer | C | Retire le texte, garde le fond |
| Logo | L | Affiche le logo de l'église |
| Annuler | Ctrl/Cmd+Maj+Z | Revient à la sortie précédente |
| Verrou | — | Empêche toute modification de la sortie |

**Bible** : <kbd>Entrée</kbd> = aperçu, <kbd>Ctrl/Cmd+Entrée</kbd> = projeter, <kbd>←</kbd> <kbd>→</kbd> = verset précédent/suivant.

**Chants** : ouvrez le chant puis *Chant en cours* : un clic = aperçu, double-clic = projeter, chiffres 1 à 9 = sauter à une section, <kbd>PgUp</kbd> <kbd>PgDn</kbd> = naviguer, <kbd>Entrée</kbd> = GO. Les lignes suivantes partent automatiquement sur le retour scène.

**Cultes → Piloter** : suivez le conducteur ; **Suivant** projette l'élément suivant selon son type. L'état de chaque élément passe de *prêt* à *en cours* puis *terminé*.

Le sélecteur de **thème de projection** (en bas du panneau) change la mise en page de l'écran de la salle (police, taille, fond, ombre). Les thèmes se définissent dans *Paramètres → Église*.

## 8. Caméras et smartphones

![Caméras](img/fr/07_cameras.png)

### Ajouter un smartphone

1. **Ajouter un smartphone** : un **QR code** et un **code à 6 caractères** apparaissent (valables 10 minutes).
2. Sur le téléphone : scannez le QR (ou ouvrez l'adresse HTTPS et tapez le code), acceptez l'avertissement de certificat si l'autorité locale n'est pas installée, autorisez la caméra et le micro.
3. Choisissez l'objectif (avant/arrière), la qualité (720p ou 1080p) et attendez l'approbation.
4. Sur l'ordinateur, **approuvez** le téléphone en lui donnant un nom (« Chorale », « Prédicateur »). Il apparaît alors dans la liste des sources.

Conseils : écran du téléphone allumé et application au premier plan ; micro coupé par défaut (évite l'écho si une console audio existe) ; un support stable ; branchez le chargeur.

### Utiliser une caméra dans OBS

Chaque source possède une **adresse de réception** (`#/camfeed/<id>`) à utiliser comme *source navigateur* dans OBS. Les scènes recommandées en créent une par caméra. **Révoquer** coupe immédiatement un téléphone.

### Autres sources

Déclarez aussi les webcams USB, cartes de capture HDMI, caméras IP et partages d'écran pour les référencer dans les scènes (la capture elle-même se fait dans OBS).

## 9. Régie vidéo

![Régie](img/fr/08_regie.png)
*La régie : sources à gauche, Preview/Program au centre, destinations et enregistrement à droite, scènes et audio en bas.*

- **Scènes** : clic = Preview (PVW), double-clic ou <kbd>F1</kbd>–<kbd>F8</kbd> = Programme (PGM). **Cut** passe immédiatement ; **Fondu** utilise la durée indiquée (ms). <kbd>T</kbd> = *take* (bascule Preview → Programme).
- **Projection salle (indépendante)** : la projection de la salle est pilotée séparément du programme vidéo. On peut par exemple diffuser le prédicateur en vidéo tout en projetant un verset dans la salle.
- **Audio** : vumètres, gain, muet, délai de synchronisation, limiteur, inclusion dans le mix live. Les valeurs sont toujours affichées en texte.
- **Incrustations OBS** : paroles, verset, bandeau prédicateur / référence, logo. Activez-les depuis la régie ; leur contenu suit automatiquement la projection.
- **Multiview** : mosaïque de toutes les caméras en ligne.

## 10. Enregistrement

![Enregistrements](img/fr/10_enregistrements.png)

- **ENR** (régie) ou *Enregistrements → Démarrer* : après confirmation, un fichier MKV horodaté est créé. Le format MKV résiste aux coupures de courant.
- L'espace disque est surveillé : avertissement sous 20 Go, refus sous 2 Go.
- **Chapitre** ajoute un repère ; chaque changement de scène est journalisé (export CSV).
- À l'arrêt, un **MP4** est produit automatiquement si FFmpeg est installé (le MKV est conservé).
- Rien n'est supprimé sans votre confirmation explicite.

## 11. Diffusion

![Diffusion](img/fr/09_diffusion.png)

### Principe

OBS envoie **un seul flux** vers l'ingest local d'Eyambastudio ; FFmpeg relaie ensuite ce flux vers **chaque destination** séparément. La panne d'une destination n'arrête pas les autres.

### Configurer

1. Dans OBS : *Paramètres → Flux → Service « Personnalisé »*, serveur `rtmp://127.0.0.1:1935/live`, clé = la **clé de flux OBS** affichée (bouton *Afficher la clé* puis *Copier*).
2. **Ajouter une destination** : plateforme, orientation (paysage 16:9 ou portrait 9:16), profil (1080p30 par défaut), URL RTMP/RTMPS et clé fournies par la plateforme. La clé est chiffrée et **jamais réaffichée**.
3. Vérifiez le **débit montant estimé** : quatre flux à 5 Mbit/s ≈ 20 Mbit/s, hors marge. Au-delà de votre connexion, réduisez les profils ou utilisez un relais distant.

### Répéter puis diffuser

- **Mode répétition** (coché par défaut) : tout se déroule sans rien publier. Utilisez-le pour tester OBS, FFmpeg et le réseau.
- Pour un direct réel : décochez le mode répétition, **Démarrer la diffusion**, confirmez la liste des destinations.
- Chaque destination affiche son état : *prête*, *connexion*, *envoi*, *erreur*, *reconnexion*, *arrêtée*, avec ses statistiques.

> « Envoi de données » ne garantit pas que la plateforme publie : vérifiez sur la plateforme elle-même. Si Internet tombe, la projection et l'enregistrement continuent ; les destinations passent en reconnexion.

## 12. Clôturer le culte

1. Arrêter la diffusion.
2. Arrêter l'enregistrement (attendre la fin du MP4).
3. *Cultes → Terminer* : rapport technique et exports.
4. *Paramètres → Sauvegardes → Sauvegarder maintenant*.

## 13. Dépannage

| Symptôme | Vérifier |
|---|---|
| « Déconnecté » dans la barre supérieure | Relancez l'application ; journaux dans `logs/server.log` du dossier de données |
| Fenêtre de sortie noire | Rôle de l'écran (*Paramètres → Écrans*), état « Noir » actif, verrou |
| Téléphone « connexion impossible » | Même Wi-Fi, adresse HTTPS exacte, certificat accepté, code expiré (10 min), pare-feu Windows |
| OBS injoignable | OBS lancé, serveur WebSocket activé, port 4455, mot de passe |
| « FFmpeg introuvable » | Installer FFmpeg ou indiquer son chemin dans *Paramètres → Moteur vidéo*, puis *Détecter à nouveau* |
| Destination en erreur | URL et clé, OBS envoie bien vers l'ingest, connexion Internet |
| Mot de passe ou identifiant oublié | Lien « Mot de passe oublié ? » sur l'écran de connexion, depuis l'ordinateur de régie (chapitre 3) |

## 14. Sécurité et données

- Mots de passe hachés (scrypt), sessions locales, protection anti-CSRF, cinq rôles.
- Les clés de flux et mots de passe OBS sont chiffrés dans un **coffre** (AES-256-GCM ; trousseau macOS en option).
- Les téléphones utilisent HTTPS avec une autorité locale propre à l'église.
- Journal d'audit de toutes les actions sensibles.
- Aucune donnée n'est envoyée hors de l'ordinateur, sauf les flux de diffusion que vous démarrez.

## 15. Annexes

### Raccourcis clavier

| Touche | Action |
|---|---|
| Ctrl/Cmd + 1 … 0 | Changer de page |
| Espace / F5 | GO (projection) |
| B / C / L | Noir / Effacer / Logo |
| Ctrl/Cmd + Maj + Z | Annuler la dernière projection |
| F1 … F8 | Scène en programme |
| T | Take (Preview → Programme) |
| R | Enregistrement |
| ← → | Verset précédent / suivant |
| 1 … 9 | Section du chant |

### Glossaire

- **Preview / Program (PVW / PGM)** : ce qui est préparé / ce qui est diffusé.
- **GO / Take** : envoyer l'aperçu en direct.
- **Ingest** : point d'entrée local qui reçoit le flux d'OBS.
- **Incrustation (lower third)** : texte superposé à la vidéo.
- **Retour scène** : écran destiné aux musiciens et au prédicateur, avec les lignes suivantes.

### Licence et crédits

Eyambastudio est publié sous licence **AGPL-3.0-only**. OBS Studio (GPL-2.0) et FFmpeg (LGPL/GPL) sont des programmes séparés, non distribués avec l'application. Conception : Mission Charismatique Les Affranchis — Mica Church. Développement : Onesime Mbulayi.

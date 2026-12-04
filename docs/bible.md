# Module Bible (cahier des charges §4)

Le module Bible permet de projeter des versets en assemblée à partir d'éditions **importées localement**. Aucune édition
biblique n'est livrée avec l'application : chaque texte doit être fourni par l'opérateur après vérification des droits.
Toutes les fonctions (navigation, recherche plein texte, comparaison, favoris, liste préparée) fonctionnent **hors ligne** ;
aucune requête de recherche ne quitte le poste de régie.

## 1. Éditions et droits

### Manifeste `data/bibles/manifest.json`
Le manifeste décrit les éditions connues (français, anglais, lingala, kikongo / kituba, tshiluba) avec, pour chacune :
identifiant, langue, variante, titre, canon, **source à vérifier** (éditeur, société biblique, API.Bible, eBible.org,
Digital Bible Library), licence, mention d'attribution, droits de projection / diffusion / hors ligne (`true`, `false` ou
`'unknown'`), date de vérification (`verifiedAt`), statut et notes.

Règles d'honnêteté appliquées au manifeste :
- les mentions d'éditeur et de source sont des **pistes à confirmer**, pas des faits établis ;
- KJV et Louis Segond 1910 sont des candidats « domaine public historique », **à vérifier selon le territoire** et selon
  l'édition numérique réellement importée (une révision ou une mise en forme peut être protégée) ;
- la World English Bible est le candidat libre (domaine public **déclaré par eBible.org**, à confirmer en lisant la notice) ;
- aucune disponibilité des traductions en lingala, kikongo, kituba ou tshiluba n'est présumée : l'édition exacte doit être
  identifiée avec la société biblique avant tout import ;
- TOB = Traduction œcuménique de la Bible (édition complète, canon étendu) ; ne pas confondre avec le **livre de Tobie**
  (identifiant de livre `Tob` dans le référentiel) ;
- pour la Bible de Jérusalem, plusieurs états du texte existent et une « Nouvelle Bible de Jérusalem » a été annoncée :
  à clarifier avec l'éditeur.

Au démarrage, le serveur charge le manifeste dans la table `bible_editions` (upsert). Le statut `installed`, la date
d'installation et le nombre de versets d'une édition déjà importée ne sont **jamais écrasés**. Un manifeste
complémentaire peut être déposé dans `<dossier de données>/bibles/manifest.json`.

### Statuts
| Statut | Sens |
|---|---|
| `installed` | texte importé, utilisable |
| `not_installed` | fiche connue, aucun texte |
| `to_verify` | droits à vérifier avant import (par défaut pour les éditions protégées) |
| `blocked` | droits refusés : l'import est interdit sauf déclaration explicite `projectionAllowed = true` |

### Droits à la projection
- `projectionAllowed === false` (ou statut `blocked`) → la commande `bible.project` refuse avec l'erreur `403 rights` ;
- `'unknown'` → la projection est acceptée mais la réponse contient un avertissement (affiché en régie : badge « droits inconnus ») ;
- la mention d'attribution est intégrée à la diapositive (`SlideContent.attribution`) et affichée sous le texte en régie.

## 2. Import local

Formats pris en charge (analyseurs maison, sans dépendance) :

| Format | Détails |
|---|---|
| **USFM** (`.usfm`, `.sfm`, `.ptx`) | `\id`, `\c`, `\v` (plages `\v 1-2` rapportées), `\h` et `\toc1/2/3` → noms de livres et alias, paragraphes et poésie conservés, notes `\f…\f*`, références `\x…\x*` et figures supprimées, titres de section ignorés. Plusieurs livres peuvent être concaténés. |
| **USX** (`.usx`, `.xml`) | versions 2 et 3, jalons `sid`/`eid`, `<note>` supprimées, `<char>` conservé, en-têtes `h`/`toc`. |
| **OSIS** (`.xml`, `.osis`) | versets englobants ou jalons `sID`/`eID`, `<note>` et `<title>` supprimés, en-tête `<work>` lu (titre, langue, droits). |
| **JSON** (`.json`) | format documenté ci-dessous. |
| **CSV** (`.csv`, `.tsv`) | en-tête `book,chapter,verse,text` (ordre libre, `;` ou tabulation acceptés, guillemets, multiligne). |

`book` accepte un identifiant OSIS (`John`), un code USFM (`JHN`) ou un nom connu (`Jean`, `Jn`).

### Format JSON
```json
{
  "edition": { "id": "mon-edition", "title": "…", "abbreviation": "…", "language": "fr", "canon": "protestant",
               "source": "…", "license": "…", "attribution": "…",
               "projectionAllowed": "unknown", "broadcastAllowed": "unknown", "offlineAllowed": "unknown" },
  "books": [{ "id": "John", "name": "Jean", "shortName": "Jn", "aliases": ["Yoane"] }],
  "verses": [{ "book": "John", "chapter": 3, "verse": 16, "text": "…" }]
}
```

### Garanties
- validation stricte (`zod` pour JSON et pour les métadonnées), limite de taille **64 Mo**, transaction unique
  (en cas d'erreur d'analyse rien n'est écrit) ;
- rapport d'import : erreurs, avertissements (60 premiers), lignes ignorées, livres inconnus, versets dupliqués
  (première occurrence conservée), versets vides ;
- l'index plein texte `verses_fts` (FTS5, `unicode61 remove_diacritics 2`) est alimenté dans la même transaction ;
- les noms de livres de l'édition (`\h`, `\toc`, `books[].name/aliases`) sont enregistrés via `registerBookAliases`
  pour que « Yoane 3:16 » soit compris si l'édition en lingala le déclare ; ils sont rechargés au démarrage ;
- chaque import et désinstallation est journalisé dans l'audit (`bibles.import`, `bibles.uninstall`).

### Routes
- `POST /api/v1/bibles/import` — multipart : champ `file` + métadonnées texte (`editionId`, `title`, `language`,
  `format`, `projectionAllowed`…), permission `bibles.import` ;
- `POST /api/v1/bibles/import-path` — `{ path, chosen?, …métadonnées }` ; le chemin doit être dans
  `<dossier de données>/imports`, dans `data/bibles` du dépôt, ou être un fichier choisi via la boîte de dialogue du
  bureau (`chosen: true`, requête locale uniquement) et d'extension admise ;
- `DELETE /api/v1/bibles/:id` — désinstalle (versets, livres, index) ; la fiche du manifeste est conservée.

Depuis la régie : « Éditions… » → formulaire d'import (fichier via `<input type=file>` ou « Parcourir (bureau) » dans
l'application Electron), statut et droits de chaque édition, désinstallation avec confirmation.

## 3. Édition de démonstration
`demo-fr` (« Démonstration (texte non biblique) », `is_demo = 1`) contient des « versets » **explicitement fictifs** qui
décrivent leur propre fonction de test (ex. « Texte de démonstration, Jean 3.16 : ce contenu sert uniquement à tester la
mise en page. »). Elle est chargée automatiquement en mode développeur, par le seeder `DEMO_SEEDERS` (`seed-demo`) et
importable depuis `data/bibles/demo-fr.json`. Les fixtures `data/bibles/fixtures/demo.{usfm,usx,osis.xml,json,csv}`
servent aux tests des analyseurs. **Aucun texte biblique n'est inventé ni cité de mémoire.**

## 4. World English Bible : `data/bibles/fetch-web.mjs`
Script Node sans dépendance, **à exécuter manuellement** par l'opérateur, service local démarré :
```
node data/bibles/fetch-web.mjs [--url URL_ZIP] [--server http://127.0.0.1:8750] [--token JETON] [--id en-web]
```
1. télécharge l'archive USFM d'eBible.org (URL par défaut `https://ebible.org/Scriptures/engwebp_usfm.zip` — identifiant
   du paquet et URL **à confirmer** sur ebible.org, surchargeables par `--url`) ;
2. lit l'archive et **affiche la notice de droits** (`copr.htm`) ; vérifie qu'elle mentionne « public domain » ;
3. demande une confirmation explicite : « oui » marque les droits de projection / diffusion / hors ligne comme vérifiés
   (`verifiedAt` = date du jour) ; sinon l'import peut se faire avec des droits inconnus (avertissement à chaque projection) ;
4. concatène les fichiers USFM et les envoie à `POST /api/v1/bibles/import` (jeton : `--token`, `EYAMBA_TOKEN`, fichier
   `host.token` du poste de régie, ou connexion par compte).

Limites : ZIP64 non pris en charge ; le script ne vérifie pas la signature de l'archive ; la mention « World English
Bible » est une marque d'eBible.org et ne doit pas désigner un texte modifié.

## 5. API de lecture
| Route | Rôle |
|---|---|
| `GET /api/v1/bibles` | éditions (statut, droits, `isDemo`, `verseCount`), dernier verset projeté, limite d'import |
| `GET /api/v1/bibles/:id/books` | livres (nom propre à l'édition, nombre de chapitres, testament) |
| `GET /api/v1/bibles/:id/chapters/:book` | chapitres et nombre de versets |
| `GET /api/v1/bibles/:id/verses?ref=Jn 3:16-18` | versets d'une référence (`parseReference`) ; chapitre entier si aucun verset ; 200 versets maximum |
| `GET /api/v1/verses/search?q=…&edition=…&limit=…` | recherche FTS5 hors ligne ; si `q` est une référence valide, `reference` est renvoyée en premier ; `marked` contient le texte avec les termes encadrés par `\u0001`/`\u0002` |
| `GET /api/v1/bibles/compare?ref=…&a=…&b=…` | les deux textes ; `missing: 'a' \| 'b'` quand un verset manque (canon / versification) ; `verse_mappings` appliqué et signalé (`mapped`) s'il existe, sinon aucun alignement implicite et un avertissement |
| `GET/POST/DELETE /api/v1/bibles/favorites[/:id]` | favoris de l'utilisateur (ou partagés avec `shared: true`) |
| `GET/POST/DELETE /api/v1/bibles/history` | historique (200 entrées par utilisateur) |
| `GET/PUT /api/v1/bibles/prepared?scope=user\|global` | liste préparée, stockée dans `settings` (`bible.prepared.<userId>` ou `bible.prepared`) ; la liste partagée exige `projection.control` |

Toutes ces routes exigent `bibles.read`.

## 6. Commandes WebSocket (permission `projection.control`)
- `bible.project { editionId, ref, secondaryEditionId?, go? }` → construit un `SlideContent { kind: 'verse', reference,
  editionId, editionTitle, text, attribution, secondary? }`, appelle `projection.setPreview` (puis `projection.go` si `go`),
  journalise l'historique et publie l'événement `bible.projected`. Réponse : `{ slide, warnings, last }`.
  Refus : `403 rights` si `projectionAllowed === false`, `409 not_installed`, `404 no_verses`.
- `bible.next` / `bible.prev { go? }` → verset suivant / précédent dans l'ordre canonique de l'édition (passe au chapitre
  et au livre suivants), par rapport au dernier verset projeté.
- Tranche d'état `bibles` : liste des éditions (manifeste résumé), réservée aux clients authentifiés.

## 7. Régie (`packages/desktop/src/views/Bible.tsx`)
- barre de recherche unique : référence (`Jn 3:16-18`, `Jean 3.16`, `Ps 23`) ou mots ; `Entrée` = aperçu,
  `Ctrl/Cmd+Entrée` = projeter, `←` / `→` = verset précédent / suivant, `/` = focus recherche, `Échap` = retour navigation ;
- éditions principale et secondaire (comparaison côte à côte ou superposée ; versets absents indiqués en toutes lettres) ;
- navigation livre → chapitre → versets (clic : un verset, Maj+clic : plage, double-clic : aperçu) ;
- résultats plein texte avec surlignage ; boutons Aperçu / Projeter / Précédent / Suivant / Favori / Préparer ;
- liste préparée (réordonnancement, envoi à l'aperçu, « Ma liste » ou « Liste partagée »), favoris, historique ;
- attribution et badges de droits (« Projection autorisée », « Droits inconnus », « Projection interdite », « DÉMO ») ;
- `<ProjectionPanel compact />` en haut à droite (GO, Noir, Effacer, Logo, verrou).

## 8. Tests
```
pnpm --filter @eyamba/server exec vitest run src/modules/bibles
```
`parsers.test.ts` (USFM, USX, OSIS, JSON, CSV, détection) et `bibles.test.ts` (manifeste, navigation, import multipart et
par chemin, recherche, comparaison et `verse_mappings`, commandes de projection, refus de droits, permissions, favoris,
liste préparée, désinstallation) sur les ports 18800/18801, base en mémoire.

## 9. Limites connues
- `verse_mappings` est vide par défaut : aucune correspondance de versification (ex. Psaumes) n'est fournie ; sans table,
  les numéros identiques sont supposés correspondre et les écarts sont **signalés**, jamais réalignés en silence ;
- les archives ZIP ne sont pas importables directement depuis la régie (le script `fetch-web.mjs` les lit) ;
- les analyseurs ignorent les livres hors du référentiel (`BOOKS` de `@eyamba/shared`) : périphériques, glossaires et
  livres deutérocanoniques absents du référentiel sont rapportés comme « livres inconnus » ;
- les alias de noms de livres sont globaux au processus : deux éditions déclarant le même alias pour deux livres différents
  se disputent la résolution (la dernière enregistrée gagne) ;
- l'édition de démonstration n'a aucune valeur liturgique et ne doit pas être projetée en culte.

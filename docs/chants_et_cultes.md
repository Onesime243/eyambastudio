# Chants, conducteur de culte et bibliothèque médias

Trois modules serveur (`packages/server/src/modules/{songs,services,media}`) et trois vues (`packages/desktop/src/views/{Songs,Services,Media}.tsx`).
Aucune dépendance ajoutée : lecteur ZIP, analyseurs et lecture des en-têtes d'images sont écrits en TypeScript pur.

## Chants (`songs`)

### Modèle
- `songs` (titre, auteur, langue, étiquettes JSON, tonalité, copyright, n° de licence, `rights_status`, `translation_of`, favori) ;
- `song_sections` (`lines` JSON, `slide_breaks` JSON = index de lignes où une diapositive **commence**) ;
- `song_arrangements` (`order` JSON de libellés de sections, `is_default`) ; `songs_fts` (titre, auteur, paroles, `unicode61 remove_diacritics 2`) ;
- `playlists`, `song_usage` (date, contexte `projection` / `service` / `broadcast`, culte).
- Versions linguistiques : `translation_of` lie une traduction à son original ; `GET /songs/:id` renvoie `translations` (toute la famille). L'affichage bilingue prend, pour chaque section, la section **de même position** dans la traduction et aligne les lignes par index (`secondaryLines`).

### Import (`parsers.ts`, `zip.ts`)
| Format | Détection | Règles |
|---|---|---|
| TXT | `.txt` ou repli | Sections séparées par une ligne vide ; en-têtes reconnus avec ou sans deux-points / crochets : Couplet n, Strophe, Verse n, Refrain, Chorus, Pont, Bridge, Pré-refrain, Pre-chorus, Tag, Coda, Intro, Outro, Fin. Bloc sans en-tête → « Couplet n ». Premier bloc d'une seule ligne = titre ; ou bloc `Titre: … / Auteur: … / Tonalité: …`. |
| Markdown | `---` frontmatter ou `## ` | Frontmatter YAML simple (`title, author, language, key, copyright, licenseNumber, rights, tags`). `# Titre`, `## Couplet 1`, `## Refrain`… Une ligne vide **dans** une section = coupure manuelle de diapositive. `## Ordre` (ou `## Order`) : `C1, R, C1, R` / `V1, C, B` ; la lettre C est tranchée selon le style des en-têtes (Couplet en français, Chorus en anglais). |
| CSV | `.csv` ou en-tête `title…lyrics` | Colonnes `title, author, language, lyrics` (+ `key, copyright, license, tags, rights`), séparateur `,` ou `;`, guillemets RFC 4180 ; les paroles sont analysées comme du TXT. Un fichier = plusieurs chants. |
| OpenLyrics | `<song` | `<titles>`, `<authors>`, `<copyright>`, `<ccliNo>`, `<key>`, `<themes>`, `<verseOrder>` ; `<verse name="v1|c|b|p|t|i|e">`, `<br/>` = ligne, chaque `<lines>` = une diapositive (coupure). Accords ignorés ; strophes d'une autre `lang` signalées et ignorées. |
| PPTX | signature `PK` | Lecteur ZIP minimal (répertoire central + `inflateRawSync`), `ppt/slides/slideN.xml` triés numériquement, chaque `<a:p>` = une ligne (`<a:t>` concaténés), une diapositive = section « Diapo N ». Titre : `docProps/core.xml` ou nom du fichier. |

Flux : `POST /api/v1/songs/import/preview` (multipart `file…` **ou** JSON `{ files: [{ name, text | base64, format? }] }`) → `{ items: [{ file, format, song, errors, warnings, duplicateOf }] }` ;
puis `POST /api/v1/songs/import { songs: ParsedSong[], replace?: boolean }` → `{ created, replaced, skipped, errors }`.
Doublon = même titre normalisé (sans accents ni ponctuation) **et** mêmes deux premières lignes ; signalé et ignoré sauf `replace: true` (le chant existant est alors remplacé en conservant favori et lien de traduction).

### API (permissions `songs.read` / `songs.write`)
- `GET /songs?q=&tag=&language=&favorite=1&translationOf=` (FTS préfixe + filtres), `GET /songs/tags`, `GET/POST/PUT/DELETE /songs/:id` (sections et arrangements inclus, remplacement complet), `POST /songs/:id/favorite { favorite? }`, `GET /songs/:id/slides?arrangementId&translationId&maxLines`.
- Listes : `GET/POST /songs/playlists`, `PUT/DELETE /songs/playlists/:id`.
- Utilisations : `GET /songs/usage?from&to` (JSON), `GET /songs/usage/export?from&to` (CSV : date, titre, auteur, licence, copyright, droits, contexte, culte).
- `songToSlides(song, arrangement, { maxLines, translation? })` (`slides.ts`) : découpe chaque section selon `slideBreaks` puis `maxLines` (répartition équilibrée, jamais de ligne coupée) et produit des `SlideContent { kind: 'song' }` (+ `sectionIndex`).

### Commandes WebSocket (`projection.control`)
- `songs.project { songId, slideIndex, arrangementId?, translationId?, go?, serviceId? }` → `projection.setPreview` + `projection.setStage({ nextLines })` (lignes de la diapositive suivante au retour scène) + `projection.go` si `go`. Une ligne `song_usage` est enregistrée à chaque passage à un nouveau chant.
- `songs.next { go? }`, `songs.prev { go? }`, `songs.jump { sectionLabel, go? }`, `songs.clear`.
- Tranche d'état `songs.current` `{ songId, title, slideIndex, slides, arrangementId, translationId, serviceId }`.

### UI (`#/songs`)
Bibliothèque (recherche instantanée, langue, étiquette, favoris) ; `#/songs/<id>` = mode chant en cours : grille des diapositives (clic = aperçu, double-clic = projeter), boutons de sections, arrangement, affichage bilingue, `ProjectionPanel compact`. Clavier : ← → ↑ ↓ PgUp PgDn, chiffres 1-9 = section, Entrée = GO (Espace/F5/B/C/L restent ceux du panneau de projection).
`#/songs/<id>/edit` = éditeur (métadonnées, droits, sections avec type/libellé/texte, coupure manuelle = ligne `---`, arrangements par glisser-déposer ou ←→, lien de traduction). `#/songs/import`, `#/songs/playlists`, `#/songs/usage`.

## Conducteur de culte (`services`)
- `GET /services?when=upcoming|past|all` (tri `starts_at`), `POST /services { title, startsAt, notes?, items? }`, `GET/PUT/DELETE /services/:id`, `POST /services/:id/duplicate`, `POST /services/:id/status { status }`, `POST /services/:id/to-template { name }`.
- Items : `POST /services/:id/items` (`type, title, payload, durationSec?, notes?, position?`), `PUT/DELETE /services/:id/items/:itemId`, `POST /services/:id/items/reorder { ids }`. Charges utiles attendues : `song { songId, arrangementId?, translationId? }`, `verse { ref, editionId? }`, `media { assetId, loop? }`, `announcement { body }`, `freetext { text }`, `countdown` (durée = `durationSec`), `scene { sceneName }`, `blank`/`logo` (vide).
- Modèles : `GET/POST /services/templates`, `PUT/DELETE /services/templates/:id`, `POST /services/from-template { templateId, title?, startsAt }`.
- Exports : `GET /services/:id/export` (JSON portable `eyambastudio.service` v1, avec titre/auteur des chants et nom des médias), `GET /services/:id/export.csv` (position, type, titre, durée, heure prévue + détail, notes). Rapport : `GET /services/:id/report` (items, durée prévue, par type, chants utilisés + licences, projections, journal d'audit lié par `target = serviceId`).
- Commandes : `service.start { serviceId }` (statut `live`, items remis à `pending`, tranche `service { serviceId, currentItemId, title }`), `service.goto { itemId, go? }` (marque l'item courant, démarre implicitement le culte, projette selon le type : chant → `songs.project` diapo 0 ; verset → `bible.project` si présente, avec repli sur l'édition par défaut des réglages puis la première édition installée, sinon erreur `bible_unavailable` / `bible_edition_missing` ; média → image/vidéo `/api/v1/media/:id/file` ; annonce, texte, compte à rebours, noir, logo → `SlideContent` ; scène → `engine.setProgramScene` si présente, sinon **avertissement** non bloquant), `service.next` / `service.prev { go? }`, `service.end` (statut `done`, audit).
- UI (`#/services`) : liste à venir / passés, création, duplication, modèles ; `#/services/<id>` : conducteur (ajout d'items typés avec sélecteurs chant/média, référence biblique libre, édition, scène ; glisser-déposer natif ; heure de début calculée, durées, notes privées, état) ; `#/services/<id>/run` : pilotage (item courant surligné, précédent / suivant / suivant + GO, ↑ ↓ PgUp PgDn, Entrée = GO, note privée, chrono, fin de culte).

## Médias (`media`)
- `POST /media` (multipart `file…` + champ `tags`) : écriture en flux dans `dataDir/media/<id>.<ext>`, type d'après le MIME puis l'extension, dimensions lues dans les en-têtes PNG/JPEG/GIF/WebP, `durationSec` toujours `null` sans ffprobe. `GET /media?kind&tag`, `GET /media/tags`, `GET/PUT/DELETE /media/:id` (suppression du fichier ; le logo d'église est détaché). `GET /media/:id/file` : **sans authentification** (fenêtres de sortie locales), MIME correct, `Range` (206/416) pour la vidéo. Tranche d'état `media` (liste complète avec `tags` et `url`).
- UI (`#/media`) : grille (miniature = l'image elle-même ; icône pour vidéo/audio), import par glisser-déposer ou sélecteur avec étiquettes, filtres, aperçu, « Aperçu projection » (`projection.setPreview`), étiquettes, suppression confirmée. `MediaPicker` réutilisé par le conducteur.

## Démonstration
`DEMO_SEEDERS` : 6 chants originaux (`data/demo/songs/*.md` : 2 fr, 1 ln + sa traduction fr liée, 2 en), une image PNG générée localement (`fond-demo.png`), un modèle « Culte du dimanche (modèle démo) » (`data/demo/service-template.json`, chants et média résolus par titre/nom) et un « Culte de démonstration » le prochain dimanche à 9 h. Tous idempotents.

## Tests
`pnpm --filter @eyamba/server exec vitest run src/modules/songs src/modules/services src/modules/media` — ports 18810 (chants), 18812 (cultes), 18814 (médias) + 1 pour HTTPS désactivé, `dbFile: ':memory:'`. Les fichiers de test tournent en parallèle, d'où un port par fichier.

## Limites connues
- Pas de durée vidéo ni de miniature vidéo (pas de ffprobe/ffmpeg requis) ; les fichiers > 2 Go sont refusés par la limite multipart globale.
- PPTX : texte seul (pas d'images ni de mise en forme), pas de ZIP64 ni d'archives chiffrées.
- OpenLyrics : une langue par fichier ; les strophes dans une autre langue sont ignorées avec avertissement.
- Les modèles de culte s'éditent en passant par un culte (« Enregistrer comme modèle ») ; renommage/suppression directs seulement.
- L'export JSON n'a pas encore d'import réciproque.

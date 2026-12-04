export const m003 = { id: '003_bibles', sql: `
CREATE TABLE bible_editions (
  id TEXT PRIMARY KEY, language TEXT NOT NULL, variant TEXT, title TEXT NOT NULL, abbreviation TEXT NOT NULL,
  canon TEXT NOT NULL DEFAULT 'protestant', source TEXT NOT NULL DEFAULT '', license TEXT NOT NULL DEFAULT '', attribution TEXT NOT NULL DEFAULT '',
  projection_allowed TEXT NOT NULL DEFAULT 'unknown', broadcast_allowed TEXT NOT NULL DEFAULT 'unknown', offline_allowed TEXT NOT NULL DEFAULT 'unknown',
  verified_at TEXT, status TEXT NOT NULL DEFAULT 'not_installed' CHECK (status IN ('installed','not_installed','to_verify','blocked')),
  notes TEXT, installed_at TEXT, verse_count INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE bible_books (
  edition_id TEXT NOT NULL REFERENCES bible_editions(id) ON DELETE CASCADE, book_id TEXT NOT NULL, position INTEGER NOT NULL,
  name TEXT NOT NULL, short_name TEXT, chapter_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (edition_id, book_id)
);
CREATE TABLE verses (
  edition_id TEXT NOT NULL REFERENCES bible_editions(id) ON DELETE CASCADE, book_id TEXT NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL,
  text TEXT NOT NULL, PRIMARY KEY (edition_id, book_id, chapter, verse)
);
CREATE VIRTUAL TABLE verses_fts USING fts5(text, edition_id UNINDEXED, book_id UNINDEXED, chapter UNINDEXED, verse UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
-- Correspondances de versification entre éditions (ex. Psaumes numérotés différemment). Vide par défaut : aucun alignement trompeur.
CREATE TABLE verse_mappings (
  from_edition TEXT NOT NULL, from_book TEXT NOT NULL, from_chapter INTEGER NOT NULL, from_verse INTEGER NOT NULL,
  to_edition TEXT NOT NULL, to_book TEXT NOT NULL, to_chapter INTEGER NOT NULL, to_verse INTEGER NOT NULL,
  PRIMARY KEY (from_edition, from_book, from_chapter, from_verse, to_edition)
);
CREATE TABLE bible_favorites (id TEXT PRIMARY KEY, user_id TEXT, reference TEXT NOT NULL, edition_id TEXT, label TEXT, created_at TEXT NOT NULL);
CREATE TABLE bible_history (id TEXT PRIMARY KEY, user_id TEXT, reference TEXT NOT NULL, edition_id TEXT, at TEXT NOT NULL);
` };

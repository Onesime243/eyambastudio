export const m004 = { id: '004_songs', sql: `
CREATE TABLE songs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT, language TEXT NOT NULL DEFAULT 'fr', tags TEXT NOT NULL DEFAULT '[]', key TEXT,
  copyright TEXT, license_number TEXT, rights_status TEXT NOT NULL DEFAULT 'unknown' CHECK (rights_status IN ('original','public_domain','licensed','unknown')),
  translation_of TEXT REFERENCES songs(id) ON DELETE SET NULL, favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE song_sections (
  id TEXT PRIMARY KEY, song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE, label TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'verse', position INTEGER NOT NULL, lines TEXT NOT NULL DEFAULT '[]', slide_breaks TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_song_sections_song ON song_sections(song_id, position);
CREATE TABLE song_arrangements (
  id TEXT PRIMARY KEY, song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT 'Ordre',
  "order" TEXT NOT NULL DEFAULT '[]', is_default INTEGER NOT NULL DEFAULT 1
);
CREATE VIRTUAL TABLE songs_fts USING fts5(title, author, lyrics, song_id UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE playlists (id TEXT PRIMARY KEY, name TEXT NOT NULL, song_ids TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE song_usage (id TEXT PRIMARY KEY, song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE, service_id TEXT, at TEXT NOT NULL, context TEXT NOT NULL DEFAULT 'projection');
` };

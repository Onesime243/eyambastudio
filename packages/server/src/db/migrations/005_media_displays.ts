export const m005 = { id: '005_media_displays', sql: `
CREATE TABLE media_assets (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('image','video','audio','other')), filename TEXT NOT NULL, path TEXT NOT NULL,
  mime TEXT NOT NULL, size_bytes INTEGER NOT NULL, width INTEGER, height INTEGER, duration_sec REAL, tags TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE TABLE themes (id TEXT PRIMARY KEY, name TEXT NOT NULL, config TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE displays (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, bounds TEXT NOT NULL, scale_factor REAL NOT NULL DEFAULT 1, internal INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'unassigned' CHECK (role IN ('audience','stage','preview','secondary','unassigned')),
  connected INTEGER NOT NULL DEFAULT 0, last_seen_at TEXT NOT NULL
);
` };

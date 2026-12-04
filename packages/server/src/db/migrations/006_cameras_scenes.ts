export const m006 = { id: '006_cameras_scenes', sql: `
CREATE TABLE camera_sources (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('phone','usb','capture','ip','screen','file')),
  status TEXT NOT NULL DEFAULT 'offline', settings TEXT NOT NULL DEFAULT '{}', approved_at TEXT, revoked_at TEXT, last_seen_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE pairing_sessions (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, secret_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','pending_approval','approved','rejected','expired','revoked')),
  source_id TEXT REFERENCES camera_sources(id) ON DELETE SET NULL, device_info TEXT, created_by TEXT
);
CREATE INDEX idx_pairing_code ON pairing_sessions(code);
CREATE TABLE scenes (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, preset TEXT, position INTEGER NOT NULL DEFAULT 0, engine_ref TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE scene_sources (
  id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, settings TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE audio_channels (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, engine_ref TEXT, muted INTEGER NOT NULL DEFAULT 0, gain_db REAL NOT NULL DEFAULT 0,
  delay_ms INTEGER NOT NULL DEFAULT 0, limiter INTEGER NOT NULL DEFAULT 1, live_mix INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0
);
` };

export const m007 = { id: '007_recordings_broadcasts', sql: `
CREATE TABLE recordings (
  id TEXT PRIMARY KEY, service_id TEXT REFERENCES services(id) ON DELETE SET NULL, path TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT,
  size_bytes INTEGER, status TEXT NOT NULL DEFAULT 'recording' CHECK (status IN ('recording','stopped','remuxing','done','error')),
  container TEXT NOT NULL DEFAULT 'mkv', chapters TEXT NOT NULL DEFAULT '[]', error TEXT
);
CREATE TABLE stream_destinations (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, platform TEXT NOT NULL CHECK (platform IN ('youtube','facebook','tiktok','instagram','custom')),
  orientation TEXT NOT NULL DEFAULT 'landscape' CHECK (orientation IN ('landscape','portrait')), profile TEXT NOT NULL,
  rtmp_url TEXT NOT NULL DEFAULT '', key_secret_name TEXT, enabled INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE broadcast_sessions (
  id TEXT PRIMARY KEY, service_id TEXT REFERENCES services(id) ON DELETE SET NULL, started_at TEXT NOT NULL, ended_at TEXT, rehearsal INTEGER NOT NULL DEFAULT 0, started_by TEXT
);
CREATE TABLE destination_runs (
  id TEXT PRIMARY KEY, broadcast_id TEXT NOT NULL REFERENCES broadcast_sessions(id) ON DELETE CASCADE, destination_id TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, final_state TEXT NOT NULL DEFAULT 'stopped', errors TEXT NOT NULL DEFAULT '[]', reconnects INTEGER NOT NULL DEFAULT 0,
  stats TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE scene_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, recording_id TEXT, broadcast_id TEXT, scene TEXT NOT NULL, user_id TEXT);
` };

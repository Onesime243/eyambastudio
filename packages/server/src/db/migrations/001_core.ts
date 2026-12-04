export const m001 = { id: '001_core', sql: `
CREATE TABLE church (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'Africa/Kinshasa', locale TEXT NOT NULL DEFAULT 'fr',
  logo_asset_id TEXT, primary_color TEXT DEFAULT '#f2b84b', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL, roles TEXT NOT NULL DEFAULT '[]', disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, client TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
-- Secrets chiffrés (AES-256-GCM) : jamais en clair. La clé maître vit hors de la base.
CREATE TABLE secrets (name TEXT PRIMARY KEY, ciphertext BLOB NOT NULL, iv BLOB NOT NULL, tag BLOB NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, user_id TEXT, action TEXT NOT NULL, target TEXT, details TEXT
);
CREATE INDEX idx_audit_at ON audit_events(at);
` };

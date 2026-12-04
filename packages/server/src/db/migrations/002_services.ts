export const m002 = { id: '002_services', sql: `
CREATE TABLE service_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, items TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE services (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, starts_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ready','live','done')),
  notes TEXT, template_id TEXT REFERENCES service_templates(id) ON DELETE SET NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_services_starts ON services(starts_at);
CREATE TABLE service_items (
  id TEXT PRIMARY KEY, service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE, position INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('song','verse','media','announcement','freetext','countdown','blank','logo','scene')),
  title TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', duration_sec INTEGER, notes TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','current','done'))
);
CREATE INDEX idx_service_items_service ON service_items(service_id, position);
` };

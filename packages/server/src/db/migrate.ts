import type { Database } from './database.js';
import { MIGRATIONS } from './migrations/index.js';

export function migrate(db: Database, log?: { info(m: string): void }): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`);
  const applied = new Set(db.all<{ id: string }>('SELECT id FROM schema_migrations').map((r) => r.id));
  const done: string[] = [];
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    db.transaction(() => { db.exec(m.sql); db.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', m.id, new Date().toISOString()); });
    done.push(m.id); log?.info(`migration appliquée : ${m.id}`);
  }
  return done;
}

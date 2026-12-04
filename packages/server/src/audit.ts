import type { Database } from './db/database.js';
import { j, pj } from './db/database.js';
import { newId, nowIso } from './ids.js';
import type { AuditEvent } from '@eyamba/shared';
import { maskSecrets } from './log.js';

export class Audit {
  constructor(private db: Database) {}
  record(action: string, opts: { userId?: string | null; target?: string | null; details?: Record<string, unknown> } = {}): void {
    const details = opts.details ? JSON.parse(maskSecrets(JSON.stringify(opts.details))) : null;
    this.db.run('INSERT INTO audit_events (id, at, user_id, action, target, details) VALUES (?,?,?,?,?,?)', newId(), nowIso(), opts.userId ?? null, action, opts.target ?? null, details ? j(details) : null);
  }
  list(limit = 200, before?: string): AuditEvent[] {
    const rows = before
      ? this.db.all('SELECT * FROM audit_events WHERE at < ? ORDER BY at DESC LIMIT ?', before, limit)
      : this.db.all('SELECT * FROM audit_events ORDER BY at DESC LIMIT ?', limit);
    return rows.map((r) => ({ id: r.id as string, at: r.at as string, userId: (r.user_id as string) ?? null, action: r.action as string, target: (r.target as string) ?? null, details: pj(r.details, null) }));
  }
}

import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export type Row = Record<string, unknown>;

/** Enveloppe fine autour de node:sqlite (SQLite intégré à Node ≥ 22.5, FTS5 inclus). */
export class Database {
  readonly db: DatabaseSync;
  constructor(readonly file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  }
  exec(sql: string): void { this.db.exec(sql); }
  run(sql: string, ...params: SQLInputValue[]): { changes: number; lastInsertRowid: number | bigint } {
    const r = this.db.prepare(sql).run(...params); return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
  }
  get<T extends object = Row>(sql: string, ...params: SQLInputValue[]): T | undefined { return this.db.prepare(sql).get(...params) as T | undefined; }
  all<T extends object = Row>(sql: string, ...params: SQLInputValue[]): T[] { return this.db.prepare(sql).all(...params) as T[]; }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* ignore */ } throw e; }
  }
  close(): void { this.db.close(); }
  /** Sauvegarde cohérente (VACUUM INTO) vers un fichier. */
  backupTo(dest: string): void { fs.mkdirSync(path.dirname(dest), { recursive: true }); this.db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`); }
}

export const j = (v: unknown): string => JSON.stringify(v ?? null);
export const pj = <T = unknown>(s: unknown, fallback: T): T => { if (typeof s !== 'string') return fallback; try { return JSON.parse(s) as T; } catch { return fallback; } };

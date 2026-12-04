import path from 'node:path';
import type { ServerConfig } from './config.js';
import { Database } from './db/database.js';
import { migrate } from './db/migrate.js';
import { Logger } from './log.js';
import { Vault, chooseKeyProvider } from './vault.js';
import { UserService } from './auth/users.js';
import { Audit } from './audit.js';
import { StateStore } from './state.js';
import type { Permission, UserPublic } from '@eyamba/shared';

/** Contexte partagé par tous les modules (injection explicite, pas de singleton global). */
export interface AppContext {
  cfg: ServerConfig;
  db: Database;
  log: Logger;
  vault: Vault;
  users: UserService;
  audit: Audit;
  state: StateStore;
  commands: CommandRegistry;
  settings: Settings;
}

export type CommandHandler = (payload: unknown, actor: { user: UserPublic; permissions: Set<Permission> }) => Promise<unknown> | unknown;
export interface CommandDef { permission: Permission | null; handler: CommandHandler; confirm?: boolean }

/** Registre des commandes WebSocket (nom → permission + gestionnaire). */
export class CommandRegistry {
  private map = new Map<string, CommandDef>();
  register(name: string, def: CommandDef): void { if (this.map.has(name)) throw new Error(`commande déjà enregistrée : ${name}`); this.map.set(name, def); }
  get(name: string): CommandDef | undefined { return this.map.get(name); }
  names(): string[] { return [...this.map.keys()]; }
}

export class Settings {
  constructor(private db: Database) {}
  get<T>(key: string, fallback: T): T { const r = this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key); if (!r) return fallback; try { return JSON.parse(r.value) as T; } catch { return fallback; } }
  set(key: string, value: unknown): void { this.db.run('INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', key, JSON.stringify(value), new Date().toISOString()); }
  all(): Record<string, unknown> { const o: Record<string, unknown> = {}; for (const r of this.db.all<{ key: string; value: string }>('SELECT key, value FROM settings')) { try { o[r.key] = JSON.parse(r.value); } catch { o[r.key] = r.value; } } return o; }
}

export function createContext(cfg: ServerConfig, opts: { dbFile?: string; log?: Logger } = {}): AppContext {
  const log = opts.log ?? new Logger(cfg.logLevel, path.join(cfg.dataDir, 'logs', 'server.log'));
  const db = new Database(opts.dbFile ?? path.join(cfg.dataDir, 'eyambastudio.db'));
  migrate(db, log);
  const vault = new Vault(db, chooseKeyProvider(cfg.dataDir, process.env.EYAMBA_KEYCHAIN === '1'));
  const users = new UserService(db, cfg.sessionTtlHours);
  return { cfg, db, log, vault, users, audit: new Audit(db), state: new StateStore(), commands: new CommandRegistry(), settings: new Settings(db) };
}

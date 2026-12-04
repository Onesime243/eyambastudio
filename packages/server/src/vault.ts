import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Database } from './db/database.js';

/**
 * Coffre de secrets : AES-256-GCM dans SQLite, clé maître hors base.
 * Fournisseurs de clé : trousseau macOS (`security`) si disponible et autorisé, sinon fichier 0600 dans le dossier de données.
 */
export interface KeyProvider { name: string; load(): Buffer | undefined; save(key: Buffer): void }

export class FileKeyProvider implements KeyProvider {
  name = 'file';
  constructor(private file: string) {}
  load() { try { const b = fs.readFileSync(this.file); return b.length === 32 ? b : undefined; } catch { return undefined; } }
  save(key: Buffer) { fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 }); fs.writeFileSync(this.file, key, { mode: 0o600 }); }
}

export class MacKeychainProvider implements KeyProvider {
  name = 'macos-keychain';
  constructor(private service = 'Eyambastudio', private account = 'vault-master-key') {}
  static available(): boolean { return process.platform === 'darwin'; }
  load() {
    try { const hex = execFileSync('security', ['find-generic-password', '-s', this.service, '-a', this.account, '-w'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); return hex ? Buffer.from(hex, 'hex') : undefined; } catch { return undefined; }
  }
  save(key: Buffer) { execFileSync('security', ['add-generic-password', '-U', '-s', this.service, '-a', this.account, '-w', key.toString('hex')], { stdio: 'ignore' }); }
}

export class Vault {
  private key: Buffer;
  readonly providerName: string;
  constructor(private db: Database, provider: KeyProvider) {
    let k = provider.load();
    if (!k) { k = randomBytes(32); provider.save(k); }
    this.key = k; this.providerName = provider.name;
  }
  set(name: string, value: string): void {
    const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([c.update(value, 'utf8'), c.final()]); const tag = c.getAuthTag();
    this.db.run('INSERT INTO secrets (name, ciphertext, iv, tag, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET ciphertext=excluded.ciphertext, iv=excluded.iv, tag=excluded.tag, updated_at=excluded.updated_at', name, ct, iv, tag, new Date().toISOString());
  }
  get(name: string): string | undefined {
    const r = this.db.get<{ ciphertext: Uint8Array; iv: Uint8Array; tag: Uint8Array }>('SELECT ciphertext, iv, tag FROM secrets WHERE name = ?', name);
    if (!r) return undefined;
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(r.iv)); d.setAuthTag(Buffer.from(r.tag));
    return Buffer.concat([d.update(Buffer.from(r.ciphertext)), d.final()]).toString('utf8');
  }
  has(name: string): boolean { return !!this.db.get('SELECT 1 AS x FROM secrets WHERE name = ?', name); }
  delete(name: string): void { this.db.run('DELETE FROM secrets WHERE name = ?', name); }
}

export function chooseKeyProvider(dataDir: string, preferKeychain: boolean): KeyProvider {
  if (preferKeychain && MacKeychainProvider.available()) return new MacKeychainProvider();
  return new FileKeyProvider(path.join(dataDir, 'vault.key'));
}

import type { Database } from '../db/database.js';
import { j, pj } from '../db/database.js';
import { newId, nowIso } from '../ids.js';
import { hashPassword, verifyPassword, sha256, validatePasswordPolicy } from './passwords.js';
import { ROLES, permissionsForRoles, type Role, type Permission, type UserPublic } from '@eyamba/shared';
import { randomBytes, timingSafeEqual } from 'node:crypto';

interface UserRow { id: string; username: string; display_name: string; password_hash: string; roles: string; disabled: number; created_at: string; updated_at: string }

export class HttpError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

export interface AuthContext { user: UserPublic; permissions: Set<Permission>; sessionId: string }

export class UserService {
  constructor(private db: Database, private sessionTtlHours: number) {}

  toPublic(r: UserRow): UserPublic {
    return { id: r.id, username: r.username, displayName: r.display_name, roles: pj<Role[]>(r.roles, []), createdAt: r.created_at, disabled: !!r.disabled };
  }
  count(): number { return Number(this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n); }
  list(): UserPublic[] { return this.db.all<UserRow>('SELECT * FROM users ORDER BY created_at').map((r) => this.toPublic(r)); }
  get(id: string): UserPublic | undefined { const r = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id); return r && this.toPublic(r); }

  create(input: { username: string; displayName: string; password: string; roles: Role[] }): UserPublic {
    const username = input.username.trim();
    if (!/^[a-z0-9._-]{2,40}$/i.test(username)) throw new HttpError(400, 'invalid_username', 'Identifiant invalide (2 à 40 caractères : lettres, chiffres, . _ -).');
    const pe = validatePasswordPolicy(input.password); if (pe) throw new HttpError(400, 'weak_password', pe);
    const roles = input.roles.filter((r): r is Role => (ROLES as readonly string[]).includes(r));
    if (roles.length === 0) throw new HttpError(400, 'no_role', 'Au moins un rôle est requis.');
    if (this.db.get('SELECT 1 AS x FROM users WHERE username = ?', username)) throw new HttpError(409, 'username_taken', 'Cet identifiant existe déjà.');
    const id = newId(); const now = nowIso();
    this.db.run('INSERT INTO users (id, username, display_name, password_hash, roles, disabled, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?)', id, username, input.displayName.trim() || username, hashPassword(input.password), j(roles), now, now);
    return this.get(id)!;
  }
  update(id: string, patch: { displayName?: string; roles?: Role[]; disabled?: boolean; password?: string }): UserPublic {
    const r = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id); if (!r) throw new HttpError(404, 'not_found', 'Utilisateur introuvable.');
    if (patch.roles) {
      const roles = patch.roles.filter((x): x is Role => (ROLES as readonly string[]).includes(x));
      if (roles.length === 0) throw new HttpError(400, 'no_role', 'Au moins un rôle est requis.');
      if (!roles.includes('admin') && pj<Role[]>(r.roles, []).includes('admin') && this.adminCount() <= 1) throw new HttpError(400, 'last_admin', 'Impossible de retirer le dernier administrateur.');
      this.db.run('UPDATE users SET roles = ?, updated_at = ? WHERE id = ?', j(roles), nowIso(), id);
    }
    if (patch.displayName !== undefined) this.db.run('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?', patch.displayName.trim(), nowIso(), id);
    if (patch.disabled !== undefined) {
      if (patch.disabled && pj<Role[]>(r.roles, []).includes('admin') && this.adminCount() <= 1) throw new HttpError(400, 'last_admin', 'Impossible de désactiver le dernier administrateur.');
      this.db.run('UPDATE users SET disabled = ?, updated_at = ? WHERE id = ?', patch.disabled ? 1 : 0, nowIso(), id);
      if (patch.disabled) this.db.run('DELETE FROM sessions WHERE user_id = ?', id);
    }
    if (patch.password !== undefined) { const pe = validatePasswordPolicy(patch.password); if (pe) throw new HttpError(400, 'weak_password', pe); this.db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(patch.password), nowIso(), id); this.db.run('DELETE FROM sessions WHERE user_id = ?', id); }
    return this.get(id)!;
  }
  delete(id: string): void {
    const r = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id); if (!r) throw new HttpError(404, 'not_found', 'Utilisateur introuvable.');
    if (pj<Role[]>(r.roles, []).includes('admin') && this.adminCount() <= 1) throw new HttpError(400, 'last_admin', 'Impossible de supprimer le dernier administrateur.');
    this.db.run('DELETE FROM users WHERE id = ?', id);
  }
  private adminCount(): number { return this.db.all<UserRow>('SELECT roles FROM users WHERE disabled = 0').filter((r) => pj<Role[]>(r.roles, []).includes('admin')).length; }

  /** Connexion : renvoie un jeton opaque (stocké haché). */
  login(username: string, password: string, client?: string): { token: string; user: UserPublic; expiresAt: string } {
    const r = this.db.get<UserRow>('SELECT * FROM users WHERE username = ?', username.trim());
    // comparaison constante même si l'utilisateur n'existe pas
    const ok = r ? verifyPassword(password, r.password_hash) : (verifyPassword(password, hashPassword('x')), false);
    if (!r || !ok) throw new HttpError(401, 'bad_credentials', 'Identifiant ou mot de passe incorrect.');
    if (r.disabled) throw new HttpError(403, 'disabled', 'Compte désactivé.');
    const token = randomBytes(32).toString('base64url'); const now = new Date();
    const expiresAt = new Date(now.getTime() + this.sessionTtlHours * 3600_000).toISOString();
    this.db.run('INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at, client) VALUES (?,?,?,?,?,?,?)', newId(), r.id, sha256(token), now.toISOString(), expiresAt, now.toISOString(), client ?? null);
    return { token, user: this.toPublic(r), expiresAt };
  }
  logout(token: string): void { this.db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token)); }
  /** Jeton hôte : identité locale du processus de bureau (fichier 0600 dans le dossier de données). */
  hostToken?: string;
  authenticate(token: string | undefined): AuthContext | undefined {
    if (!token) return undefined;
    if (this.hostToken && token.length === this.hostToken.length && timingSafeEqual(Buffer.from(token), Buffer.from(this.hostToken))) {
      const user: UserPublic = { id: 'host', username: 'host', displayName: 'Poste de régie', roles: ['admin'], createdAt: '', disabled: false };
      return { user, permissions: permissionsForRoles(['admin']), sessionId: 'host' };
    }
    const s = this.db.get<{ id: string; user_id: string; expires_at: string }>('SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?', sha256(token));
    if (!s) return undefined;
    if (s.expires_at < nowIso()) { this.db.run('DELETE FROM sessions WHERE id = ?', s.id); return undefined; }
    const r = this.db.get<UserRow>('SELECT * FROM users WHERE id = ? AND disabled = 0', s.user_id); if (!r) return undefined;
    this.db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', nowIso(), s.id);
    const user = this.toPublic(r);
    return { user, permissions: permissionsForRoles(user.roles), sessionId: s.id };
  }
  purgeExpired(): number { return this.db.run('DELETE FROM sessions WHERE expires_at < ?', nowIso()).changes; }
}

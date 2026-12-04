import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
const N = 16384, r = 8, p = 1, KEYLEN = 64;
export function hashPassword(password: string): string {
  const salt = randomBytes(16); const key = scryptSync(password, salt, KEYLEN, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$'); if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[4], 'base64'); const expected = Buffer.from(parts[5], 'base64');
  const key = scryptSync(password, salt, expected.length, { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}
export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export function validatePasswordPolicy(pw: string): string | null {
  if (pw.length < 10) return 'Le mot de passe doit contenir au moins 10 caractères.';
  return null;
}

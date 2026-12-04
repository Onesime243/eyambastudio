import { randomBytes, randomUUID } from 'node:crypto';
export const newId = (): string => randomUUID();
export const nowIso = (): string => new Date().toISOString();
/** Code court lisible (sans 0/O/1/I) pour l'appairage. */
export function shortCode(len = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(len); let s = '';
  for (let i = 0; i < len; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

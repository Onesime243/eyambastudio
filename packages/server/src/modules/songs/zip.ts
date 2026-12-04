import { inflateRawSync } from 'node:zlib';

/**
 * Lecteur ZIP minimal (répertoire central + inflateRawSync), sans dépendance.
 * Suffisant pour les fichiers PPTX/DOCX : pas de ZIP64, pas de chiffrement, pas d'archives multi-volumes.
 */
export interface ZipEntry { name: string; method: number; compressedSize: number; size: number; offset: number }

const SIG_EOCD = 0x06054b50; const SIG_CENTRAL = 0x02014b50; const SIG_LOCAL = 0x04034b50;

export function listZipEntries(buf: Buffer): ZipEntry[] {
  // Fin du répertoire central : signature cherchée depuis la fin (le commentaire peut faire jusqu'à 65535 octets).
  const min = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) { if (buf.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; } }
  if (eocd < 0) throw new Error('Archive ZIP invalide : répertoire central introuvable.');
  const count = buf.readUInt16LE(eocd + 10); const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = []; let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('Archive ZIP invalide : entrée du répertoire central corrompue.');
    const method = buf.readUInt16LE(p + 10); const compressedSize = buf.readUInt32LE(p + 20); const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28); const extraLen = buf.readUInt16LE(p + 30); const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function readZipEntry(buf: Buffer, entry: ZipEntry): Buffer {
  const p = entry.offset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== SIG_LOCAL) throw new Error(`Archive ZIP invalide : en-tête local manquant pour ${entry.name}.`);
  const nameLen = buf.readUInt16LE(p + 26); const extraLen = buf.readUInt16LE(p + 28);
  const start = p + 30 + nameLen + extraLen; const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`Méthode de compression ZIP non prise en charge (${entry.method}) pour ${entry.name}.`);
}

/** Lit toutes les entrées correspondant au filtre : { nom → contenu }. */
export function readZipFiles(buf: Buffer, filter: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const e of listZipEntries(buf)) if (filter(e.name)) out.set(e.name, readZipEntry(buf, e));
  return out;
}

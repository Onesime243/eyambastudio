/**
 * Dimensions d'image lues dans les en-têtes (PNG, JPEG, GIF, WebP) sans dépendance.
 * Renvoie undefined si le format n'est pas reconnu ; les vidéos n'ont pas de durée sans ffprobe (null).
 */
export function imageDimensions(buf: Buffer): { width: number; height: number } | undefined {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 10 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return webpDimensions(buf);
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) return jpegDimensions(buf);
  return undefined;
}

function jpegDimensions(buf: Buffer): { width: number; height: number } | undefined {
  let p = 2;
  while (p + 9 < buf.length) {
    if (buf[p] !== 0xff) { p++; continue; }
    const marker = buf[p + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { p += 2; continue; } // marqueurs sans longueur
    const len = buf.readUInt16BE(p + 2);
    // SOF0..SOF15 sauf DHT (C4), JPG (C8), DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: buf.readUInt16BE(p + 5), width: buf.readUInt16BE(p + 7) };
    if (marker === 0xda) return undefined; // début des données : pas de SOF trouvé
    p += 2 + len;
  }
  return undefined;
}

function webpDimensions(buf: Buffer): { width: number; height: number } | undefined {
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ' && buf.length >= 30) return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L' && buf.length >= 25) { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  if (chunk === 'VP8X' && buf.length >= 30) return { width: (buf.readUIntLE(24, 3)) + 1, height: (buf.readUIntLE(27, 3)) + 1 };
  return undefined;
}

/** Type de média et extension sûre à partir du type MIME et du nom de fichier. */
export function classify(mime: string, filename: string): { kind: 'image' | 'video' | 'audio' | 'other'; ext: string; mime: string } {
  const extFromName = filename.includes('.') ? (filename.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '';
  const byExt: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac' };
  let m = (mime || '').toLowerCase().split(';')[0].trim();
  if (!m || m === 'application/octet-stream') m = byExt[extFromName] ?? 'application/octet-stream';
  const kind = m.startsWith('image/') ? 'image' : m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'audio' : 'other';
  const ext = extFromName || Object.entries(byExt).find(([, v]) => v === m)?.[0] || 'bin';
  return { kind, ext, mime: m };
}

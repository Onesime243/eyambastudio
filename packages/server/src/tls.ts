import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import selfsigned from 'selfsigned';

/**
 * Certificat TLS local pour l'accès des téléphones (getUserMedia exige un contexte sécurisé).
 * Une AC locale « Eyambastudio Local CA » signe un certificat serveur couvrant les adresses LAN ; l'AC peut être installée
 * sur les téléphones (voir docs/reseau.md). À défaut, le navigateur affichera un avertissement à accepter une fois.
 */
export interface TlsMaterial { key: string; cert: string; ca: string; caPath: string; hosts: string[] }

export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const [, addrs] of Object.entries(os.networkInterfaces())) for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

export function ensureTls(dir: string, extraHosts: string[] = []): TlsMaterial {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const caKeyP = path.join(dir, 'ca.key'), caCertP = path.join(dir, 'ca.crt'), keyP = path.join(dir, 'server.key'), certP = path.join(dir, 'server.crt'), hostsP = path.join(dir, 'hosts.json');
  const hosts = Array.from(new Set(['localhost', '127.0.0.1', os.hostname(), `${os.hostname()}.local`, ...lanAddresses(), ...extraHosts]));
  let ca: { private: string; cert: string };
  if (fs.existsSync(caKeyP) && fs.existsSync(caCertP)) ca = { private: fs.readFileSync(caKeyP, 'utf8'), cert: fs.readFileSync(caCertP, 'utf8') };
  else {
    const g = selfsigned.generate([{ name: 'commonName', value: 'Eyambastudio Local CA' }, { name: 'organizationName', value: 'Eyambastudio' }], { days: 3650, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'basicConstraints', cA: true, critical: true }, { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true }] });
    ca = { private: g.private, cert: g.cert };
    fs.writeFileSync(caKeyP, ca.private, { mode: 0o600 }); fs.writeFileSync(caCertP, ca.cert);
  }
  const prevHosts: string[] = fs.existsSync(hostsP) ? JSON.parse(fs.readFileSync(hostsP, 'utf8')) : [];
  const sameHosts = prevHosts.length === hosts.length && hosts.every((h) => prevHosts.includes(h));
  if (!(fs.existsSync(keyP) && fs.existsSync(certP) && sameHosts)) {
    const altNames = hosts.map((h) => (/^\d+\.\d+\.\d+\.\d+$/.test(h) ? { type: 7, ip: h } : { type: 2, value: h }));
    const g = selfsigned.generate([{ name: 'commonName', value: 'Eyambastudio' }], {
      days: 825, keySize: 2048, algorithm: 'sha256', ca: { cert: ca.cert, private: ca.private } as never,
      extensions: [{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true }, { name: 'extKeyUsage', serverAuth: true }, { name: 'subjectAltName', altNames }],
    } as never);
    fs.writeFileSync(keyP, g.private, { mode: 0o600 }); fs.writeFileSync(certP, g.cert); fs.writeFileSync(hostsP, JSON.stringify(hosts));
  }
  return { key: fs.readFileSync(keyP, 'utf8'), cert: fs.readFileSync(certP, 'utf8'), ca: ca.cert, caPath: caCertP, hosts };
}

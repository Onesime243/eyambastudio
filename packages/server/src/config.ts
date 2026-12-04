import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export type Mode = 'dev' | 'prod';

export interface ServerConfig {
  mode: Mode;
  dataDir: string;        // base SQLite, coffre, certificats, médias, enregistrements
  httpPort: number;       // API + UI opérateur (loopback)
  httpsPort: number;      // accès réseau local (téléphones), TLS
  bindHost: string;       // 127.0.0.1 ou 0.0.0.0
  lanHost?: string;       // adresse annoncée aux téléphones (détectée sinon)
  webDir?: string;        // UI opérateur compilée (optionnel : Vite en dev)
  mobileDir?: string;     // PWA caméra compilée
  allowSimulated: boolean;// adaptateurs simulés autorisés (dev uniquement)
  sessionTtlHours: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  rtmpIngestPort: number;
}

export function defaultDataDir(): string {
  const p = process.platform;
  const home = os.homedir();
  if (p === 'darwin') return path.join(home, 'Library', 'Application Support', 'Eyambastudio');
  if (p === 'win32') return path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Eyambastudio');
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, '.local', 'share'), 'eyambastudio');
}

const abs = (p?: string) => (p ? path.resolve(p) : undefined);

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const env = process.env;
  const mode: Mode = (overrides.mode ?? env.EYAMBA_MODE ?? 'prod') === 'dev' ? 'dev' : 'prod';
  const cfg: ServerConfig = {
    mode,
    dataDir: overrides.dataDir ?? env.EYAMBA_DATA_DIR ?? defaultDataDir(),
    httpPort: overrides.httpPort ?? Number(env.EYAMBA_HTTP_PORT ?? 8750),
    httpsPort: overrides.httpsPort ?? Number(env.EYAMBA_HTTPS_PORT ?? 8751),
    bindHost: overrides.bindHost ?? env.EYAMBA_BIND ?? '0.0.0.0',
    lanHost: overrides.lanHost ?? env.EYAMBA_LAN_HOST,
    webDir: abs(overrides.webDir ?? env.EYAMBA_WEB_DIR),
    mobileDir: abs(overrides.mobileDir ?? env.EYAMBA_MOBILE_DIR),
    allowSimulated: overrides.allowSimulated ?? (env.EYAMBA_ALLOW_SIMULATED ? env.EYAMBA_ALLOW_SIMULATED === '1' : mode === 'dev'),
    sessionTtlHours: overrides.sessionTtlHours ?? Number(env.EYAMBA_SESSION_TTL_H ?? 12),
    logLevel: overrides.logLevel ?? ((env.EYAMBA_LOG_LEVEL as ServerConfig['logLevel']) ?? (mode === 'dev' ? 'debug' : 'info')),
    rtmpIngestPort: overrides.rtmpIngestPort ?? Number(env.EYAMBA_RTMP_PORT ?? 1935),
  };
  if (cfg.mode === 'prod' && cfg.allowSimulated) {
    throw new Error('Configuration invalide : les adaptateurs simulés sont interdits en mode production (EYAMBA_ALLOW_SIMULATED=1 avec EYAMBA_MODE=prod).');
  }
  fs.mkdirSync(cfg.dataDir, { recursive: true, mode: 0o700 });
  for (const sub of ['media', 'recordings', 'backups', 'logs', 'tls', 'imports']) fs.mkdirSync(path.join(cfg.dataDir, sub), { recursive: true });
  return cfg;
}

import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { loadConfig, type ServerConfig } from './config.js';
import { createContext, type AppContext } from './context.js';
import { buildApp } from './http/app.js';
import { WsHub } from './ws/hub.js';
import { ensureTls, lanAddresses } from './tls.js';
import { MODULES } from './modules/index.js';
import { getChurch } from './http/app.js';
import { Logger } from './log.js';

export interface RunningServer { ctx: AppContext; hub: WsHub; httpUrl: string; httpsUrl?: string; lanUrls: string[]; hostToken: string; stop(): Promise<void> }

export { loadConfig, createContext, buildApp, WsHub };

/**
 * Démarre le service local : HTTP sur loopback pour l'UI opérateur et HTTPS (TLS local) sur le réseau pour les téléphones.
 * Les deux écoutes partagent la même application Fastify et le même hub WebSocket.
 */
export async function startServer(overrides: Partial<ServerConfig> & { dbFile?: string; tls?: boolean } = {}): Promise<RunningServer> {
  const cfg = loadConfig(overrides);
  const log = new Logger(cfg.logLevel, path.join(cfg.dataDir, 'logs', 'server.log'));
  const ctx = createContext(cfg, { dbFile: overrides.dbFile, log });
  // Jeton hôte pour le processus de bureau (même machine, même utilisateur) : fichier 0600, régénéré à chaque démarrage.
  const hostToken = randomBytes(32).toString('base64url'); ctx.users.hostToken = hostToken;
  const hostTokenFile = path.join(cfg.dataDir, 'host.token'); fs.writeFileSync(hostTokenFile, hostToken, { mode: 0o600 });
  const app = buildApp(ctx);
  const hub = new WsHub(ctx);
  ctx.state.set('church', getChurch(ctx));
  for (const m of MODULES) { await m.register(ctx, app, hub); log.debug(`module chargé : ${m.name}`); }
  await app.ready();

  // Fastify 5 : utiliser le serveur interne pour l'HTTP et un second serveur HTTPS partageant le routeur.
  const handler: http.RequestListener = (req, res) => { app.routing(req, res); };
  const srvHttp = http.createServer(handler);
  hub.attach(srvHttp);
  await new Promise<void>((res, rej) => srvHttp.once('error', rej).listen(cfg.httpPort, '127.0.0.1', res));
  const httpUrl = `http://127.0.0.1:${cfg.httpPort}`;
  let srvHttps: https.Server | undefined; let httpsUrl: string | undefined; const lanUrls: string[] = [];
  if (overrides.tls !== false) {
    try {
      const tls = ensureTls(path.join(cfg.dataDir, 'tls'), cfg.lanHost ? [cfg.lanHost] : []);
      srvHttps = https.createServer({ key: tls.key, cert: tls.cert }, handler);
      hub.attach(srvHttps);
      await new Promise<void>((res, rej) => srvHttps!.once('error', rej).listen(cfg.httpsPort, cfg.bindHost, res));
      httpsUrl = `https://${cfg.lanHost ?? lanAddresses()[0] ?? '127.0.0.1'}:${cfg.httpsPort}`;
      for (const a of (cfg.lanHost ? [cfg.lanHost] : lanAddresses())) lanUrls.push(`https://${a}:${cfg.httpsPort}`);
      ctx.state.set('network', { httpUrl, httpsUrl, lanUrls, caPath: tls.caPath, hosts: tls.hosts });
    } catch (e) { log.error('HTTPS local indisponible (les téléphones ne pourront pas se connecter)', e); }
  }
  log.info(`Eyambastudio démarré (mode ${cfg.mode}) : ${httpUrl}${httpsUrl ? ` ; réseau : ${httpsUrl}` : ''}`);
  const purge = setInterval(() => ctx.users.purgeExpired(), 10 * 60_000);
  return {
    ctx, hub, httpUrl, httpsUrl, lanUrls, hostToken,
    async stop() {
      clearInterval(purge);
      for (const m of MODULES) await m.shutdown?.();
      hub.close();
      await new Promise<void>((r) => srvHttp.close(() => r()));
      if (srvHttps) await new Promise<void>((r) => srvHttps!.close(() => r()));
      await app.close(); ctx.db.close(); try { fs.unlinkSync(hostTokenFile); } catch { /* ignore */ }
    },
  };
}

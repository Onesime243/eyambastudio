#!/usr/bin/env node
import { startServer } from './index.js';
import { loadConfig } from './config.js';
import { createContext } from './context.js';
import { seedDemo } from './demo.js';

const [cmd = 'start', ...rest] = process.argv.slice(2);
const arg = (name: string) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };

async function main() {
  switch (cmd) {
    case 'start': {
      const s = await startServer({ mode: (arg('--mode') as 'dev' | 'prod') ?? undefined, webDir: arg('--web'), mobileDir: arg('--mobile') });
      const stop = async () => { await s.stop(); process.exit(0); };
      process.on('SIGINT', stop); process.on('SIGTERM', stop);
      break;
    }
    case 'migrate': { const ctx = createContext(loadConfig()); ctx.db.close(); console.log('Base à jour.'); break; }
    case 'create-admin': {
      const ctx = createContext(loadConfig());
      const u = ctx.users.create({ username: arg('--username') ?? 'admin', displayName: arg('--name') ?? 'Administrateur', password: arg('--password') ?? '', roles: ['admin'] });
      console.log(`Administrateur créé : ${u.username}`); ctx.db.close(); break;
    }
    case 'seed-demo': {
      // Les seeders sont déclarés par les modules à l'enregistrement : on démarre le service sur des ports éphémères, sans TLS ni ingest RTMP.
      const s = await startServer({ mode: 'dev', httpPort: 0, tls: false, rtmpIngestPort: 0 });
      try { console.log(JSON.stringify(seedDemo(s.ctx), null, 2)); } finally { await s.stop(); }
      break;
    }
    default: console.log('Usage : eyamba-server start [--mode dev|prod] [--web dir] [--mobile dir] | migrate | create-admin --username u --password p | seed-demo'); process.exit(1);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });

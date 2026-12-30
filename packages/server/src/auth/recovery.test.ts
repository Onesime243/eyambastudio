import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, type RunningServer } from '../index.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/* Récupération de compte depuis le poste de régie : l'application de bureau utilise le jeton hôte (fichier host.token, 0600)
   pour lister les comptes, réinitialiser un mot de passe ou créer un administrateur, sans session utilisateur. */
let s: RunningServer; let host: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-recovery-'));
const json = (r: Response) => r.json() as Promise<Record<string, unknown>>;
const call = (token: string | undefined, method: string, p: string, body?: unknown) => fetch(`${s.httpUrl}/api/v1${p}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeAll(async () => {
  s = await startServer({ mode: 'dev', dataDir: dir, httpPort: 18790, httpsPort: 18791, tls: false, dbFile: ':memory:', rtmpIngestPort: 0 });
  await call(undefined, 'POST', '/setup', { churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-oublie-1' } });
  host = fs.readFileSync(path.join(dir, 'host.token'), 'utf8').trim();
});
afterAll(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('récupération de compte par le jeton hôte', () => {
  it('sans jeton, la liste des comptes est refusée', async () => { expect((await call(undefined, 'GET', '/users')).status).toBe(401); });
  it('le jeton hôte liste les comptes et réinitialise un mot de passe ; l\'ancien ne marche plus', async () => {
    const users = await (await call(host, 'GET', '/users')).json() as { id: string; username: string }[];
    const admin = users.find((u) => u.username === 'admin')!; expect(admin).toBeTruthy();
    const weak = await call(host, 'PATCH', `/users/${admin.id}`, { password: 'court' }); expect(weak.status).toBe(400);
    const ok = await call(host, 'PATCH', `/users/${admin.id}`, { password: 'nouveau-mot-de-passe-2' }); expect(ok.status).toBe(200);
    expect((await call(undefined, 'POST', '/auth/login', { username: 'admin', password: 'motdepasse-oublie-1' })).status).toBe(401);
    const login = await call(undefined, 'POST', '/auth/login', { username: 'admin', password: 'nouveau-mot-de-passe-2' }); expect(login.status).toBe(200);
    expect(typeof (await json(login)).token).toBe('string');
  });
  it('le jeton hôte crée un nouvel administrateur, consigné dans le journal', async () => {
    const r = await call(host, 'POST', '/users', { username: 'secours', displayName: 'Compte de secours', password: 'secours-mot-de-passe-3', roles: ['admin'] }); expect(r.status).toBe(200);
    const login = await call(undefined, 'POST', '/auth/login', { username: 'secours', password: 'secours-mot-de-passe-3' }); expect(login.status).toBe(200);
    const token = (await json(login)).token as string;
    const audit = await (await call(token, 'GET', '/audit?limit=20')).json() as { items?: { action: string; userId?: string }[] } | { action: string }[];
    const items = Array.isArray(audit) ? audit : audit.items ?? [];
    expect(items.some((e) => e.action === 'users.create')).toBe(true);
  });
});

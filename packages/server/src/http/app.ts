import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { HttpError, type AuthContext } from '../auth/users.js';
import type { Permission } from '@eyamba/shared';
import { ROLES, PERMISSIONS, ROLE_PERMISSIONS } from '@eyamba/shared';
import { createRequire } from 'node:module';
const APP_VERSION: string = (createRequire(import.meta.url)('../../package.json') as { version: string }).version;

declare module 'fastify' {
  interface FastifyRequest { auth?: AuthContext }
  interface FastifyInstance { requirePerm(p: Permission): (req: FastifyRequest, reply: FastifyReply) => Promise<void>; requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> }
}

export const COOKIE = 'eyamba_session';

export function buildApp(ctx: AppContext): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 50 * 1024 * 1024, trustProxy: false });
  app.register(cookie);
  app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 20 } });

  // Authentification : cookie (UI) ou en-tête Bearer (outils, tests).
  app.addHook('onRequest', async (req) => {
    const h = req.headers.authorization; const bearer = h?.startsWith('Bearer ') ? h.slice(7) : undefined;
    const token = bearer ?? req.cookies[COOKIE];
    req.auth = ctx.users.authenticate(token);
  });
  // Protection CSRF minimale : les requêtes modifiantes authentifiées par cookie doivent porter un en-tête personnalisé.
  app.addHook('preHandler', async (req) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.headers.authorization && req.cookies[COOKIE] && req.headers['x-eyamba-client'] === undefined && !req.url.startsWith('/api/v1/auth/')) {
      throw new HttpError(403, 'csrf', 'En-tête X-Eyamba-Client requis.');
    }
  });
  app.decorate('requireAuth', async (req: FastifyRequest) => { if (!req.auth) throw new HttpError(401, 'unauthenticated', 'Connexion requise.'); });
  app.decorate('requirePerm', (p: Permission) => async (req: FastifyRequest) => {
    if (!req.auth) throw new HttpError(401, 'unauthenticated', 'Connexion requise.');
    if (!req.auth.permissions.has(p)) throw new HttpError(403, 'forbidden', `Permission requise : ${p}`);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: { code: err.code, message: err.message } });
    if (err instanceof z.ZodError) return reply.status(400).send({ error: { code: 'validation', message: 'Données invalides.', issues: err.issues } });
    const anyErr = err as { statusCode?: number; code?: string; message: string };
    if (anyErr.statusCode && anyErr.statusCode < 500) return reply.status(anyErr.statusCode).send({ error: { code: anyErr.code ?? 'bad_request', message: anyErr.message } });
    ctx.log.error(`erreur ${req.method} ${req.url}`, err);
    return reply.status(500).send({ error: { code: 'internal', message: 'Erreur interne.' } });
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'not_found', message: 'Route inconnue.' } });
    // SPA : renvoyer index.html de l'UI compilée si disponible
    const idx = ctx.cfg.webDir && path.join(ctx.cfg.webDir, 'index.html');
    if (idx && fs.existsSync(idx)) return reply.type('text/html').send(fs.readFileSync(idx));
    return reply.status(404).type('text/plain').send('Eyambastudio : interface non compilée. Lancez `pnpm dev:desktop` ou `pnpm build`.');
  });

  // Fichiers statiques : UI opérateur (prod), PWA caméra, médias.
  if (ctx.cfg.webDir && fs.existsSync(ctx.cfg.webDir)) app.register(fstatic, { root: ctx.cfg.webDir, prefix: '/', decorateReply: true, index: ['index.html'] });
  app.register(fstatic, { root: path.join(ctx.cfg.dataDir, 'media'), prefix: '/media/', decorateReply: false });
  app.register(fstatic, { root: path.join(ctx.cfg.dataDir, 'recordings'), prefix: '/recordings-files/', decorateReply: false });
  if (ctx.cfg.mobileDir && fs.existsSync(ctx.cfg.mobileDir)) app.register(fstatic, { root: ctx.cfg.mobileDir, prefix: '/cam/', decorateReply: false, index: ['index.html'] });

  registerCoreRoutes(ctx, app);
  return app;
}

const LoginBody = z.object({ username: z.string().min(1), password: z.string().min(1), client: z.string().optional() });
const SetupBody = z.object({ churchName: z.string().min(1), locale: z.enum(['fr', 'en']).default('fr'), timezone: z.string().default('Africa/Kinshasa'), admin: z.object({ username: z.string(), displayName: z.string(), password: z.string() }) });
const UserBody = z.object({ username: z.string(), displayName: z.string().default(''), password: z.string(), roles: z.array(z.enum(ROLES)) });
const UserPatch = z.object({ displayName: z.string().optional(), password: z.string().optional(), roles: z.array(z.enum(ROLES)).optional(), disabled: z.boolean().optional() });
const ChurchPatch = z.object({ name: z.string().min(1).optional(), timezone: z.string().optional(), locale: z.enum(['fr', 'en']).optional(), logoAssetId: z.string().nullable().optional(), primaryColor: z.string().optional() });

function registerCoreRoutes(ctx: AppContext, app: FastifyInstance) {
  const v1 = '/api/v1';
  app.get(`${v1}/system`, async () => ({
    name: 'Eyambastudio', version: APP_VERSION, mode: ctx.cfg.mode, simulatedAllowed: ctx.cfg.allowSimulated, needsSetup: ctx.users.count() === 0,
    church: getChurch(ctx), vaultProvider: ctx.vault.providerName, protocol: 1, roles: ROLES, permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS,
  }));

  app.post(`${v1}/setup`, async (req, reply) => {
    if (ctx.users.count() > 0) throw new HttpError(409, 'already_setup', 'La configuration initiale est déjà faite.');
    const b = SetupBody.parse(req.body);
    const now = new Date().toISOString();
    ctx.db.run('DELETE FROM church');
    ctx.db.run('INSERT INTO church (id, name, timezone, locale, created_at, updated_at) VALUES (?,?,?,?,?,?)', 'church', b.churchName.trim(), b.timezone, b.locale, now, now);
    const user = ctx.users.create({ ...b.admin, roles: ['admin'] });
    ctx.audit.record('setup.completed', { userId: user.id, details: { churchName: b.churchName } });
    const s = ctx.users.login(b.admin.username, b.admin.password, 'setup');
    setSessionCookie(reply, s.token, s.expiresAt);
    ctx.state.set('church', getChurch(ctx));
    return { user: s.user, token: s.token, expiresAt: s.expiresAt };
  });

  app.post(`${v1}/auth/login`, async (req, reply) => {
    const b = LoginBody.parse(req.body);
    const s = ctx.users.login(b.username, b.password, b.client ?? req.headers['user-agent']);
    setSessionCookie(reply, s.token, s.expiresAt);
    ctx.audit.record('auth.login', { userId: s.user.id });
    return { user: s.user, token: s.token, expiresAt: s.expiresAt };
  });
  app.post(`${v1}/auth/logout`, async (req, reply) => {
    const h = req.headers.authorization; const token = h?.startsWith('Bearer ') ? h.slice(7) : req.cookies[COOKIE];
    if (token) ctx.users.logout(token);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  app.get(`${v1}/auth/me`, async (req) => req.auth ? { user: req.auth.user, permissions: [...req.auth.permissions] } : { user: null, permissions: [] });

  app.get(`${v1}/users`, { preHandler: app.requirePerm('users.manage') }, async () => ctx.users.list());
  app.post(`${v1}/users`, { preHandler: app.requirePerm('users.manage') }, async (req) => { const u = ctx.users.create(UserBody.parse(req.body)); ctx.audit.record('users.create', { userId: req.auth!.user.id, target: u.id, details: { username: u.username, roles: u.roles } }); return u; });
  app.patch(`${v1}/users/:id`, { preHandler: app.requirePerm('users.manage') }, async (req) => { const { id } = req.params as { id: string }; const u = ctx.users.update(id, UserPatch.parse(req.body)); ctx.audit.record('users.update', { userId: req.auth!.user.id, target: id, details: { roles: u.roles, disabled: u.disabled } }); return u; });
  app.delete(`${v1}/users/:id`, { preHandler: app.requirePerm('users.manage') }, async (req) => { const { id } = req.params as { id: string }; ctx.users.delete(id); ctx.audit.record('users.delete', { userId: req.auth!.user.id, target: id }); return { ok: true }; });

  app.get(`${v1}/church`, async () => getChurch(ctx));
  app.patch(`${v1}/church`, { preHandler: app.requirePerm('church.manage') }, async (req) => {
    const b = ChurchPatch.parse(req.body); const c = getChurch(ctx); if (!c) throw new HttpError(404, 'no_church', 'Configuration initiale requise.');
    ctx.db.run('UPDATE church SET name = ?, timezone = ?, locale = ?, logo_asset_id = ?, primary_color = ?, updated_at = ? WHERE id = ?', b.name ?? c.name, b.timezone ?? c.timezone, b.locale ?? c.locale, b.logoAssetId === undefined ? c.logoAssetId ?? null : b.logoAssetId, b.primaryColor ?? c.primaryColor ?? null, new Date().toISOString(), 'church');
    ctx.audit.record('church.update', { userId: req.auth!.user.id, details: b });
    const updated = getChurch(ctx); ctx.state.set('church', updated); return updated;
  });

  app.get(`${v1}/settings`, { preHandler: app.requireAuth }, async () => ctx.settings.all());
  app.put(`${v1}/settings/:key`, { preHandler: app.requirePerm('settings.manage') }, async (req) => { const { key } = req.params as { key: string }; if (!/^[a-z0-9_.-]{1,80}$/i.test(key)) throw new HttpError(400, 'bad_key', 'Clé invalide.'); ctx.settings.set(key, (req.body as { value: unknown }).value); ctx.audit.record('settings.update', { userId: req.auth!.user.id, target: key }); ctx.state.set('settings', ctx.settings.all()); return { ok: true }; });

  app.get(`${v1}/audit`, { preHandler: app.requirePerm('audit.read') }, async (req) => { const q = req.query as { limit?: string; before?: string }; return ctx.audit.list(Math.min(Number(q.limit ?? 200), 1000), q.before); });

  app.post(`${v1}/backup`, { preHandler: app.requirePerm('backup.manage') }, async (req) => {
    const file = path.join(ctx.cfg.dataDir, 'backups', `eyambastudio-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
    ctx.db.backupTo(file); ctx.audit.record('backup.create', { userId: req.auth!.user.id, target: file });
    return { file, sizeBytes: fs.statSync(file).size };
  });
  app.get(`${v1}/backups`, { preHandler: app.requirePerm('backup.manage') }, async () => {
    const dir = path.join(ctx.cfg.dataDir, 'backups');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse().map((f) => { const st = fs.statSync(path.join(dir, f)); return { file: path.join(dir, f), name: f, sizeBytes: st.size, at: st.mtime.toISOString() }; });
  });
}

export function getChurch(ctx: AppContext) {
  const r = ctx.db.get('SELECT * FROM church WHERE id = ?', 'church');
  return r ? { id: 'church', name: r.name as string, timezone: r.timezone as string, locale: r.locale as 'fr' | 'en', logoAssetId: (r.logo_asset_id as string) ?? null, primaryColor: (r.primary_color as string) ?? undefined } : null;
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: string) {
  reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'strict', expires: new Date(expiresAt) });
}

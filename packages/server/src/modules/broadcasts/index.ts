import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { DEMO_SEEDERS } from '../../demo.js';
import { detectFfmpeg, type FfmpegInfo } from '../../relay/ffmpeg.js';
import { NodeMediaIngest, NullIngest, signedStreamKey, type IngestServer, type IngestStatus } from '../../relay/ingest.js';
import { DestinationCreate, DestinationPatch, DestinationStore, PLATFORM_DEFAULTS, validateRtmpUrl } from './destinations.js';
import { BroadcastManager } from './manager.js';

/**
 * Module diffusion / multidiffusion (cahier §9) :
 * - ingest RTMP local (node-media-server) sur lequel OBS publie le flux programme ;
 * - destinations (CRUD, clé dans le coffre, profils par plateforme, paysage/portrait) ;
 * - sessions de diffusion : un relais FFmpeg par destination (ou SIMULÉ en dev), reconnexion bornée, statistiques ;
 * - mode répétition : aucune donnée n'est envoyée aux plateformes ;
 * - historique et rapports.
 */
const INGEST_SECRET = 'broadcast.ingestKey';

let manager: BroadcastManager | undefined; let ingest: IngestServer | undefined;

export const broadcastsModule: ModuleRegistrar = {
  name: 'broadcasts',
  async register(ctx, app) {
    const v1 = '/api/v1'; const log = ctx.log.child('broadcast');
    const store = new DestinationStore(ctx);

    // --- clé d'ingest : aléatoire, stockée dans le coffre, jamais journalisée ---
    if (!ctx.vault.has(INGEST_SECRET)) { ctx.vault.set(INGEST_SECRET, randomBytes(24).toString('base64url')); log.info('clé d\'ingest générée et stockée dans le coffre'); }
    const ingestKey = () => ctx.vault.get(INGEST_SECRET) ?? '';

    // --- détection FFmpeg (chemin configuré ou PATH) ---
    let ffmpeg: FfmpegInfo = { available: false, path: null, version: null, encoders: [], error: 'non vérifié', checkedAt: new Date().toISOString() };
    const redetect = async () => { ffmpeg = await detectFfmpeg(ctx.settings.get<string | null>('tools.ffmpegPath', null)); log.info(ffmpeg.available ? `FFmpeg ${ffmpeg.version} (${ffmpeg.path}) ; encodeurs H.264 : ${ffmpeg.encoders.join(', ') || 'aucun'}` : `FFmpeg indisponible : ${ffmpeg.error}`); return ffmpeg; };
    await redetect();

    // --- ingest RTMP local ---
    const port = ctx.cfg.rtmpIngestPort;
    let ing: IngestServer = port > 0 ? new NodeMediaIngest({ port, bind: '127.0.0.1', secret: ingestKey(), log }) : new NullIngest();
    ingest = ing;
    let ingestStatus: IngestStatus = ing.status();
    const mgr = new BroadcastManager(ctx, { store, ffmpeg: () => ffmpeg, ingest: () => ingestStatus, ingestHasKey: () => ctx.vault.has(INGEST_SECRET), ingestPort: () => port });
    manager = mgr;
    ing.on('change', (st) => { ingestStatus = st; mgr.publish(); });
    try { await ing.start(); ingestStatus = ing.status(); } catch (e) { log.error('ingest RTMP non démarré', e); ingestStatus = ing.status(); }
    const requireNotRunning = (id: string) => { if (mgr.isRunning(id)) throw new HttpError(409, 'running', 'Arrêtez cette destination avant de la modifier.'); };

    /* ---------- destinations (HTTP) ---------- */
    app.get(`${v1}/destinations`, { preHandler: app.requirePerm('broadcasts.read') }, async () => mgr.destinationsView());
    app.get(`${v1}/destinations/platforms`, { preHandler: app.requirePerm('broadcasts.read') }, async () => PLATFORM_DEFAULTS);
    app.post(`${v1}/destinations`, { preHandler: app.requirePerm('broadcasts.configure') }, async (req) => {
      const b = DestinationCreate.parse(req.body); const d = store.create(b);
      ctx.audit.record('destinations.create', { userId: req.auth!.user.id, target: d.id, details: { label: d.label, platform: d.platform, orientation: d.orientation, keyConfigured: d.hasKey } });
      mgr.publish(); return mgr.destinationsView().find((x) => x.id === d.id);
    });
    app.patch(`${v1}/destinations/:id`, { preHandler: app.requirePerm('broadcasts.configure') }, async (req) => {
      const { id } = req.params as { id: string }; const b = DestinationPatch.parse(req.body); requireNotRunning(id);
      const d = store.update(id, b); mgr.forget(id);
      ctx.audit.record('destinations.update', { userId: req.auth!.user.id, target: id, details: { fields: Object.keys(b).filter((k) => k !== 'streamKey'), keyReplaced: !!b.streamKey, keyCleared: !!b.clearKey } });
      mgr.publish(); return mgr.destinationsView().find((x) => x.id === d.id);
    });
    app.delete(`${v1}/destinations/:id`, { preHandler: app.requirePerm('broadcasts.configure') }, async (req) => {
      const { id } = req.params as { id: string }; requireNotRunning(id); store.remove(id); mgr.forget(id);
      ctx.audit.record('destinations.delete', { userId: req.auth!.user.id, target: id }); mgr.publish(); return { ok: true };
    });
    app.post(`${v1}/destinations/reorder`, { preHandler: app.requirePerm('broadcasts.configure') }, async (req) => { const { ids } = z.object({ ids: z.array(z.string()).max(200) }).parse(req.body); store.reorder(ids); mgr.publish(); return { ok: true }; });
    app.post(`${v1}/destinations/validate-url`, { preHandler: app.requirePerm('broadcasts.read') }, async (req) => { const { url } = z.object({ url: z.string().max(2048) }).parse(req.body); const error = validateRtmpUrl(url); return { ok: !error, error }; });

    /* ---------- diffusion (HTTP) ---------- */
    app.get(`${v1}/broadcasts`, { preHandler: app.requirePerm('broadcasts.read') }, async (req) => { const q = req.query as { limit?: string }; return mgr.listSessions(Math.min(Number(q.limit ?? 100), 1000)); });
    app.get(`${v1}/broadcasts/status`, { preHandler: app.requirePerm('broadcasts.read') }, async () => ({ broadcast: mgr.slice(), destinations: mgr.destinationsView() }));
    app.get(`${v1}/broadcasts/ingest/key`, { preHandler: app.requirePerm('broadcasts.configure') }, async (req) => {
      // Remise à l'opérateur, sur demande, de ce qu'il faut saisir dans OBS (« Serveur personnalisé »). Jamais dans l'état ni les journaux.
      ctx.audit.record('broadcast.ingestKey.reveal', { userId: req.auth!.user.id });
      return { server: ingestStatus.url, streamKey: port > 0 ? signedStreamKey(ingestKey()) : '', streamPath: ingestStatus.streamPath, enabled: ingestStatus.enabled };
    });
    app.post(`${v1}/broadcasts/ffmpeg/detect`, { preHandler: app.requirePerm('broadcasts.configure') }, async () => { await redetect(); mgr.publish(); return ffmpeg; });
    app.get(`${v1}/broadcasts/:id/report`, { preHandler: app.requirePerm('broadcasts.read') }, async (req, reply) => {
      const { id } = req.params as { id: string }; const q = req.query as { format?: string };
      if (q.format === 'csv') return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="diffusion-${id}.csv"`).send(mgr.reportCsv(id));
      return mgr.report(id);
    });

    /* ---------- commandes WebSocket ---------- */
    const Confirm = z.object({ confirm: z.literal(true) });
    const requireConfirm = (p: unknown) => { const r = Confirm.safeParse(p); if (!r.success) throw new HttpError(400, 'confirm_required', 'Confirmation explicite requise (confirm: true).'); };
    ctx.commands.register('broadcast.start', { permission: 'broadcasts.publish', confirm: true, handler: async (p, a) => {
      requireConfirm(p);
      const b = z.object({ serviceId: z.string().nullable().optional(), rehearsal: z.boolean(), destinationIds: z.array(z.string()).optional(), confirm: z.literal(true) }).parse(p);
      return mgr.start({ userId: a.user.id, rehearsal: b.rehearsal, serviceId: b.serviceId ?? null, destinationIds: b.destinationIds });
    } });
    ctx.commands.register('broadcast.stop', { permission: 'broadcasts.publish', handler: (_p, a) => mgr.stop({ userId: a.user.id }) });
    ctx.commands.register('broadcast.startDestination', { permission: 'broadcasts.control', confirm: true, handler: async (p, a) => {
      requireConfirm(p); const b = z.object({ id: z.string(), rehearsal: z.boolean().optional(), confirm: z.literal(true) }).parse(p);
      // démarrer une destination seule hors session réelle exige la permission de publication
      if (!mgr.active && !b.rehearsal && !a.permissions.has('broadcasts.publish')) throw new HttpError(403, 'forbidden', 'Permission requise : broadcasts.publish');
      return mgr.startDestination({ userId: a.user.id, id: b.id, rehearsal: b.rehearsal });
    } });
    ctx.commands.register('broadcast.stopDestination', { permission: 'broadcasts.control', handler: (p, a) => { const b = z.object({ id: z.string() }).parse(p); return mgr.stopDestination({ userId: a.user.id, id: b.id }); } });
    ctx.commands.register('broadcast.simulateFailure', { permission: 'broadcasts.control', handler: (p) => {
      if (!ctx.cfg.allowSimulated) throw new HttpError(400, 'simulated_forbidden', 'Panne simulée interdite hors mode développeur.');
      const b = z.object({ destinationId: z.string(), reason: z.string().max(200).optional(), outageMs: z.number().int().min(0).max(600_000).optional() }).parse(p); mgr.simulateFailure(b.destinationId, b.reason, b.outageMs ?? 0); return { ok: true };
    } });
    ctx.commands.register('broadcast.rotateIngestKey', { permission: 'broadcasts.configure', handler: async (_p, a) => {
      if (mgr.active) throw new HttpError(409, 'active', 'Impossible de changer la clé d\'ingest pendant une diffusion.');
      ctx.vault.set(INGEST_SECRET, randomBytes(24).toString('base64url'));
      ctx.audit.record('broadcast.ingestKey.rotate', { userId: a.user.id });
      // l'ingest doit être relancé avec le nouveau secret (OBS devra être reconfiguré)
      if (port > 0) { await ing.stop(); ing = new NodeMediaIngest({ port, bind: '127.0.0.1', secret: ingestKey(), log }); ingest = ing; ing.on('change', (st) => { ingestStatus = st; mgr.publish(); }); try { await ing.start(); } catch (e) { log.error('ingest RTMP non redémarré', e); } ingestStatus = ing.status(); }
      mgr.publish(); return { ok: true };
    } });
    ctx.commands.register('broadcast.detectFfmpeg', { permission: 'broadcasts.configure', handler: async () => { await redetect(); mgr.publish(); return ffmpeg; } });

    // surveillance de l'ingest : métadonnées du publieur rafraîchies périodiquement (dimensions connues après le premier paquet)
    const watch = setInterval(() => { if (ing instanceof NodeMediaIngest && ingestStatus.publishing) { ing.refreshPublisher(); ingestStatus = ing.status(); } }, 5000); watch.unref();

    mgr.publish();

    DEMO_SEEDERS.push({ name: 'destinations', seed: (c: AppContext) => {
      if (c.db.get('SELECT 1 AS x FROM stream_destinations LIMIT 1')) return { skipped: true };
      const s = new DestinationStore(c);
      const a = s.create({ label: 'YouTube (démo)', platform: 'youtube', streamKey: 'demo-youtube-key-0000-0000', enabled: true });
      const b = s.create({ label: 'Facebook (démo)', platform: 'facebook', streamKey: 'demo-facebook-key-0000-0000', enabled: true });
      const t = s.create({ label: 'TikTok portrait (démo)', platform: 'tiktok', rtmpUrl: 'rtmp://ingest.example.invalid/live', streamKey: 'demo-tiktok-key-0000', enabled: true });
      const i = s.create({ label: 'Instagram portrait (démo)', platform: 'instagram', rtmpUrl: 'rtmps://ingest.example.invalid:443/live', streamKey: 'demo-instagram-key-0000', enabled: false });
      mgr.publish();
      return { created: [a.id, b.id, t.id, i.id], note: 'Destinations de démonstration (URL fictives pour TikTok/Instagram) : utilisez le mode répétition ou le relais SIMULÉ.' };
    } });
  },
  async shutdown() { await manager?.shutdown(); await ingest?.stop(); manager = undefined; ingest = undefined; },
};

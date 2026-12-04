import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext, CommandDef } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { DEMO_SEEDERS } from '../../demo.js';
import type { ServiceItem, SlideContent, UserPublic, Permission } from '@eyamba/shared';
import { ServiceIn, ServicePatch, ItemIn, TemplateIn, STATUSES, listServices, getService, getItem, createService, updateService, deleteService, addItem, updateItem, deleteItem, reorderItems, setItemStates, listTemplates, getTemplate, saveTemplate, deleteTemplate, serviceFromTemplate, duplicateService, exportService, exportServiceCsv, serviceReport, type TemplateItem } from './repo.js';
import { ensureDemoSongs } from '../songs/demo.js';
import { ensureDemoMedia } from '../media/index.js';

export type { ServiceFull, ServiceSummary, ServiceTemplate, TemplateItem } from './repo.js';

/** Tranche d'état `service` : culte en cours de pilotage et item courant. */
export interface ServiceState { serviceId: string | null; currentItemId: string | null; title: string | null }
type Actor = { user: UserPublic; permissions: Set<Permission> };
const DEMO_TEMPLATE_FILE = path.resolve(import.meta.dirname, '../../../../../data/demo/service-template.json');

export const servicesModule: ModuleRegistrar = {
  name: 'services',
  register(ctx, app) {
    const v1 = '/api/v1';
    let state: ServiceState = { serviceId: null, currentItemId: null, title: null };
    const publish = () => ctx.state.set('service', state);
    const call = (name: string, payload: unknown, actor: Actor) => { const d = ctx.commands.get(name); if (!d) throw new HttpError(500, 'missing_command', `Commande absente : ${name}`); return (d as CommandDef).handler(payload, actor); };
    const requireService = (id: string) => { const s = getService(ctx, id); if (!s) throw new HttpError(404, 'not_found', 'Culte introuvable.'); return s; };

    /** Projette un item selon son type : chant, verset, média, annonce, texte, compte à rebours, noir, logo, scène. */
    const projectItem = async (item: ServiceItem, actor: Actor, go: boolean): Promise<{ slide: SlideContent | null; warnings: string[] }> => {
      const warnings: string[] = []; const p = item.payload;
      const prepare = async (slide: SlideContent) => { await call('projection.setPreview', slide, actor); await call('projection.setStage', { nextLines: [] }, actor); if (go) await call('projection.go', {}, actor); return { slide, warnings }; };
      switch (item.type) {
        case 'song': {
          if (typeof p.songId !== 'string') throw new HttpError(400, 'song_missing', `Item « ${item.title} » : aucun chant lié (songId).`);
          const r = await call('songs.project', { songId: p.songId, slideIndex: 0, arrangementId: typeof p.arrangementId === 'string' ? p.arrangementId : undefined, translationId: typeof p.translationId === 'string' ? p.translationId : undefined, go, serviceId: item.serviceId }, actor) as { slides: SlideContent[] };
          return { slide: r.slides[0] ?? null, warnings };
        }
        case 'verse': {
          if (!ctx.commands.get('bible.project')) throw new HttpError(409, 'bible_unavailable', 'Le module Bible n’est pas disponible : impossible de projeter un verset depuis le conducteur.');
          // Édition : celle de l'item, sinon l'édition par défaut des réglages, sinon la première édition installée.
          const editionId = (typeof p.editionId === 'string' && p.editionId) || ctx.settings.get<string | null>('bible.defaultEditionId', null) || ctx.db.get<{ id: string }>("SELECT id FROM bible_editions WHERE status = 'installed' ORDER BY installed_at LIMIT 1")?.id;
          if (!editionId) throw new HttpError(409, 'bible_edition_missing', `Item « ${item.title} » : aucune édition biblique installée ; choisissez-en une dans l’item.`);
          const r = await call('bible.project', { editionId, ref: String(p.ref ?? ''), secondaryEditionId: typeof p.secondaryEditionId === 'string' ? p.secondaryEditionId : undefined, go }, actor) as { slide?: SlideContent; preview?: SlideContent } | undefined;
          return { slide: r?.slide ?? r?.preview ?? null, warnings };
        }
        case 'media': {
          const assetId = String(p.assetId ?? ''); const m = ctx.db.get<{ kind: string }>('SELECT kind FROM media_assets WHERE id = ?', assetId);
          if (!m) throw new HttpError(404, 'media_missing', `Item « ${item.title} » : média introuvable.`);
          if (m.kind !== 'image' && m.kind !== 'video') throw new HttpError(400, 'media_not_projectable', 'Seules les images et vidéos se projettent.');
          const url = `/api/v1/media/${assetId}/file`;
          return prepare(m.kind === 'image' ? { kind: 'image', assetId, url } : { kind: 'video', assetId, url, loop: p.loop === true });
        }
        case 'announcement': return prepare({ kind: 'announcement', title: item.title, body: String(p.body ?? '') });
        case 'freetext': return prepare({ kind: 'freetext', text: String(p.text ?? item.title) });
        case 'countdown': { const sec = item.durationSec ?? (typeof p.durationSec === 'number' ? p.durationSec : 300); return prepare({ kind: 'countdown', endsAt: new Date(Date.now() + sec * 1000).toISOString(), label: typeof p.label === 'string' ? p.label : item.title }); }
        case 'blank': return prepare({ kind: 'blank' });
        case 'logo': return prepare({ kind: 'logo' });
        case 'scene': {
          const cmd = ctx.commands.get('engine.setProgramScene'); const name = String(p.sceneName ?? '');
          if (!cmd) { warnings.push('Moteur vidéo indisponible : changement de scène ignoré.'); return { slide: null, warnings }; }
          if (cmd.permission && !actor.permissions.has(cmd.permission)) { warnings.push(`Changement de scène ignoré : permission ${cmd.permission} requise.`); return { slide: null, warnings }; }
          try { await cmd.handler({ name, sceneName: name }, actor); } catch (e) { warnings.push(`Changement de scène « ${name} » impossible : ${(e as Error).message}`); }
          return { slide: null, warnings };
        }
      }
    };

    const start = (serviceId: string, actor: Actor) => {
      const s = requireService(serviceId);
      if (state.serviceId && state.serviceId !== serviceId) { updateService(ctx, state.serviceId, { status: 'done' }); setItemStates(ctx, state.serviceId, null, 'finish'); }
      updateService(ctx, serviceId, { status: 'live' }); setItemStates(ctx, serviceId, null, 'reset');
      state = { serviceId, currentItemId: null, title: s.title }; ctx.audit.record('service.start', { userId: actor.user.id, target: serviceId, details: { title: s.title } }); publish();
      return state;
    };
    const goto = async (itemId: string, actor: Actor, go: boolean) => {
      const item = getItem(ctx, itemId); if (!item) throw new HttpError(404, 'not_found', 'Item introuvable.');
      if (state.serviceId !== item.serviceId) start(item.serviceId, actor); // démarrage implicite
      setItemStates(ctx, item.serviceId, item.id, 'goto'); state = { ...state, currentItemId: item.id };
      const r = await projectItem(item, actor, go);
      ctx.audit.record('service.goto', { userId: actor.user.id, target: item.serviceId, details: { itemId: item.id, type: item.type, title: item.title, go, warnings: r.warnings } });
      publish(); return { state, item: getItem(ctx, item.id), ...r };
    };
    const step = async (delta: 1 | -1, actor: Actor, go: boolean) => {
      if (!state.serviceId) throw new HttpError(409, 'no_service', 'Aucun culte en cours : démarrez-en un.');
      const items = getService(ctx, state.serviceId)!.items; if (!items.length) throw new HttpError(409, 'empty_service', 'Ce culte n’a aucun item.');
      const i = items.findIndex((it) => it.id === state.currentItemId); const next = items[i < 0 ? (delta > 0 ? 0 : items.length - 1) : Math.max(0, Math.min(items.length - 1, i + delta))];
      return goto(next.id, actor, go);
    };

    ctx.commands.register('service.start', { permission: 'projection.control', handler: (p, actor) => start(z.object({ serviceId: z.string() }).parse(p).serviceId, actor) });
    ctx.commands.register('service.goto', { permission: 'projection.control', handler: (p, actor) => { const b = z.object({ itemId: z.string(), go: z.boolean().optional() }).parse(p); return goto(b.itemId, actor, !!b.go); } });
    ctx.commands.register('service.next', { permission: 'projection.control', handler: (p, actor) => step(1, actor, !!z.object({ go: z.boolean().optional() }).parse(p ?? {}).go) });
    ctx.commands.register('service.prev', { permission: 'projection.control', handler: (p, actor) => step(-1, actor, !!z.object({ go: z.boolean().optional() }).parse(p ?? {}).go) });
    ctx.commands.register('service.end', { permission: 'projection.control', handler: (p, actor) => {
      const b = z.object({ serviceId: z.string().optional() }).parse(p ?? {}); const id = b.serviceId ?? state.serviceId; if (!id) throw new HttpError(409, 'no_service', 'Aucun culte en cours.');
      updateService(ctx, id, { status: 'done' }); setItemStates(ctx, id, null, 'finish');
      ctx.audit.record('service.end', { userId: actor.user.id, target: id }); if (state.serviceId === id) state = { serviceId: null, currentItemId: null, title: null }; publish(); return state;
    } });

    /* ---------- Modèles (routes statiques avant /services/:id) ---------- */
    app.get(`${v1}/services/templates`, { preHandler: app.requirePerm('services.read') }, async () => listTemplates(ctx));
    app.post(`${v1}/services/templates`, { preHandler: app.requirePerm('services.write') }, async (req) => saveTemplate(ctx, TemplateIn.parse(req.body)));
    app.put(`${v1}/services/templates/:id`, { preHandler: app.requirePerm('services.write') }, async (req) => saveTemplate(ctx, TemplateIn.parse(req.body), (req.params as { id: string }).id));
    app.delete(`${v1}/services/templates/:id`, { preHandler: app.requirePerm('services.write') }, async (req) => { deleteTemplate(ctx, (req.params as { id: string }).id); return { ok: true }; });
    app.post(`${v1}/services/from-template`, { preHandler: app.requirePerm('services.write') }, async (req) => {
      const b = z.object({ templateId: z.string(), title: z.string().trim().min(1).max(200).optional(), startsAt: z.string().datetime({ offset: true }) }).parse(req.body);
      const s = serviceFromTemplate(ctx, b.templateId, b.title, b.startsAt); ctx.audit.record('services.create', { userId: req.auth!.user.id, target: s.id, details: { title: s.title, templateId: b.templateId } }); return s;
    });

    /* ---------- Cultes ---------- */
    app.get(`${v1}/services`, { preHandler: app.requirePerm('services.read') }, async (req) => { const q = z.object({ when: z.enum(['upcoming', 'past', 'all']).optional(), limit: z.coerce.number().optional() }).parse(req.query); return listServices(ctx, q); });
    app.post(`${v1}/services`, { preHandler: app.requirePerm('services.write') }, async (req) => { const s = createService(ctx, ServiceIn.parse(req.body)); ctx.audit.record('services.create', { userId: req.auth!.user.id, target: s.id, details: { title: s.title } }); return s; });
    app.get(`${v1}/services/:id`, { preHandler: app.requirePerm('services.read') }, async (req) => requireService((req.params as { id: string }).id));
    app.put(`${v1}/services/:id`, { preHandler: app.requirePerm('services.write') }, async (req) => { const { id } = req.params as { id: string }; const s = updateService(ctx, id, ServicePatch.parse(req.body)); ctx.audit.record('services.update', { userId: req.auth!.user.id, target: id, details: { title: s.title } }); return s; });
    app.delete(`${v1}/services/:id`, { preHandler: app.requirePerm('services.write') }, async (req) => { const { id } = req.params as { id: string }; deleteService(ctx, id); if (state.serviceId === id) { state = { serviceId: null, currentItemId: null, title: null }; publish(); } ctx.audit.record('services.delete', { userId: req.auth!.user.id, target: id }); return { ok: true }; });
    app.post(`${v1}/services/:id/duplicate`, { preHandler: app.requirePerm('services.write') }, async (req) => { const { id } = req.params as { id: string }; const b = z.object({ title: z.string().trim().min(1).max(200).optional(), startsAt: z.string().datetime({ offset: true }).optional() }).parse(req.body ?? {}); const s = duplicateService(ctx, id, b); ctx.audit.record('services.create', { userId: req.auth!.user.id, target: s.id, details: { title: s.title, duplicatedFrom: id } }); return s; });
    app.post(`${v1}/services/:id/to-template`, { preHandler: app.requirePerm('services.write') }, async (req) => {
      const s = requireService((req.params as { id: string }).id); const b = z.object({ name: z.string().trim().min(1).max(200) }).parse(req.body);
      const items: TemplateItem[] = s.items.map((it) => ({ type: it.type, title: it.title, payload: it.payload, durationSec: it.durationSec ?? null, notes: it.notes ?? null }));
      return saveTemplate(ctx, { name: b.name, items });
    });
    app.post(`${v1}/services/:id/status`, { preHandler: app.requirePerm('services.write') }, async (req) => {
      const { id } = req.params as { id: string }; const b = z.object({ status: z.enum(STATUSES) }).parse(req.body);
      const s = updateService(ctx, id, { status: b.status }); ctx.audit.record('services.status', { userId: req.auth!.user.id, target: id, details: { status: b.status } });
      if (b.status === 'done' && state.serviceId === id) { setItemStates(ctx, id, null, 'finish'); state = { serviceId: null, currentItemId: null, title: null }; publish(); }
      return s;
    });

    /* ---------- Items ---------- */
    app.post(`${v1}/services/:id/items`, { preHandler: app.requirePerm('services.write') }, async (req) => addItem(ctx, (req.params as { id: string }).id, ItemIn.parse(req.body)));
    app.post(`${v1}/services/:id/items/reorder`, { preHandler: app.requirePerm('services.write') }, async (req) => { const { id } = req.params as { id: string }; requireService(id); return reorderItems(ctx, id, z.object({ ids: z.array(z.string()) }).parse(req.body).ids); });
    app.put(`${v1}/services/:id/items/:itemId`, { preHandler: app.requirePerm('services.write') }, async (req) => { const { id, itemId } = req.params as { id: string; itemId: string }; return updateItem(ctx, id, itemId, ItemIn.partial().parse(req.body)); });
    app.delete(`${v1}/services/:id/items/:itemId`, { preHandler: app.requirePerm('services.write') }, async (req) => { const { id, itemId } = req.params as { id: string; itemId: string }; deleteItem(ctx, id, itemId); return { ok: true }; });

    /* ---------- Exports et rapport ---------- */
    app.get(`${v1}/services/:id/export`, { preHandler: app.requirePerm('services.read') }, async (req, reply) => { const s = requireService((req.params as { id: string }).id); reply.header('content-disposition', `attachment; filename="culte-${s.startsAt.slice(0, 10)}.json"`); return exportService(ctx, s); });
    app.get(`${v1}/services/:id/export.csv`, { preHandler: app.requirePerm('services.read') }, async (req, reply) => { const s = requireService((req.params as { id: string }).id); reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="culte-${s.startsAt.slice(0, 10)}.csv"`); return '﻿' + exportServiceCsv(ctx, s); });
    app.get(`${v1}/services/:id/report`, { preHandler: app.requirePerm('services.read') }, async (req) => serviceReport(ctx, requireService((req.params as { id: string }).id)));

    publish();
    if (!DEMO_SEEDERS.some((d) => d.name === 'services')) DEMO_SEEDERS.push({ name: 'services', seed: (c) => ensureDemoService(c) });
  },
};

/** Prochaine occurrence d'un dimanche à 9 h (heure locale du poste). */
export function nextSunday(from = new Date()): Date {
  const d = new Date(from); d.setHours(9, 0, 0, 0); const add = (7 - d.getDay()) % 7 || (d.getTime() > from.getTime() ? 0 : 7); d.setDate(d.getDate() + add); return d;
}

/** Modèle et culte de démonstration (data/demo/service-template.json) ; les chants et médias sont résolus par titre/nom. Idempotent. */
export function ensureDemoService(ctx: AppContext): { template: string | null; service: string | null; skipped: boolean } {
  if (!fs.existsSync(DEMO_TEMPLATE_FILE)) { ctx.log.warn(`modèle de démonstration introuvable : ${DEMO_TEMPLATE_FILE}`); return { template: null, service: null, skipped: true }; }
  const def = JSON.parse(fs.readFileSync(DEMO_TEMPLATE_FILE, 'utf8')) as { name: string; items: TemplateItem[] };
  if (ctx.db.get('SELECT 1 AS x FROM service_templates WHERE name = ?', def.name)) return { template: null, service: null, skipped: true };
  ensureDemoSongs(ctx); ensureDemoMedia(ctx);
  const items: TemplateItem[] = def.items.map((it) => {
    const payload = { ...it.payload };
    if (it.type === 'song' && typeof payload.songTitle === 'string') { const r = ctx.db.get<{ id: string; language: string }>('SELECT id, language FROM songs WHERE title = ?', payload.songTitle); if (r) { payload.songId = r.id; if (payload.bilingual) { const tr = ctx.db.get<{ id: string }>('SELECT id FROM songs WHERE translation_of = ? ORDER BY language LIMIT 1', r.id); if (tr) payload.translationId = tr.id; } } }
    if (it.type === 'media' && typeof payload.mediaFilename === 'string') { const r = ctx.db.get<{ id: string }>('SELECT id FROM media_assets WHERE filename = ?', payload.mediaFilename); if (r) payload.assetId = r.id; }
    return { ...it, payload };
  });
  const t = saveTemplate(ctx, TemplateIn.parse({ name: def.name, items }));
  const s = serviceFromTemplate(ctx, t.id, 'Culte de démonstration', nextSunday().toISOString());
  return { template: t.name, service: s.title, skipped: false };
}

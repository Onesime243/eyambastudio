import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import { HttpError } from '../../auth/users.js';
import type { Service, ServiceItem, ServiceItemType, ServiceStatus } from '@eyamba/shared';

/** Types internes du conducteur de culte. */
export interface ServiceSummary extends Service { itemCount: number; plannedDurationSec: number }
export interface ServiceFull extends Service { items: ServiceItem[] }
export interface TemplateItem { type: ServiceItemType; title: string; payload: Record<string, unknown>; durationSec?: number | null; notes?: string | null }
export interface ServiceTemplate { id: string; name: string; items: TemplateItem[]; createdAt: string; updatedAt: string }

export const ITEM_TYPES = ['song', 'verse', 'media', 'announcement', 'freetext', 'countdown', 'blank', 'logo', 'scene'] as const;
export const STATUSES = ['draft', 'ready', 'live', 'done'] as const;
export const ItemIn = z.object({ type: z.enum(ITEM_TYPES), title: z.string().trim().min(1).max(200), payload: z.record(z.unknown()).default({}), durationSec: z.number().int().min(0).max(86_400).nullable().optional(), notes: z.string().max(2000).nullable().optional(), position: z.number().int().min(0).optional() });
export const ServiceIn = z.object({ title: z.string().trim().min(1).max(200), startsAt: z.string().datetime({ offset: true }), notes: z.string().max(5000).nullable().optional(), templateId: z.string().nullable().optional(), status: z.enum(STATUSES).optional(), items: z.array(ItemIn).max(300).optional() });
export const ServicePatch = ServiceIn.partial();
export const TemplateIn = z.object({ name: z.string().trim().min(1).max(200), items: z.array(ItemIn.omit({ position: true })).max(300).default([]) });
export type ItemInput = z.infer<typeof ItemIn>;

/** Vérifie les clés obligatoires de la charge utile selon le type d'item (validation légère, messages explicites). */
export function validatePayload(type: ServiceItemType, payload: Record<string, unknown>, durationSec?: number | null): void {
  const need = (k: string) => { if (typeof payload[k] !== 'string' || !(payload[k] as string).trim()) throw new HttpError(400, 'payload_invalid', `Item « ${type} » : la clé « ${k} » est requise.`); };
  switch (type) {
    case 'song': if (!payload.songId && !payload.songTitle) throw new HttpError(400, 'payload_invalid', 'Item « song » : songId (ou songTitle) requis.'); break;
    case 'verse': need('ref'); break;
    case 'media': if (!payload.assetId && !payload.mediaFilename) throw new HttpError(400, 'payload_invalid', 'Item « media » : assetId requis.'); break;
    case 'announcement': need('body'); break;
    case 'freetext': need('text'); break;
    case 'countdown': if (!durationSec && typeof payload.durationSec !== 'number') throw new HttpError(400, 'payload_invalid', 'Item « countdown » : durée (durationSec) requise.'); break;
    case 'scene': need('sceneName'); break;
    default: break;
  }
}

const rowToService = (r: Record<string, unknown>): Service => ({ id: r.id as string, title: r.title as string, startsAt: r.starts_at as string, status: r.status as ServiceStatus, notes: (r.notes as string) ?? undefined, templateId: (r.template_id as string) ?? null, createdAt: r.created_at as string, updatedAt: r.updated_at as string });
const rowToItem = (r: Record<string, unknown>): ServiceItem => ({ id: r.id as string, serviceId: r.service_id as string, position: Number(r.position), type: r.type as ServiceItemType, title: r.title as string, payload: pj<Record<string, unknown>>(r.payload, {}), durationSec: r.duration_sec === null ? null : Number(r.duration_sec), notes: (r.notes as string) ?? null, state: r.state as ServiceItem['state'] });
const rowToTemplate = (r: Record<string, unknown>): ServiceTemplate => ({ id: r.id as string, name: r.name as string, items: pj<TemplateItem[]>(r.items, []), createdAt: r.created_at as string, updatedAt: r.updated_at as string });

export function listServices(ctx: AppContext, f: { when?: 'upcoming' | 'past' | 'all'; limit?: number } = {}): ServiceSummary[] {
  const now = nowIso(); const where = f.when === 'upcoming' ? 'WHERE s.starts_at >= ? OR s.status = ?' : f.when === 'past' ? 'WHERE s.starts_at < ? AND s.status <> ?' : '';
  const params: (string | number)[] = where ? [now.slice(0, 10), 'live'] : [];
  const order = f.when === 'past' ? 'DESC' : 'ASC'; params.push(Math.min(f.limit ?? 200, 1000));
  return ctx.db.all(`SELECT s.*, (SELECT COUNT(*) FROM service_items i WHERE i.service_id = s.id) AS item_count, (SELECT COALESCE(SUM(duration_sec), 0) FROM service_items i WHERE i.service_id = s.id) AS planned FROM services s ${where} ORDER BY s.starts_at ${order} LIMIT ?`, ...params)
    .map((r) => ({ ...rowToService(r), itemCount: Number(r.item_count), plannedDurationSec: Number(r.planned) }));
}
export function getService(ctx: AppContext, id: string): ServiceFull | undefined {
  const r = ctx.db.get('SELECT * FROM services WHERE id = ?', id); if (!r) return undefined;
  return { ...rowToService(r), items: ctx.db.all('SELECT * FROM service_items WHERE service_id = ? ORDER BY position', id).map(rowToItem) };
}
export function getItem(ctx: AppContext, itemId: string): ServiceItem | undefined { const r = ctx.db.get('SELECT * FROM service_items WHERE id = ?', itemId); return r && rowToItem(r); }

export function createService(ctx: AppContext, input: z.infer<typeof ServiceIn>): ServiceFull {
  const id = newId(); const now = nowIso();
  ctx.db.transaction(() => {
    ctx.db.run('INSERT INTO services (id, title, starts_at, status, notes, template_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, input.title, input.startsAt, input.status ?? 'draft', input.notes ?? null, input.templateId ?? null, now, now);
    (input.items ?? []).forEach((it, i) => insertItem(ctx, id, it, i));
  });
  return getService(ctx, id)!;
}
export function updateService(ctx: AppContext, id: string, patch: z.infer<typeof ServicePatch>): ServiceFull {
  const cur = getService(ctx, id); if (!cur) throw new HttpError(404, 'not_found', 'Culte introuvable.');
  ctx.db.run('UPDATE services SET title = ?, starts_at = ?, notes = ?, template_id = ?, status = ?, updated_at = ? WHERE id = ?', patch.title ?? cur.title, patch.startsAt ?? cur.startsAt, patch.notes === undefined ? cur.notes ?? null : patch.notes, patch.templateId === undefined ? cur.templateId ?? null : patch.templateId, patch.status ?? cur.status, nowIso(), id);
  return getService(ctx, id)!;
}
export function deleteService(ctx: AppContext, id: string): void { const r = ctx.db.run('DELETE FROM services WHERE id = ?', id); if (!r.changes) throw new HttpError(404, 'not_found', 'Culte introuvable.'); }

function insertItem(ctx: AppContext, serviceId: string, it: ItemInput, position: number): string {
  validatePayload(it.type, it.payload, it.durationSec);
  const id = newId();
  ctx.db.run('INSERT INTO service_items (id, service_id, position, type, title, payload, duration_sec, notes, state) VALUES (?,?,?,?,?,?,?,?,?)', id, serviceId, position, it.type, it.title, j(it.payload), it.durationSec ?? null, it.notes ?? null, 'pending');
  return id;
}
function renumber(ctx: AppContext, serviceId: string): void {
  ctx.db.all<{ id: string }>('SELECT id FROM service_items WHERE service_id = ? ORDER BY position', serviceId).forEach((r, i) => ctx.db.run('UPDATE service_items SET position = ? WHERE id = ?', i, r.id));
  ctx.db.run('UPDATE services SET updated_at = ? WHERE id = ?', nowIso(), serviceId);
}
export function addItem(ctx: AppContext, serviceId: string, it: ItemInput): ServiceItem {
  if (!ctx.db.get('SELECT 1 AS x FROM services WHERE id = ?', serviceId)) throw new HttpError(404, 'not_found', 'Culte introuvable.');
  const count = Number(ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM service_items WHERE service_id = ?', serviceId)!.n);
  const pos = it.position === undefined ? count : Math.min(it.position, count);
  return ctx.db.transaction(() => {
    if (pos < count) ctx.db.run('UPDATE service_items SET position = position + 1 WHERE service_id = ? AND position >= ?', serviceId, pos);
    const id = insertItem(ctx, serviceId, it, pos); renumber(ctx, serviceId); return getItem(ctx, id)!;
  });
}
export function updateItem(ctx: AppContext, serviceId: string, itemId: string, patch: Partial<ItemInput>): ServiceItem {
  const cur = getItem(ctx, itemId); if (!cur || cur.serviceId !== serviceId) throw new HttpError(404, 'not_found', 'Item introuvable.');
  const type = patch.type ?? cur.type; const payload = patch.payload ?? cur.payload; const duration = patch.durationSec === undefined ? cur.durationSec : patch.durationSec;
  validatePayload(type, payload, duration);
  ctx.db.run('UPDATE service_items SET type = ?, title = ?, payload = ?, duration_sec = ?, notes = ? WHERE id = ?', type, patch.title ?? cur.title, j(payload), duration ?? null, patch.notes === undefined ? cur.notes ?? null : patch.notes ?? null, itemId);
  ctx.db.run('UPDATE services SET updated_at = ? WHERE id = ?', nowIso(), serviceId);
  return getItem(ctx, itemId)!;
}
export function deleteItem(ctx: AppContext, serviceId: string, itemId: string): void {
  const r = ctx.db.run('DELETE FROM service_items WHERE id = ? AND service_id = ?', itemId, serviceId); if (!r.changes) throw new HttpError(404, 'not_found', 'Item introuvable.'); renumber(ctx, serviceId);
}
export function reorderItems(ctx: AppContext, serviceId: string, ids: string[]): ServiceItem[] {
  const existing = ctx.db.all<{ id: string }>('SELECT id FROM service_items WHERE service_id = ? ORDER BY position', serviceId).map((r) => r.id);
  const order = [...ids.filter((id) => existing.includes(id)), ...existing.filter((id) => !ids.includes(id))]; // ids inconnus ignorés, oubliés conservés à la fin
  ctx.db.transaction(() => { order.forEach((id, i) => ctx.db.run('UPDATE service_items SET position = ? WHERE id = ?', i + 1000, id)); renumber(ctx, serviceId); });
  return getService(ctx, serviceId)!.items;
}
export function setItemStates(ctx: AppContext, serviceId: string, currentItemId: string | null, mode: 'goto' | 'reset' | 'finish'): void {
  if (mode === 'reset') { ctx.db.run('UPDATE service_items SET state = ? WHERE service_id = ?', 'pending', serviceId); return; }
  if (mode === 'finish') { ctx.db.run('UPDATE service_items SET state = ? WHERE service_id = ? AND state = ?', 'done', serviceId, 'current'); return; }
  const cur = getItem(ctx, currentItemId!)!;
  ctx.db.run('UPDATE service_items SET state = CASE WHEN position < ? THEN ? WHEN position = ? THEN ? ELSE ? END WHERE service_id = ?', cur.position, 'done', cur.position, 'current', 'pending', serviceId);
}

/* ---------- Modèles ---------- */
export function listTemplates(ctx: AppContext): ServiceTemplate[] { return ctx.db.all('SELECT * FROM service_templates ORDER BY name COLLATE NOCASE').map(rowToTemplate); }
export function getTemplate(ctx: AppContext, id: string): ServiceTemplate | undefined { const r = ctx.db.get('SELECT * FROM service_templates WHERE id = ?', id); return r && rowToTemplate(r); }
export function saveTemplate(ctx: AppContext, input: z.infer<typeof TemplateIn>, id?: string): ServiceTemplate {
  const now = nowIso(); for (const it of input.items) validatePayload(it.type, it.payload, it.durationSec);
  if (id) { const r = ctx.db.run('UPDATE service_templates SET name = ?, items = ?, updated_at = ? WHERE id = ?', input.name, j(input.items), now, id); if (!r.changes) throw new HttpError(404, 'not_found', 'Modèle introuvable.'); }
  else { id = newId(); ctx.db.run('INSERT INTO service_templates (id, name, items, created_at, updated_at) VALUES (?,?,?,?,?)', id, input.name, j(input.items), now, now); }
  return getTemplate(ctx, id)!;
}
export function deleteTemplate(ctx: AppContext, id: string): void { const r = ctx.db.run('DELETE FROM service_templates WHERE id = ?', id); if (!r.changes) throw new HttpError(404, 'not_found', 'Modèle introuvable.'); }
export function serviceFromTemplate(ctx: AppContext, templateId: string, title: string | undefined, startsAt: string): ServiceFull {
  const t = getTemplate(ctx, templateId); if (!t) throw new HttpError(404, 'not_found', 'Modèle introuvable.');
  return createService(ctx, { title: title ?? t.name, startsAt, templateId: t.id, items: t.items.map((it) => ({ type: it.type, title: it.title, payload: it.payload, durationSec: it.durationSec ?? null, notes: it.notes ?? null })) });
}
export function duplicateService(ctx: AppContext, id: string, opts: { title?: string; startsAt?: string }): ServiceFull {
  const s = getService(ctx, id); if (!s) throw new HttpError(404, 'not_found', 'Culte introuvable.');
  return createService(ctx, { title: opts.title ?? `${s.title} (copie)`, startsAt: opts.startsAt ?? s.startsAt, notes: s.notes ?? null, templateId: s.templateId ?? null, items: s.items.map((it) => ({ type: it.type, title: it.title, payload: it.payload, durationSec: it.durationSec ?? null, notes: it.notes ?? null })) });
}

/* ---------- Exports et rapport ---------- */
export function exportService(ctx: AppContext, s: ServiceFull): Record<string, unknown> {
  const items = s.items.map((it) => {
    const extra: Record<string, unknown> = {};
    if (it.type === 'song' && typeof it.payload.songId === 'string') { const r = ctx.db.get('SELECT title, author, language, license_number FROM songs WHERE id = ?', it.payload.songId); if (r) extra.song = { title: r.title, author: r.author, language: r.language, licenseNumber: r.license_number }; }
    if (it.type === 'media' && typeof it.payload.assetId === 'string') { const r = ctx.db.get('SELECT filename, kind FROM media_assets WHERE id = ?', it.payload.assetId); if (r) extra.media = { filename: r.filename, kind: r.kind }; }
    return { position: it.position, type: it.type, title: it.title, payload: it.payload, durationSec: it.durationSec ?? null, notes: it.notes ?? null, ...extra };
  });
  return { format: 'eyambastudio.service', version: 1, exportedAt: nowIso(), service: { id: s.id, title: s.title, startsAt: s.startsAt, status: s.status, notes: s.notes ?? null, items } };
}
export function exportServiceCsv(ctx: AppContext, s: ServiceFull): string {
  const esc = (v: unknown) => { const str = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str; };
  const rows = ['position,type,titre,duree_sec,details,notes']; let t = new Date(s.startsAt).getTime();
  for (const it of s.items) {
    const details = it.type === 'song' ? String((ctx.db.get('SELECT title FROM songs WHERE id = ?', String(it.payload.songId ?? ''))?.title ?? it.payload.songTitle ?? '')) : it.type === 'verse' ? String(it.payload.ref ?? '') : it.type === 'media' ? String(ctx.db.get('SELECT filename FROM media_assets WHERE id = ?', String(it.payload.assetId ?? ''))?.filename ?? '') : it.type === 'scene' ? String(it.payload.sceneName ?? '') : '';
    rows.push([it.position + 1, it.type, it.title, it.durationSec ?? '', `${new Date(t).toISOString().slice(11, 16)} ${details}`.trim(), it.notes ?? ''].map(esc).join(','));
    t += (it.durationSec ?? 0) * 1000;
  }
  return rows.join('\n') + '\n';
}
export function serviceReport(ctx: AppContext, s: ServiceFull): Record<string, unknown> {
  const byType: Record<string, number> = {}; for (const it of s.items) byType[it.type] = (byType[it.type] ?? 0) + 1;
  const songs = s.items.filter((it) => it.type === 'song').map((it) => { const r = ctx.db.get('SELECT id, title, author, license_number, rights_status FROM songs WHERE id = ?', String(it.payload.songId ?? '')); return r ? { id: r.id, title: r.title, author: r.author, licenseNumber: r.license_number, rightsStatus: r.rights_status, itemTitle: it.title } : { id: null, title: String(it.payload.songTitle ?? it.title), author: null, licenseNumber: null, rightsStatus: 'unknown', itemTitle: it.title, missing: true }; });
  const audit = ctx.db.all('SELECT * FROM audit_events WHERE target = ? ORDER BY at', s.id).map((r) => ({ id: r.id, at: r.at, userId: r.user_id ?? null, action: r.action, details: pj(r.details, null) }));
  const usage = ctx.db.all('SELECT u.at, u.context, sg.title FROM song_usage u JOIN songs sg ON sg.id = u.song_id WHERE u.service_id = ? ORDER BY u.at', s.id);
  return { service: { id: s.id, title: s.title, startsAt: s.startsAt, status: s.status }, itemCount: s.items.length, plannedDurationSec: s.items.reduce((a, it) => a + (it.durationSec ?? 0), 0), byType, done: s.items.filter((it) => it.state === 'done').length, songs, usage, audit };
}

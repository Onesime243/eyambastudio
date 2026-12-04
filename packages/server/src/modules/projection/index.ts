import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import { DEFAULT_THEME, type ProjectionState, type SlideContent, type Theme } from '@eyamba/shared';
import { HttpError } from '../../auth/users.js';

/**
 * Régie de projection : état Preview / Live, thèmes, retour scène, incrustations.
 * Règle : rien de ce qui est préparé (preview) ne change la sortie publique avant « GO ». La dernière sortie Live est
 * persistée pour être restaurée au redémarrage.
 */
const Slide: z.ZodType<SlideContent> = z.any();
const ThemeSchema = z.object({ id: z.string().optional(), name: z.string().min(1), fontFamily: z.string(), fontSizeVh: z.number().min(2).max(20), maxLines: z.number().int().min(1).max(20), color: z.string(), background: z.string(), align: z.enum(['left', 'center', 'right']), valign: z.enum(['top', 'middle', 'bottom']), marginPct: z.number().min(0).max(30), shadow: z.boolean(), transitionMs: z.number().min(0).max(5000), safeArea: z.boolean() });

export interface OverlayState { lowerThird: { visible: boolean; title: string; subtitle: string }; lyrics: { visible: boolean }; verse: { visible: boolean }; logo: { visible: boolean } }

export function listThemes(ctx: AppContext): Theme[] {
  const rows = ctx.db.all('SELECT * FROM themes ORDER BY created_at').map((r) => ({ ...pj<Theme>(r.config, DEFAULT_THEME), id: r.id as string, name: r.name as string }));
  return rows.length ? rows : [DEFAULT_THEME];
}

export const projectionModule: ModuleRegistrar = {
  name: 'projection',
  register(ctx, app) {
    const v1 = '/api/v1';
    if (!ctx.db.get('SELECT 1 AS x FROM themes WHERE id = ?', 'default')) { const now = nowIso(); ctx.db.run('INSERT INTO themes (id, name, config, created_at, updated_at) VALUES (?,?,?,?,?)', 'default', DEFAULT_THEME.name, j(DEFAULT_THEME), now, now); }

    const saved = ctx.settings.get<ProjectionState | null>('projection.lastState', null);
    let state: ProjectionState = saved ?? { live: { kind: 'logo' }, preview: { kind: 'blank' }, themeId: 'default', stage: { nextLines: [], clock: true }, locked: false, aspect: '16:9' };
    let overlay: OverlayState = { lowerThird: { visible: false, title: '', subtitle: '' }, lyrics: { visible: false }, verse: { visible: false }, logo: { visible: false } };
    const history: SlideContent[] = [];
    const publish = () => { ctx.state.set('projection', state); ctx.settings.set('projection.lastState', state); };
    const publishOverlay = () => ctx.state.set('overlay', overlay);
    const publishThemes = () => ctx.state.set('themes', listThemes(ctx));
    const requireUnlocked = () => { if (state.locked) throw new HttpError(409, 'locked', 'Projection verrouillée : déverrouillez avant de modifier la sortie.'); };
    const logChange = (userId: string, what: string, details?: Record<string, unknown>) => ctx.audit.record(`projection.${what}`, { userId, details });

    const cmd = ctx.commands;
    cmd.register('projection.setPreview', { permission: 'projection.control', handler: (p) => { state = { ...state, preview: Slide.parse(p) }; publish(); return state; } });
    cmd.register('projection.go', { permission: 'projection.control', handler: (_p, a) => { requireUnlocked(); history.push(state.live); if (history.length > 20) history.shift(); state = { ...state, live: state.preview }; logChange(a.user.id, 'go', { kind: state.live.kind }); publish(); return state; } });
    cmd.register('projection.setLive', { permission: 'projection.control', handler: (p, a) => { requireUnlocked(); history.push(state.live); if (history.length > 20) history.shift(); state = { ...state, live: Slide.parse(p) }; logChange(a.user.id, 'live', { kind: state.live.kind }); publish(); return state; } });
    cmd.register('projection.undo', { permission: 'projection.control', handler: (_p, a) => { requireUnlocked(); const prev = history.pop(); if (prev) { state = { ...state, live: prev }; logChange(a.user.id, 'undo'); publish(); } return state; } });
    cmd.register('projection.quick', { permission: 'projection.control', handler: (p, a) => { requireUnlocked(); const { action } = z.object({ action: z.enum(['blank', 'clear', 'logo']) }).parse(p); history.push(state.live); state = { ...state, live: state.live.kind === action ? (history.at(-2) ?? { kind: 'blank' }) : { kind: action } }; logChange(a.user.id, action); publish(); return state; } });
    cmd.register('projection.setTheme', { permission: 'projection.control', handler: (p) => { const { themeId } = z.object({ themeId: z.string() }).parse(p); if (!listThemes(ctx).some((t) => t.id === themeId)) throw new HttpError(404, 'not_found', 'Thème inconnu.'); state = { ...state, themeId }; publish(); return state; } });
    cmd.register('projection.setAspect', { permission: 'projection.control', handler: (p) => { const b = z.object({ aspect: z.enum(['16:9', '4:3', 'custom']), customSize: z.object({ w: z.number().int().min(320), h: z.number().int().min(240) }).optional() }).parse(p); state = { ...state, aspect: b.aspect, customSize: b.customSize }; publish(); return state; } });
    cmd.register('projection.setStage', { permission: 'projection.control', handler: (p) => { const b = z.object({ nextLines: z.array(z.string()).optional(), message: z.string().nullable().optional(), countdownEndsAt: z.string().nullable().optional(), clock: z.boolean().optional() }).parse(p); state = { ...state, stage: { ...state.stage, ...(b.nextLines ? { nextLines: b.nextLines } : {}), ...(b.message !== undefined ? { message: b.message ?? undefined } : {}), ...(b.countdownEndsAt !== undefined ? { countdownEndsAt: b.countdownEndsAt ?? undefined } : {}), ...(b.clock !== undefined ? { clock: b.clock } : {}) } }; publish(); return state; } });
    cmd.register('projection.lock', { permission: 'projection.control', handler: (p, a) => { const { locked } = z.object({ locked: z.boolean() }).parse(p); state = { ...state, locked }; logChange(a.user.id, locked ? 'lock' : 'unlock'); publish(); return state; } });
    cmd.register('overlay.set', { permission: 'projection.control', handler: (p) => { const b = z.object({ lowerThird: z.object({ visible: z.boolean().optional(), title: z.string().optional(), subtitle: z.string().optional() }).optional(), lyrics: z.object({ visible: z.boolean() }).optional(), verse: z.object({ visible: z.boolean() }).optional(), logo: z.object({ visible: z.boolean() }).optional() }).parse(p); overlay = { lowerThird: { ...overlay.lowerThird, ...b.lowerThird }, lyrics: { ...overlay.lyrics, ...b.lyrics }, verse: { ...overlay.verse, ...b.verse }, logo: { ...overlay.logo, ...b.logo } }; publishOverlay(); return overlay; } });

    app.get(`${v1}/projection`, async () => ({ state, overlay, themes: listThemes(ctx) }));
    app.get(`${v1}/themes`, async () => listThemes(ctx));
    app.post(`${v1}/themes`, { preHandler: app.requirePerm('projection.control') }, async (req) => { const b = ThemeSchema.parse(req.body); const id = b.id ?? newId(); const now = nowIso(); ctx.db.run('INSERT INTO themes (id, name, config, created_at, updated_at) VALUES (?,?,?,?,?)', id, b.name, j({ ...b, id }), now, now); publishThemes(); return { ...b, id }; });
    app.put(`${v1}/themes/:id`, { preHandler: app.requirePerm('projection.control') }, async (req) => { const { id } = req.params as { id: string }; const b = ThemeSchema.parse(req.body); const r = ctx.db.run('UPDATE themes SET name = ?, config = ?, updated_at = ? WHERE id = ?', b.name, j({ ...b, id }), nowIso(), id); if (!r.changes) throw new HttpError(404, 'not_found', 'Thème inconnu.'); publishThemes(); return { ...b, id }; });
    app.delete(`${v1}/themes/:id`, { preHandler: app.requirePerm('projection.control') }, async (req) => { const { id } = req.params as { id: string }; if (id === 'default') throw new HttpError(400, 'protected', 'Le thème par défaut ne peut pas être supprimé.'); ctx.db.run('DELETE FROM themes WHERE id = ?', id); if (state.themeId === id) { state = { ...state, themeId: 'default' }; publish(); } publishThemes(); return { ok: true }; });

    publish(); publishOverlay(); publishThemes();
    // horloge partagée (retour scène) : une fois par seconde, sans révision persistante
    setInterval(() => ctx.state.emitEvent('clock', { now: Date.now() }), 1000).unref();
  },
};

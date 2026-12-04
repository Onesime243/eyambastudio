import { z } from 'zod';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import type { Display, DisplayRole } from '@eyamba/shared';

const SyncBody = z.object({ displays: z.array(z.object({ id: z.string(), label: z.string(), bounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }), scaleFactor: z.number().default(1), internal: z.boolean().default(false), primary: z.boolean().optional() })) });
const RoleBody = z.object({ role: z.enum(['audience', 'stage', 'preview', 'secondary', 'unassigned']) });

export function listDisplays(ctx: AppContext): Display[] {
  return ctx.db.all('SELECT * FROM displays ORDER BY internal DESC, label').map((r) => ({ id: r.id as string, label: r.label as string, bounds: pj(r.bounds, { x: 0, y: 0, width: 0, height: 0 }), scaleFactor: Number(r.scale_factor), internal: !!r.internal, role: r.role as DisplayRole, connected: !!r.connected, lastSeenAt: r.last_seen_at as string }));
}
function publish(ctx: AppContext) { ctx.state.set('displays', listDisplays(ctx)); }

/**
 * Écrans physiques : le processus de bureau synchronise la liste (branchements/débranchements) ; l'opérateur affecte un rôle.
 * Un écran débranché garde son rôle et revient automatiquement en service lorsqu'il est rebranché.
 */
export const displaysModule: ModuleRegistrar = {
  name: 'displays',
  register(ctx, app) {
    const v1 = '/api/v1';
    app.get(`${v1}/displays`, { preHandler: app.requirePerm('displays.read') }, async () => listDisplays(ctx));
    app.post(`${v1}/displays/sync`, { preHandler: app.requirePerm('displays.manage') }, async (req) => {
      const b = SyncBody.parse(req.body); const now = new Date().toISOString();
      ctx.db.transaction(() => {
        ctx.db.run('UPDATE displays SET connected = 0');
        for (const d of b.displays) {
          ctx.db.run(`INSERT INTO displays (id, label, bounds, scale_factor, internal, role, connected, last_seen_at) VALUES (?,?,?,?,?,'unassigned',1,?)
            ON CONFLICT(id) DO UPDATE SET label = excluded.label, bounds = excluded.bounds, scale_factor = excluded.scale_factor, internal = excluded.internal, connected = 1, last_seen_at = excluded.last_seen_at`, d.id, d.label, j(d.bounds), d.scaleFactor, d.internal ? 1 : 0, now);
        }
      });
      publish(ctx); return listDisplays(ctx);
    });
    app.patch(`${v1}/displays/:id`, { preHandler: app.requirePerm('displays.manage') }, async (req) => {
      const { id } = req.params as { id: string }; const b = RoleBody.parse(req.body);
      // un seul écran « salle » et un seul « retour scène » à la fois
      if (b.role === 'audience' || b.role === 'stage') ctx.db.run('UPDATE displays SET role = ? WHERE role = ? AND id <> ?', 'unassigned', b.role, id);
      const r = ctx.db.run('UPDATE displays SET role = ? WHERE id = ?', b.role, id);
      if (!r.changes) return { error: { code: 'not_found', message: 'Écran inconnu.' } };
      ctx.audit.record('displays.role', { userId: req.auth!.user.id, target: id, details: { role: b.role } });
      publish(ctx); return listDisplays(ctx);
    });
    app.delete(`${v1}/displays/:id`, { preHandler: app.requirePerm('displays.manage') }, async (req) => { const { id } = req.params as { id: string }; ctx.db.run('DELETE FROM displays WHERE id = ? AND connected = 0', id); publish(ctx); return { ok: true }; });
    app.post(`${v1}/displays/identify`, { preHandler: app.requirePerm('displays.read') }, async () => { ctx.state.emitEvent('displays.identify', {}); return { ok: true }; });
    ctx.commands.register('displays.setRole', { permission: 'displays.manage', handler: (payload, actor) => {
      const p = z.object({ id: z.string(), role: RoleBody.shape.role }).parse(payload);
      if (p.role === 'audience' || p.role === 'stage') ctx.db.run('UPDATE displays SET role = ? WHERE role = ? AND id <> ?', 'unassigned', p.role, p.id);
      ctx.db.run('UPDATE displays SET role = ? WHERE id = ?', p.role, p.id); ctx.audit.record('displays.role', { userId: actor.user.id, target: p.id, details: { role: p.role } }); publish(ctx); return listDisplays(ctx);
    } });
    publish(ctx);
  },
};

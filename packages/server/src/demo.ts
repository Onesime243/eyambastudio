import type { AppContext } from './context.js';

/**
 * Données de démonstration : textes originaux, aucune œuvre protégée, aucun texte biblique inventé.
 * Chaque module ajoute ses propres données via `DEMO_SEEDERS` (rempli par les modules).
 */
export type Seeder = (ctx: AppContext) => Record<string, unknown>;
export const DEMO_SEEDERS: { name: string; seed: Seeder }[] = [];

export function seedDemo(ctx: AppContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (ctx.users.count() === 0) {
    const now = new Date().toISOString();
    ctx.db.run('INSERT OR REPLACE INTO church (id, name, timezone, locale, created_at, updated_at) VALUES (?,?,?,?,?,?)', 'church', 'Église de démonstration', 'Africa/Kinshasa', 'fr', now, now);
    ctx.users.create({ username: 'admin', displayName: 'Administrateur démo', password: 'demo-admin-2026', roles: ['admin'] });
    ctx.users.create({ username: 'projection', displayName: 'Opérateur projection', password: 'demo-projection', roles: ['projection'] });
    ctx.users.create({ username: 'video', displayName: 'Réalisateur vidéo', password: 'demo-video-2026', roles: ['video', 'audio'] });
    out.users = ['admin', 'projection', 'video'];
  }
  for (const s of DEMO_SEEDERS) out[s.name] = s.seed(ctx);
  return out;
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import type { BibleEditionManifest } from '@eyamba/shared';

/**
 * Manifeste des éditions bibliques : `data/bibles/manifest.json` à la racine du dépôt (livré avec l'application),
 * complété par `<dataDir>/bibles/manifest.json` si l'opérateur en ajoute un. Chargé au démarrage dans `bible_editions`
 * (upsert) sans jamais écraser le statut `installed`, la date d'installation ni le nombre de versets d'une édition importée.
 */
export type EditionRow = BibleEditionManifest & { isDemo: boolean };

const Rights = z.union([z.boolean(), z.literal('unknown')]);
export const ManifestEntry = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/), language: z.string().min(2).max(40), variant: z.string().max(80).optional(), title: z.string().min(1).max(200),
  abbreviation: z.string().min(1).max(20), canon: z.enum(['protestant', 'catholic', 'orthodox', 'other']).default('protestant'),
  source: z.string().max(500).default(''), license: z.string().max(500).default(''), attribution: z.string().max(500).default(''),
  projectionAllowed: Rights.default('unknown'), broadcastAllowed: Rights.default('unknown'), offlineAllowed: Rights.default('unknown'),
  verifiedAt: z.string().optional(), status: z.enum(['not_installed', 'to_verify', 'blocked']).default('to_verify'), notes: z.string().max(4000).optional(),
});
export type ManifestEntry = z.infer<typeof ManifestEntry>;
const ManifestFile = z.object({ version: z.number().int().optional(), updatedAt: z.string().optional(), editions: z.array(ManifestEntry) });

/** Dossier `data/bibles` du dépôt (identique depuis `src/` et `dist/`). */
export const BIBLES_DATA_DIR = fileURLToPath(new URL('../../../../../data/bibles/', import.meta.url));

export function readManifestFile(file: string): ManifestEntry[] {
  if (!fs.existsSync(file)) return [];
  return ManifestFile.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).editions;
}

/** Identifiants des éditions décrites par un manifeste (leur fiche est conservée à la désinstallation). */
export const manifestIds = new Set<string>();

/** Charge le ou les manifestes et les fusionne en base. Retourne le nombre d'entrées traitées. */
export function loadManifests(ctx: AppContext): number {
  const files = [path.join(BIBLES_DATA_DIR, 'manifest.json'), path.join(ctx.cfg.dataDir, 'bibles', 'manifest.json')];
  let n = 0;
  for (const f of files) {
    let entries: ManifestEntry[] = [];
    try { entries = readManifestFile(f); } catch (e) { ctx.log.warn(`manifeste des bibles illisible : ${f}`, e); continue; }
    ctx.db.transaction(() => { for (const e of entries) { upsertManifestEntry(ctx, e); manifestIds.add(e.id); n += 1; } });
  }
  return n;
}

const toRights = (v: boolean | 'unknown'): string => v === 'unknown' ? 'unknown' : v ? 'true' : 'false';
const fromRights = (v: unknown): boolean | 'unknown' => v === 'true' || v === 1 || v === true ? true : v === 'false' || v === 0 || v === false ? false : 'unknown';

export function upsertManifestEntry(ctx: AppContext, e: ManifestEntry): void {
  const existing = ctx.db.get<{ status: string }>('SELECT status FROM bible_editions WHERE id = ?', e.id);
  if (existing) {
    // Les métadonnées de droits et de source sont rafraîchies ; une édition installée reste installée.
    const status = existing.status === 'installed' ? 'installed' : e.status;
    ctx.db.run('UPDATE bible_editions SET language = ?, variant = ?, title = ?, abbreviation = ?, canon = ?, source = ?, license = ?, attribution = ?, projection_allowed = ?, broadcast_allowed = ?, offline_allowed = ?, verified_at = ?, status = ?, notes = ? WHERE id = ?',
      e.language, e.variant ?? null, e.title, e.abbreviation, e.canon, e.source, e.license, e.attribution, toRights(e.projectionAllowed), toRights(e.broadcastAllowed), toRights(e.offlineAllowed), e.verifiedAt ?? null, status, e.notes ?? null, e.id);
    return;
  }
  ctx.db.run('INSERT INTO bible_editions (id, language, variant, title, abbreviation, canon, source, license, attribution, projection_allowed, broadcast_allowed, offline_allowed, verified_at, status, notes, is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)',
    e.id, e.language, e.variant ?? null, e.title, e.abbreviation, e.canon, e.source, e.license, e.attribution, toRights(e.projectionAllowed), toRights(e.broadcastAllowed), toRights(e.offlineAllowed), e.verifiedAt ?? null, e.status, e.notes ?? null);
}

export function rowToEdition(r: Record<string, unknown>): EditionRow {
  return {
    id: r.id as string, language: r.language as string, variant: (r.variant as string) ?? undefined, title: r.title as string, abbreviation: r.abbreviation as string,
    canon: r.canon as EditionRow['canon'], source: r.source as string, license: r.license as string, attribution: r.attribution as string,
    projectionAllowed: fromRights(r.projection_allowed), broadcastAllowed: fromRights(r.broadcast_allowed), offlineAllowed: fromRights(r.offline_allowed),
    verifiedAt: (r.verified_at as string) ?? undefined, status: r.status as EditionRow['status'], notes: (r.notes as string) ?? undefined,
    installedAt: (r.installed_at as string) ?? undefined, verseCount: Number(r.verse_count ?? 0), isDemo: Number(r.is_demo ?? 0) === 1,
  };
}

export function listEditions(ctx: AppContext): EditionRow[] {
  return ctx.db.all('SELECT * FROM bible_editions ORDER BY CASE status WHEN \'installed\' THEN 0 ELSE 1 END, language, title').map(rowToEdition);
}
export function getEdition(ctx: AppContext, id: string): EditionRow | undefined {
  const r = ctx.db.get('SELECT * FROM bible_editions WHERE id = ?', id); return r && rowToEdition(r);
}

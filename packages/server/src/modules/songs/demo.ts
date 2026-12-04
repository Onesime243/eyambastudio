import fs from 'node:fs';
import path from 'node:path';
import type { AppContext } from '../../context.js';
import { parseMarkdown } from './parsers.js';
import { parsedToInput, saveSong } from './repo.js';

/**
 * Chants de démonstration : textes ORIGINAUX écrits pour Eyambastudio (aucune œuvre protégée), lus depuis
 * `data/demo/songs/*.md`. Idempotent : ne fait rien si un chant étiqueté « démo » existe déjà.
 */
export const DEMO_SONGS_DIR = path.resolve(import.meta.dirname, '../../../../../data/demo/songs');
const DEMO_FILES = ['lumiere-sur-nos-chemins.md', 'matin-de-grace.md', 'tokumisa-nkolo.md', 'louons-le-seigneur.md', 'steady-is-your-hand.md', 'gather-at-the-table.md'];
/** Traductions liées : fichier traduit → fichier d'origine. */
const TRANSLATIONS: Record<string, string> = { 'louons-le-seigneur.md': 'tokumisa-nkolo.md' };

export function ensureDemoSongs(ctx: AppContext): { created: string[]; skipped: boolean } {
  const existing = ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM songs, json_each(songs.tags) WHERE value = 'démo'")?.n ?? 0;
  if (existing > 0) return { created: [], skipped: true };
  if (!fs.existsSync(DEMO_SONGS_DIR)) { ctx.log.warn(`chants de démonstration introuvables : ${DEMO_SONGS_DIR}`); return { created: [], skipped: true }; }
  const ids: Record<string, string> = {}; const created: string[] = [];
  for (const file of DEMO_FILES) {
    const full = path.join(DEMO_SONGS_DIR, file); if (!fs.existsSync(full)) { ctx.log.warn(`chant de démonstration manquant : ${file}`); continue; }
    const r = parseMarkdown(fs.readFileSync(full, 'utf8'), file);
    if (!r.songs[0]) { ctx.log.warn(`chant de démonstration illisible : ${file}`, r.errors); continue; }
    const input = parsedToInput(r.songs[0]);
    const origin = TRANSLATIONS[file]; if (origin && ids[origin]) input.translationOf = ids[origin];
    const saved = saveSong(ctx, input); ids[file] = saved.id; created.push(saved.title);
  }
  return { created, skipped: false };
}

import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ModuleRegistrar } from '../index.js';
import type { AppContext, CommandHandler } from '../../context.js';
import { HttpError } from '../../auth/users.js';
import { newId, nowIso } from '../../ids.js';
import { DEMO_SEEDERS } from '../../demo.js';
import { getChurch } from '../../http/app.js';
import { parseReference, type SlideContent, type ParsedReference } from '@eyamba/shared';
import { BIBLES_DATA_DIR, getEdition, listEditions, loadManifests, type EditionRow } from './manifest.js';
import { ImportMeta, MAX_IMPORT_BYTES, importBibleText, reloadBookAliases, uninstallEdition, type ImportResult } from './importer.js';
import { adjacentVerse, compareEditions, formatRefForEdition, getVerses, listBooks, listChapters, requireInstalled, requireReference, searchVerses } from './queries.js';

/**
 * Module Bible : manifeste des éditions et droits, import local (USFM, USX, OSIS, JSON, CSV), navigation, recherche
 * plein texte hors ligne (FTS5 ; aucune requête ne quitte le poste), comparaison, favoris, historique, liste préparée,
 * et projection via les commandes `bible.project` / `bible.next` / `bible.prev` (qui alimentent l'aperçu de projection).
 */
export const DEMO_EDITION_ID = 'demo-fr';
const ALLOWED_EXT = ['.usfm', '.sfm', '.ptx', '.usx', '.xml', '.osis', '.json', '.csv', '.tsv', '.txt'];
const MAX_HISTORY = 200;

type Actor = Parameters<CommandHandler>[1];
interface LastProjected { editionId: string; secondaryEditionId?: string; bookId: string; chapter: number; verse: number; verseEnd?: number }
interface PreparedItem { id: string; ref: string; editionId: string; secondaryEditionId?: string; label?: string }
const PreparedItemSchema = z.object({ id: z.string().min(1).max(64), ref: z.string().min(1).max(80), editionId: z.string().min(1).max(64), secondaryEditionId: z.string().max(64).optional(), label: z.string().max(120).optional() });

/** Importe l'édition de démonstration (texte explicitement fictif) depuis data/bibles/demo-fr.json. */
export function importDemoEdition(ctx: AppContext, userId?: string): ImportResult {
  const file = path.join(BIBLES_DATA_DIR, 'demo-fr.json');
  return importBibleText(ctx, { content: fs.readFileSync(file), filename: 'demo-fr.json', meta: { isDemo: true, format: 'json' }, userId });
}

export const biblesModule: ModuleRegistrar = {
  name: 'bibles',
  register(ctx, app) {
    const v1 = '/api/v1';
    const locale = (): 'fr' | 'en' => getChurch(ctx)?.locale ?? 'fr';
    const publish = () => ctx.state.set('bibles', listEditions(ctx));
    let last: LastProjected | undefined = ctx.settings.get<LastProjected | undefined>('bible.lastProjected', undefined);

    // Manifeste, alias de livres, démonstration en mode développeur.
    try { ctx.log.debug(`bibles : ${loadManifests(ctx)} édition(s) du manifeste`); } catch (e) { ctx.log.error('bibles : manifeste illisible', e); }
    reloadBookAliases(ctx);
    DEMO_SEEDERS.push({ name: 'bibles', seed: (c) => { const r = importDemoEdition(c); return { edition: r.edition.id, verses: r.verseCount }; } });
    if (ctx.cfg.mode === 'dev' && getEdition(ctx, DEMO_EDITION_ID)?.status !== 'installed') {
      try { importDemoEdition(ctx); } catch (e) { ctx.log.warn('bibles : édition de démonstration non chargée', e); }
    }

    /* ---------- Projection ---------- */
    const rightsOf = (e: EditionRow): 'ok' | 'unknown' => { if (e.projectionAllowed === false || e.status === 'blocked') throw new HttpError(403, 'rights', `Projection interdite pour « ${e.title} » (${e.license || 'droits non obtenus'}).`); return e.projectionAllowed === 'unknown' ? 'unknown' : 'ok'; };
    const attributionOf = (e: EditionRow) => e.attribution || [e.title, e.license].filter(Boolean).join(' — ');
    const joinVerses = (vs: { verse: number; text: string }[]) => vs.length === 1 ? vs[0].text : vs.map((v) => `${v.verse} ${v.text}`).join(' ');

    /** Construit la diapositive, l'envoie à l'aperçu (et au direct si `go`), journalise l'historique. */
    const project = async (p: { editionId: string; ref: string | ParsedReference; secondaryEditionId?: string; go?: boolean }, actor: Actor) => {
      const ref = typeof p.ref === 'string' ? requireReference(p.ref) : p.ref;
      const e = requireInstalled(ctx, p.editionId); const warnings: string[] = [];
      if (rightsOf(e) === 'unknown') warnings.push(`Droits de projection non vérifiés pour « ${e.title} ».`);
      const verses = getVerses(ctx, p.editionId, ref);
      if (!verses.length) throw new HttpError(404, 'no_verses', `Aucun verset pour « ${ref.raw || formatRefForEdition(ctx, p.editionId, ref, locale())} » dans « ${e.title} ».`);
      const shown: ParsedReference = { ...ref, verseStart: verses[0].verse, verseEnd: verses.length > 1 ? verses[verses.length - 1].verse : undefined, chapterEnd: verses.length > 1 && verses[verses.length - 1].chapter !== verses[0].chapter ? verses[verses.length - 1].chapter : undefined, chapter: verses[0].chapter };
      const slide: Extract<SlideContent, { kind: 'verse' }> = { kind: 'verse', reference: formatRefForEdition(ctx, p.editionId, shown, locale()), editionId: e.id, editionTitle: e.isDemo ? `${e.title} (DÉMO)` : e.abbreviation || e.title, text: joinVerses(verses), attribution: attributionOf(e) };
      if (p.secondaryEditionId && p.secondaryEditionId !== p.editionId) {
        const s = requireInstalled(ctx, p.secondaryEditionId);
        if (rightsOf(s) === 'unknown') warnings.push(`Droits de projection non vérifiés pour « ${s.title} ».`);
        const sv = getVerses(ctx, s.id, shown);
        if (sv.length) slide.secondary = { reference: formatRefForEdition(ctx, s.id, shown, locale()), editionTitle: s.isDemo ? `${s.title} (DÉMO)` : s.abbreviation || s.title, text: joinVerses(sv), attribution: attributionOf(s) };
        else warnings.push(`Verset absent de « ${s.title } » (canon ou versification) : édition secondaire non affichée.`);
      }
      await ctx.commands.get('projection.setPreview')!.handler(slide, actor);
      if (p.go) await ctx.commands.get('projection.go')!.handler({}, actor);
      last = { editionId: e.id, secondaryEditionId: p.secondaryEditionId, bookId: shown.bookId, chapter: shown.chapter, verse: shown.verseStart!, verseEnd: shown.verseEnd };
      ctx.settings.set('bible.lastProjected', last);
      addHistory(ctx, actor.user.id, slide.reference, e.id);
      ctx.state.emitEvent('bible.projected', { ...last, reference: slide.reference, userId: actor.user.id });
      return { slide, warnings, last };
    };
    const ProjectPayload = z.object({ editionId: z.string().min(1), ref: z.string().min(1).max(80), secondaryEditionId: z.string().optional(), go: z.boolean().optional() });
    ctx.commands.register('bible.project', { permission: 'projection.control', handler: (p, a) => project(ProjectPayload.parse(p), a) });
    const step = (dir: 1 | -1) => async (p: unknown, a: Actor) => {
      const b = z.object({ go: z.boolean().optional() }).optional().parse(p) ?? {};
      if (!last) throw new HttpError(409, 'nothing_projected', 'Aucun verset projeté : choisissez d\'abord une référence.');
      const from = dir === 1 ? { chapter: last.chapter, verse: last.verseEnd ?? last.verse } : { chapter: last.chapter, verse: last.verse };
      const next = adjacentVerse(ctx, last.editionId, last.bookId, from.chapter, from.verse, dir);
      if (!next) throw new HttpError(404, 'end_of_text', dir === 1 ? 'Fin du texte disponible.' : 'Début du texte disponible.');
      return project({ editionId: last.editionId, secondaryEditionId: last.secondaryEditionId, ref: { ...next, verseStart: next.verse, raw: '' }, go: b.go }, a);
    };
    ctx.commands.register('bible.next', { permission: 'projection.control', handler: step(1) });
    ctx.commands.register('bible.prev', { permission: 'projection.control', handler: step(-1) });

    /* ---------- Éditions, navigation, recherche ---------- */
    app.get(`${v1}/bibles`, { preHandler: app.requirePerm('bibles.read') }, async () => ({ editions: listEditions(ctx), last, maxImportBytes: MAX_IMPORT_BYTES, importDir: path.join(ctx.cfg.dataDir, 'imports') }));
    app.get(`${v1}/bibles/compare`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { const q = req.query as { ref?: string; a?: string; b?: string }; if (!q.a || !q.b) throw new HttpError(400, 'validation', 'Paramètres a et b requis.'); return compareEditions(ctx, requireReference(q.ref), q.a, q.b, locale()); });
    app.get(`${v1}/bibles/:id/books`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { const { id } = req.params as { id: string }; requireInstalled(ctx, id); return listBooks(ctx, id); });
    app.get(`${v1}/bibles/:id/chapters/:book`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { const { id, book } = req.params as { id: string; book: string }; requireInstalled(ctx, id); return listChapters(ctx, id, book); });
    app.get(`${v1}/bibles/:id/verses`, { preHandler: app.requirePerm('bibles.read') }, async (req) => {
      const { id } = req.params as { id: string }; const q = req.query as { ref?: string }; const e = requireInstalled(ctx, id); const ref = requireReference(q.ref);
      const verses = getVerses(ctx, id, ref);
      return { edition: e, reference: formatRefForEdition(ctx, id, ref, locale()), ref, verses, rights: { projection: e.projectionAllowed, broadcast: e.broadcastAllowed, offline: e.offlineAllowed } };
    });
    app.get(`${v1}/verses/search`, { preHandler: app.requirePerm('bibles.read') }, async (req) => {
      const q = z.object({ q: z.string().min(1).max(200), edition: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).optional() }).parse(req.query);
      const out: { reference?: { ref: ParsedReference; formatted: string; editionId: string; verses: unknown[] }; results: unknown[] } = { results: [] };
      const ref = parseReference(q.q);
      if (ref) {
        const editionId = q.edition ?? listEditions(ctx).find((e) => e.status === 'installed')?.id;
        if (editionId && getEdition(ctx, editionId)?.status === 'installed') { const verses = getVerses(ctx, editionId, ref, 20); if (verses.length) out.reference = { ref, formatted: formatRefForEdition(ctx, editionId, ref, locale()), editionId, verses }; }
      }
      out.results = searchVerses(ctx, q.q, { editionId: q.edition, limit: q.limit, locale: locale() });
      return out;
    });

    /* ---------- Import / désinstallation ---------- */
    const finishImport = (r: ImportResult) => { publish(); return { ok: true, edition: r.edition, verseCount: r.verseCount, bookCount: r.bookCount, report: r.report }; };
    app.post(`${v1}/bibles/import`, { preHandler: app.requirePerm('bibles.import') }, async (req) => {
      if (!req.isMultipart()) throw new HttpError(400, 'validation', 'Envoi multipart attendu (champ file).');
      let file: { buf: Buffer; name: string } | undefined; const fields: Record<string, string> = {};
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          if (file) { part.file.resume(); continue; }
          const chunks: Buffer[] = []; let size = 0;
          for await (const c of part.file) { size += (c as Buffer).length; if (size > MAX_IMPORT_BYTES) { part.file.resume(); throw new HttpError(413, 'too_large', `Fichier trop volumineux (maximum ${Math.round(MAX_IMPORT_BYTES / 1048576)} Mo).`); } chunks.push(c as Buffer); }
          file = { buf: Buffer.concat(chunks), name: path.basename(part.filename || 'import') };
        } else fields[part.fieldname] = String(part.value);
      }
      if (!file) throw new HttpError(400, 'validation', 'Aucun fichier reçu (champ file).');
      const meta = ImportMeta.parse(parseMetaFields(fields));
      return finishImport(importBibleText(ctx, { content: file.buf, filename: file.name, meta, userId: req.auth!.user.id }));
    });
    app.post(`${v1}/bibles/import-path`, { preHandler: app.requirePerm('bibles.import') }, async (req) => {
      const b = ImportMeta.extend({ path: z.string().min(1).max(2000), chosen: z.boolean().optional() }).parse(req.body);
      const file = resolveImportPath(ctx, req, b.path, b.chosen === true);
      const { path: _p, chosen: _c, ...meta } = b; void _p; void _c;
      return finishImport(importBibleText(ctx, { content: fs.readFileSync(file), filename: path.basename(file), meta, userId: req.auth!.user.id }));
    });
    app.delete(`${v1}/bibles/:id`, { preHandler: app.requirePerm('bibles.import') }, async (req) => { const { id } = req.params as { id: string }; const e = uninstallEdition(ctx, id, req.auth!.user.id); if (last?.editionId === id) last = undefined; publish(); return { ok: true, edition: e }; });

    /* ---------- Favoris, historique, liste préparée ---------- */
    app.get(`${v1}/bibles/favorites`, { preHandler: app.requirePerm('bibles.read') }, async (req) => ctx.db.all('SELECT id, user_id, reference, edition_id, label, created_at FROM bible_favorites WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC', req.auth!.user.id).map(favRow));
    app.post(`${v1}/bibles/favorites`, { preHandler: app.requirePerm('bibles.read') }, async (req) => {
      const b = z.object({ reference: z.string().min(1).max(80), editionId: z.string().max(64).optional(), label: z.string().max(120).optional(), shared: z.boolean().optional() }).parse(req.body);
      const ref = requireReference(b.reference); const id = newId();
      ctx.db.run('INSERT INTO bible_favorites (id, user_id, reference, edition_id, label, created_at) VALUES (?,?,?,?,?,?)', id, b.shared ? null : req.auth!.user.id, formatRefForEdition(ctx, b.editionId ?? '', ref, locale()), b.editionId ?? null, b.label ?? null, nowIso());
      return favRow(ctx.db.get('SELECT id, user_id, reference, edition_id, label, created_at FROM bible_favorites WHERE id = ?', id)!);
    });
    app.delete(`${v1}/bibles/favorites/:fid`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { const { fid } = req.params as { fid: string }; const r = ctx.db.run('DELETE FROM bible_favorites WHERE id = ? AND (user_id = ? OR user_id IS NULL)', fid, req.auth!.user.id); if (!r.changes) throw new HttpError(404, 'not_found', 'Favori inconnu.'); return { ok: true }; });
    app.get(`${v1}/bibles/history`, { preHandler: app.requirePerm('bibles.read') }, async (req) => ctx.db.all('SELECT id, reference, edition_id, at FROM bible_history WHERE user_id = ? ORDER BY at DESC LIMIT ?', req.auth!.user.id, MAX_HISTORY).map((r) => ({ id: r.id, reference: r.reference, editionId: r.edition_id ?? null, at: r.at })));
    app.post(`${v1}/bibles/history`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { const b = z.object({ reference: z.string().min(1).max(80), editionId: z.string().max(64).optional() }).parse(req.body); const ref = requireReference(b.reference); addHistory(ctx, req.auth!.user.id, formatRefForEdition(ctx, b.editionId ?? '', ref, locale()), b.editionId); return { ok: true }; });
    app.delete(`${v1}/bibles/history`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { ctx.db.run('DELETE FROM bible_history WHERE user_id = ?', req.auth!.user.id); return { ok: true }; });
    const preparedKey = (req: FastifyRequest, scope: string | undefined) => scope === 'global' ? 'bible.prepared' : `bible.prepared.${req.auth!.user.id}`;
    app.get(`${v1}/bibles/prepared`, { preHandler: app.requirePerm('bibles.read') }, async (req) => { const { scope } = req.query as { scope?: string }; return { scope: scope === 'global' ? 'global' : 'user', items: ctx.settings.get<PreparedItem[]>(preparedKey(req, scope), []) }; });
    app.put(`${v1}/bibles/prepared`, { preHandler: app.requirePerm('bibles.read') }, async (req) => {
      const b = z.object({ scope: z.enum(['user', 'global']).default('user'), items: z.array(PreparedItemSchema).max(500) }).parse(req.body);
      if (b.scope === 'global' && !req.auth!.permissions.has('projection.control')) throw new HttpError(403, 'forbidden', 'Permission requise : projection.control (liste partagée).');
      for (const it of b.items) requireReference(it.ref);
      ctx.settings.set(preparedKey(req, b.scope), b.items); return { ok: true, scope: b.scope, items: b.items };
    });

    publish();
  },
};

function favRow(r: Record<string, unknown>) { return { id: r.id as string, reference: r.reference as string, editionId: (r.edition_id as string) ?? null, label: (r.label as string) ?? null, shared: r.user_id === null, createdAt: r.created_at as string }; }

function addHistory(ctx: AppContext, userId: string, reference: string, editionId?: string): void {
  ctx.db.run('INSERT INTO bible_history (id, user_id, reference, edition_id, at) VALUES (?,?,?,?,?)', newId(), userId, reference, editionId ?? null, nowIso());
  ctx.db.run('DELETE FROM bible_history WHERE user_id = ? AND id NOT IN (SELECT id FROM bible_history WHERE user_id = ? ORDER BY at DESC LIMIT ?)', userId, userId, MAX_HISTORY);
}

/** Champs texte d'un formulaire multipart → objet de métadonnées (booléens et 'unknown' reconnus). */
function parseMetaFields(fields: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === '') continue;
    if (k === 'projectionAllowed' || k === 'broadcastAllowed' || k === 'offlineAllowed') out[k] = v === 'true' ? true : v === 'false' ? false : 'unknown';
    else if (k === 'isDemo') out[k] = v === 'true';
    else out[k] = v;
  }
  return out;
}

/**
 * Chemin local autorisé : dans `<dataDir>/imports`, dans `data/bibles` du dépôt, ou — pour un fichier choisi via la boîte
 * de dialogue native du poste de régie (`chosen: true`, requête locale) — n'importe quel fichier lisible d'extension admise.
 */
function resolveImportPath(ctx: AppContext, req: FastifyRequest, raw: string, chosen: boolean): string {
  const file = path.resolve(raw);
  const allowedDirs = [path.resolve(ctx.cfg.dataDir, 'imports'), path.resolve(BIBLES_DATA_DIR)];
  const inside = allowedDirs.some((d) => file === d || file.startsWith(d + path.sep));
  const local = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1';
  if (!inside && !(chosen && local)) throw new HttpError(403, 'path_forbidden', `Chemin refusé : déposez le fichier dans ${allowedDirs[0]} ou choisissez-le depuis l'application de bureau.`);
  if (!ALLOWED_EXT.includes(path.extname(file).toLowerCase())) throw new HttpError(400, 'bad_extension', `Extension non admise (${ALLOWED_EXT.join(', ')}).`);
  let st: fs.Stats; try { st = fs.statSync(file); } catch { throw new HttpError(404, 'not_found', 'Fichier introuvable.'); }
  if (!st.isFile()) throw new HttpError(400, 'not_a_file', 'Le chemin ne désigne pas un fichier.');
  if (st.size > MAX_IMPORT_BYTES) throw new HttpError(413, 'too_large', `Fichier trop volumineux (maximum ${Math.round(MAX_IMPORT_BYTES / 1048576)} Mo).`);
  return file;
}

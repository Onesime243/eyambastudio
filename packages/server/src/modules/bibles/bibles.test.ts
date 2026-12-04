import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, type RunningServer } from '../../index.js';
import WebSocket from 'ws';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BIBLES_DATA_DIR } from './manifest.js';

let s: RunningServer; let token: string; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyamba-bible-test-'));
const fixture = (n: string) => path.join(BIBLES_DATA_DIR, 'fixtures', n);
const api = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(`${s.httpUrl}/api/v1${p}`, { method, headers: { authorization: `Bearer ${token}`, ...(body instanceof FormData || body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null); return { status: r.status, data: data as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const upload = (file: string, fields: Record<string, string> = {}) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v); fd.append('file', new Blob([fs.readFileSync(file)]), path.basename(file)); return api('POST', '/bibles/import', fd); };

beforeAll(async () => {
  s = await startServer({ mode: 'dev', dataDir: dir, httpPort: 18800, httpsPort: 18801, tls: false, dbFile: ':memory:' });
  const r = await fetch(`${s.httpUrl}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ churchName: 'Test', admin: { username: 'admin', displayName: 'A', password: 'motdepasse-test-1' } }) });
  token = (await r.json() as { token: string }).token;
});
afterAll(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

function connect(tok?: string): Promise<{ ws: WebSocket; cmd: (name: string, payload?: unknown) => Promise<unknown>; snapshot: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${s.httpUrl.replace('http', 'ws')}/ws`); const pending = new Map<string, { res: (v: unknown) => void; rej: (e: Error) => void }>();
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: tok, client: 'test' })));
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'snapshot') resolve({ ws, snapshot: m.state, cmd: (name, payload = {}) => new Promise((res, rej) => { const id = crypto.randomUUID(); pending.set(id, { res, rej }); ws.send(JSON.stringify({ type: 'cmd', id, name, payload })); }) }); if (m.type === 'ack') { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.result) : p.rej(new Error(`${m.error.code}: ${m.error.message}`)); } } });
    ws.on('error', reject);
  });
}

describe('module bibles', () => {
  it('charge le manifeste et la démonstration (mode dev) ; publie la tranche d\'état bibles', async () => {
    const { status, data } = await api('GET', '/bibles');
    expect(status).toBe(200);
    const ids = data.editions.map((e: { id: string }) => e.id);
    for (const id of ['fr-lsg1910', 'fr-tob', 'en-kjv', 'en-web', 'ln-bible', 'ktu-bible', 'lua-bible', 'demo-fr']) expect(ids).toContain(id);
    const demo = data.editions.find((e: { id: string }) => e.id === 'demo-fr');
    expect(demo.status).toBe('installed'); expect(demo.isDemo).toBe(true); expect(demo.verseCount).toBe(84); expect(demo.projectionAllowed).toBe(true);
    const tob = data.editions.find((e: { id: string }) => e.id === 'fr-tob'); expect(tob.status).toBe('to_verify'); expect(tob.projectionAllowed).toBe('unknown');
    const c = await connect(token); expect(Array.isArray(c.snapshot.bibles)).toBe(true); c.ws.close();
    const anon = await connect(); expect(Object.keys(anon.snapshot)).not.toContain('bibles'); anon.ws.close();
  });
  it('navigation : livres, chapitres, versets par référence (plage et chapitre entier)', async () => {
    const books = (await api('GET', '/bibles/demo-fr/books')).data as { bookId: string; name: string; chapterCount: number }[];
    expect(books.map((b) => b.bookId)).toEqual(['Gen', 'Ps', 'Matt', 'John', 'Rom']); expect(books.find((b) => b.bookId === 'John')?.name).toBe('Jean');
    const chapters = (await api('GET', '/bibles/demo-fr/chapters/John')).data; expect(chapters).toEqual([{ chapter: 1, verseCount: 14 }, { chapter: 2, verseCount: 5 }, { chapter: 3, verseCount: 21 }]);
    const range = (await api('GET', '/bibles/demo-fr/verses?ref=' + encodeURIComponent('Jn 3:16-18'))).data;
    expect(range.verses.map((v: { verse: number }) => v.verse)).toEqual([16, 17, 18]); expect(range.reference).toBe('Jean 3.16-18');
    expect(range.verses[0].text).toMatch(/démonstration|fictif|fictive/i);
    const whole = (await api('GET', '/bibles/demo-fr/verses?ref=' + encodeURIComponent('Psaume 23'))).data; expect(whole.verses.length).toBe(6);
    expect((await api('GET', '/bibles/demo-fr/verses?ref=' + encodeURIComponent('Zzz 1:1'))).status).toBe(400);
    expect((await api('GET', '/bibles/fr-tob/books')).status).toBe(409);
  });
  it('import USFM (multipart) : alias de livres, rapport, statut installé ; import-path depuis data/bibles', async () => {
    const r = await upload(fixture('demo.usfm'), { editionId: 'demo-usfm', title: 'Démo USFM (fictif)', language: 'fr', projectionAllowed: 'true' });
    expect(r.status).toBe(200); expect(r.data.verseCount).toBe(8); expect(r.data.edition.status).toBe('installed'); expect(r.data.report.duplicates).toBe(1); expect(r.data.report.unknownBooks).toEqual(['XXA']);
    // l'alias \toc3 « JnD » est désormais reconnu par l'analyseur de références
    const v = (await api('GET', '/bibles/demo-usfm/verses?ref=' + encodeURIComponent('JnD 3:16'))).data; expect(v.verses.length).toBe(1); expect(v.reference).toBe('Jean démo 3.16');
    const p = await api('POST', '/bibles/import-path', { path: fixture('demo.json') }); expect(p.status).toBe(200); expect(p.data.edition.id).toBe('demo-json'); expect(p.data.verseCount).toBe(2);
    const bad = await api('POST', '/bibles/import-path', { path: '/etc/hosts' }); expect(bad.status).toBe(403);
    const outside = await api('POST', '/bibles/import-path', { path: path.join(dir, 'x.usfm') }); expect([403, 404]).toContain(outside.status);
    const csv = await upload(fixture('demo.csv'), { editionId: 'demo-csv', title: 'Démo CSV', projectionAllowed: 'false' }); expect(csv.status).toBe(200); expect(csv.data.edition.projectionAllowed).toBe(false);
    const garbage = new FormData(); garbage.append('file', new Blob(['n\'importe quoi']), 'x.bin'); const g = await api('POST', '/bibles/import', garbage); expect(g.status).toBe(400); expect(g.data.error.code).toBe('unknown_format');
  });
  it('recherche plein texte hors ligne : référence prioritaire, surlignage, filtre par édition', async () => {
    const r = (await api('GET', '/verses/search?q=' + encodeURIComponent('lumière écran') + '&edition=demo-fr&limit=5')).data;
    expect(r.results.length).toBe(5); expect(r.results[0].marked).toContain('\u0001'); expect(r.results[0].editionId).toBe('demo-fr'); expect(r.results[0].reference).toMatch(/^\S+ \d+\.\d+$/);
    const noDiacritics = (await api('GET', '/verses/search?q=lumiere&edition=demo-fr')).data; expect(noDiacritics.results.length).toBeGreaterThan(0);
    const ref = (await api('GET', '/verses/search?q=' + encodeURIComponent('Jean 3.16') + '&edition=demo-fr')).data; expect(ref.reference.formatted).toBe('Jean 3.16'); expect(ref.reference.verses.length).toBe(1);
    const all = (await api('GET', '/verses/search?q=fictif')).data; expect(new Set(all.results.map((x: { editionId: string }) => x.editionId)).size).toBeGreaterThan(1);
    expect((await api('GET', '/verses/search?q=' + encodeURIComponent('"); DROP TABLE verses; --'))).status).toBe(200);
  });
  it('comparaison : textes des deux éditions, versets absents signalés, correspondance verse_mappings', async () => {
    const c = (await api('GET', `/bibles/compare?ref=${encodeURIComponent('Jn 3:16-19')}&a=demo-fr&b=demo-usfm`)).data;
    expect(c.rows.length).toBe(4); expect(c.rows[0].a).toBeTruthy(); expect(c.rows[0].b).toBeTruthy(); expect(c.rows[0].missing).toBeNull();
    expect(c.rows.find((r: { verse: number }) => r.verse === 19).missing).toBeNull();
    const m = (await api('GET', `/bibles/compare?ref=${encodeURIComponent('Jn 3:16-21')}&a=demo-fr&b=demo-usfm`)).data;
    expect(m.rows.filter((r: { missing: string }) => r.missing === 'b').map((r: { verse: number }) => r.verse)).toEqual([20, 21]); expect(m.warnings.join(' ')).toMatch(/versification/);
    const abs = (await api('GET', `/bibles/compare?ref=${encodeURIComponent('Rm 8:1')}&a=demo-fr&b=demo-usfm`)).data; expect(abs.rows[0].missing).toBe('b'); expect(abs.warnings.join(' ')).toMatch(/Aucun verset/);
    s.ctx.db.run('INSERT INTO verse_mappings VALUES (?,?,?,?,?,?,?,?)', 'demo-fr', 'John', 3, 21, 'demo-usfm', 'John', 4, 3);
    const mapped = (await api('GET', `/bibles/compare?ref=${encodeURIComponent('Jn 3:21')}&a=demo-fr&b=demo-usfm`)).data;
    expect(mapped.rows[0].mapped).toBe(true); expect(mapped.rows[0].bRef).toEqual({ chapter: 4, verse: 3 }); expect(mapped.rows[0].b).toMatch(/trois/);
    expect((await api('GET', `/bibles/compare?ref=Jn%203:16&a=demo-fr&b=fr-tob`)).status).toBe(409);
  });
  it('commandes bible.project / next / prev : aperçu, GO, droits refusés ou inconnus, historique', async () => {
    const c = await connect(token);
    const r = await c.cmd('bible.project', { editionId: 'demo-fr', ref: 'Jean 3.16-17', secondaryEditionId: 'demo-usfm' }) as { slide: { kind: string; reference: string; text: string; secondary?: { text: string } }; warnings: string[] };
    expect(r.slide.kind).toBe('verse'); expect(r.slide.reference).toBe('Jean 3.16-17'); expect(r.slide.text).toMatch(/^16 .* 17 /); expect(r.slide.secondary?.text).toMatch(/USFM/); expect(r.warnings).toEqual([]);
    const proj = (await api('GET', '/projection')).data; expect(proj.state.preview.kind).toBe('verse'); expect(proj.state.live.kind).not.toBe('verse');
    const n = await c.cmd('bible.next', { go: true }) as { slide: { reference: string } }; expect(n.slide.reference).toBe('Jean 3.18');
    expect((await api('GET', '/projection')).data.state.live.reference).toBe('Jean 3.18');
    const p = await c.cmd('bible.prev') as { slide: { reference: string } }; expect(p.slide.reference).toBe('Jean 3.17');
    // fin de chapitre → chapitre suivant ; fin de livre → livre suivant
    await c.cmd('bible.project', { editionId: 'demo-fr', ref: 'Jean 1.14' }); expect((await c.cmd('bible.next') as { slide: { reference: string } }).slide.reference).toBe('Jean 2.1');
    await c.cmd('bible.project', { editionId: 'demo-fr', ref: 'Matthieu 5.12' }); expect((await c.cmd('bible.next') as { slide: { reference: string } }).slide.reference).toBe('Jean 1.1');
    await expect(c.cmd('bible.project', { editionId: 'demo-csv', ref: 'Jn 3:16' })).rejects.toThrow(/^rights:/);
    await expect(c.cmd('bible.project', { editionId: 'fr-tob', ref: 'Jn 3:16' })).rejects.toThrow(/not_installed/);
    await expect(c.cmd('bible.project', { editionId: 'demo-fr', ref: 'Jn 99:1' })).rejects.toThrow(/no_verses/);
    const u = await upload(fixture('demo.usx'), { editionId: 'demo-usx', title: 'Démo USX' }); expect(u.data.edition.projectionAllowed).toBe('unknown');
    const w = await c.cmd('bible.project', { editionId: 'demo-usx', ref: 'Jn 3:16' }) as { warnings: string[] }; expect(w.warnings[0]).toMatch(/non vérifiés/);
    const h = (await api('GET', '/bibles/history')).data; expect(h.length).toBeGreaterThanOrEqual(5); expect(h[0].reference).toBe('Jean démo USX 3.16'); expect(h[0].editionId).toBe('demo-usx'); // nom de livre propre à l'édition
    c.ws.close();
  });
  it('refuse la projection et l\'import sans permission', async () => {
    await api('POST', '/users', { username: 'obs', displayName: 'Obs', password: 'observateur-1234', roles: ['observer'] });
    const login = await (await fetch(`${s.httpUrl}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'obs', password: 'observateur-1234' }) })).json() as { token: string };
    const obs = await connect(login.token); await expect(obs.cmd('bible.project', { editionId: 'demo-fr', ref: 'Jn 3:16' })).rejects.toThrow(/forbidden/); obs.ws.close();
    const r = await fetch(`${s.httpUrl}/api/v1/bibles/demo-fr`, { method: 'DELETE', headers: { authorization: `Bearer ${login.token}` } }); expect(r.status).toBe(403);
    const ok = await fetch(`${s.httpUrl}/api/v1/bibles/demo-fr/books`, { headers: { authorization: `Bearer ${login.token}` } }); expect(ok.status).toBe(200);
  });
  it('favoris, liste préparée (utilisateur et globale), désinstallation (fiche conservée pour le manifeste)', async () => {
    const f = await api('POST', '/bibles/favorites', { reference: 'Jn 3:16', editionId: 'demo-fr', label: 'Test' }); expect(f.status).toBe(200); expect(f.data.reference).toBe('Jean 3.16');
    expect((await api('GET', '/bibles/favorites')).data.length).toBe(1);
    expect((await api('DELETE', `/bibles/favorites/${f.data.id}`)).status).toBe(200); expect((await api('GET', '/bibles/favorites')).data.length).toBe(0);
    const items = [{ id: 'a', ref: 'Jean 3.16', editionId: 'demo-fr' }, { id: 'b', ref: 'Ps 23', editionId: 'demo-fr', secondaryEditionId: 'demo-usfm' }];
    expect((await api('PUT', '/bibles/prepared', { scope: 'user', items })).status).toBe(200); expect((await api('GET', '/bibles/prepared')).data.items.length).toBe(2);
    expect((await api('PUT', '/bibles/prepared', { scope: 'global', items: [items[0]] })).status).toBe(200); expect((await api('GET', '/bibles/prepared?scope=global')).data.items.length).toBe(1);
    expect((await api('PUT', '/bibles/prepared', { items: [{ id: 'x', ref: 'Zzz 1', editionId: 'demo-fr' }] })).status).toBe(400);
    // désinstallation : une édition hors manifeste disparaît, une édition du manifeste redevient « non installée »
    const web = await upload(fixture('demo.csv'), { editionId: 'en-web', projectionAllowed: 'true' }); expect(web.status).toBe(200); expect(web.data.edition.title).toBe('World English Bible');
    const d = await api('DELETE', '/bibles/en-web'); expect(d.status).toBe(200); expect(d.data.edition.status).toBe('not_installed'); expect(d.data.edition.verseCount).toBe(0);
    expect((await api('GET', '/bibles')).data.editions.find((e: { id: string }) => e.id === 'en-web').status).toBe('not_installed');
    expect((await api('DELETE', '/bibles/demo-csv')).status).toBe(200); expect((await api('GET', '/bibles')).data.editions.some((e: { id: string }) => e.id === 'demo-csv')).toBe(false);
    expect((await api('GET', '/verses/search?q=fictif&edition=demo-csv')).data.results.length).toBe(0);
    expect((await api('DELETE', '/bibles/inconnue')).status).toBe(404);
  });
});

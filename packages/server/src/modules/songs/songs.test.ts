import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootServer, connectWs, type TestServer } from './testutil.js';
import { seedDemo } from '../../demo.js';
import type { SongDetail } from './repo.js';

let t: TestServer;
beforeAll(async () => { t = await bootServer(18810); });
afterAll(async () => { await t.stop(); });

const SONG = { title: 'Chant API', author: 'Auteur API', language: 'fr', tags: ['test', 'louange'], key: 'C', rightsStatus: 'original', sections: [
  { label: 'Couplet 1', kind: 'verse', lines: ['Première ligne', 'Deuxième ligne', 'Troisième ligne'], slideBreaks: [2] },
  { label: 'Refrain', kind: 'chorus', lines: ['Refrain ligne 1', 'Refrain ligne 2'] },
], arrangements: [{ name: 'Ordre', order: ['Couplet 1', 'Refrain', 'Refrain'], isDefault: true }] };

describe('chants : API', () => {
  let id: string;
  it('crée, lit, recherche (FTS + filtres), met à jour et marque en favori', async () => {
    const c = await t.api('POST', '/songs', SONG); expect(c.status).toBe(200); const s = c.data as SongDetail; id = s.id;
    expect(s.sections).toHaveLength(2); expect(s.sections[0].slideBreaks).toEqual([2]); expect(s.arrangements[0].isDefault).toBe(true);
    const list = await t.api('GET', '/songs?q=deuxi'); expect((list.data as { id: string }[]).map((x) => x.id)).toContain(id); // préfixe, sans accent
    expect((await t.api('GET', '/songs?q=inexistant')).data).toEqual([]);
    expect(((await t.api('GET', '/songs?tag=louange')).data as unknown[]).length).toBe(1); expect(((await t.api('GET', '/songs?language=en')).data as unknown[]).length).toBe(0);
    expect(((await t.api('GET', '/songs?favorite=1')).data as unknown[]).length).toBe(0);
    expect((await t.api('POST', `/songs/${id}/favorite`, {})).data).toEqual({ id, favorite: true });
    expect(((await t.api('GET', '/songs?favorite=1')).data as unknown[]).length).toBe(1);
    const u = await t.api('PUT', `/songs/${id}`, { ...SONG, title: 'Chant API modifié', sections: [...SONG.sections, { label: 'Pont', kind: 'bridge', lines: ['pont'] }] });
    expect((u.data as SongDetail).title).toBe('Chant API modifié'); expect((u.data as SongDetail).sections).toHaveLength(3); expect((u.data as SongDetail).favorite).toBe(true);
    expect((await t.api('GET', '/songs/tags')).data).toEqual(['louange', 'test']);
    expect((await t.api('GET', '/songs/inconnu')).status).toBe(404);
    expect((await t.api('POST', '/songs', { ...SONG, sections: [{ label: 'A', lines: ['x'] }, { label: 'a', lines: ['y'] }] })).status).toBe(400);
  });
  it('calcule les diapositives (coupures manuelles puis maxLines)', async () => {
    const r = await t.api('GET', `/songs/${id}/slides?maxLines=6`); const d = r.data as { slides: { sectionLabel: string; lines: string[] }[] };
    expect(d.slides.map((s) => s.lines.join('|'))).toEqual(['Première ligne|Deuxième ligne', 'Troisième ligne', 'Refrain ligne 1|Refrain ligne 2', 'Refrain ligne 1|Refrain ligne 2']);
  });
  it('lie une traduction et renvoie la famille linguistique', async () => {
    const tr = await t.api('POST', '/songs', { ...SONG, title: 'API Song (en)', language: 'en', translationOf: id, sections: [{ label: 'Verse 1', kind: 'verse', lines: ['First line', 'Second line', 'Third line'] }, { label: 'Chorus', kind: 'chorus', lines: ['Chorus 1', 'Chorus 2'] }] });
    expect(tr.status).toBe(200); const trId = (tr.data as SongDetail).id;
    const orig = (await t.api('GET', `/songs/${id}`)).data as SongDetail; expect(orig.translations.map((x) => x.id)).toEqual([trId]);
    const bil = (await t.api('GET', `/songs/${id}/slides?translationId=${trId}&maxLines=6`)).data as { slides: { secondaryLines?: string[] }[] };
    expect(bil.slides[0].secondaryLines).toEqual(['First line', 'Second line']); expect(bil.slides[1].secondaryLines).toEqual(['Third line']);
    expect((await t.api('POST', '/songs', { ...SONG, translationOf: 'inconnu' })).status).toBe(404);
  });
  it('import : prévisualisation (JSON et multipart), doublons signalés, remplacement explicite', async () => {
    const md = '---\ntitle: Chant importé\nauthor: X\n---\n\n## Couplet 1\nun\ndeux\n\n## Refrain\ntrois\n\n## Ordre\nC1, R\n';
    const pv = await t.api('POST', '/songs/import/preview', { files: [{ name: 'a.md', text: md }, { name: 'b.txt', text: '' }, { name: 'c.csv', text: 'title,lyrics\nChant CSV,"ligne\nligne 2"\nChant API modifié,"Première ligne\nDeuxième ligne"' }] });
    expect(pv.status).toBe(200); const items = (pv.data as { items: { file: string; format: string; song: { title: string; order?: string[] } | null; errors: string[]; duplicateOf: { id: string } | null }[] }).items;
    expect(items).toHaveLength(4); expect(items[0].format).toBe('markdown'); expect(items[0].song?.order).toEqual(['Couplet 1', 'Refrain']); expect(items[0].duplicateOf).toBeNull();
    expect(items[1].song).toBeNull(); expect(items[1].errors.length).toBeGreaterThan(0);
    expect(items[2].file).toBe('c.csv #1'); expect(items[3].duplicateOf?.id).toBe(id); // même titre + mêmes premières lignes
    const fd = new FormData(); fd.append('file', new Blob([md], { type: 'text/markdown' }), 'multi.md');
    const mp = await t.api('POST', '/songs/import/preview', fd); expect(mp.status).toBe(200); expect((mp.data as { items: { file: string }[] }).items[0].file).toBe('multi.md');
    const songs = items.filter((i) => i.song).map((i) => i.song);
    const imp = await t.api('POST', '/songs/import', { songs }); const res = imp.data as { created: unknown[]; replaced: unknown[]; skipped: { title: string }[] };
    expect(res.created).toHaveLength(2); expect(res.skipped.map((s) => s.title)).toEqual(['Chant API modifié']);
    const again = (await t.api('POST', '/songs/import', { songs: [items[0].song], replace: true })).data as { replaced: unknown[]; created: unknown[] };
    expect(again.replaced).toHaveLength(1); expect(again.created).toHaveLength(0);
    const found = (await t.api('GET', '/songs?q=importé')).data as { title: string }[]; expect(found.filter((s) => s.title === 'Chant importé')).toHaveLength(1);
  });
  it('listes de lecture', async () => {
    const p = await t.api('POST', '/songs/playlists', { name: 'Dimanche', songIds: [id, 'inexistant'] }); expect(p.status).toBe(200); const pl = p.data as { id: string; songIds: string[] };
    expect(pl.songIds).toEqual([id]);
    expect(((await t.api('PUT', `/songs/playlists/${pl.id}`, { name: 'Dimanche soir', songIds: [] })).data as { name: string }).name).toBe('Dimanche soir');
    expect(((await t.api('GET', '/songs/playlists')).data as unknown[]).length).toBe(1);
    expect((await t.api('DELETE', `/songs/playlists/${pl.id}`)).status).toBe(200); expect((await t.api('DELETE', `/songs/playlists/${pl.id}`)).status).toBe(404);
  });
  it('refuse sans permission', async () => {
    const r = await fetch(`${t.s.httpUrl}/api/v1/songs`); expect(r.status).toBe(401);
  });
});

describe('chants : commandes WebSocket', () => {
  it('songs.project prépare la diapositive, le retour scène, GO sur demande ; next/prev/jump ; usage enregistré', async () => {
    const c = await connectWs(t);
    const song = ((await t.api('GET', '/songs?q=modifié')).data as { id: string }[])[0];
    const r = await c.cmd<{ songId: string; slideIndex: number; slides: { sectionLabel: string; lines: string[] }[] }>('songs.project', { songId: song.id, slideIndex: 0 });
    expect(r.slideIndex).toBe(0); expect(r.slides.length).toBe(4);
    let proj = (await t.api('GET', '/projection')).data as { state: { preview: { kind: string; lines?: string[] }; live: { kind: string }; stage: { nextLines: string[] } } };
    expect(proj.state.preview.kind).toBe('song'); expect(proj.state.preview.lines).toEqual(['Première ligne', 'Deuxième ligne']); expect(proj.state.stage.nextLines).toEqual(['Troisième ligne']);
    expect(proj.state.live.kind).not.toBe('song');
    const n = await c.cmd<{ slideIndex: number }>('songs.next', { go: true }); expect(n.slideIndex).toBe(1);
    proj = (await t.api('GET', '/projection')).data as typeof proj; expect(proj.state.live.kind).toBe('song'); expect((proj.state.live as unknown as { lines: string[] }).lines).toEqual(['Troisième ligne']);
    expect((await c.cmd<{ slideIndex: number }>('songs.prev')).slideIndex).toBe(0);
    expect((await c.cmd<{ slideIndex: number }>('songs.jump', { sectionLabel: 'refrain' })).slideIndex).toBe(2);
    await expect(c.cmd('songs.jump', { sectionLabel: 'Inconnu' })).rejects.toThrow(/section_not_found/);
    expect((await c.cmd<{ slideIndex: number }>('songs.next')).slideIndex).toBe(3); expect((await c.cmd<{ slideIndex: number }>('songs.next')).slideIndex).toBe(3); // butée
    const cur = (await t.api('GET', '/projection')).data; expect(cur).toBeTruthy();
    const usage = (await t.api('GET', '/songs/usage')).data as { songId: string; context: string }[]; expect(usage.filter((u) => u.songId === song.id)).toHaveLength(1);
    const csv = await t.api('GET', '/songs/usage/export?from=2020-01-01'); expect(csv.headers.get('content-type')).toMatch(/text\/csv/); expect(String(csv.data)).toContain('Chant API modifié');
    await expect(c.cmd('songs.project', { songId: 'inconnu' })).rejects.toThrow(/not_found/);
    c.ws.close();
  });
  it('la tranche songs.current est publiée et refusée à un observateur', async () => {
    await t.api('POST', '/users', { username: 'obs', displayName: 'Obs', password: 'observateur-1234', roles: ['observer'] });
    const login = (await t.api('POST', '/auth/login', { username: 'obs', password: 'observateur-1234' })).data as { token: string };
    const obs = await connectWs(t, login.token);
    expect((obs.snapshot['songs.current'] as { slideIndex: number }).slideIndex).toBe(3);
    await expect(obs.cmd('songs.next')).rejects.toThrow(/forbidden/);
    obs.ws.close();
  });
});

describe('chants : démonstration', () => {
  it('seedDemo crée 6 chants originaux dont une traduction liée, de façon idempotente', async () => {
    const r1 = seedDemo(t.s.ctx) as { songs: { created: string[]; skipped: boolean }; services: { service: string | null } };
    // le module cultes (chargé avant) a déjà fait créer les chants par le même seeder idempotent
    expect(r1.services.service).toBe('Culte de démonstration'); expect(r1.songs.skipped).toBe(true);
    const ln = ((await t.api('GET', '/songs?language=ln')).data as { id: string; title: string }[]); expect(ln).toHaveLength(1);
    const full = (await t.api('GET', `/songs/${ln[0].id}`)).data as SongDetail; expect(full.translations).toHaveLength(1); expect(full.translations[0].language).toBe('fr');
    expect(full.arrangements[0].order).toEqual(['Couplet 1', 'Refrain', 'Couplet 2', 'Refrain', 'Pont', 'Refrain']);
    const r2 = seedDemo(t.s.ctx) as { songs: { skipped: boolean } }; expect(r2.songs.skipped).toBe(true);
    expect(((await t.api('GET', '/songs?tag=démo')).data as unknown[]).length).toBe(6);
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootServer, connectWs, type TestServer } from '../songs/testutil.js';
import { seedDemo } from '../../demo.js';
import { nextSunday } from './index.js';
import type { ServiceFull, ServiceTemplate } from './repo.js';
import type { ServiceItem } from '@eyamba/shared';

let t: TestServer; let songId: string; let mediaId: string;
beforeAll(async () => {
  t = await bootServer(18812);
  const s = await t.api('POST', '/songs', { title: 'Chant culte', language: 'fr', sections: [{ label: 'Couplet 1', kind: 'verse', lines: ['a', 'b'] }, { label: 'Refrain', kind: 'chorus', lines: ['c'] }] }); songId = (s.data as { id: string }).id;
  const { demoPng } = await import('../media/index.js'); const fd = new FormData(); fd.append('file', new Blob([demoPng(8, 4)], { type: 'image/png' }), 'fond.png');
  mediaId = ((await t.api('POST', '/media', fd)).data as { id: string }[])[0].id;
});
afterAll(async () => { await t.stop(); });

const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

describe('cultes : API', () => {
  let id: string; let items: ServiceItem[];
  it('crée un culte avec items, liste passé/à venir triée', async () => {
    const c = await t.api('POST', '/services', { title: 'Culte test', startsAt: at(2), notes: 'privé', items: [{ type: 'logo', title: 'Logo', durationSec: 60 }, { type: 'song', title: 'Ouverture', payload: { songId }, durationSec: 300 }] });
    expect(c.status).toBe(200); const s = c.data as ServiceFull; id = s.id; expect(s.items.map((i) => i.position)).toEqual([0, 1]); expect(s.status).toBe('draft');
    await t.api('POST', '/services', { title: 'Ancien', startsAt: at(-10) }); await t.api('POST', '/services', { title: 'Demain', startsAt: at(1) });
    const up = (await t.api('GET', '/services?when=upcoming')).data as { title: string; itemCount: number; plannedDurationSec: number }[];
    expect(up.map((x) => x.title)).toEqual(['Demain', 'Culte test']); expect(up[1].itemCount).toBe(2); expect(up[1].plannedDurationSec).toBe(360);
    expect(((await t.api('GET', '/services?when=past')).data as { title: string }[]).map((x) => x.title)).toEqual(['Ancien']);
    expect((await t.api('POST', '/services', { title: 'X', startsAt: 'pas une date' })).status).toBe(400);
  });
  it('items : ajout typé (validation), modification, réordonnancement, suppression', async () => {
    expect((await t.api('POST', `/services/${id}/items`, { type: 'verse', title: 'Lecture', payload: {} })).status).toBe(400);
    expect((await t.api('POST', `/services/${id}/items`, { type: 'media', title: 'Image', payload: {} })).status).toBe(400);
    const v = await t.api('POST', `/services/${id}/items`, { type: 'verse', title: 'Lecture', payload: { ref: 'Jean 3:16' }, position: 0 }); expect(v.status).toBe(200); expect((v.data as ServiceItem).position).toBe(0);
    const m = (await t.api('POST', `/services/${id}/items`, { type: 'media', title: 'Image', payload: { assetId: mediaId } })).data as ServiceItem;
    const cd = (await t.api('POST', `/services/${id}/items`, { type: 'countdown', title: 'Compte à rebours', durationSec: 120 })).data as ServiceItem;
    const an = (await t.api('POST', `/services/${id}/items`, { type: 'announcement', title: 'Annonce', payload: { body: 'Bienvenue' } })).data as ServiceItem;
    const sc = (await t.api('POST', `/services/${id}/items`, { type: 'scene', title: 'Scène', payload: { sceneName: 'Large' } })).data as ServiceItem;
    const bl = (await t.api('POST', `/services/${id}/items`, { type: 'blank', title: 'Noir' })).data as ServiceItem;
    const ft = (await t.api('POST', `/services/${id}/items`, { type: 'freetext', title: 'Texte', payload: { text: 'Prière' } })).data as ServiceItem;
    items = ((await t.api('GET', `/services/${id}`)).data as ServiceFull).items; expect(items.map((i) => i.title)).toEqual(['Lecture', 'Logo', 'Ouverture', 'Image', 'Compte à rebours', 'Annonce', 'Scène', 'Noir', 'Texte']);
    const u = await t.api('PUT', `/services/${id}/items/${an.id}`, { title: 'Annonce modifiée', notes: 'lire lentement' }); expect((u.data as ServiceItem).title).toBe('Annonce modifiée'); expect((u.data as ServiceItem).payload).toEqual({ body: 'Bienvenue' });
    const re = await t.api('POST', `/services/${id}/items/reorder`, { ids: [bl.id, ft.id, 'inconnu'] }); const order = (re.data as ServiceItem[]).map((i) => i.title);
    expect(order.slice(0, 2)).toEqual(['Noir', 'Texte']); expect(order).toHaveLength(9); expect((re.data as ServiceItem[]).map((i) => i.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await t.api('DELETE', `/services/${id}/items/${sc.id}`)).status).toBe(200); expect((await t.api('DELETE', `/services/${id}/items/${sc.id}`)).status).toBe(404);
    items = ((await t.api('GET', `/services/${id}`)).data as ServiceFull).items; expect(items).toHaveLength(8); expect([m.id, cd.id].every((x) => items.some((i) => i.id === x))).toBe(true);
  });
  it('modèles : création depuis un culte, culte depuis modèle, duplication, statut', async () => {
    const tpl = (await t.api('POST', `/services/${id}/to-template`, { name: 'Modèle test' })).data as ServiceTemplate; expect(tpl.items).toHaveLength(8);
    expect(((await t.api('GET', '/services/templates')).data as unknown[]).length).toBe(1);
    const t2 = (await t.api('PUT', `/services/templates/${tpl.id}`, { name: 'Modèle test 2', items: tpl.items.slice(0, 3) })).data as ServiceTemplate; expect(t2.items).toHaveLength(3);
    const from = (await t.api('POST', '/services/from-template', { templateId: tpl.id, title: 'Depuis modèle', startsAt: at(7) })).data as ServiceFull; expect(from.items).toHaveLength(3); expect(from.templateId).toBe(tpl.id);
    const dup = (await t.api('POST', `/services/${id}/duplicate`, {})).data as ServiceFull; expect(dup.title).toBe('Culte test (copie)'); expect(dup.items).toHaveLength(8); expect(dup.id).not.toBe(id);
    expect(((await t.api('POST', `/services/${id}/status`, { status: 'ready' })).data as ServiceFull).status).toBe('ready');
    expect((await t.api('POST', `/services/${id}/status`, { status: 'nimporte' })).status).toBe(400);
    expect((await t.api('DELETE', `/services/templates/${tpl.id}`)).status).toBe(200);
    expect((await t.api('POST', '/services/from-template', { templateId: tpl.id, startsAt: at(7) })).status).toBe(404);
    await t.api('DELETE', `/services/${dup.id}`); await t.api('DELETE', `/services/${from.id}`);
  });
  it('exports JSON/CSV et rapport technique', async () => {
    const ex = (await t.api('GET', `/services/${id}/export`)).data as { format: string; service: { items: { type: string; song?: { title: string } }[] } };
    expect(ex.format).toBe('eyambastudio.service'); expect(ex.service.items.find((i) => i.type === 'song')?.song?.title).toBe('Chant culte');
    const csv = await t.api('GET', `/services/${id}/export.csv`); expect(csv.headers.get('content-type')).toMatch(/text\/csv/); expect(String(csv.data)).toContain('position,type,titre'); expect(String(csv.data)).toContain('Chant culte');
    const rep = (await t.api('GET', `/services/${id}/report`)).data as { itemCount: number; plannedDurationSec: number; songs: { title: string }[]; byType: Record<string, number> };
    expect(rep.itemCount).toBe(8); expect(rep.plannedDurationSec).toBe(480); expect(rep.songs.map((s) => s.title)).toEqual(['Chant culte']); expect(rep.byType.song).toBe(1);
  });
});

describe('cultes : pilotage WebSocket', () => {
  it('service.start, goto par type, next/prev, end, audit lié', async () => {
    const c = await connectWs(t);
    const svc = ((await t.api('GET', '/services?when=upcoming')).data as { id: string; title: string }[]).find((s) => s.title === 'Culte test')!;
    const st = await c.cmd<{ serviceId: string; currentItemId: string | null }>('service.start', { serviceId: svc.id });
    expect(st.serviceId).toBe(svc.id); expect(st.currentItemId).toBeNull();
    const full = (await t.api('GET', `/services/${svc.id}`)).data as ServiceFull; expect(full.status).toBe('live');
    const byTitle = (title: string) => full.items.find((i) => i.title === title)!;
    const projection = async () => ((await t.api('GET', '/projection')).data as { state: { preview: { kind: string; [k: string]: unknown }; live: { kind: string } } }).state;
    // chant → songs.project diapositive 0 (preview seulement)
    const g1 = await c.cmd<{ state: { currentItemId: string }; slide: { kind: string } | null; warnings: string[] }>('service.goto', { itemId: byTitle('Ouverture').id });
    expect(g1.state.currentItemId).toBe(byTitle('Ouverture').id); expect(g1.slide?.kind).toBe('song'); expect((await projection()).preview.kind).toBe('song'); expect((await projection()).live.kind).not.toBe('song');
    const items1 = ((await t.api('GET', `/services/${svc.id}`)).data as ServiceFull).items; expect(items1.find((i) => i.title === 'Ouverture')?.state).toBe('current'); expect(items1.filter((i) => i.state === 'done').length).toBe(items1.findIndex((i) => i.title === 'Ouverture'));
    // média → image avec url /api/v1/media/:id/file, go = passe en Live
    const g2 = await c.cmd<{ slide: { kind: string; url: string } }>('service.goto', { itemId: byTitle('Image').id, go: true });
    expect(g2.slide).toEqual({ kind: 'image', assetId: mediaId, url: `/api/v1/media/${mediaId}/file` }); expect((await projection()).live.kind).toBe('image');
    // verset → module Bible absent : erreur claire
    const verseErr = await c.cmd('service.goto', { itemId: byTitle('Lecture').id }).then(() => null, (e: Error) => e.message);
    if (verseErr) expect(verseErr).toMatch(/bible_unavailable|not_found|verse|édition|edition/i);
    // compte à rebours, annonce, texte libre, noir, logo
    expect((await c.cmd<{ slide: { kind: string; label: string } }>('service.goto', { itemId: byTitle('Compte à rebours').id })).slide.kind).toBe('countdown');
    expect((await c.cmd<{ slide: { kind: string; body: string } }>('service.goto', { itemId: byTitle('Annonce modifiée').id })).slide).toMatchObject({ kind: 'announcement', title: 'Annonce modifiée', body: 'Bienvenue' });
    expect((await c.cmd<{ slide: { kind: string } }>('service.goto', { itemId: byTitle('Texte').id })).slide).toEqual({ kind: 'freetext', text: 'Prière' });
    expect((await c.cmd<{ slide: { kind: string } }>('service.goto', { itemId: byTitle('Noir').id })).slide).toEqual({ kind: 'blank' });
    expect((await c.cmd<{ slide: { kind: string } }>('service.goto', { itemId: byTitle('Logo').id })).slide).toEqual({ kind: 'logo' });
    // next / prev suivent l'ordre
    const idx = full.items.findIndex((i) => i.title === 'Logo');
    expect((await c.cmd<{ state: { currentItemId: string } }>('service.next', {})).state.currentItemId).toBe(full.items[idx + 1].id);
    expect((await c.cmd<{ state: { currentItemId: string } }>('service.prev', {})).state.currentItemId).toBe(full.items[idx].id);
    // fin : statut done, tranche vidée, rapport avec audit lié
    const end = await c.cmd<{ serviceId: string | null }>('service.end', {}); expect(end.serviceId).toBeNull();
    expect(((await t.api('GET', `/services/${svc.id}`)).data as ServiceFull).status).toBe('done');
    const rep = (await t.api('GET', `/services/${svc.id}/report`)).data as { audit: { action: string }[]; usage: { title: string }[] };
    expect(rep.audit.map((a) => a.action)).toContain('service.start'); expect(rep.audit.map((a) => a.action)).toContain('service.end'); expect(rep.audit.filter((a) => a.action === 'service.goto').length).toBeGreaterThanOrEqual(7);
    expect(rep.usage.map((u) => u.title)).toEqual(['Chant culte']);
    await expect(c.cmd('service.next', {})).rejects.toThrow(/no_service/);
    c.ws.close();
  });
  it('scène sans moteur vidéo : avertissement, pas d’erreur ; goto démarre implicitement le culte', async () => {
    const c = await connectWs(t);
    const s = (await t.api('POST', '/services', { title: 'Scènes', startsAt: at(3), items: [{ type: 'scene', title: 'Scène', payload: { sceneName: 'Large' } }] })).data as ServiceFull;
    const r = await c.cmd<{ warnings: string[]; slide: unknown; state: { serviceId: string } }>('service.goto', { itemId: s.items[0].id });
    expect(r.state.serviceId).toBe(s.id); expect(r.slide).toBeNull(); if (!t.s.ctx.commands.get('engine.setProgramScene')) expect(r.warnings.length).toBe(1);
    await c.cmd('service.end', {}); c.ws.close();
  });
});

describe('cultes : démonstration', () => {
  it('nextSunday renvoie un dimanche 9 h à venir', () => { const d = nextSunday(new Date('2026-12-04T12:00:00')); expect(d.getDay()).toBe(0); expect(d.getHours()).toBe(9); expect(d.getTime()).toBeGreaterThan(new Date('2026-12-04T12:00:00').getTime()); expect(nextSunday(new Date('2026-12-06T10:00:00')).getDate()).toBe(13); });
  it('seedDemo crée le modèle et un culte de démonstration avec chants et média résolus, idempotent', async () => {
    const r = seedDemo(t.s.ctx) as { services: { template: string; service: string } };
    expect(r.services.service).toBe('Culte de démonstration');
    const tpl = ((await t.api('GET', '/services/templates')).data as ServiceTemplate[]).find((x) => x.name.includes('démo'))!; expect(tpl.items.length).toBe(12);
    const demo = ((await t.api('GET', '/services?when=upcoming')).data as { id: string; title: string }[]).find((s) => s.title === 'Culte de démonstration')!;
    const full = (await t.api('GET', `/services/${demo.id}`)).data as ServiceFull;
    expect(full.items.filter((i) => i.type === 'song').every((i) => typeof i.payload.songId === 'string')).toBe(true);
    expect(full.items.find((i) => i.type === 'media')?.payload.assetId).toBeTruthy(); expect(full.items.find((i) => i.payload.bilingual)?.payload.translationId).toBeTruthy();
    expect((seedDemo(t.s.ctx) as { services: { skipped: boolean } }).services.skipped).toBe(true);
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bootServer, connectWs, type TestServer } from '../songs/testutil.js';
import { imageDimensions, classify } from './imageinfo.js';
import { demoPng, type MediaAssetFull } from './index.js';
import { seedDemo } from '../../demo.js';

let t: TestServer;
beforeAll(async () => { t = await bootServer(18814); });
afterAll(async () => { await t.stop(); });

describe('médias : en-têtes d’images sans dépendance', () => {
  it('PNG, GIF, WebP (VP8/VP8L/VP8X), JPEG', () => {
    expect(imageDimensions(demoPng(320, 180))).toEqual({ width: 320, height: 180 });
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x40, 0x01, 0xf0, 0x00, 0, 0, 0, 0])]); expect(imageDimensions(gif)).toEqual({ width: 320, height: 240 });
    const vp8 = Buffer.alloc(30); vp8.write('RIFF', 0); vp8.write('WEBP', 8); vp8.write('VP8 ', 12); vp8.writeUInt16LE(640, 26); vp8.writeUInt16LE(360, 28); expect(imageDimensions(vp8)).toEqual({ width: 640, height: 360 });
    const vp8l = Buffer.alloc(30); vp8l.write('RIFF', 0); vp8l.write('WEBP', 8); vp8l.write('VP8L', 12); vp8l[20] = 0x2f; vp8l.writeUInt32LE(((99) << 14) | 199, 21); expect(imageDimensions(vp8l)).toEqual({ width: 200, height: 100 });
    const vp8x = Buffer.alloc(30); vp8x.write('RIFF', 0); vp8x.write('WEBP', 8); vp8x.write('VP8X', 12); vp8x.writeUIntLE(1279, 24, 3); vp8x.writeUIntLE(719, 27, 3); expect(imageDimensions(vp8x)).toEqual({ width: 1280, height: 720 });
    // JPEG : SOI, APP0 (longueur 16), SOF0 avec hauteur 480 / largeur 640
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xda]);
    expect(imageDimensions(jpeg)).toEqual({ width: 640, height: 480 });
    expect(imageDimensions(Buffer.from('pas une image'))).toBeUndefined();
  });
  it('classification MIME / extension', () => {
    expect(classify('image/png', 'a.png')).toEqual({ kind: 'image', ext: 'png', mime: 'image/png' });
    expect(classify('application/octet-stream', 'clip.MP4')).toEqual({ kind: 'video', ext: 'mp4', mime: 'video/mp4' });
    expect(classify('', 'son.mp3').kind).toBe('audio'); expect(classify('text/plain', 'x.txt').kind).toBe('other'); expect(classify('image/webp', 'sans-extension').ext).toBe('webp');
  });
});

describe('médias : API', () => {
  let img: MediaAssetFull; let vid: MediaAssetFull;
  it('import multipart : stockage dans dataDir/media/<id>.<ext>, dimensions, étiquettes, tranche d’état', async () => {
    const c = await connectWs(t); const ev = c.waitEvent('state.media');
    const fd = new FormData(); fd.append('tags', 'fond, démo'); fd.append('file', new Blob([demoPng(64, 36)], { type: 'image/png' }), 'fond.png'); fd.append('file', new Blob([Buffer.alloc(5000, 7)], { type: 'video/mp4' }), 'clip.mp4');
    const r = await t.api('POST', '/media', fd); expect(r.status).toBe(200); const list = r.data as MediaAssetFull[]; expect(list).toHaveLength(2);
    img = list[0]; vid = list[1];
    expect(img).toMatchObject({ kind: 'image', filename: 'fond.png', mime: 'image/png', width: 64, height: 36, tags: ['fond', 'démo'], url: `/api/v1/media/${img.id}/file` });
    expect(vid).toMatchObject({ kind: 'video', mime: 'video/mp4', sizeBytes: 5000, durationSec: null, width: null });
    expect(fs.existsSync(path.join(t.dir, 'media', `${img.id}.png`))).toBe(true); expect(fs.existsSync(path.join(t.dir, 'media', `${vid.id}.mp4`))).toBe(true);
    expect(((await ev) as unknown[]).length).toBe(2); c.ws.close();
    expect(((await t.api('GET', '/media?kind=image')).data as unknown[]).length).toBe(1); expect(((await t.api('GET', '/media?tag=fond')).data as unknown[]).length).toBe(2);
    expect((await t.api('GET', '/media/tags')).data).toEqual(['démo', 'fond']);
    expect((await t.api('POST', '/media', { nope: true })).status).toBe(400);
  });
  it('sert le fichier sans authentification, avec le bon MIME et Range', async () => {
    const r = await fetch(`${t.s.httpUrl}/api/v1/media/${img.id}/file`); expect(r.status).toBe(200); expect(r.headers.get('content-type')).toBe('image/png'); expect((await r.arrayBuffer()).byteLength).toBe(img.sizeBytes);
    const p = await fetch(`${t.s.httpUrl}/api/v1/media/${vid.id}/file`, { headers: { range: 'bytes=100-199' } }); expect(p.status).toBe(206); expect(p.headers.get('content-range')).toBe('bytes 100-199/5000'); expect((await p.arrayBuffer()).byteLength).toBe(100);
    const tail = await fetch(`${t.s.httpUrl}/api/v1/media/${vid.id}/file`, { headers: { range: 'bytes=4900-' } }); expect(tail.status).toBe(206); expect((await tail.arrayBuffer()).byteLength).toBe(100);
    const bad = await fetch(`${t.s.httpUrl}/api/v1/media/${vid.id}/file`, { headers: { range: 'bytes=9000-' } }); expect(bad.status).toBe(416);
    expect((await fetch(`${t.s.httpUrl}/api/v1/media/inconnu/file`)).status).toBe(404);
  });
  it('modifie les étiquettes, supprime (fichier retiré, logo de l’église détaché)', async () => {
    expect(((await t.api('PUT', `/media/${img.id}`, { tags: ['logo'], filename: 'logo.png' })).data as MediaAssetFull).tags).toEqual(['logo']);
    await t.api('PATCH', '/church', { logoAssetId: img.id }); expect(((await t.api('GET', '/church')).data as { logoAssetId: string }).logoAssetId).toBe(img.id);
    expect((await t.api('DELETE', `/media/${img.id}`)).status).toBe(200);
    expect(fs.existsSync(path.join(t.dir, 'media', `${img.id}.png`))).toBe(false); expect((await t.api('GET', `/media/${img.id}`)).status).toBe(404);
    expect(((await t.api('GET', '/church')).data as { logoAssetId: string | null }).logoAssetId).toBeNull();
    expect((await t.api('DELETE', `/media/${img.id}`)).status).toBe(404);
  });
  it('démonstration : image générée localement, idempotente', async () => {
    seedDemo(t.s.ctx); // le seeder des cultes (chargé avant) déclenche déjà ensureDemoMedia : on vérifie le résultat, pas l'auteur
    expect((seedDemo(t.s.ctx) as { media: { skipped: boolean } }).media.skipped).toBe(true);
    const demo = ((await t.api('GET', '/media?tag=démo')).data as MediaAssetFull[]).find((m) => m.filename === 'fond-demo.png')!; expect(demo.width).toBe(320);
  });
});

import { describe, it, expect } from 'vitest';
import { deflateRawSync, crc32 } from 'node:zlib';
import { parseTxt, parseMarkdown, parseCsv, parseOpenLyrics, parsePptx, parseSongFile, detectFormat, parseHeader, resolveOrder, duplicateKey, parseCsvRows } from './parsers.js';
import { listZipEntries, readZipEntry } from './zip.js';

/** Écrit une archive ZIP minimale (méthode deflate) pour fabriquer un PPTX de test sans dépendance. */
function makeZip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = []; const central: Buffer[] = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, 'utf8'); const comp = deflateRawSync(data); const nameBuf = Buffer.from(name, 'utf8'); const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt32LE(offset, 42);
    parts.push(local, nameBuf, comp); central.push(cd, nameBuf); offset += local.length + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(central); const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(central.length / 2, 8); eocd.writeUInt16LE(central.length / 2, 10); eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, eocd]);
}
const slideXml = (lines: string[]) => `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${lines.map((l) => `<a:p><a:r><a:rPr/><a:t>${l}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;

const TXT = `Chant de test

Couplet 1
Première ligne du couplet
Deuxième ligne du couplet

Refrain :
Ligne du refrain
Encore le refrain

Pont
Ligne de pont

Une strophe sans en-tête
sur deux lignes
`;

describe('parsers : TXT', () => {
  it('reconnaît titre, en-têtes français avec ou sans deux-points et sections automatiques', () => {
    const r = parseTxt(TXT, 'ignore.txt');
    expect(r.errors).toEqual([]); const s = r.songs[0];
    expect(s.title).toBe('Chant de test');
    expect(s.sections.map((x) => [x.label, x.kind])).toEqual([['Couplet 1', 'verse'], ['Refrain', 'chorus'], ['Pont', 'bridge'], ['Couplet 1', 'verse']]);
    expect(s.sections[1].lines).toEqual(['Ligne du refrain', 'Encore le refrain']);
    expect(s.sections[3].lines).toEqual(['Une strophe sans en-tête', 'sur deux lignes']);
  });
  it('accepte les en-têtes anglais, entre crochets, et les métadonnées « Clé: valeur »', () => {
    const r = parseTxt(`Title: My Song\nAuthor: Someone\nKey: G\n\n[Verse 1]\nline a\n\nChorus\nline b\n\nPre-chorus:\nline c\n\nTag\nline d\n\nIntro\nx\n\nOutro\ny`, 'f.txt');
    const s = r.songs[0]; expect(s.title).toBe('My Song'); expect(s.author).toBe('Someone'); expect(s.key).toBe('G');
    expect(s.sections.map((x) => x.kind)).toEqual(['verse', 'chorus', 'pre', 'tag', 'intro', 'outro']);
  });
  it('en-tête seul sur son bloc : le bloc suivant lui appartient ; sans titre → nom du fichier', () => {
    const s = parseTxt('Refrain\n\nligne 1\nligne 2', 'mon_chant.txt').songs[0];
    expect(s.title).toBe('mon chant'); expect(s.sections).toHaveLength(1); expect(s.sections[0].lines).toEqual(['ligne 1', 'ligne 2']);
  });
  it('fichier vide → erreur', () => { expect(parseTxt('   \n\n', 'x.txt').errors.length).toBeGreaterThan(0); });
  it('parseHeader', () => { expect(parseHeader('Couplet 2:')?.label).toBe('Couplet 2'); expect(parseHeader('Bridge')?.kind).toBe('bridge'); expect(parseHeader('Bonjour tout le monde')).toBeUndefined(); });
});

describe('parsers : Markdown', () => {
  const MD = `---\ntitle: Ma Louange\nauthor: Auteur Test\nlanguage: fr\nkey: D\ncopyright: © 2026 Test\nlicenseNumber: 12345\nrights: licensed\ntags: [louange, test]\n---\n\n## Couplet 1\nligne 1\nligne 2\n\nligne 3\n\n## Refrain\nrefrain a\nrefrain b\n\n## Pont\npont\n\n## Ordre\nC1, R, C1, R, P, R\n`;
  it('lit le frontmatter, les sections « ## », les coupures (ligne vide) et l’ordre', () => {
    const r = parseMarkdown(MD, 'x.md'); expect(r.errors).toEqual([]); const s = r.songs[0];
    expect(s).toMatchObject({ title: 'Ma Louange', author: 'Auteur Test', language: 'fr', key: 'D', copyright: '© 2026 Test', licenseNumber: '12345', rightsStatus: 'licensed', tags: ['louange', 'test'] });
    expect(s.sections[0].lines).toEqual(['ligne 1', 'ligne 2', 'ligne 3']); expect(s.sections[0].slideBreaks).toEqual([2]);
    expect(s.order).toEqual(['Couplet 1', 'Refrain', 'Couplet 1', 'Refrain', 'Pont', 'Refrain']);
  });
  it('ordre anglais V1, C, B et jeton inconnu signalé', () => {
    const s = parseMarkdown(`# English Song\n\n## Verse 1\na\n\n## Chorus\nb\n\n## Bridge\nc\n\n## Order\nV1, C, B, Z9`, 'e.md');
    expect(s.songs[0].title).toBe('English Song'); expect(s.songs[0].order).toEqual(['Verse 1', 'Chorus', 'Bridge']); expect(s.warnings.some((w) => w.includes('Z9'))).toBe(true);
  });
  it('sans section → erreur', () => { expect(parseMarkdown('---\ntitle: X\n---\njuste du texte', 'x.md').errors.length).toBe(1); });
  it('resolveOrder tranche « C » selon le style des en-têtes', () => {
    expect(resolveOrder(['C', 'R'], [{ label: 'Couplet', kind: 'verse' }, { label: 'Refrain', kind: 'chorus' }]).order).toEqual(['Couplet', 'Refrain']);
    expect(resolveOrder(['V1', 'C'], [{ label: 'Verse 1', kind: 'verse' }, { label: 'Chorus', kind: 'chorus' }]).order).toEqual(['Verse 1', 'Chorus']);
  });
});

describe('parsers : CSV', () => {
  it('lit title,author,language,lyrics avec sections et guillemets', () => {
    const csv = 'title,author,language,lyrics\n"Chant A","Auteur A",fr,"Couplet 1\nligne a1\nligne a2\n\nRefrain\nref a"\n"Chant ""B""",,en,"line b1\nline b2"\n';
    const r = parseCsv(csv); expect(r.errors).toEqual([]); expect(r.songs).toHaveLength(2);
    expect(r.songs[0].sections.map((s) => s.label)).toEqual(['Couplet 1', 'Refrain']); expect(r.songs[0].author).toBe('Auteur A');
    expect(r.songs[1].title).toBe('Chant "B"'); expect(r.songs[1].language).toBe('en'); expect(r.songs[1].sections[0].lines).toEqual(['line b1', 'line b2']);
  });
  it('séparateur point-virgule et colonnes manquantes', () => {
    expect(parseCsvRows('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('title,author\nX,Y').errors[0]).toMatch(/lyrics/);
  });
});

describe('parsers : OpenLyrics', () => {
  const XML = `<?xml version="1.0" encoding="UTF-8"?><song xmlns="http://openlyrics.info/namespace/2009/song" version="0.8"><properties><titles><title>Open Song</title></titles><authors><author>A. Writer</author></authors><copyright>© Test</copyright><ccliNo>777</ccliNo><key>E</key><verseOrder>v1 c v2 c b</verseOrder><themes><theme>Praise</theme></themes></properties>
<lyrics><verse name="v1"><lines>first &amp; line<br/>second line</lines><lines>third line</lines></verse><verse name="c"><lines>chorus <chord name="D"/>line</lines></verse><verse name="v2"><lines>v2 line</lines></verse><verse name="b"><lines>bridge</lines></verse></lyrics></song>`;
  it('lit propriétés, strophes, <br/> et coupures entre <lines>', () => {
    const r = parseOpenLyrics(XML, 'x.xml'); expect(r.errors).toEqual([]); const s = r.songs[0];
    expect(s).toMatchObject({ title: 'Open Song', author: 'A. Writer', copyright: '© Test', licenseNumber: '777', key: 'E', tags: ['Praise'] });
    expect(s.sections.map((x) => [x.label, x.kind])).toEqual([['Verse 1', 'verse'], ['Chorus', 'chorus'], ['Verse 2', 'verse'], ['Bridge', 'bridge']]);
    expect(s.sections[0].lines).toEqual(['first & line', 'second line', 'third line']); expect(s.sections[0].slideBreaks).toEqual([2]);
    expect(s.sections[1].lines).toEqual(['chorus line']);
    expect(s.order).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge']);
  });
  it('refuse un XML sans <song>', () => { expect(parseOpenLyrics('<x/>', 'a.xml').errors.length).toBe(1); });
});

describe('parsers : PPTX (lecteur ZIP maison)', () => {
  const pptx = makeZip({ '[Content_Types].xml': '<Types/>', 'docProps/core.xml': '<cp:coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Deck Title</dc:title></cp:coreProperties>', 'ppt/slides/slide10.xml': slideXml(['tenth']), 'ppt/slides/slide1.xml': slideXml(['Bonjour', 'deuxi&#232;me ligne']), 'ppt/slides/slide2.xml': slideXml([]), 'ppt/slides/slide3.xml': slideXml(['Refrain ici']) });
  it('lit le répertoire central et décompresse les entrées', () => {
    const entries = listZipEntries(pptx); expect(entries.map((e) => e.name)).toContain('ppt/slides/slide1.xml');
    expect(readZipEntry(pptx, entries.find((e) => e.name === '[Content_Types].xml')!).toString()).toBe('<Types/>');
  });
  it('une diapositive = une section « Diapo N », triées numériquement, vides ignorées', () => {
    const r = parsePptx(pptx, 'deck.pptx'); expect(r.errors).toEqual([]); const s = r.songs[0];
    expect(s.title).toBe('Deck Title');
    expect(s.sections.map((x) => x.label)).toEqual(['Diapo 1', 'Diapo 3', 'Diapo 4']);
    expect(s.sections[0].lines).toEqual(['Bonjour', 'deuxième ligne']); expect(s.sections[2].lines).toEqual(['tenth']);
    expect(r.warnings.some((w) => w.includes('Diapositive 2'))).toBe(true);
  });
  it('détecte les formats et route vers le bon analyseur', () => {
    expect(detectFormat('a.pptx', pptx)).toBe('pptx'); expect(detectFormat('x', Buffer.from('<?xml version="1.0"?><song/>'))).toBe('openlyrics');
    expect(detectFormat('x', Buffer.from('---\ntitle: a\n---\n'))).toBe('markdown'); expect(detectFormat('x', Buffer.from('title,author,lyrics\n'))).toBe('csv'); expect(detectFormat('x', Buffer.from('Juste du texte'))).toBe('txt');
    expect(parseSongFile('deck.pptx', pptx).format).toBe('pptx'); expect(parseSongFile('c.csv', Buffer.from('title,lyrics\nA,"x"')).songs[0].title).toBe('A');
    expect(parsePptx(Buffer.from('pas un zip'), 'x.pptx').errors[0]).toMatch(/ZIP/);
  });
});

describe('clé de dédoublonnage', () => {
  it('ignore accents, casse et ponctuation', () => {
    const a = duplicateKey({ title: 'Lumière, sur nos chemins !', sections: [{ lines: ['Quand le jour se lève', 'Nous venons'] }] });
    const b = duplicateKey({ title: 'LUMIERE sur nos chemins', sections: [{ lines: ['quand le jour se leve', 'nous venons'] }] });
    expect(a).toEqual(b);
  });
});

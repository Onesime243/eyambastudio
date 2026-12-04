import { describe, it, expect } from 'vitest';
import { songToSlides, chunkLines } from './slides.js';

const song = {
  id: 's1', title: 'Test', copyright: '© Test', licenseNumber: '42',
  sections: [
    { label: 'Couplet 1', lines: ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7'], slideBreaks: [] },
    { label: 'Refrain', lines: ['r1', 'r2', 'r3', 'r4'], slideBreaks: [2] },
    { label: 'Pont', lines: ['p1'], slideBreaks: [] },
  ],
};

describe('chunkLines', () => {
  it('coupe aux coupures manuelles puis à maxLines, sans couper une ligne et de façon équilibrée', () => {
    expect(chunkLines(['a', 'b', 'c', 'd', 'e', 'f', 'g'], [], 6).map((c) => c.lines.length)).toEqual([4, 3]);
    expect(chunkLines(['a', 'b', 'c', 'd'], [2], 6).map((c) => c.lines)).toEqual([['a', 'b'], ['c', 'd']]);
    expect(chunkLines(['a', 'b', 'c', 'd', 'e'], [1, 9, 0, -1], 2).map((c) => c.start)).toEqual([0, 1, 3]);
    expect(chunkLines([], [], 4)).toEqual([]);
  });
});

describe('songToSlides', () => {
  it('suit l’arrangement et découpe selon slide_breaks puis maxLines', () => {
    const slides = songToSlides(song, { order: ['Couplet 1', 'Refrain', 'Pont', 'Refrain'] }, { maxLines: 6 });
    expect(slides.map((s) => s.kind === 'song' ? `${s.sectionLabel}:${s.lines.join('|')}` : '?')).toEqual([
      'Couplet 1:l1|l2|l3|l4', 'Couplet 1:l5|l6|l7', 'Refrain:r1|r2', 'Refrain:r3|r4', 'Pont:p1', 'Refrain:r1|r2', 'Refrain:r3|r4',
    ]);
    const first = slides[0] as { copyright?: string; songId: string; title: string };
    expect(first.copyright).toBe('© Test · Licence 42'); expect(first.songId).toBe('s1'); expect(first.title).toBe('Test');
  });
  it('sans arrangement : ordre des sections ; libellés inconnus ignorés ; comparaison insensible à la casse', () => {
    expect(songToSlides(song, null, { maxLines: 10 }).map((s) => s.kind === 'song' && s.sectionLabel)).toEqual(['Couplet 1', 'Refrain', 'Refrain', 'Pont']);
    expect(songToSlides(song, { order: ['refrain', 'Inconnu'] }, { maxLines: 10 })).toHaveLength(2);
  });
  it('affichage bilingue : lignes secondaires de la section de même position', () => {
    const tr = { id: 't', title: 'Traduction', sections: [{ label: 'Verse 1', lines: ['t1', 't2', 't3', 't4', 't5', 't6', 't7'] }, { label: 'Chorus', lines: ['c1', 'c2'] }, { label: 'Bridge', lines: [] }] };
    const slides = songToSlides(song, { order: ['Couplet 1', 'Refrain', 'Pont'] }, { maxLines: 6, translation: tr }) as { lines: string[]; secondaryLines?: string[] }[];
    expect(slides[0].secondaryLines).toEqual(['t1', 't2', 't3', 't4']); expect(slides[1].secondaryLines).toEqual(['t5', 't6', 't7']);
    expect(slides[2].secondaryLines).toEqual(['c1', 'c2']); expect(slides[3].secondaryLines).toBeUndefined(); expect(slides[4].secondaryLines).toBeUndefined();
  });
});

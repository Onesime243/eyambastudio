import { describe, it, expect } from 'vitest';
import { parseReference, findBook, formatReference, registerBookAliases } from './references.js';

describe('parseReference', () => {
  it('reconnaît les formes françaises et anglaises', () => {
    expect(parseReference('Jn 3:16')).toMatchObject({ bookId: 'John', chapter: 3, verseStart: 16 });
    expect(parseReference('Jean 3.16')).toMatchObject({ bookId: 'John', chapter: 3, verseStart: 16 });
    expect(parseReference('John 3:16')).toMatchObject({ bookId: 'John', chapter: 3, verseStart: 16 });
    expect(parseReference('jean 3 16')).toMatchObject({ bookId: 'John', chapter: 3, verseStart: 16 });
  });
  it('gère les numéros de livre, plages et accents', () => {
    expect(parseReference('1 Co 13,4-7')).toMatchObject({ bookId: '1Cor', chapter: 13, verseStart: 4, verseEnd: 7 });
    expect(parseReference('I Corinthiens 13:4')).toMatchObject({ bookId: '1Cor' });
    expect(parseReference('Ésaïe 53')).toMatchObject({ bookId: 'Isa', chapter: 53 });
    expect(parseReference('Esaie 53:5')).toMatchObject({ bookId: 'Isa', verseStart: 5 });
    expect(parseReference('Gn 1:1-2:3')).toMatchObject({ bookId: 'Gen', chapter: 1, verseStart: 1, chapterEnd: 2, verseEnd: 3 });
    expect(parseReference('Ps 23')).toMatchObject({ bookId: 'Ps', chapter: 23 });
  });
  it('refuse les entrées qui ne sont pas des références', () => {
    expect(parseReference('amour')).toBeUndefined();
    expect(parseReference('Xyz 3:16')).toBeUndefined();
    expect(parseReference('')).toBeUndefined();
  });
  it('distingue Tobie (Tob) et la TOB', () => {
    expect(findBook('Tobie')?.id).toBe('Tob');
    expect(findBook('Tob')?.id).toBe('Tob');
  });
  it('accepte des alias locaux enregistrés', () => {
    registerBookAliases('John', ['Yoane']);
    expect(parseReference('Yoane 3:16')?.bookId).toBe('John');
  });
  it('formate', () => {
    expect(formatReference({ bookId: 'John', chapter: 3, verseStart: 16, verseEnd: 18, raw: '' })).toBe('Jean 3.16-18');
    expect(formatReference({ bookId: 'John', chapter: 3, verseStart: 16, raw: '' }, 'en')).toBe('John 3:16');
  });
});

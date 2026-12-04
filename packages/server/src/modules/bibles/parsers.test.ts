import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BIBLES_DATA_DIR } from './manifest.js';
import { detectFormat, parseUsfm, parseUsx, parseOsis, parseJson, parseCsv } from './parsers/index.js';
import { resolveBookId } from './bookCodes.js';

const fx = (name: string) => fs.readFileSync(path.join(BIBLES_DATA_DIR, 'fixtures', name), 'utf8');
const text = (r: { verses: { bookId: string; chapter: number; verse: number; text: string }[] }, b: string, c: number, v: number) => r.verses.find((x) => x.bookId === b && x.chapter === c && x.verse === v)?.text;

describe('analyseurs (fixtures fictives, aucun texte biblique)', () => {
  it('résout les codes de livres USFM, OSIS et les noms', () => {
    expect(resolveBookId('JHN')).toBe('John'); expect(resolveBookId('John')).toBe('John'); expect(resolveBookId('jean')).toBe('John');
    expect(resolveBookId('1CO')).toBe('1Cor'); expect(resolveBookId('TOB')).toBe('Tob'); expect(resolveBookId('XXA')).toBeUndefined();
  });
  it('USFM : \\id \\c \\v, notes supprimées, caractères conservés, poésie, doublons, plages, livres inconnus, alias', () => {
    const r = parseUsfm(fx('demo.usfm'));
    expect(r.report.errors).toEqual([]);
    expect(text(r, 'John', 3, 16)).toBe('Texte de démonstration USFM, Jean 3.16 : ce contenu sert uniquement à tester l\'analyseur.');
    expect(text(r, 'John', 3, 17)).toBe('Suite fictive du verset 17 avec un mot conservé.');
    expect(text(r, 'John', 3, 18)).toBe('Poésie fictive du verset 18, deuxième ligne du même verset 18.');
    expect(text(r, 'John', 3, 19)).toBe('Verset dix-neuf de démonstration.');
    expect(text(r, 'John', 4, 1)).toBe('Plage de versets fictive enregistrée sous le verset 1.');
    expect(text(r, 'John', 4, 3)).toBe('Verset ajouté numéro trois.');
    expect(text(r, 'Ps', 23, 1)).toBe('Démonstration Psaume 23.1 : première ligne fictive, seconde ligne fictive du verset 1.');
    expect(r.verses.some((v) => v.text.includes('ignorer'))).toBe(false);
    expect(r.report.duplicates).toBe(1); expect(r.report.emptyVerses).toBe(1); expect(r.report.unknownBooks).toEqual(['XXA']);
    expect(r.report.warnings.some((w) => /plage de versets 1-2/.test(w))).toBe(true);
    const john = r.books.find((b) => b.bookId === 'John')!;
    expect(john.name).toBe('Jean démo'); expect(john.shortName).toBe('JnD'); expect(john.aliases).toContain('Évangile de démonstration selon Jean');
    expect(r.verses.length).toBe(8);
  });
  it('USX : jalons sid/eid, notes, entités, en-têtes', () => {
    const r = parseUsx(fx('demo.usx'));
    expect(r.report.errors).toEqual([]);
    expect(text(r, 'John', 3, 16)).toBe('Texte de démonstration USX, Jean 3.16 : contenu fictif pour tester l\'analyseur.');
    expect(text(r, 'John', 3, 17)).toBe('Suite fictive du verset 17 & entité décodée.');
    expect(text(r, 'John', 3, 18)).toBe('Poésie fictive du verset 18, deuxième ligne du même verset 18.');
    expect(text(r, 'John', 4, 1)).toBe('Verset fictif quatre-un.');
    expect(r.books[0].name).toBe('Jean démo USX'); expect(r.books[0].shortName).toBe('JnX'); expect(r.verses.length).toBe(4);
  });
  it('OSIS : versets englobants et jalons, titres ignorés, osisID multiple, en-tête', () => {
    const r = parseOsis(fx('demo.osis.xml'));
    expect(r.report.errors).toEqual([]);
    expect(text(r, 'John', 3, 16)).toBe('Texte de démonstration OSIS, Jean 3.16 : contenu fictif.');
    expect(text(r, 'John', 3, 17)).toBe('Suite fictive du verset 17 conservé.');
    expect(text(r, 'John', 3, 18)).toBe('Poésie fictive du verset 18, seconde ligne.');
    expect(text(r, 'John', 4, 1)).toBe('Verset jalon fictif quatre-un.');
    expect(text(r, 'Ps', 23, 1)).toBe('Verset à osisID multiple (enregistré sous 23.1).');
    expect(r.edition.title).toBe('Démonstration OSIS (texte fictif)'); expect(r.edition.language).toBe('fr');
    expect(r.books.find((b) => b.bookId === 'John')?.name).toBe('Jean démo OSIS');
    expect(r.verses.length).toBe(5); expect(r.report.warnings.some((w) => /osisID multiple/.test(w))).toBe(true);
  });
  it('JSON : validation stricte, lignes ignorées rapportées, alias de livres', () => {
    const r = parseJson(fx('demo.json'));
    expect(r.report.errors).toEqual([]);
    expect(r.verses.length).toBe(2); expect(r.report.skippedLines).toBeGreaterThanOrEqual(3); expect(r.report.emptyVerses).toBe(1); expect(r.report.unknownBooks).toEqual(['Inconnu']);
    expect(r.edition.id).toBe('demo-json'); expect(r.edition.projectionAllowed).toBe(true);
    expect(r.books[0].aliases).toContain('Yoanedemo');
    expect(parseJson('{"verses": []}').report.errors.length).toBeGreaterThan(0);
    expect(parseJson('pas du json').report.errors[0]).toMatch(/JSON illisible/);
  });
  it('CSV : BOM, point-virgule, guillemets, multiligne, lignes invalides', () => {
    const r = parseCsv(fx('demo.csv'));
    expect(r.report.errors).toEqual([]);
    expect(text(r, 'John', 3, 16)).toBe('Texte de démonstration CSV, Jean 3.16 : contenu fictif ; avec "guillemets" et point-virgule.');
    expect(text(r, 'John', 3, 17)).toBe('Suite fictive du verset 17 (nom de livre français).');
    expect(text(r, 'John', 3, 18)).toBe('Verset multiligne fictif du verset 18.');
    expect(r.verses.length).toBe(4); expect(r.report.unknownBooks).toEqual(['XXA']); expect(r.report.skippedLines).toBe(2);
    expect(parseCsv('a,b\n1,2').report.errors[0]).toMatch(/colonnes manquantes/);
  });
  it('détection de format', () => {
    expect(detectFormat('x.usfm', '')).toBe('usfm'); expect(detectFormat('x.txt', '\\id GEN')).toBe('usfm');
    expect(detectFormat('x.xml', fx('demo.usx'))).toBe('usx'); expect(detectFormat('x.xml', fx('demo.osis.xml'))).toBe('osis');
    expect(detectFormat(undefined, '{ "verses": [] }')).toBe('json'); expect(detectFormat(undefined, 'book,chapter,verse,text')).toBe('csv');
    expect(detectFormat('x.bin', 'n\'importe quoi')).toBeUndefined();
  });
});

import { BOOK_BY_ID, findBook } from '@eyamba/shared';

/**
 * Correspondance entre les codes de livres USFM / Paratext (3 lettres) et les identifiants OSIS utilisés en base.
 * Les 66 livres protestants et les deutérocanoniques présents dans `BOOKS` (shared) sont couverts ;
 * tout autre code (FRT, GLO, XXA…) est signalé comme inconnu et ignoré par les analyseurs.
 */
export const USFM_TO_OSIS: Record<string, string> = {
  GEN: 'Gen', EXO: 'Exod', LEV: 'Lev', NUM: 'Num', DEU: 'Deut', JOS: 'Josh', JDG: 'Judg', RUT: 'Ruth',
  '1SA': '1Sam', '2SA': '2Sam', '1KI': '1Kgs', '2KI': '2Kgs', '1CH': '1Chr', '2CH': '2Chr', EZR: 'Ezra', NEH: 'Neh',
  EST: 'Esth', JOB: 'Job', PSA: 'Ps', PRO: 'Prov', ECC: 'Eccl', SNG: 'Song', ISA: 'Isa', JER: 'Jer', LAM: 'Lam',
  EZK: 'Ezek', DAN: 'Dan', HOS: 'Hos', JOL: 'Joel', AMO: 'Amos', OBA: 'Obad', JON: 'Jonah', MIC: 'Mic', NAM: 'Nah',
  HAB: 'Hab', ZEP: 'Zeph', HAG: 'Hag', ZEC: 'Zech', MAL: 'Mal',
  TOB: 'Tob', JDT: 'Jdt', WIS: 'Wis', SIR: 'Sir', BAR: 'Bar', '1MA': '1Macc', '2MA': '2Macc',
  MAT: 'Matt', MRK: 'Mark', LUK: 'Luke', JHN: 'John', ACT: 'Acts', ROM: 'Rom', '1CO': '1Cor', '2CO': '2Cor',
  GAL: 'Gal', EPH: 'Eph', PHP: 'Phil', COL: 'Col', '1TH': '1Thess', '2TH': '2Thess', '1TI': '1Tim', '2TI': '2Tim',
  TIT: 'Titus', PHM: 'Phlm', HEB: 'Heb', JAS: 'Jas', '1PE': '1Pet', '2PE': '2Pet', '1JN': '1John', '2JN': '2John',
  '3JN': '3John', JUD: 'Jude', REV: 'Rev',
};

/** Code OSIS → code USFM (inverse de la table ci-dessus). */
export const OSIS_TO_USFM: Record<string, string> = Object.fromEntries(Object.entries(USFM_TO_OSIS).map(([u, o]) => [o, u]));

/**
 * Résout un identifiant de livre quelle que soit sa forme : code USFM (`JHN`), identifiant OSIS (`John`),
 * nom ou abréviation connue (`Jean`, `Jn`, `John`). Retourne undefined si le livre est inconnu.
 */
export function resolveBookId(raw: string): string | undefined {
  const s = raw.trim(); if (!s) return undefined;
  const upper = s.toUpperCase();
  if (USFM_TO_OSIS[upper]) return USFM_TO_OSIS[upper];
  if (BOOK_BY_ID[s]) return s;
  // OSIS insensible à la casse (ex. "john", "1john")
  const osis = Object.keys(BOOK_BY_ID).find((k) => k.toLowerCase() === s.toLowerCase()); if (osis) return osis;
  return findBook(s)?.id;
}

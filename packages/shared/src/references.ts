/**
 * Livres bibliques, alias multilingues et analyse de références (Jn 3:16, Jean 3.16, John 3:16, 1 Co 13,4-7).
 * Les identifiants sont les codes OSIS. Les alias en langues locales sont ajoutés à l'import des éditions (\toc USFM).
 */
export interface BookInfo { id: string; order: number; testament: 'OT' | 'NT' | 'DC'; fr: string; en: string; abbr: string[]; chapters?: number }

export const BOOKS: BookInfo[] = [
  { id: 'Gen', order: 1, testament: 'OT', fr: 'Genèse', en: 'Genesis', abbr: ['gn', 'ge', 'gen'] },
  { id: 'Exod', order: 2, testament: 'OT', fr: 'Exode', en: 'Exodus', abbr: ['ex', 'exo', 'exod'] },
  { id: 'Lev', order: 3, testament: 'OT', fr: 'Lévitique', en: 'Leviticus', abbr: ['lv', 'le', 'lev'] },
  { id: 'Num', order: 4, testament: 'OT', fr: 'Nombres', en: 'Numbers', abbr: ['nb', 'nu', 'num', 'nom'] },
  { id: 'Deut', order: 5, testament: 'OT', fr: 'Deutéronome', en: 'Deuteronomy', abbr: ['dt', 'de', 'deut', 'deu'] },
  { id: 'Josh', order: 6, testament: 'OT', fr: 'Josué', en: 'Joshua', abbr: ['jos', 'js', 'josh'] },
  { id: 'Judg', order: 7, testament: 'OT', fr: 'Juges', en: 'Judges', abbr: ['jg', 'jug', 'judg', 'jdg'] },
  { id: 'Ruth', order: 8, testament: 'OT', fr: 'Ruth', en: 'Ruth', abbr: ['rt', 'ru', 'rut'] },
  { id: '1Sam', order: 9, testament: 'OT', fr: '1 Samuel', en: '1 Samuel', abbr: ['1s', '1sa', '1sam', '1sm'] },
  { id: '2Sam', order: 10, testament: 'OT', fr: '2 Samuel', en: '2 Samuel', abbr: ['2s', '2sa', '2sam', '2sm'] },
  { id: '1Kgs', order: 11, testament: 'OT', fr: '1 Rois', en: '1 Kings', abbr: ['1r', '1k', '1ki', '1kgs', '1rois'] },
  { id: '2Kgs', order: 12, testament: 'OT', fr: '2 Rois', en: '2 Kings', abbr: ['2r', '2k', '2ki', '2kgs', '2rois'] },
  { id: '1Chr', order: 13, testament: 'OT', fr: '1 Chroniques', en: '1 Chronicles', abbr: ['1ch', '1chr', '1chron'] },
  { id: '2Chr', order: 14, testament: 'OT', fr: '2 Chroniques', en: '2 Chronicles', abbr: ['2ch', '2chr', '2chron'] },
  { id: 'Ezra', order: 15, testament: 'OT', fr: 'Esdras', en: 'Ezra', abbr: ['esd', 'ezr', 'ezra'] },
  { id: 'Neh', order: 16, testament: 'OT', fr: 'Néhémie', en: 'Nehemiah', abbr: ['ne', 'neh'] },
  { id: 'Esth', order: 17, testament: 'OT', fr: 'Esther', en: 'Esther', abbr: ['est', 'esth', 'esth'] },
  { id: 'Job', order: 18, testament: 'OT', fr: 'Job', en: 'Job', abbr: ['jb', 'job'] },
  { id: 'Ps', order: 19, testament: 'OT', fr: 'Psaumes', en: 'Psalms', abbr: ['ps', 'psa', 'psaume', 'psalm', 'pss'] },
  { id: 'Prov', order: 20, testament: 'OT', fr: 'Proverbes', en: 'Proverbs', abbr: ['pr', 'pro', 'prov', 'prv'] },
  { id: 'Eccl', order: 21, testament: 'OT', fr: 'Ecclésiaste', en: 'Ecclesiastes', abbr: ['ec', 'ecc', 'eccl', 'qo', 'qoheleth'] },
  { id: 'Song', order: 22, testament: 'OT', fr: 'Cantique des cantiques', en: 'Song of Songs', abbr: ['ct', 'ca', 'cant', 'song', 'sos', 'ss'] },
  { id: 'Isa', order: 23, testament: 'OT', fr: 'Ésaïe', en: 'Isaiah', abbr: ['es', 'is', 'isa', 'esa', 'esaie', 'isaie'] },
  { id: 'Jer', order: 24, testament: 'OT', fr: 'Jérémie', en: 'Jeremiah', abbr: ['jr', 'je', 'jer'] },
  { id: 'Lam', order: 25, testament: 'OT', fr: 'Lamentations', en: 'Lamentations', abbr: ['la', 'lm', 'lam'] },
  { id: 'Ezek', order: 26, testament: 'OT', fr: 'Ézéchiel', en: 'Ezekiel', abbr: ['ez', 'eze', 'ezek', 'ezk'] },
  { id: 'Dan', order: 27, testament: 'OT', fr: 'Daniel', en: 'Daniel', abbr: ['dn', 'da', 'dan'] },
  { id: 'Hos', order: 28, testament: 'OT', fr: 'Osée', en: 'Hosea', abbr: ['os', 'ho', 'hos'] },
  { id: 'Joel', order: 29, testament: 'OT', fr: 'Joël', en: 'Joel', abbr: ['jl', 'joe', 'joel'] },
  { id: 'Amos', order: 30, testament: 'OT', fr: 'Amos', en: 'Amos', abbr: ['am', 'amo', 'amos'] },
  { id: 'Obad', order: 31, testament: 'OT', fr: 'Abdias', en: 'Obadiah', abbr: ['ab', 'ob', 'abd', 'oba', 'obad'] },
  { id: 'Jonah', order: 32, testament: 'OT', fr: 'Jonas', en: 'Jonah', abbr: ['jon', 'jnh', 'jonas', 'jonah'] },
  { id: 'Mic', order: 33, testament: 'OT', fr: 'Michée', en: 'Micah', abbr: ['mi', 'mic', 'mich'] },
  { id: 'Nah', order: 34, testament: 'OT', fr: 'Nahum', en: 'Nahum', abbr: ['na', 'nah'] },
  { id: 'Hab', order: 35, testament: 'OT', fr: 'Habacuc', en: 'Habakkuk', abbr: ['ha', 'hab'] },
  { id: 'Zeph', order: 36, testament: 'OT', fr: 'Sophonie', en: 'Zephaniah', abbr: ['so', 'sop', 'zep', 'zeph', 'soph'] },
  { id: 'Hag', order: 37, testament: 'OT', fr: 'Aggée', en: 'Haggai', abbr: ['ag', 'hg', 'hag', 'agg'] },
  { id: 'Zech', order: 38, testament: 'OT', fr: 'Zacharie', en: 'Zechariah', abbr: ['za', 'zc', 'zec', 'zech', 'zach'] },
  { id: 'Mal', order: 39, testament: 'OT', fr: 'Malachie', en: 'Malachi', abbr: ['ml', 'mal'] },
  { id: 'Tob', order: 40, testament: 'DC', fr: 'Tobie', en: 'Tobit', abbr: ['tb', 'tob', 'tobie', 'tobit'] },
  { id: 'Jdt', order: 41, testament: 'DC', fr: 'Judith', en: 'Judith', abbr: ['jdt', 'judith'] },
  { id: 'Wis', order: 42, testament: 'DC', fr: 'Sagesse', en: 'Wisdom', abbr: ['sg', 'sag', 'wis', 'ws'] },
  { id: 'Sir', order: 43, testament: 'DC', fr: 'Siracide', en: 'Sirach', abbr: ['si', 'sir', 'ecclesiastique', 'ecclus'] },
  { id: 'Bar', order: 44, testament: 'DC', fr: 'Baruch', en: 'Baruch', abbr: ['ba', 'bar'] },
  { id: '1Macc', order: 45, testament: 'DC', fr: '1 Maccabées', en: '1 Maccabees', abbr: ['1m', '1ma', '1mac', '1macc'] },
  { id: '2Macc', order: 46, testament: 'DC', fr: '2 Maccabées', en: '2 Maccabees', abbr: ['2m', '2ma', '2mac', '2macc'] },
  { id: 'Matt', order: 47, testament: 'NT', fr: 'Matthieu', en: 'Matthew', abbr: ['mt', 'mat', 'matt', 'mth'] },
  { id: 'Mark', order: 48, testament: 'NT', fr: 'Marc', en: 'Mark', abbr: ['mc', 'mk', 'mr', 'mar', 'mark', 'marc'] },
  { id: 'Luke', order: 49, testament: 'NT', fr: 'Luc', en: 'Luke', abbr: ['lc', 'lk', 'lu', 'luc', 'luk', 'luke'] },
  { id: 'John', order: 50, testament: 'NT', fr: 'Jean', en: 'John', abbr: ['jn', 'jo', 'jh', 'joh', 'john', 'jean'] },
  { id: 'Acts', order: 51, testament: 'NT', fr: 'Actes', en: 'Acts', abbr: ['ac', 'act', 'acts', 'actes'] },
  { id: 'Rom', order: 52, testament: 'NT', fr: 'Romains', en: 'Romans', abbr: ['rm', 'ro', 'rom'] },
  { id: '1Cor', order: 53, testament: 'NT', fr: '1 Corinthiens', en: '1 Corinthians', abbr: ['1co', '1cor', '1c'] },
  { id: '2Cor', order: 54, testament: 'NT', fr: '2 Corinthiens', en: '2 Corinthians', abbr: ['2co', '2cor', '2c'] },
  { id: 'Gal', order: 55, testament: 'NT', fr: 'Galates', en: 'Galatians', abbr: ['ga', 'gal'] },
  { id: 'Eph', order: 56, testament: 'NT', fr: 'Éphésiens', en: 'Ephesians', abbr: ['ep', 'eph'] },
  { id: 'Phil', order: 57, testament: 'NT', fr: 'Philippiens', en: 'Philippians', abbr: ['ph', 'php', 'phil', 'phi'] },
  { id: 'Col', order: 58, testament: 'NT', fr: 'Colossiens', en: 'Colossians', abbr: ['col', 'cl'] },
  { id: '1Thess', order: 59, testament: 'NT', fr: '1 Thessaloniciens', en: '1 Thessalonians', abbr: ['1th', '1the', '1thess', '1ths'] },
  { id: '2Thess', order: 60, testament: 'NT', fr: '2 Thessaloniciens', en: '2 Thessalonians', abbr: ['2th', '2the', '2thess', '2ths'] },
  { id: '1Tim', order: 61, testament: 'NT', fr: '1 Timothée', en: '1 Timothy', abbr: ['1tm', '1ti', '1tim'] },
  { id: '2Tim', order: 62, testament: 'NT', fr: '2 Timothée', en: '2 Timothy', abbr: ['2tm', '2ti', '2tim'] },
  { id: 'Titus', order: 63, testament: 'NT', fr: 'Tite', en: 'Titus', abbr: ['tt', 'tit', 'tite', 'titus'] },
  { id: 'Phlm', order: 64, testament: 'NT', fr: 'Philémon', en: 'Philemon', abbr: ['phm', 'phlm', 'philem'] },
  { id: 'Heb', order: 65, testament: 'NT', fr: 'Hébreux', en: 'Hebrews', abbr: ['he', 'heb', 'hb'] },
  { id: 'Jas', order: 66, testament: 'NT', fr: 'Jacques', en: 'James', abbr: ['jc', 'ja', 'jas', 'jam', 'jacq'] },
  { id: '1Pet', order: 67, testament: 'NT', fr: '1 Pierre', en: '1 Peter', abbr: ['1p', '1pe', '1pi', '1pet', '1pie'] },
  { id: '2Pet', order: 68, testament: 'NT', fr: '2 Pierre', en: '2 Peter', abbr: ['2p', '2pe', '2pi', '2pet', '2pie'] },
  { id: '1John', order: 69, testament: 'NT', fr: '1 Jean', en: '1 John', abbr: ['1jn', '1jo', '1j', '1john', '1jean'] },
  { id: '2John', order: 70, testament: 'NT', fr: '2 Jean', en: '2 John', abbr: ['2jn', '2jo', '2j', '2john', '2jean'] },
  { id: '3John', order: 71, testament: 'NT', fr: '3 Jean', en: '3 John', abbr: ['3jn', '3jo', '3j', '3john', '3jean'] },
  { id: 'Jude', order: 72, testament: 'NT', fr: 'Jude', en: 'Jude', abbr: ['jd', 'jud', 'jude'] },
  { id: 'Rev', order: 73, testament: 'NT', fr: 'Apocalypse', en: 'Revelation', abbr: ['ap', 'apoc', 'rv', 're', 'rev', 'apo'] },
];

export const BOOK_BY_ID: Record<string, BookInfo> = Object.fromEntries(BOOKS.map((b) => [b.id, b]));

/** Normalise : minuscules, sans accents, sans ponctuation, espaces compactés. */
export function normalizeKey(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.'’]/g, '').replace(/\s+/g, ' ').trim();
}

const extraAliases = new Map<string, string>();
/** Ajoute des alias (ex. noms en lingala issus d'un fichier USFM). */
export function registerBookAliases(bookId: string, names: string[]): void {
  for (const n of names) { const k = normalizeKey(n).replace(/ /g, ''); if (k) extraAliases.set(k, bookId); }
}

const aliasIndex: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const b of BOOKS) {
    const names = [b.fr, b.en, b.id, ...b.abbr];
    for (const n of names) m.set(normalizeKey(n).replace(/ /g, ''), b.id);
  }
  return m;
})();

export function findBook(name: string): BookInfo | undefined {
  const k = normalizeKey(name).replace(/ /g, '');
  if (!k) return undefined;
  const id = extraAliases.get(k) ?? aliasIndex.get(k);
  if (id) return BOOK_BY_ID[id];
  // préfixe non ambigu (ex. "philip" → Philippiens)
  const hits = new Set<string>();
  for (const [alias, bid] of aliasIndex) if (alias.startsWith(k) && k.length >= 3) hits.add(bid);
  for (const [alias, bid] of extraAliases) if (alias.startsWith(k) && k.length >= 3) hits.add(bid);
  return hits.size === 1 ? BOOK_BY_ID[[...hits][0]] : undefined;
}

export interface ParsedReference { bookId: string; chapter: number; verseStart?: number; verseEnd?: number; chapterEnd?: number; raw: string }

/**
 * Analyse "Jn 3:16", "Jean 3.16", "John 3:16-18", "1 Co 13,4-7", "Ps 23", "Gn 1:1-2:3", "Jean 3 v16".
 * Retourne undefined si le livre est inconnu ou si la forme n'est pas une référence.
 */
export function parseReference(input: string): ParsedReference | undefined {
  const raw = input.trim();
  const m = raw.match(/^((?:[1-3]|I{1,3})\s*)?([^\d:.,;]+?)\s*(\d+)?(?:\s*(?:[:.,]|v\.?|\s)\s*(\d+)(?:\s*[-–—]\s*(?:(\d+)\s*[:.,]\s*)?(\d+))?)?\s*$/i);
  if (!m) return undefined;
  const numPrefix = (m[1] ?? '').trim().toUpperCase().replace(/^III$/, '3').replace(/^II$/, '2').replace(/^I$/, '1');
  const book = findBook(numPrefix + m[2]);
  if (!book) return undefined;
  if (!m[3]) return { bookId: book.id, chapter: 1, raw };
  const chapter = Number(m[3]);
  const out: ParsedReference = { bookId: book.id, chapter, raw };
  if (m[4]) out.verseStart = Number(m[4]);
  if (m[6]) { out.verseEnd = Number(m[6]); if (m[5]) out.chapterEnd = Number(m[5]); }
  return out;
}

export function formatReference(ref: ParsedReference, locale: 'fr' | 'en' = 'fr'): string {
  const b = BOOK_BY_ID[ref.bookId];
  const name = b ? (locale === 'fr' ? b.fr : b.en) : ref.bookId;
  const sep = locale === 'fr' ? '.' : ':';
  let s = `${name} ${ref.chapter}`;
  if (ref.verseStart) {
    s += `${sep}${ref.verseStart}`;
    if (ref.verseEnd && ref.verseEnd !== ref.verseStart) s += ref.chapterEnd ? `-${ref.chapterEnd}${sep}${ref.verseEnd}` : `-${ref.verseEnd}`;
  }
  return s;
}

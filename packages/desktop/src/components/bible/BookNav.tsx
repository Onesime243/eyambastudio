import React from 'react';
import { useT } from '../../i18n/index.js';
import type { BookSummary, ChapterSummary } from './types.js';

/** Navigation livre → chapitre (listes cliquables, utilisables au clavier : ce sont des boutons). */
export function BookNav({ books, bookId, chapters, chapter, onBook, onChapter }: { books: BookSummary[]; bookId?: string; chapters: ChapterSummary[]; chapter?: number; onBook: (id: string) => void; onChapter: (c: number) => void }) {
  const { t } = useT();
  const groups: ('OT' | 'DC' | 'NT')[] = ['OT', 'DC', 'NT'];
  return <div className="col" style={{ gap: 10 }}>
    <div>
      <h3>{t('bible.nav.books')}</h3>
      <div className="list" style={{ maxHeight: '42vh', overflow: 'auto' }}>
        {groups.map((g) => { const list = books.filter((b) => b.testament === g); if (!list.length) return null; return <React.Fragment key={g}>
          <div className="dim small" style={{ padding: '4px 6px', textTransform: 'uppercase', letterSpacing: '.04em' }}>{t(`bible.nav.${g}`)}</div>
          {list.map((b) => <button key={b.bookId} type="button" className={`list-item ${b.bookId === bookId ? 'active' : ''}`} style={{ textAlign: 'left', width: '100%', padding: '5px 10px' }} onClick={() => onBook(b.bookId)} aria-pressed={b.bookId === bookId}>
            <span className="grow">{b.name}</span><span className="dim small">{b.chapterCount}</span>
          </button>)}
        </React.Fragment>; })}
      </div>
    </div>
    <div>
      <h3>{t('bible.nav.chapters')}</h3>
      {!bookId ? <p className="dim small">{t('bible.nav.selectBook')}</p> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(38px, 1fr))', gap: 4, maxHeight: '28vh', overflow: 'auto' }}>
        {chapters.map((c) => <button key={c.chapter} type="button" className={`btn sm ${c.chapter === chapter ? 'primary' : ''}`} style={{ justifyContent: 'center', padding: '4px 0' }} onClick={() => onChapter(c.chapter)} aria-pressed={c.chapter === chapter} title={t('bible.edition.verses', { n: c.verseCount })}>{c.chapter}</button>)}
      </div>}
    </div>
  </div>;
}

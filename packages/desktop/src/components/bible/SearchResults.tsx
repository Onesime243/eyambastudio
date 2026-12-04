import React from 'react';
import { useT } from '../../i18n/index.js';
import { Button, Empty } from '../ui.js';
import type { EditionInfo, SearchHit, SearchResponse } from './types.js';

/** Découpe le texte marqué par FTS5 (\u0001 … \u0002) en segments surlignés. */
export function Highlighted({ marked }: { marked: string }) {
  const parts = marked.split(/([\u0001][^\u0002]*[\u0002])/);
  return <>{parts.map((p, i) => p.startsWith('\u0001') ? <mark key={i} style={{ background: 'var(--accent)', color: 'var(--accent-fg)', borderRadius: 2, padding: '0 2px' }}>{p.slice(1, -1)}</mark> : <React.Fragment key={i}>{p}</React.Fragment>)}</>;
}

/** Résultats de la recherche plein texte (hors ligne) ; la référence reconnue est proposée en premier. */
export function SearchResults({ query, data, editions, onOpen, onPreview, onProject }: {
  query: string; data: SearchResponse; editions: EditionInfo[];
  onOpen: (hit: { editionId: string; bookId: string; chapter: number; verse: number }) => void; onPreview: (editionId: string, ref: string) => void; onProject: (editionId: string, ref: string) => void;
}) {
  const { t } = useT();
  const abbr = (id: string) => editions.find((e) => e.id === id)?.abbreviation ?? id;
  return <div className="col">
    {data.reference && <div className="panel tight" style={{ borderColor: 'var(--accent)' }}>
      <div className="row"><strong className="grow">{t('bible.search.reference')} : {data.reference.formatted} <span className="pill">{abbr(data.reference.editionId)}</span></strong>
        <Button size="sm" onClick={() => onPreview(data.reference!.editionId, data.reference!.formatted)}>{t('bible.action.preview')}</Button>
        <Button size="sm" variant="live" onClick={() => onProject(data.reference!.editionId, data.reference!.formatted)}>{t('bible.action.project')}</Button></div>
      <div className="muted small" style={{ marginTop: 4 }}>{data.reference.verses.slice(0, 3).map((v) => `${v.verse} ${v.text}`).join(' ')}{data.reference.verses.length > 3 ? ' …' : ''}</div>
    </div>}
    <div className="row"><h3 className="grow" style={{ margin: 0 }}>{t('bible.search.results')}</h3><span className="dim small">{t('bible.search.limit', { n: data.results.length })} · {t('bible.search.offline')}</span></div>
    {data.results.length === 0 && !data.reference ? <Empty>{t('bible.search.noResults', { q: query })}</Empty> : <div className="list">
      {data.results.map((h: SearchHit) => <div key={`${h.editionId}-${h.bookId}-${h.chapter}-${h.verse}`} className="list-item" style={{ alignItems: 'flex-start' }} onDoubleClick={() => onOpen(h)}>
        <div className="grow"><div className="row" style={{ gap: 6 }}><strong>{h.reference}</strong><span className="pill">{abbr(h.editionId)}</span></div><div><Highlighted marked={h.marked} /></div></div>
        <div className="row" style={{ gap: 4 }}>
          <Button size="sm" onClick={() => onOpen(h)} title={t('bible.action.openChapter')} aria-label={t('bible.action.openChapter')}>↗</Button>
          <Button size="sm" onClick={() => onPreview(h.editionId, h.reference)}>{t('bible.action.preview')}</Button>
          <Button size="sm" variant="live" onClick={() => onProject(h.editionId, h.reference)}>{t('bible.action.project')}</Button>
        </div>
      </div>)}
    </div>}
  </div>;
}

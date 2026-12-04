import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseReference, formatReference, type Verse } from '@eyamba/shared';
import { useT } from '../i18n/index.js';
import { Button, Panel, Badge, Empty, toast, Spinner } from '../components/ui.js';
import { ProjectionPanel } from '../components/panels/ProjectionPanel.js';
import { get, post, put, del, ApiError } from '../lib/api.js';
import { wsClient } from '../lib/ws.js';
import { useSlice } from '../lib/store.js';
import { useSession, can } from '../lib/session.js';
import { BookNav } from '../components/bible/BookNav.js';
import { VerseList, type Selection } from '../components/bible/VerseList.js';
import { SearchResults } from '../components/bible/SearchResults.js';
import { SidePanels } from '../components/bible/SidePanels.js';
import { EditionsManager } from '../components/bible/EditionsManager.js';
import { AttributionLine, RightsBadge } from '../components/bible/RightsBadge.js';
import { refString, isInstalled, type BiblesResponse, type BookSummary, type ChapterSummary, type EditionInfo, type Favorite, type HistoryItem, type LastProjected, type PreparedItem, type ProjectResult, type SearchResponse, type VersesResponse } from '../components/bible/types.js';

const LS = { primary: 'eyamba.bible.primary', secondary: 'eyamba.bible.secondary', layout: 'eyamba.bible.layout' };

/**
 * Vue Bible (régie) : recherche unique (référence ou mots), navigation livre → chapitre → versets, comparaison,
 * aperçu / projection, favoris, historique, liste préparée, gestion des éditions et des droits.
 * Raccourcis : Entrée = aperçu, Ctrl/Cmd+Entrée = projeter, ← → = verset précédent / suivant.
 */
export function BibleView(_props: { id?: string; tab?: string }) {
  const { t, locale } = useT(); const session = useSession();
  const canImport = can(session, 'bibles.import'); const canProject = can(session, 'projection.control');
  const slice = useSlice<EditionInfo[]>('bibles');
  const [info, setInfo] = useState<BiblesResponse | null>(null);
  const editions = useMemo(() => slice ?? info?.editions ?? [], [slice, info]);
  const installed = useMemo(() => editions.filter(isInstalled), [editions]);
  const [primaryId, setPrimaryId] = useState(() => localStorage.getItem(LS.primary) ?? '');
  const [secondaryId, setSecondaryId] = useState(() => localStorage.getItem(LS.secondary) ?? '');
  const [layout, setLayout] = useState<'side' | 'stacked'>(() => (localStorage.getItem(LS.layout) as 'side' | 'stacked') || 'side');
  const primary = editions.find((e) => e.id === primaryId); const secondary = editions.find((e) => e.id === secondaryId && isInstalled(e) && e.id !== primaryId);
  const [books, setBooks] = useState<BookSummary[]>([]); const [bookId, setBookId] = useState<string>(); const [chapters, setChapters] = useState<ChapterSummary[]>([]); const [chapter, setChapter] = useState<number>();
  const [verses, setVerses] = useState<Verse[]>([]); const [secVerses, setSecVerses] = useState<Verse[]>([]); const [sel, setSel] = useState<Selection | null>(null); const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState(''); const [mode, setMode] = useState<'browse' | 'search'>('browse'); const [search, setSearch] = useState<SearchResponse | null>(null);
  const [prepared, setPrepared] = useState<PreparedItem[]>([]); const [scope, setScope] = useState<'user' | 'global'>('user'); const [favorites, setFavorites] = useState<Favorite[]>([]); const [history, setHistory] = useState<HistoryItem[]>([]);
  const [last, setLast] = useState<LastProjected | undefined>(); const [manage, setManage] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  /* ---------- chargements ---------- */
  const loadInfo = useCallback(async () => { try { const r = await get<BiblesResponse>('/bibles'); setInfo(r); setLast(r.last); } catch (e) { toast((e as Error).message, 'err'); } }, []);
  const loadSide = useCallback(async (sc = scope) => { try { const [p, f, h] = await Promise.all([get<{ items: PreparedItem[] }>(`/bibles/prepared?scope=${sc}`), get<Favorite[]>('/bibles/favorites'), get<HistoryItem[]>('/bibles/history')]); setPrepared(p.items); setFavorites(f); setHistory(h); } catch (e) { toast((e as Error).message, 'err'); } }, [scope]);
  useEffect(() => { void loadInfo(); void loadSide(); }, [loadInfo, loadSide]);
  useEffect(() => wsClient.onEvent('bible.projected', (p) => { setLast(p as LastProjected); void get<HistoryItem[]>('/bibles/history').then(setHistory).catch(() => undefined); }), []);
  // édition principale par défaut : la première installée
  useEffect(() => { if (installed.length && !installed.some((e) => e.id === primaryId)) setPrimaryId(installed[0].id); }, [installed, primaryId]);
  useEffect(() => { localStorage.setItem(LS.primary, primaryId); localStorage.setItem(LS.secondary, secondaryId); localStorage.setItem(LS.layout, layout); }, [primaryId, secondaryId, layout]);
  useEffect(() => { // livres de l'édition principale
    if (!primary || !isInstalled(primary)) { setBooks([]); return; }
    get<BookSummary[]>(`/bibles/${encodeURIComponent(primary.id)}/books`).then((b) => { setBooks(b); if (bookId && !b.some((x) => x.bookId === bookId)) { setBookId(undefined); setChapter(undefined); setVerses([]); } }).catch((e) => toast((e as Error).message, 'err'));
  }, [primary?.id, primary?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!primary || !bookId) { setChapters([]); return; } get<ChapterSummary[]>(`/bibles/${encodeURIComponent(primary.id)}/chapters/${bookId}`).then(setChapters).catch(() => setChapters([])); }, [primary?.id, bookId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // versets du chapitre (édition principale + secondaire)
    if (!primary || !bookId || !chapter) { setVerses([]); setSecVerses([]); return; }
    let alive = true; setLoading(true);
    const ref = encodeURIComponent(refString(bookId, chapter));
    Promise.all([get<VersesResponse>(`/bibles/${encodeURIComponent(primary.id)}/verses?ref=${ref}`), secondary ? get<VersesResponse>(`/bibles/${encodeURIComponent(secondary.id)}/verses?ref=${ref}`).catch(() => ({ verses: [] as Verse[] })) : Promise.resolve({ verses: [] as Verse[] })])
      .then(([a, b]) => { if (!alive) return; setVerses(a.verses); setSecVerses(b.verses); }).catch((e) => toast((e as Error).message, 'err')).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [primary?.id, secondary?.id, bookId, chapter]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- projection ---------- */
  const run = useCallback(async (editionId: string, ref: string, go: boolean, secondaryEditionId?: string) => {
    if (!editionId) { toast(t('bible.error.noEdition'), 'err'); return; }
    try {
      const r = await wsClient.command<ProjectResult>('bible.project', { editionId, ref, secondaryEditionId: secondaryEditionId ?? (secondary?.id), go });
      for (const w of r.warnings) toast(t('bible.projected.warning', { msg: w }), 'warn');
      setLast(r.last);
    } catch (e) { toast((e as Error).message, 'err'); }
  }, [secondary?.id, t]);
  const currentRef = (): string | undefined => bookId && chapter && sel ? refString(bookId, chapter, sel.start, sel.end) : undefined;
  const previewSel = (go = false) => { const r = currentRef(); if (!r || !primary) { toast(t('bible.error.selectVerse'), 'warn'); return; } void run(primary.id, r, go); };
  const step = async (dir: 'next' | 'prev') => { try { const r = await wsClient.command<ProjectResult>(`bible.${dir}`, {}); setLast(r.last); for (const w of r.warnings) toast(w, 'warn'); } catch (e) { toast((e as Error).message, 'err'); } };
  const goTo = useCallback((editionId: string, ref: { bookId: string; chapter: number; verseStart?: number; verseEnd?: number }) => { if (editionId !== primaryId && installed.some((e) => e.id === editionId)) setPrimaryId(editionId); setMode('browse'); setBookId(ref.bookId); setChapter(ref.chapter); setSel(ref.verseStart ? { start: ref.verseStart, end: ref.verseEnd ?? ref.verseStart } : null); }, [primaryId, installed]);
  useEffect(() => { if (last && last.editionId === primaryId && last.bookId === bookId && last.chapter === chapter) setSel({ start: last.verse, end: last.verseEnd ?? last.verse }); }, [last]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- recherche ---------- */
  const submitSearch = async (go: boolean) => {
    const q = query.trim(); if (!q) return;
    const ref = parseReference(q);
    if (ref && primary) { goTo(primary.id, ref); if (ref.verseStart) void run(primary.id, q, go); return; }
    try { const r = await get<SearchResponse>(`/verses/search?q=${encodeURIComponent(q)}${primary ? `&edition=${encodeURIComponent(primary.id)}` : ''}&limit=100`); setSearch(r); setMode('search'); } catch (e) { toast((e as Error).message, 'err'); }
  };
  useEffect(() => { // raccourcis globaux (hors champs de saisie)
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.key === 'Enter') { e.preventDefault(); previewSel(e.ctrlKey || e.metaKey); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); void step('next'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); void step('prev'); }
      else if (e.key === '/' ) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }); // dépend de l'état courant : réabonné à chaque rendu (léger)

  /* ---------- favoris, liste préparée ---------- */
  const savePrepared = async (items: PreparedItem[]) => { setPrepared(items); try { await put('/bibles/prepared', { scope, items }); } catch (e) { toast((e as Error).message, 'err'); } };
  const addPrepared = () => { const r = currentRef(); if (!r || !primary) { toast(t('bible.error.selectVerse'), 'warn'); return; } const label = formatReference({ bookId: bookId!, chapter: chapter!, verseStart: sel!.start, verseEnd: sel!.end, raw: r }, locale); void savePrepared([...prepared, { id: crypto.randomUUID(), ref: r, editionId: primary.id, secondaryEditionId: secondary?.id, label }]); };
  const addFavorite = async () => { const r = currentRef(); if (!r || !primary) { toast(t('bible.error.selectVerse'), 'warn'); return; } try { await post('/bibles/favorites', { reference: r, editionId: primary.id }); setFavorites(await get<Favorite[]>('/bibles/favorites')); } catch (e) { toast((e as Error).message, 'err'); } };
  const removeFavorite = async (id: string) => { try { await del(`/bibles/favorites/${id}`); setFavorites((f) => f.filter((x) => x.id !== id)); } catch (e) { toast((e as Error).message, 'err'); } };
  const changeScope = (s: 'user' | 'global') => { setScope(s); void loadSide(s); };
  const selectVerse = (v: number, extend: boolean) => setSel((s) => extend && s ? { start: Math.min(s.start, v), end: Math.max(s.end, v) } : { start: v, end: v });
  const bookName = (id?: string) => books.find((b) => b.bookId === id)?.name ?? id ?? '';
  const selLabel = sel && bookId && chapter ? formatReference({ bookId, chapter, verseStart: sel.start, verseEnd: sel.end, raw: '' }, locale) : '';

  return <div className="col" style={{ gap: 12 }}>
    <div className="page-head">
      <h1>{t('bible.title')}</h1>
      {last?.reference && <Badge kind="live">{t('bible.side.lastProjected')} : {last.reference}</Badge>}
      <span className="right dim small">{t('bible.search.hint')}</span>
    </div>
    <div className="row wrap">
      <input ref={searchRef} className="grow" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('bible.search.placeholder')} aria-label={t('bible.search.placeholder')}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submitSearch(e.ctrlKey || e.metaKey); } else if (e.key === 'Escape') { setMode('browse'); } }} />
      <Button onClick={() => void submitSearch(false)}>{t('common.action.search')}</Button>
      <select value={primaryId} onChange={(e) => setPrimaryId(e.target.value)} style={{ width: 'auto' }} aria-label={t('bible.edition.primary')} title={t('bible.edition.primary')}>
        {installed.length === 0 && <option value="">{t('bible.edition.none')}</option>}
        {installed.map((e) => <option key={e.id} value={e.id}>{e.abbreviation} — {e.title}{e.isDemo ? ` (${t('bible.edition.demo')})` : ''}</option>)}
      </select>
      <select value={secondary?.id ?? ''} onChange={(e) => setSecondaryId(e.target.value)} style={{ width: 'auto' }} aria-label={t('bible.edition.secondary')} title={t('bible.edition.secondary')}>
        <option value="">{t('bible.edition.secondary')} : {t('bible.edition.none')}</option>
        {installed.filter((e) => e.id !== primaryId).map((e) => <option key={e.id} value={e.id}>{e.abbreviation} — {e.title}</option>)}
      </select>
      {secondary && <Button size="sm" onClick={() => setLayout(layout === 'side' ? 'stacked' : 'side')}>{layout === 'side' ? t('bible.layout.side') : t('bible.layout.stacked')} ⇄</Button>}
      <Button onClick={() => setManage(true)}>{t('bible.edition.manage')}</Button>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: '240px minmax(0, 1fr) 380px', gap: 12, alignItems: 'start' }}>
      <Panel tight>
        {installed.length === 0 ? <Empty>{t('bible.edition.noneInstalled')}</Empty> : <BookNav books={books} bookId={bookId} chapters={chapters} chapter={chapter} onBook={(id) => { setBookId(id); setChapter(undefined); setSel(null); setMode('browse'); }} onChapter={(c) => { setChapter(c); setSel(null); setMode('browse'); }} />}
      </Panel>

      <Panel tight>
        {mode === 'search' && search ? <SearchResults query={query} data={search} editions={editions}
          onOpen={(h) => goTo(h.editionId, { bookId: h.bookId, chapter: h.chapter, verseStart: h.verse })}
          onPreview={(eid, ref) => void run(eid, ref, false)} onProject={(eid, ref) => void run(eid, ref, true)} /> : <>
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <strong className="grow">{bookId && chapter ? `${bookName(bookId)} ${chapter}` : t('bible.nav.verses')}{selLabel ? <span className="muted"> · {selLabel}</span> : ''}</strong>
            <span className="dim small">{t('bible.nav.rangeHint')}</span>
          </div>
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <Button variant="primary" onClick={() => previewSel(false)} disabled={!sel || !canProject} title={t('common.key.enter')}>{t('bible.action.preview')}</Button>
            <Button variant="live" onClick={() => previewSel(true)} disabled={!sel || !canProject} title={t('common.key.ctrlEnter')}>{t('bible.action.project')} ▶</Button>
            <Button onClick={() => void step('prev')} disabled={!last || !canProject} title="←">◀ {t('bible.action.prev')}</Button>
            <Button onClick={() => void step('next')} disabled={!last || !canProject} title="→">{t('bible.action.next')} ▶</Button>
            <Button onClick={() => void addFavorite()} disabled={!sel}>☆ {t('bible.action.favorite')}</Button>
            <Button onClick={addPrepared} disabled={!sel}>＋ {t('bible.action.addPrepared')}</Button>
          </div>
          {loading ? <Spinner /> : !bookId ? <Empty>{t('bible.nav.selectBook')}</Empty> : !chapter ? <Empty>{t('bible.nav.selectChapter')}</Empty>
            : <div style={{ maxHeight: '58vh', overflow: 'auto' }}><VerseList verses={verses} secondary={secondary ? secVerses : undefined} secondaryEdition={secondary} layout={layout} selection={sel} lastVerse={last && last.editionId === primary?.id && last.bookId === bookId && last.chapter === chapter ? last.verse : undefined} onSelect={selectVerse} onPreview={(v) => { setSel({ start: v, end: v }); if (primary && bookId && chapter) void run(primary.id, refString(bookId, chapter, v), false); }} /></div>}
          {primary && <div className="col" style={{ marginTop: 10, gap: 4 }}>
            <AttributionLine edition={primary} />
            {secondary && <AttributionLine edition={secondary} />}
          </div>}
        </>}
      </Panel>

      <div className="col">
        <Panel tight><ProjectionPanel compact /></Panel>
        <Panel tight>
          <SidePanels editions={editions} prepared={prepared} scope={scope} onScope={changeScope} onPreparedChange={(items) => void savePrepared(items)} favorites={favorites} onRemoveFavorite={(id) => void removeFavorite(id)}
            history={history} onClearHistory={() => { void del('/bibles/history').then(() => setHistory([])).catch((e: ApiError) => toast(e.message, 'err')); }}
            onPreview={(eid, ref, sec) => void run(eid, ref, false, sec)} onProject={(eid, ref, sec) => void run(eid, ref, true, sec)} canShare={canProject} />
        </Panel>
        {primary && <div className="row wrap small"><RightsBadge edition={primary} /><span className="dim">{t('bible.rights.license')} : {primary.license || '—'}</span></div>}
      </div>
    </div>

    <EditionsManager open={manage} onClose={() => setManage(false)} editions={editions} canImport={canImport} maxImportBytes={info?.maxImportBytes ?? 64 * 1048576} importDir={info?.importDir ?? ''} onChanged={() => void loadInfo()} />
  </div>;
}

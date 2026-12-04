import React, { useEffect, useState } from 'react';
import { get, post } from '../../lib/api.js';
import { Badge, Button, Modal, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import type { SongSummary } from './types.js';

/** Recherche instantanée (FTS serveur, anti-rebond 150 ms) avec filtres langue / étiquette / favoris. */
export function useSongSearch() {
  const [q, setQ] = useState(''); const [language, setLanguage] = useState(''); const [tag, setTag] = useState(''); const [favorite, setFavorite] = useState(false);
  const [songs, setSongs] = useState<SongSummary[]>([]); const [loading, setLoading] = useState(false); const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true; setLoading(true);
    const timer = setTimeout(() => {
      const p = new URLSearchParams(); if (q.trim()) p.set('q', q.trim()); if (language) p.set('language', language); if (tag) p.set('tag', tag); if (favorite) p.set('favorite', '1');
      get<SongSummary[]>(`/songs?${p}`).then((r) => { if (alive) { setSongs(r); setLoading(false); } }).catch((e) => { if (alive) { toast((e as Error).message, 'err'); setLoading(false); } });
    }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, language, tag, favorite, n]);
  return { q, setQ, language, setLanguage, tag, setTag, favorite, setFavorite, songs, loading, reload: () => setN((x) => x + 1) };
}

export function SongFilters({ s, tags }: { s: ReturnType<typeof useSongSearch>; tags: string[] }) {
  const { t } = useT(); const languages = [...new Set(s.songs.map((x) => x.language))].sort();
  return <div className="col">
    <input type="search" placeholder={t('songs.search')} value={s.q} onChange={(e) => s.setQ(e.target.value)} aria-label={t('songs.search')} autoFocus />
    <div className="row wrap">
      <select value={s.language} onChange={(e) => s.setLanguage(e.target.value)} style={{ width: 'auto' }} aria-label={t('songs.meta.language')}><option value="">{t('songs.filter.all')}</option>{['fr', 'en', 'ln', 'sw', 'kg', 'lu', ...languages].filter((v, i, a) => a.indexOf(v) === i).map((l) => <option key={l} value={l}>{l}</option>)}</select>
      <select value={s.tag} onChange={(e) => s.setTag(e.target.value)} style={{ width: 'auto' }} aria-label={t('songs.meta.tags')}><option value="">{t('songs.filter.tag')}</option>{tags.map((x) => <option key={x} value={x}>{x}</option>)}</select>
      <Button size="sm" className={s.favorite ? 'primary' : ''} onClick={() => s.setFavorite(!s.favorite)} aria-pressed={s.favorite}>★ {t('songs.filter.favorites')}</Button>
      <span className="dim small right">{s.loading ? '…' : t('songs.count', { n: s.songs.length })}</span>
    </div>
  </div>;
}

export function SongList({ songs, selectedId, onSelect, onToggleFavorite, compact }: { songs: SongSummary[]; selectedId?: string; onSelect: (s: SongSummary) => void; onToggleFavorite?: (s: SongSummary) => void; compact?: boolean }) {
  const { t } = useT();
  if (!songs.length) return <div className="empty">{t('songs.none')}</div>;
  return <div className="list" style={{ maxHeight: compact ? 360 : 'calc(100vh - 290px)', overflow: 'auto' }}>
    {songs.map((s) => <div key={s.id} className={`list-item ${s.id === selectedId ? 'active' : ''}`} onClick={() => onSelect(s)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onSelect(s); }}>
      {onToggleFavorite && <button type="button" className="btn ghost sm" aria-label={s.favorite ? t('songs.favorite.remove') : t('songs.favorite.add')} aria-pressed={s.favorite} onClick={(e) => { e.stopPropagation(); onToggleFavorite(s); }} style={{ color: s.favorite ? 'var(--accent)' : 'var(--fg-dim)' }}>{s.favorite ? '★' : '☆'}</button>}
      <div className="grow" style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}{s.translationOf && <span className="pill" style={{ marginLeft: 6 }}>⇄</span>}</div>
        <div className="dim small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[s.author, s.firstLine].filter(Boolean).join(' · ')}</div>
      </div>
      <span className="pill">{s.language}</span>
      {!compact && s.tags.slice(0, 2).map((x) => <span key={x} className="pill">{x}</span>)}
      {s.rightsStatus === 'unknown' && !compact && <Badge kind="warn">?</Badge>}
    </div>)}
  </div>;
}

/** Fenêtre de sélection d'un chant (utilisée par le conducteur de culte et les listes). */
export function SongPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: SongSummary) => void }) {
  const { t } = useT(); const s = useSongSearch(); const tags = useLoad(() => get<string[]>('/songs/tags'), [open]);
  return <Modal open={open} onClose={onClose} title={t('songs.picker.title')} wide>
    <SongFilters s={s} tags={tags.data ?? []} />
    <div style={{ marginTop: 10 }}><SongList songs={s.songs} onSelect={(x) => { onPick(x); onClose(); }} compact /></div>
  </Modal>;
}

export async function toggleFavorite(s: SongSummary): Promise<boolean> { const r = await post<{ favorite: boolean }>(`/songs/${s.id}/favorite`, { favorite: !s.favorite }); return r.favorite; }

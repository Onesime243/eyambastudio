import React, { useEffect, useState } from 'react';
import { get } from '../lib/api.js';
import { useHashRoute, navigate } from '../lib/router.js';
import { useT } from '../i18n/index.js';
import { Button, Panel, Spinner, ErrorText, Empty, toast, useLoad } from '../components/ui.js';
import { SongFilters, SongList, useSongSearch, toggleFavorite } from '../components/songs/SongLibrary.js';
import { SongEditor } from '../components/songs/SongEditor.js';
import { SongLive } from '../components/songs/SongLive.js';
import { SongImport } from '../components/songs/SongImport.js';
import { Playlists, UsageReport } from '../components/songs/Playlists.js';
import type { SongDetail } from '../components/songs/types.js';

/**
 * Vue Chants : bibliothèque (gauche) + zone de travail (droite).
 * Routes : #/songs · #/songs/new · #/songs/import · #/songs/playlists · #/songs/usage · #/songs/<id> (projection) · #/songs/<id>/edit
 */
export function SongsView({ id }: { id?: string; tab?: string }) {
  const { t } = useT(); const { parts } = useHashRoute(); const sub = parts[2];
  const search = useSongSearch(); const tags = useLoad(() => get<string[]>('/songs/tags'), [search.songs.length]);
  const special = id === 'new' || id === 'import' || id === 'playlists' || id === 'usage';
  const [song, setSong] = useState<SongDetail | null>(null); const [err, setErr] = useState<unknown>(null); const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!id || special) { setSong(null); return; }
    let alive = true; setLoading(true); setErr(null);
    get<SongDetail>(`/songs/${id}`).then((s) => { if (alive) { setSong(s); setLoading(false); } }).catch((e) => { if (alive) { setErr(e); setLoading(false); } });
    return () => { alive = false; };
  }, [id, special]);

  const nav = (p: string) => <Button size="sm" className={location.hash === `#${p}` ? 'primary' : ''} onClick={() => navigate(p)}>{t(`songs.${p.split('/')[2] ?? 'library'}`)}</Button>;
  const right = (() => {
    if (id === 'new') return <SongEditor song={null} onSaved={(s) => { search.reload(); navigate(`/songs/${s.id}`); }} />;
    if (id === 'import') return <SongImport />;
    if (id === 'playlists') return <Playlists />;
    if (id === 'usage') return <UsageReport />;
    if (loading) return <Spinner />; if (err) return <ErrorText error={err} />;
    if (!song) return <Empty>{t('songs.none')}</Empty>;
    if (sub === 'edit') return <SongEditor song={song} onSaved={(s) => { setSong(s); search.reload(); }} />;
    return <SongLive song={song} />;
  })();

  return <div>
    <div className="page-head"><h1>{t('songs.title')}</h1>
      <span className="row wrap" style={{ marginLeft: 12 }}>{nav('/songs/new')}{nav('/songs/import')}{nav('/songs/playlists')}{nav('/songs/usage')}</span>
      {song && !special && <span className="right row">
        <strong>{song.title}</strong>{song.author && <span className="muted small">· {song.author}</span>}
        <Button size="sm" className={sub !== 'edit' ? 'primary' : ''} onClick={() => navigate(`/songs/${song.id}`)}>{t('songs.live')}</Button>
        <Button size="sm" className={sub === 'edit' ? 'primary' : ''} onClick={() => navigate(`/songs/${song.id}/edit`)}>{t('songs.edit')}</Button>
      </span>}
    </div>
    <div className="grid" style={{ gridTemplateColumns: 'minmax(260px, 340px) 1fr' }}>
      <Panel title={t('songs.library')}>
        <SongFilters s={search} tags={tags.data ?? []} />
        <div style={{ marginTop: 8 }}><SongList songs={search.songs} selectedId={song?.id} onSelect={(s) => navigate(`/songs/${s.id}`)} onToggleFavorite={(s) => toggleFavorite(s).then(() => search.reload()).catch((e) => toast((e as Error).message, 'err'))} /></div>
      </Panel>
      <div>{right}</div>
    </div>
  </div>;
}

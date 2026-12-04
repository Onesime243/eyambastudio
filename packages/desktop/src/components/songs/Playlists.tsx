import React, { useState } from 'react';
import { get, post, put, del } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import { Button, ConfirmButton, Empty, Field, Panel, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { SongPicker } from './SongLibrary.js';
import { downloadFile, type Playlist, type SongSummary, type UsageRow } from './types.js';

/** Listes de lecture : création, ajout depuis la bibliothèque, réordonnancement ↑↓, ouverture d'un chant en mode projection. */
export function Playlists() {
  const { t } = useT();
  const lists = useLoad(() => get<Playlist[]>('/songs/playlists')); const songs = useLoad(() => get<SongSummary[]>('/songs?limit=2000'));
  const [sel, setSel] = useState<string | null>(null); const [name, setName] = useState(''); const [picker, setPicker] = useState(false);
  const current = lists.data?.find((p) => p.id === sel) ?? null; const byId = new Map((songs.data ?? []).map((s) => [s.id, s]));
  const save = async (p: Playlist, patch: Partial<Playlist>) => { try { await put(`/songs/playlists/${p.id}`, { name: patch.name ?? p.name, songIds: patch.songIds ?? p.songIds }); lists.reload(); } catch (e) { toast((e as Error).message, 'err'); } };
  const move = (p: Playlist, i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= p.songIds.length) return; const ids = [...p.songIds]; [ids[i], ids[j]] = [ids[j], ids[i]]; void save(p, { songIds: ids }); };
  return <div className="grid cols-2">
    <Panel title={t('songs.playlists')}>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; try { const p = await post<Playlist>('/songs/playlists', { name: name.trim(), songIds: [] }); setName(''); lists.reload(); setSel(p.id); } catch (e2) { toast((e2 as Error).message, 'err'); } }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('songs.playlist.name')} aria-label={t('songs.playlist.name')} /><Button type="submit" variant="primary">+ {t('songs.playlist.new')}</Button>
      </form>
      <div className="list" style={{ marginTop: 10 }}>
        {(lists.data ?? []).map((p) => <div key={p.id} className={`list-item ${p.id === sel ? 'active' : ''}`} onClick={() => setSel(p.id)}><span className="grow">{p.name}</span><span className="dim small">{t('songs.playlist.songs', { n: p.songIds.length })}</span></div>)}
        {lists.data?.length === 0 && <Empty />}
      </div>
    </Panel>
    <Panel title={current?.name ?? '—'} actions={current && <span className="row">
      <Button size="sm" onClick={() => setPicker(true)}>+ {t('songs.playlist.add')}</Button>
      <ConfirmButton label={t('songs.playlist.delete')} message={t('songs.playlist.delete.confirm')} onConfirm={async () => { await del(`/songs/playlists/${current.id}`); setSel(null); lists.reload(); }} />
    </span>}>
      {!current ? <Empty /> : <>
        <Field label={t('songs.playlist.name')}><input value={current.name} onChange={(e) => save(current, { name: e.target.value })} /></Field>
        {current.songIds.length === 0 ? <div className="empty" style={{ marginTop: 8 }}>{t('songs.playlist.empty')}</div> : <div className="list" style={{ marginTop: 8 }}>
          {current.songIds.map((id, i) => { const s = byId.get(id); return <div key={`${id}-${i}`} className="list-item" onClick={() => navigate(`/songs/${id}`)}>
            <span className="pill">{i + 1}</span><span className="grow">{s?.title ?? id}<span className="dim small"> {s?.author ? `· ${s.author}` : ''}</span></span>
            <Button size="sm" className="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); move(current, i, -1); }} disabled={i === 0} aria-label={t('songs.section.up')} title={t('songs.section.up')}>↑</Button>
            <Button size="sm" className="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); move(current, i, 1); }} disabled={i === current.songIds.length - 1} aria-label={t('songs.section.down')} title={t('songs.section.down')}>↓</Button>
            <Button size="sm" className="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); void save(current, { songIds: current.songIds.filter((_, k) => k !== i) }); }} aria-label={t('songs.section.remove')} title={t('songs.section.remove')}>✕</Button>
          </div>; })}
        </div>}
      </>}
      <SongPicker open={picker} onClose={() => setPicker(false)} onPick={(s) => { if (current) void save(current, { songIds: [...current.songIds, s.id] }); }} />
    </Panel>
  </div>;
}

/** Rapport d'utilisation des chants (licences) : période, tableau, export CSV. */
export function UsageReport() {
  const { t } = useT(); const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)); const [to, setTo] = useState(today);
  const rows = useLoad(() => get<UsageRow[]>(`/songs/usage?from=${from}&to=${to}`), [from, to]);
  return <Panel title={t('songs.usage.title')} actions={<span className="row">
    <label className="row small">{t('songs.usage.from')} <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 'auto' }} /></label>
    <label className="row small">{t('songs.usage.to')} <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 'auto' }} /></label>
    <Button variant="primary" size="sm" onClick={() => downloadFile(`/songs/usage/export?from=${from}&to=${to}`, `${t('songs.usage.file')}-${from}-${to}.csv`).catch((e) => toast((e as Error).message, 'err'))}>{t('songs.usage.export')}</Button>
  </span>}>
    {rows.data?.length === 0 ? <div className="empty">{t('songs.usage.none')}</div> : <table className="tbl"><thead><tr><th>{t('songs.usage.date')}</th><th>{t('songs.meta.title')}</th><th>{t('songs.meta.author')}</th><th>{t('songs.meta.license')}</th><th>{t('songs.usage.context')}</th><th>{t('songs.usage.service')}</th></tr></thead>
      <tbody>{(rows.data ?? []).map((r, i) => <tr key={i}><td className="mono small">{r.at.replace('T', ' ').slice(0, 16)}</td><td>{r.title}</td><td>{r.author ?? ''}</td><td>{r.licenseNumber ?? <span className="dim">—</span>}</td><td><span className="pill">{r.context}</span></td><td>{r.serviceTitle ?? ''}</td></tr>)}</tbody></table>}
  </Panel>;
}

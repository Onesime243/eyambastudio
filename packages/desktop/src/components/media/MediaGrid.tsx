import React, { useState } from 'react';
import { del, put } from '../../lib/api.js';
import { wsClient } from '../../lib/ws.js';
import { Badge, Button, ConfirmButton, Field, Modal, toast } from '../ui.js';
import { useT, t as tr } from '../../i18n/index.js';
import type { MediaAsset } from '@eyamba/shared';

/** Média tel que renvoyé par l'API (étiquettes et URL de fichier en plus du domaine partagé). */
export interface MediaAssetFull extends MediaAsset { tags: string[]; url: string }
export const fmtBytes = (n: number): string => { const u = tr('common.unit.bytes').split('|'); return n >= 1e9 ? `${(n / 1e9).toFixed(2)} ${u[3]}` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} ${u[2]}` : `${Math.round(n / 1e3)} ${u[1]}`; };
const ICON: Record<MediaAsset['kind'], string> = { image: '▣', video: '▶', audio: '♫', other: '▢' };

/** Miniature : l'image elle-même (redimensionnée par le navigateur) ; icône pour vidéo/audio/autre. */
export function MediaThumb({ m, height = 120 }: { m: MediaAssetFull; height?: number }) {
  return <div style={{ height, background: '#000', borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
    {m.kind === 'image' ? <img src={m.url} alt={m.filename} loading="lazy" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <span style={{ fontSize: 40, color: 'var(--fg-dim)' }} aria-hidden>{ICON[m.kind]}</span>}
  </div>;
}

export function MediaCard({ m, onChanged, onPick, pickLabel }: { m: MediaAssetFull; onChanged?: () => void; onPick?: (m: MediaAssetFull) => void; pickLabel?: string }) {
  const { t } = useT(); const [preview, setPreview] = useState(false); const [edit, setEdit] = useState(false); const [tags, setTags] = useState(m.tags.join(', ')); const [filename, setFilename] = useState(m.filename);
  const projectable = m.kind === 'image' || m.kind === 'video';
  const projectPreview = () => wsClient.command('projection.setPreview', m.kind === 'image' ? { kind: 'image', assetId: m.id, url: m.url } : { kind: 'video', assetId: m.id, url: m.url, loop: false }).then(() => toast(t('media.projected'), 'ok')).catch((e) => toast((e as Error).message, 'err'));
  return <div className="panel tight">
    <div onClick={() => setPreview(true)} style={{ cursor: 'zoom-in' }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setPreview(true); }}><MediaThumb m={m} /></div>
    <div style={{ marginTop: 6, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.filename}>{m.filename}</div>
    <div className="dim small">{t(`media.kind.${m.kind}`)} · {fmtBytes(m.sizeBytes)}{m.width ? ` · ${m.width}×${m.height}` : ''}{m.kind === 'video' ? ` · ${t('media.duration')} ${m.durationSec ?? t('media.duration.unknown')}` : ''}</div>
    <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>{m.tags.map((x) => <span key={x} className="pill">{x}</span>)}</div>
    <div className="row wrap" style={{ marginTop: 6, gap: 4 }}>
      {onPick ? <Button size="sm" variant="primary" onClick={() => onPick(m)} disabled={!projectable}>{pickLabel}</Button> : <>
        <Button size="sm" onClick={projectPreview} disabled={!projectable} title={projectable ? '' : t('media.notProjectable')}>{t('media.projectPreview')}</Button>
        <Button size="sm" onClick={() => setEdit(true)}>{t('media.edit')}</Button>
        <ConfirmButton label={t('media.delete')} message={`${m.filename} — ${t('media.delete.confirm')}`} irreversible onConfirm={async () => { await del(`/media/${m.id}`); toast(t('media.deleted'), 'ok'); onChanged?.(); }} />
      </>}
    </div>
    <Modal open={preview} onClose={() => setPreview(false)} title={m.filename} wide>
      <div style={{ background: '#000', borderRadius: 6, display: 'flex', justifyContent: 'center', maxHeight: '70vh' }}>
        {m.kind === 'image' && <img src={m.url} alt={m.filename} style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} />}
        {m.kind === 'video' && <video src={m.url} controls style={{ maxWidth: '100%', maxHeight: '70vh' }} />}
        {m.kind === 'audio' && <audio src={m.url} controls style={{ width: '100%', margin: 20 }} />}
        {m.kind === 'other' && <div className="empty">{m.mime}</div>}
      </div>
      <div className="row wrap small muted" style={{ marginTop: 8 }}><span>{t('media.size')} : {fmtBytes(m.sizeBytes)}</span>{m.width && <span>{t('media.dimensions')} : {m.width}×{m.height}</span>}<span>{t('media.added')} : {m.createdAt.slice(0, 16).replace('T', ' ')}</span><Badge kind="info">{m.mime}</Badge></div>
    </Modal>
    <Modal open={edit} onClose={() => setEdit(false)} title={t('media.edit')} footer={<><Button onClick={() => setEdit(false)}>{t('common.action.cancel')}</Button><Button variant="primary" onClick={async () => { try { await put(`/media/${m.id}`, { tags: tags.split(',').map((x) => x.trim()).filter(Boolean), filename: filename.trim() || m.filename }); setEdit(false); onChanged?.(); } catch (e) { toast((e as Error).message, 'err'); } }}>{t('common.action.save')}</Button></>}>
      <div className="col"><Field label={t('media.filename')}><input value={filename} onChange={(e) => setFilename(e.target.value)} /></Field><Field label={t('media.tags')}><input value={tags} onChange={(e) => setTags(e.target.value)} /></Field></div>
    </Modal>
  </div>;
}

/** Filtres client (type, étiquette, nom) sur la tranche d'état `media`. */
export function filterMedia(list: MediaAssetFull[], f: { kind?: string; tag?: string; q?: string }): MediaAssetFull[] {
  const q = (f.q ?? '').trim().toLowerCase();
  return list.filter((m) => (!f.kind || m.kind === f.kind) && (!f.tag || m.tags.includes(f.tag)) && (!q || m.filename.toLowerCase().includes(q)));
}

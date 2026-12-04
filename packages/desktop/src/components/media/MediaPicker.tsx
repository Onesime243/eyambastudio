import React, { useState } from 'react';
import { useSlice } from '../../lib/store.js';
import { Modal } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { MediaCard, filterMedia, type MediaAssetFull } from './MediaGrid.js';

/** Fenêtre de sélection d'un média projetable (image ou vidéo) depuis la tranche d'état `media`. */
export function MediaPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (m: MediaAssetFull) => void }) {
  const { t } = useT(); const all = useSlice<MediaAssetFull[]>('media') ?? []; const [q, setQ] = useState(''); const [kind, setKind] = useState('');
  const list = filterMedia(all, { q, kind }).filter((m) => m.kind === 'image' || m.kind === 'video');
  return <Modal open={open} onClose={onClose} title={t('media.picker.title')} wide>
    <div className="row" style={{ marginBottom: 10 }}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('media.search')} aria-label={t('media.search')} />
      <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}><option value="">{t('media.filter.kind')}</option><option value="image">{t('media.kind.image')}</option><option value="video">{t('media.kind.video')}</option></select>
    </div>
    {list.length === 0 ? <div className="empty">{t('media.none')}</div> : <div className="grid cols-4" style={{ maxHeight: '60vh', overflow: 'auto' }}>{list.map((m) => <MediaCard key={m.id} m={m} onPick={(x) => { onPick(x); onClose(); }} pickLabel={t('media.picker.pick')} />)}</div>}
  </Modal>;
}

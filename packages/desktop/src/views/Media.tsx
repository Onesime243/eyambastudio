import React, { useState } from 'react';
import { useT } from '../i18n/index.js';
import { useSlice, store } from '../lib/store.js';
import { get } from '../lib/api.js';
import { Panel } from '../components/ui.js';
import { MediaUpload } from '../components/media/MediaUpload.js';
import { MediaCard, filterMedia, type MediaAssetFull } from '../components/media/MediaGrid.js';

/** Bibliothèque médias : grille avec miniatures et métadonnées, import, étiquettes, aperçu, aperçu projection, suppression confirmée. */
export function MediaView(_props: { id?: string; tab?: string }) {
  const { t } = useT(); const all = useSlice<MediaAssetFull[]>('media') ?? []; const [q, setQ] = useState(''); const [kind, setKind] = useState(''); const [tag, setTag] = useState('');
  const tags = [...new Set(all.flatMap((m) => m.tags))].sort(); const list = filterMedia(all, { q, kind, tag });
  const refresh = () => get<MediaAssetFull[]>('/media').then((l) => store.set('media', l)).catch(() => undefined); // la tranche est aussi poussée par le serveur
  return <div>
    <div className="page-head"><h1>{t('media.title')}</h1><span className="dim small">{t('media.count', { n: list.length })}</span></div>
    <div className="grid" style={{ gridTemplateColumns: 'minmax(260px, 340px) 1fr' }}>
      <div className="col">
        <MediaUpload onDone={refresh} />
        <Panel title={t('common.action.search')}>
          <div className="col">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('media.search')} aria-label={t('media.search')} />
            <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">{t('media.filter.kind')}</option>{(['image', 'video', 'audio', 'other'] as const).map((k) => <option key={k} value={k}>{t(`media.kind.${k}`)}</option>)}</select>
            <select value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{t('media.filter.tag')}</option>{tags.map((x) => <option key={x} value={x}>{x}</option>)}</select>
          </div>
        </Panel>
      </div>
      <div>{list.length === 0 ? <div className="empty">{t('media.none')}</div> : <div className="grid cols-4">{list.map((m) => <MediaCard key={m.id} m={m} onChanged={refresh} />)}</div>}</div>
    </div>
  </div>;
}

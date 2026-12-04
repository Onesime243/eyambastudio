import React, { useState } from 'react';
import { useT } from '../../i18n/index.js';
import { Button, Empty } from '../ui.js';
import type { EditionInfo, Favorite, HistoryItem, PreparedItem } from './types.js';

/**
 * Panneau latéral : liste préparée (ajout, retrait, réordonnancement, envoi à l'aperçu), favoris et historique.
 * La liste préparée existe par utilisateur (« Ma liste ») ou partagée (« Liste partagée », permission projection.control).
 */
export function SidePanels({ editions, prepared, scope, onScope, onPreparedChange, favorites, onRemoveFavorite, history, onClearHistory, onPreview, onProject, canShare }: {
  editions: EditionInfo[]; prepared: PreparedItem[]; scope: 'user' | 'global'; onScope: (s: 'user' | 'global') => void; onPreparedChange: (items: PreparedItem[]) => void;
  favorites: Favorite[]; onRemoveFavorite: (id: string) => void; history: HistoryItem[]; onClearHistory: () => void;
  onPreview: (editionId: string, ref: string, secondaryEditionId?: string) => void; onProject: (editionId: string, ref: string, secondaryEditionId?: string) => void; canShare: boolean;
}) {
  const { t } = useT(); const [tab, setTab] = useState<'prepared' | 'favorites' | 'history'>('prepared');
  const abbr = (id?: string | null) => id ? (editions.find((e) => e.id === id)?.abbreviation ?? id) : '';
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= prepared.length) return; const next = [...prepared]; [next[i], next[j]] = [next[j], next[i]]; onPreparedChange(next); };
  const tabs: { id: typeof tab; label: string; n: number }[] = [{ id: 'prepared', label: t('bible.side.prepared'), n: prepared.length }, { id: 'favorites', label: t('bible.side.favorites'), n: favorites.length }, { id: 'history', label: t('bible.side.history'), n: history.length }];
  return <div className="col">
    <div className="row" role="tablist">{tabs.map((x) => <Button key={x.id} size="sm" className={tab === x.id ? 'primary' : ''} onClick={() => setTab(x.id)} role="tab" aria-selected={tab === x.id}>{x.label} <span className="pill">{x.n}</span></Button>)}</div>
    {tab === 'prepared' && <div className="col">
      <div className="row"><select value={scope} onChange={(e) => onScope(e.target.value as 'user' | 'global')} style={{ width: 'auto' }} aria-label={t('bible.side.scope')}><option value="user">{t('bible.side.scope.user')}</option><option value="global" disabled={!canShare && scope !== 'global'}>{t('bible.side.scope.global')}</option></select></div>
      {prepared.length === 0 ? <Empty>{t('bible.side.preparedEmpty')}</Empty> : <ol className="list" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {prepared.map((p, i) => <li key={p.id} className="list-item" style={{ cursor: 'default' }}>
          <span className="dim mono small">{i + 1}</span>
          <div className="grow"><div>{p.label ?? p.ref}</div><div className="dim small">{p.ref} · {abbr(p.editionId)}{p.secondaryEditionId ? ` + ${abbr(p.secondaryEditionId)}` : ''}</div></div>
          <Button size="sm" onClick={() => move(i, -1)} disabled={i === 0} title={t('bible.action.up')} aria-label={t('bible.action.up')}>↑</Button>
          <Button size="sm" onClick={() => move(i, 1)} disabled={i === prepared.length - 1} title={t('bible.action.down')} aria-label={t('bible.action.down')}>↓</Button>
          <Button size="sm" onClick={() => onPreview(p.editionId, p.ref, p.secondaryEditionId)} title={t('bible.action.sendPreview')}>{t('bible.action.sendPreview')}</Button>
          <Button size="sm" variant="live" onClick={() => onProject(p.editionId, p.ref, p.secondaryEditionId)} title={t('bible.action.project')}>▶</Button>
          <Button size="sm" variant="ghost" onClick={() => onPreparedChange(prepared.filter((x) => x.id !== p.id))} title={t('bible.action.remove')} aria-label={t('bible.action.remove')}>✕</Button>
        </li>)}
      </ol>}
    </div>}
    {tab === 'favorites' && (favorites.length === 0 ? <Empty>{t('bible.side.favoritesEmpty')}</Empty> : <div className="list">
      {favorites.map((f) => <div key={f.id} className="list-item" style={{ cursor: 'default' }}>
        <div className="grow"><div>{f.label ?? f.reference}</div><div className="dim small">{f.reference} · {abbr(f.editionId)}{f.shared ? ` · ${t('bible.side.shared')}` : ''}</div></div>
        <Button size="sm" onClick={() => onPreview(f.editionId ?? '', f.reference)} disabled={!f.editionId}>{t('bible.action.preview')}</Button>
        <Button size="sm" variant="ghost" onClick={() => onRemoveFavorite(f.id)} title={t('bible.action.unfavorite')} aria-label={t('bible.action.unfavorite')}>✕</Button>
      </div>)}
    </div>)}
    {tab === 'history' && <div className="col">
      {history.length === 0 ? <Empty>{t('bible.side.historyEmpty')}</Empty> : <>
        <div className="list" style={{ maxHeight: '40vh', overflow: 'auto' }}>
          {history.map((h) => <div key={h.id} className="list-item" style={{ cursor: 'default' }}>
            <div className="grow"><div>{h.reference}</div><div className="dim small">{abbr(h.editionId)} · {new Date(h.at).toLocaleTimeString()}</div></div>
            <Button size="sm" onClick={() => onPreview(h.editionId ?? '', h.reference)} disabled={!h.editionId}>{t('bible.action.preview')}</Button>
          </div>)}
        </div>
        <Button size="sm" variant="ghost" onClick={onClearHistory}>{t('bible.action.clearHistory')}</Button>
      </>}
    </div>}
  </div>;
}

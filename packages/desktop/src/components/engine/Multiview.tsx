import React, { useState } from 'react';
import type { CameraSource } from '@eyamba/shared';
import { useSlice } from '../../lib/store.js';
import { Badge, Button } from '../ui.js';
import { useT } from '../../i18n/index.js';

/**
 * Multiview des caméras. Choix documenté (docs/obs_et_enregistrement.md) : chaque vignette est une iframe `#/camfeed/<id>`
 * qui ouvre sa propre réception WebRTC (coûteux en CPU) ; la mosaïque est donc désactivée par défaut et limitée à 4 flux,
 * et la liste simple reste l'affichage normal.
 */
export function Multiview({ max = 4 }: { max?: number }) {
  const { t } = useT(); const cams = useSlice<CameraSource[]>('cameras') ?? []; const [live, setLive] = useState(false);
  const online = cams.filter((c) => c.status === 'online' || c.status === 'degraded');
  if (!cams.length) return <p className="dim small">{t('control.multiview.none')}</p>;
  return <div className="col">
    <div className="row"><span className="small muted grow">{t('control.multiview.count', { n: online.length, total: cams.length })}</span><Button size="sm" onClick={() => setLive(!live)} aria-pressed={live}>{live ? t('control.multiview.stop') : t('control.multiview.start')}</Button></div>
    {live ? <div className="multiview">{online.slice(0, max).map((c) => <div key={c.id} className="cam-cell"><iframe title={c.label} src={`#/camfeed/${encodeURIComponent(c.id)}`} /><span className="tag">{c.label}</span></div>)}</div>
      : <div className="list">{cams.map((c) => <div key={c.id} className="list-item" style={{ cursor: 'default' }}><span className="grow">{c.label}</span><Badge kind={c.status === 'online' ? 'ok' : c.status === 'degraded' ? 'warn' : ''}>{t(`cameras.status.${c.status}`)}</Badge></div>)}</div>}
    {live && online.length > max && <p className="dim small">{t('control.multiview.limited', { max })}</p>}
  </div>;
}

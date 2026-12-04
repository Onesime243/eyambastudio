import React from 'react';
import type { CameraSource, PairingSession } from '@eyamba/shared';
import { Panel, Empty, Badge } from '../ui.js';
import { useSlice } from '../../lib/store.js';
import { useT } from '../../i18n/index.js';
import { StatusBadge, fmtRes, fmtMs, fmtBattery } from '../cameras/common.js';

/** Liste compacte des sources caméra avec leur état (vue Régie). Sans aperçu vidéo : la vue Caméras s'en charge. */
export function CameraSourcesPanel({ compact = true }: { compact?: boolean }) {
  const { t } = useT();
  const cameras = useSlice<CameraSource[]>('cameras') ?? [];
  const pending = (useSlice<PairingSession[]>('pairing') ?? []).filter((p) => p.state === 'pending_approval').length;
  return <Panel tight={compact} title={t('cameras.panel.title')} actions={<>{pending > 0 && <Badge kind="warn">{t('cameras.panel.pending', { n: pending })}</Badge>}<a className="btn sm" href="#/cameras">{t('cameras.panel.open')}</a></>}>
    {cameras.length === 0 ? <Empty>{t('cameras.sources.empty')}</Empty> : <div className="list">
      {cameras.map((c) => <div key={c.id} className="list-item" style={{ cursor: 'default' }}>
        <span className="pill">{t(`cameras.kind.${c.kind}`)}</span>
        <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.label}>{c.label}</span>
        {c.kind === 'phone' && !compact && <span className="dim small">{fmtRes(c.stats)} · {fmtMs(c.stats?.rttMs)} · {fmtBattery(c.stats?.battery)}</span>}
        {c.kind === 'phone' && compact && c.stats?.battery !== undefined && c.stats.battery !== null && c.stats.battery < 0.2 && <span className="small" style={{ color: 'var(--warn)' }}>⚠ {fmtBattery(c.stats.battery)}</span>}
        <StatusBadge status={c.status} />
      </div>)}
    </div>}
  </Panel>;
}

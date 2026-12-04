import React from 'react';
import { get } from '../../lib/api.js';
import { Badge, Modal, Spinner, ErrorText } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { fmtDuration } from '../songs/types.js';
import type { ServiceReport } from './types.js';
import { useLoad } from '../ui.js';

/** Rapport technique d'un culte : compte des items, durée prévue, chants utilisés (licences), projections, journal d'audit lié. */
export function ServiceReportModal({ open, onClose, serviceId }: { open: boolean; onClose: () => void; serviceId: string }) {
  const { t } = useT(); const r = useLoad(() => open ? get<ServiceReport>(`/services/${serviceId}/report`) : Promise.resolve(undefined), [open, serviceId]);
  return <Modal open={open} onClose={onClose} title={t('services.report')} wide>
    {r.loading && <Spinner />}<ErrorText error={r.error} />
    {r.data && <div className="col">
      <div className="row wrap">
        <span className="pill">{t('services.report.items')} : {r.data.itemCount}</span><span className="pill">{t('services.report.planned')} : {fmtDuration(r.data.plannedDurationSec)}</span><span className="pill">{t('services.report.done')} : {r.data.done}</span>
        {Object.entries(r.data.byType).map(([k, n]) => <span key={k} className="pill">{t(`services.type.${k}`)} × {n}</span>)}
      </div>
      <h3>{t('services.report.songs')}</h3>
      {r.data.songs.length === 0 ? <div className="dim small">—</div> : <table className="tbl"><thead><tr><th>{t('songs.meta.title')}</th><th>{t('songs.meta.author')}</th><th>{t('songs.meta.license')}</th><th>{t('songs.meta.rights')}</th></tr></thead>
        <tbody>{r.data.songs.map((s, i) => <tr key={i}><td>{s.title}{s.missing && <Badge kind="warn" className="right">{t('services.report.missing')}</Badge>}</td><td>{s.author ?? ''}</td><td>{s.licenseNumber ?? <span className="dim">—</span>}</td><td>{t(`songs.rights.${s.rightsStatus}`)}</td></tr>)}</tbody></table>}
      <h3>{t('services.report.usage')}</h3>
      {r.data.usage.length === 0 ? <div className="dim small">—</div> : <ul className="small">{r.data.usage.map((u, i) => <li key={i}><span className="mono">{u.at.replace('T', ' ').slice(0, 19)}</span> · {u.title} <span className="pill">{u.context}</span></li>)}</ul>}
      <h3>{t('services.report.audit')}</h3>
      {r.data.audit.length === 0 ? <div className="dim small">—</div> : <table className="tbl"><tbody>{r.data.audit.map((a) => <tr key={a.id}><td className="mono small">{a.at.replace('T', ' ').slice(0, 19)}</td><td><span className="pill">{a.action}</span></td><td className="small muted">{a.details ? Object.entries(a.details).filter(([k]) => k !== 'warnings').map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ') : ''}</td></tr>)}</tbody></table>}
    </div>}
  </Modal>;
}

import React from 'react';
import { useT } from '../../i18n/index.js';
import { Badge, Button, Empty, ErrorText, Panel, Spinner, useLoad } from '../ui.js';
import { get } from '../../lib/api.js';
import { getToken } from '../../lib/api.js';
import { fmtDate, stateBadge, type SessionView } from './model.js';

/** Historique des sessions (sessions + relais par destination) avec lien vers le rapport JSON / CSV. */
export function SessionHistory({ refreshKey }: { refreshKey: unknown }) {
  const { t } = useT();
  const { data, error, loading, reload } = useLoad(() => get<SessionView[]>('/broadcasts?limit=50'), [refreshKey]);
  const open = (id: string, csv: boolean) => {
    const url = `/api/v1/broadcasts/${id}/report${csv ? '?format=csv' : ''}`;
    const tok = getToken();
    // avec jeton (fenêtre Electron sans cookie) : téléchargement via fetch ; sinon ouverture directe (cookie de session)
    if (tok) { void fetch(url, { headers: { authorization: `Bearer ${tok}` } }).then((r) => r.blob()).then((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `diffusion-${id}.${csv ? 'csv' : 'json'}`; a.click(); }); }
    else window.open(url, '_blank');
  };
  return <Panel title={t('broadcast.history.title')} actions={<Button size="sm" onClick={reload}>{t('common.action.refresh')}</Button>}>
    <ErrorText error={error} />
    {loading && !data ? <Spinner /> : !data?.length ? <Empty>{t('broadcast.history.empty')}</Empty> : <table className="tbl">
      <thead><tr><th>{t('broadcast.history.started')}</th><th>{t('broadcast.history.ended')}</th><th>{t('broadcast.history.mode')}</th><th>{t('broadcast.history.destinations')}</th><th></th></tr></thead>
      <tbody>{data.map((s) => <tr key={s.id}>
        <td className="mono small">{fmtDate(s.startedAt)}</td>
        <td className="mono small">{s.endedAt ? fmtDate(s.endedAt) : <Badge kind="live">{t('broadcast.history.inProgress')}</Badge>}</td>
        <td>{s.rehearsal ? <Badge kind="sim">{t('broadcast.history.rehearsal')}</Badge> : <Badge kind="info">{t('broadcast.history.real')}</Badge>}</td>
        <td className="small">{s.runs.map((r) => { const b = stateBadge(r.finalState, s.rehearsal); return <div key={r.id}>{b.symbol} {t('broadcast.history.run', { label: r.destinationLabel, state: t(b.key), reconnects: r.reconnects })}{r.stats.simulated ? ` · ${t('common.status.simulated')}` : ''}{r.errors.length ? <span className="dim"> — {r.errors[r.errors.length - 1]}</span> : null}</div>; })}</td>
        <td><div className="row"><Button size="sm" onClick={() => open(s.id, false)}>{t('broadcast.action.report')}</Button><Button size="sm" onClick={() => open(s.id, true)}>{t('broadcast.action.reportCsv')}</Button></div></td>
      </tr>)}</tbody>
    </table>}
  </Panel>;
}

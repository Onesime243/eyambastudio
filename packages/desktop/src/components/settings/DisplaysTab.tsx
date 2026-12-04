import React from 'react';
import { useSlice } from '../../lib/store.js';
import { wsClient } from '../../lib/ws.js';
import { post, del } from '../../lib/api.js';
import { Button, Panel, Badge, toast, Empty } from '../ui.js';
import { useT } from '../../i18n/index.js';
import type { Display, DisplayRole } from '@eyamba/shared';

const ROLES: DisplayRole[] = ['unassigned', 'audience', 'stage', 'preview', 'secondary'];

/** Affectation des moniteurs. Les branchements sont détectés par l'application de bureau ; un écran débranché garde son rôle. */
export function DisplaysTab() {
  const { t } = useT();
  const displays = useSlice<Display[]>('displays') ?? [];
  return <Panel title={t('settings.displays.title')} actions={<><Button onClick={() => post('/displays/identify').catch((e) => toast(e.message, 'err'))}>{t('settings.displays.identify')}</Button><Button onClick={() => window.eyamba?.displays().then((d) => post('/displays/sync', { displays: d })).catch((e) => toast(e.message, 'err'))}>{t('settings.displays.redetect')}</Button></>}>
    {displays.length === 0 ? <Empty>{t('settings.displays.empty')}</Empty> :
      <table className="tbl"><thead><tr><th>{t('settings.displays.col.screen')}</th><th>{t('settings.displays.col.resolution')}</th><th>{t('settings.displays.col.state')}</th><th>{t('settings.displays.col.role')}</th><th></th></tr></thead><tbody>
        {displays.map((d) => <tr key={d.id}><td>{d.label}{d.internal && <span className="pill" style={{ marginLeft: 6 }}>{t('settings.displays.internal')}</span>}<div className="dim small mono">{d.id}</div></td><td>{d.bounds.width}×{d.bounds.height} @{d.scaleFactor}x</td><td><Badge kind={d.connected ? 'ok' : 'warn'}>{d.connected ? t('settings.displays.connected') : t('settings.displays.disconnected')}</Badge></td>
          <td><select value={d.role} onChange={(e) => wsClient.command('displays.setRole', { id: d.id, role: e.target.value }).catch((er) => toast(er.message, 'err'))}>{ROLES.map((v) => <option key={v} value={v}>{t(`settings.displays.role.${v}`)}</option>)}</select></td>
          <td>{!d.connected && <Button size="sm" onClick={() => del(`/displays/${d.id}`).catch((e) => toast(e.message, 'err'))}>{t('settings.displays.forget')}</Button>}</td></tr>)}
      </tbody></table>}
    <p className="dim small">{t('settings.displays.note')}</p>
  </Panel>;
}

import React from 'react';
import { get } from '../../lib/api.js';
import { Panel, useLoad, Button } from '../ui.js';
import { useT } from '../../i18n/index.js';
import type { AuditEvent } from '@eyamba/shared';
export function AuditTab() {
  const { t } = useT(); const { data, reload } = useLoad(() => get<AuditEvent[]>('/audit?limit=300'));
  return <Panel title={t('settings.audit.title')} actions={<Button onClick={reload}>{t('common.action.refresh')}</Button>}>
    <table className="tbl"><thead><tr><th>{t('settings.audit.date')}</th><th>{t('settings.audit.action')}</th><th>{t('settings.audit.target')}</th><th>{t('settings.audit.user')}</th><th>{t('settings.audit.details')}</th></tr></thead><tbody>{(data ?? []).map((e) => <tr key={e.id}><td className="small mono">{new Date(e.at).toLocaleString()}</td><td>{e.action}</td><td className="small mono">{e.target ?? ''}</td><td className="small mono">{e.userId?.slice(0, 8) ?? ''}</td><td className="small mono">{e.details ? JSON.stringify(e.details) : ''}</td></tr>)}</tbody></table>
  </Panel>;
}

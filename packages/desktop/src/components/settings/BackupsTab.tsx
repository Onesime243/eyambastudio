import React from 'react';
import { get, post } from '../../lib/api.js';
import { Button, Panel, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { formatBytes } from '../engine/format.js';
export function BackupsTab() {
  const { t } = useT(); const { data, reload } = useLoad(() => get<{ file: string; name: string; sizeBytes: number; at: string }[]>('/backups'));
  return <Panel title={t('settings.backups.title')} actions={<Button variant="primary" onClick={async () => { try { const r = await post<{ file: string }>('/backup'); toast(t('settings.backups.created', { file: r.file }), 'ok'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>{t('settings.backups.now')}</Button>}>
    <table className="tbl"><thead><tr><th>{t('settings.backups.file')}</th><th>{t('settings.backups.date')}</th><th>{t('settings.backups.size')}</th><th></th></tr></thead><tbody>{(data ?? []).map((b) => <tr key={b.name}><td className="mono small">{b.name}</td><td>{new Date(b.at).toLocaleString()}</td><td>{formatBytes(b.sizeBytes)}</td><td>{window.eyamba && <Button size="sm" onClick={() => window.eyamba!.showInFolder(b.file)}>{t('settings.backups.show')}</Button>}</td></tr>)}</tbody></table>
    <p className="dim small">{t('settings.backups.restore.before')} <code>eyambastudio.db</code> {t('settings.backups.restore.middle')}<code>vault.key</code>{t('settings.backups.restore.after')}</p>
  </Panel>;
}

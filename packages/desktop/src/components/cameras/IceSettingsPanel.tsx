import React, { useEffect, useState } from 'react';
import { Button, Panel, Field, Badge, ErrorText, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { get, put } from '../../lib/api.js';

interface IceRow { urls: string; username: string; credential: string; hasCredential: boolean }
interface IceServerPublic { urls: string[]; username?: string; hasCredential: boolean }

/** Réglages ICE (STUN/TURN). Le secret TURN n'est jamais renvoyé par l'API : seul `hasCredential` est affiché. */
export function IceSettingsPanel() {
  const { t } = useT();
  const { data, error, reload } = useLoad(() => get<{ servers: IceServerPublic[] }>('/cameras/ice'));
  const [rows, setRows] = useState<IceRow[]>([]); const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setRows(data.servers.map((s) => ({ urls: s.urls.join(', '), username: s.username ?? '', credential: '', hasCredential: s.hasCredential }))); }, [data]);
  const update = (i: number, k: keyof IceRow, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    setBusy(true);
    try {
      const servers = rows.map((r) => ({ urls: r.urls.split(',').map((u) => u.trim()).filter(Boolean), username: r.username.trim() || undefined, credential: r.credential || undefined, keepCredential: !r.credential && r.hasCredential })).filter((s) => s.urls.length);
      await put('/cameras/ice', { servers }); toast(t('cameras.ice.saved'), 'ok'); reload();
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  return <Panel title={t('cameras.ice.title')} actions={<Button size="sm" onClick={() => setRows([...rows, { urls: '', username: '', credential: '', hasCredential: false }])} disabled={rows.length >= 8}>{t('cameras.ice.add')}</Button>}>
    <p className="muted small">{t('cameras.ice.intro')}</p>
    <ErrorText error={error} />
    <div className="col">
      {rows.map((r, i) => <div key={i} className="panel tight" style={{ background: 'var(--bg-2)' }}>
        <div className="grid cols-3">
          <Field label={t('cameras.ice.urls')}><input value={r.urls} onChange={(e) => update(i, 'urls', e.target.value)} placeholder="turn:turn.exemple.local:3478?transport=udp" /></Field>
          <Field label={t('cameras.ice.username')}><input value={r.username} onChange={(e) => update(i, 'username', e.target.value)} autoComplete="off" /></Field>
          <Field label={t('cameras.ice.credential')} hint={<Badge kind={r.hasCredential ? 'ok' : ''}>{r.hasCredential ? t('cameras.ice.hasCredential') : t('cameras.ice.noCredential')}</Badge>}><input type="password" value={r.credential} onChange={(e) => update(i, 'credential', e.target.value)} autoComplete="new-password" /></Field>
        </div>
        <div className="row" style={{ marginTop: 6 }}><Button size="sm" variant="danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>{t('cameras.ice.remove')}</Button></div>
      </div>)}
      <div className="row"><Button variant="primary" disabled={busy} onClick={() => void save()}>{t('cameras.ice.save')}</Button></div>
    </div>
  </Panel>;
}

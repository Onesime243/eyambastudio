import React, { useEffect, useState } from 'react';
import { get, post, put } from '../../lib/api.js';
import { useSlice } from '../../lib/store.js';
import { useSession } from '../../lib/session.js';
import { useT } from '../../i18n/index.js';
import { Badge, Button, Field, Panel, toast, useLoad } from '../ui.js';
import type { EngineSettings } from '../engine/types.js';
import type { EngineStatus } from '@eyamba/shared';
import '../engine/engine.css';

/**
 * Réglages du moteur vidéo : OBS (obs-websocket v5) ou simulé (mode développeur). Le mot de passe est envoyé une seule fois
 * au service, qui le range dans le coffre ; l'API ne renvoie jamais que `hasPassword`.
 */
export function EngineTab() {
  const { t } = useT(); const session = useSession(); const status = useSlice<EngineStatus>('engine');
  const { data, reload } = useLoad(() => get<EngineSettings>('/engine/settings'));
  const [f, setF] = useState<{ kind: 'obs' | 'simulated'; host: string; port: number; autoConnect: boolean; password: string; clearPassword: boolean }>({ kind: 'obs', host: '127.0.0.1', port: 4455, autoConnect: true, password: '', clearPassword: false });
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (data) setF({ kind: data.kind, host: data.host, port: data.port, autoConnect: data.autoConnect, password: '', clearPassword: false }); }, [data]);
  const canManage = session.permissions.has('settings.manage'); const canControl = session.permissions.has('scenes.control');
  const act = async (label: string, fn: () => Promise<unknown>, okMsg?: string) => { setBusy(label); try { await fn(); if (okMsg) toast(okMsg, 'ok'); reload(); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(null); } };
  const save = () => act('save', () => put('/engine/settings', { kind: f.kind, host: f.host, port: f.port, autoConnect: f.autoConnect, password: f.clearPassword ? null : (f.password || undefined) }), t('common.saved'));
  return <div className="grid cols-2">
    <Panel title={t('engine.settings.title')}>
      {status?.simulated && <div className="engine-sim-banner" role="status">⚠ {t('common.status.simulated')} — {t('engine.simulatedBanner')}</div>}
      <form className="col" onSubmit={(e) => { e.preventDefault(); void save(); }} style={{ marginTop: 10 }}>
        <Field label={t('engine.settings.kind')} hint={!data?.simulatedAllowed ? t('engine.settings.simulatedForbidden') : undefined}>
          <select value={f.kind} disabled={!canManage} onChange={(e) => setF({ ...f, kind: e.target.value as 'obs' | 'simulated' })}>
            <option value="obs">{t('engine.kind.obs')}</option>
            <option value="simulated" disabled={!data?.simulatedAllowed}>{t('engine.kind.simulated')}</option>
          </select>
        </Field>
        {f.kind === 'obs' && <>
          <div className="row"><Field label={t('engine.settings.host')}><input value={f.host} disabled={!canManage} onChange={(e) => setF({ ...f, host: e.target.value })} /></Field><Field label={t('engine.settings.port')}><input type="number" min={1} max={65535} value={f.port} disabled={!canManage} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} style={{ width: 110 }} /></Field></div>
          <Field label={t('engine.settings.password')} hint={data?.hasPassword ? t('engine.settings.passwordSet') : t('engine.settings.passwordNone')}>
            <input type="password" autoComplete="off" value={f.password} disabled={!canManage || f.clearPassword} placeholder={data?.hasPassword ? '••••••••' : ''} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
          {data?.hasPassword && <label className="row small"><input type="checkbox" checked={f.clearPassword} disabled={!canManage} onChange={(e) => setF({ ...f, clearPassword: e.target.checked })} style={{ width: 'auto' }} /> {t('engine.settings.clearPassword')}</label>}
        </>}
        <label className="row small"><input type="checkbox" checked={f.autoConnect} disabled={!canManage} onChange={(e) => setF({ ...f, autoConnect: e.target.checked })} style={{ width: 'auto' }} /> {t('engine.settings.autoConnect')}</label>
        <div className="row wrap">
          <Button variant="primary" type="submit" disabled={!canManage || busy !== null}>{busy === 'save' ? '…' : t('common.action.save')}</Button>
          {status?.connected ? <Button disabled={!canControl || busy !== null} onClick={() => act('disc', () => post('/engine/disconnect'))}>{t('engine.action.disconnect')}</Button>
            : <Button disabled={!canControl || busy !== null} onClick={() => act('conn', () => post('/engine/connect'), t('engine.status.connected'))}>{busy === 'conn' ? '…' : t('engine.action.connect')}</Button>}
          <Button disabled={!canManage || !status?.connected || busy !== null} onClick={() => act('ov', async () => { const r = await post<{ created: string[]; existing: string[] }>('/engine/ensure-overlays'); toast(t('engine.overlays.done', { created: r.created.length, existing: r.existing.length }), 'ok'); })}>{busy === 'ov' ? '…' : t('engine.action.ensureOverlays')}</Button>
          <Button disabled={!canControl || !status?.connected || busy !== null} onClick={() => act('presets', async () => { const r = await post<{ created: string[] }>('/scenes/presets/apply'); toast(t('engine.presets.done', { n: r.created.length }), 'ok'); })}>{t('engine.action.applyPresets')}</Button>
        </div>
      </form>
    </Panel>
    <div className="col">
      <Panel title={t('engine.status.title')}>
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <Badge kind={status?.connected ? 'ok' : 'err'}>{status?.connected ? t('engine.status.connected') : t('engine.status.disconnected')}</Badge>
          {status?.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
          {status?.recording && <Badge kind="live">{t('common.status.recording')}</Badge>}
          {status?.streaming && <Badge kind="live">{t('engine.status.streaming')}</Badge>}
        </div>
        <dl className="kv">
          <dt>{t('engine.status.engine')}</dt><dd>{status?.engine ?? '—'}</dd>
          <dt>{t('engine.status.version')}</dt><dd>{status?.version ?? '—'}</dd>
          <dt>{t('engine.status.studioMode')}</dt><dd>{status?.studioMode ? t('engine.yes') : t('engine.no')}</dd>
          <dt>PGM / PVW</dt><dd>{status?.programScene ?? '—'} / {status?.previewScene ?? '—'}</dd>
          <dt>{t('engine.status.stats')}</dt><dd>{status?.stats ? `CPU ${status.stats.cpu ?? '—'} % · ${status.stats.fps ?? '—'} ${t('common.unit.fps')} · ${t('engine.status.dropped')} ${status.stats.droppedFrames ?? 0} · ${status.stats.memoryMb ?? '—'} ${t('common.unit.bytes').split('|')[2]}` : '—'}</dd>
        </dl>
        {status?.lastError && <p role="alert" className="small" style={{ color: 'var(--err)', marginTop: 8 }}>✖ {status.lastError}</p>}
      </Panel>
      <Panel title={t('engine.howto.title')}>
        <ol className="small muted" style={{ paddingLeft: 18, margin: 0, lineHeight: 1.6 }}>
          <li>{t('engine.howto.1')}</li><li>{t('engine.howto.2')}</li><li>{t('engine.howto.3')}</li><li>{t('engine.howto.4')}</li><li>{t('engine.howto.5')}</li>
        </ol>
        <p className="dim small" style={{ marginBottom: 0 }}>{t('engine.howto.doc')} <code>docs/obs_et_enregistrement.md</code></p>
      </Panel>
    </div>
  </div>;
}

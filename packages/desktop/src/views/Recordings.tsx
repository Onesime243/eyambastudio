import React, { useEffect, useState } from 'react';
import { useT } from '../i18n/index.js';
import { del, get, post, put } from '../lib/api.js';
import { useSlice } from '../lib/store.js';
import { useSession } from '../lib/session.js';
import { Badge, Button, ConfirmButton, Empty, Field, Modal, Panel, toast, useLoad } from '../components/ui.js';
import { RecordingPanel } from '../components/panels/RecordingPanel.js';
import { formatBytes, formatDateTime, formatDuration, formatTime } from '../components/engine/format.js';
import type { RecordingSettings, RecordingState, RecordingView } from '../components/engine/types.js';
import '../components/engine/engine.css';

const STATUS_KIND: Record<RecordingView['status'], '' | 'ok' | 'warn' | 'err' | 'live' | 'info'> = { recording: 'live', stopped: 'warn', remuxing: 'info', done: 'ok', error: 'err' };

/** Liste des enregistrements : états, taille, durée, dossier, remux manuel, journal des scènes, suppression confirmée. */
export function RecordingsView(_props: { id?: string; tab?: string }) {
  const { t } = useT(); const session = useSession(); const rec = useSlice<RecordingState>('recording');
  const { data, error, reload } = useLoad(() => get<RecordingView[]>('/recordings'));
  const [log, setLog] = useState<RecordingView | null>(null);
  useEffect(() => { reload(); }, [rec?.active, rec?.current?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const canControl = session.permissions.has('recordings.control');
  const folder = (p: string) => { if (window.eyamba?.showInFolder) void window.eyamba.showInFolder(p); else toast(p, 'info'); };
  return <div>
    <div className="page-head"><h1>{t('common.nav.recordings')}</h1><Button size="sm" onClick={reload}>{t('common.action.refresh')}</Button></div>
    <div className="grid cols-3" style={{ gridTemplateColumns: '2fr 1fr', alignItems: 'start' }}>
      <Panel title={t('recordings.list')}>
        {error ? <p role="alert" style={{ color: 'var(--err)' }}>✖ {(error as Error).message}</p> : !data ? <p className="muted">{t('common.loading')}</p> : data.length === 0 ? <Empty>{t('recordings.empty')}</Empty>
          : <table className="tbl rec-table"><thead><tr><th>{t('recordings.col.date')}</th><th>{t('recordings.col.file')}</th><th>{t('recordings.col.status')}</th><th>{t('recordings.col.duration')}</th><th>{t('recordings.col.size')}</th><th></th></tr></thead>
            <tbody>{data.map((r) => <tr key={r.id}>
              <td>{formatDateTime(r.startedAt)}</td>
              <td><span className="mono small">{r.path.split(/[\\/]/).pop()}</span>{r.note && <div className="dim small">{r.note}</div>}{r.status === 'error' && <div className="small" style={{ color: 'var(--err)' }}>{(r as RecordingView & { error?: string }).error ?? t('recordings.status.error')}</div>}</td>
              <td><Badge kind={STATUS_KIND[r.status]}>{t(`recordings.status.${r.status}`)}</Badge> <span className="pill">{r.container.toUpperCase()}</span></td>
              <td>{formatDuration(r.durationSec)}</td><td>{formatBytes(r.sizeBytes)}</td>
              <td className="actions">
                <Button size="sm" onClick={() => folder(r.path)}>{t('recordings.action.folder')}</Button>{' '}
                <Button size="sm" onClick={() => setLog(r)}>{t('recordings.action.log')}</Button>{' '}
                {canControl && r.container === 'mkv' && (r.status === 'done' || r.status === 'stopped' || r.status === 'error') && <Button size="sm" disabled={!rec?.ffmpeg.available} title={rec?.ffmpeg.available ? '' : t('recordings.ffmpegMissingShort')} onClick={async () => { try { await post(`/recordings/${r.id}/remux`); toast(t('recordings.remuxStarted'), 'ok'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>{t('recordings.action.remux')}</Button>}{' '}
                {canControl && r.status !== 'recording' && r.status !== 'remuxing' && <ConfirmButton label={t('common.action.delete')} irreversible message={t('recordings.confirmDelete', { file: r.path })} onConfirm={async () => { await del(`/recordings/${r.id}?confirm=1`); toast(t('recordings.deleted'), 'ok'); reload(); }} />}
              </td>
            </tr>)}</tbody></table>}
      </Panel>
      <div className="col"><Panel title={t('control.recording')}><RecordingPanel /></Panel><SettingsPanel /></div>
    </div>
    <Modal open={!!log} onClose={() => setLog(null)} title={`${t('recordings.action.log')} — ${log?.path.split(/[\\/]/).pop() ?? ''}`} wide>
      {log && <div className="col">
        <div className="row small muted"><span>{t('recordings.col.date')} : {formatDateTime(log.startedAt)} → {formatDateTime(log.endedAt)}</span><a className="btn sm right" href={`/api/v1/recordings/${log.id}/log.csv`} download>{t('recordings.action.csv')}</a></div>
        <table className="tbl"><thead><tr><th>{t('recordings.log.time')}</th><th>{t('recordings.log.kind')}</th><th>{t('recordings.log.label')}</th></tr></thead><tbody>
          {[...(log.sceneLog ?? []).map((s) => ({ at: s.at, kind: t('recordings.log.scene'), label: s.scene })), ...log.chapters.map((c) => ({ at: c.at, kind: t('recordings.chapter'), label: c.label }))].sort((a, b) => a.at.localeCompare(b.at)).map((e, i) => <tr key={i}><td className="mono">{formatTime(e.at)}</td><td>{e.kind}</td><td>{e.label}</td></tr>)}
        </tbody></table>
        {(log.sceneLog?.length ?? 0) + log.chapters.length === 0 && <Empty>{t('recordings.log.empty')}</Empty>}
      </div>}
    </Modal>
  </div>;
}

function SettingsPanel() {
  const { t } = useT(); const session = useSession(); const { data, reload } = useLoad(() => get<RecordingSettings>('/recordings/settings'));
  const [f, setF] = useState<{ directory: string; quality: RecordingSettings['quality']; remuxToMp4: boolean; ffmpegPath: string }>({ directory: '', quality: 'high', remuxToMp4: true, ffmpegPath: '' });
  useEffect(() => { if (data) setF({ directory: data.directory, quality: data.quality, remuxToMp4: data.remuxToMp4, ffmpegPath: data.ffmpegPath ?? '' }); }, [data]);
  const canManage = session.permissions.has('settings.manage');
  return <Panel title={t('recordings.settings.title')}>
    <form className="col" onSubmit={async (e) => { e.preventDefault(); try { await put('/recordings/settings', { directory: f.directory, quality: f.quality, remuxToMp4: f.remuxToMp4, ffmpegPath: f.ffmpegPath || null }); toast(t('common.action.save'), 'ok'); reload(); } catch (e2) { toast((e2 as Error).message, 'err'); } }}>
      <Field label={t('recordings.settings.directory')}><div className="row"><input value={f.directory} disabled={!canManage} onChange={(e) => setF({ ...f, directory: e.target.value })} />{window.eyamba?.chooseDirectory && canManage && <Button size="sm" onClick={async () => { const d = await window.eyamba!.chooseDirectory(); if (d) setF({ ...f, directory: d }); }}>…</Button>}</div></Field>
      <Field label={t('recordings.settings.format')} hint={t('recordings.settings.formatHint')}><input value="MKV" disabled /></Field>
      <Field label={t('recordings.settings.quality')}><select value={f.quality} disabled={!canManage} onChange={(e) => setF({ ...f, quality: e.target.value as RecordingSettings['quality'] })}><option value="high">{t('recordings.quality.high')}</option><option value="medium">{t('recordings.quality.medium')}</option><option value="low">{t('recordings.quality.low')}</option></select></Field>
      <label className="row small"><input type="checkbox" checked={f.remuxToMp4} disabled={!canManage} onChange={(e) => setF({ ...f, remuxToMp4: e.target.checked })} style={{ width: 'auto' }} /> {t('recordings.settings.remux')}</label>
      <Field label={t('recordings.settings.ffmpegPath')} hint={data?.ffmpeg.available ? t('recordings.ffmpegFound', { path: data.ffmpeg.path ?? '', version: data.ffmpeg.version ?? '' }) : t('recordings.ffmpegMissing')}><input value={f.ffmpegPath} placeholder="ffmpeg" disabled={!canManage} onChange={(e) => setF({ ...f, ffmpegPath: e.target.value })} /></Field>
      <div className="row"><Button variant="primary" type="submit" disabled={!canManage}>{t('common.action.save')}</Button><Button onClick={async () => { try { const r = await post<{ available: boolean }>('/recordings/tools/detect'); toast(r.available ? t('recordings.ffmpegDetected') : t('recordings.ffmpegMissing'), r.available ? 'ok' : 'warn'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>{t('recordings.action.detectFfmpeg')}</Button></div>
      <p className="dim small" style={{ margin: 0 }}>{t('recordings.settings.naming')}</p>
    </form>
  </Panel>;
}

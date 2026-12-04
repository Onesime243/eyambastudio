import React, { useEffect, useRef, useState } from 'react';
import type { CameraSource } from '@eyamba/shared';
import { Button, ConfirmButton, Modal, Field, toast } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { wsClient } from '../../lib/ws.js';
import { del, patch, post } from '../../lib/api.js';
import { useCameraStream, attachStream } from './receiver.js';
import { StatusBadge, feedUrl, copyText, fmtRes, fmtKbps, fmtMs, fmtBattery } from './common.js';

type SourceWithSettings = CameraSource & { settings?: Record<string, unknown> };

/** Tuile d'une source : aperçu basse résolution (smartphones), état, statistiques et actions. */
export function SourceTile({ source, previews, canPair, canRevoke, onEdit }: { source: SourceWithSettings; previews: boolean; canPair: boolean; canRevoke: boolean; onEdit?: (s: SourceWithSettings) => void }) {
  const { t } = useT();
  const isPhone = source.kind === 'phone';
  const wantPreview = isPhone && previews && (source.status === 'online' || source.status === 'degraded' || source.status === 'connecting');
  const { stream, state } = useCameraStream(wantPreview ? source.id : undefined, 'preview', wantPreview);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => attachStream(video.current, stream), [stream]);
  const [renaming, setRenaming] = useState(false); const [name, setName] = useState(source.label);
  const s = source.stats; const lens = (s as { lens?: string } | undefined)?.lens;
  const rename = async () => { await wsClient.command('cameras.rename', { sourceId: source.id, label: name.trim() }); setRenaming(false); };
  return <div className="panel tight col" style={{ gap: 8 }}>
    <div className="preview-box" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {isPhone && <video ref={video} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', display: stream ? 'block' : 'none' }} />}
      {!stream && <span className="dim small" style={{ padding: 8, textAlign: 'center' }}>{isPhone ? (wantPreview ? t(state === 'waiting' ? 'cameras.feed.waiting' : state === 'lost' ? 'cameras.feed.lost' : 'cameras.feed.connecting') : t(`cameras.status.${source.status}`)) : t(`cameras.kind.${source.kind}`)}</span>}
      <span className="tag">{t(`cameras.kind.${source.kind}`)}</span>
    </div>
    <div className="row"><strong className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={source.label}>{source.label}</strong><StatusBadge status={source.status} /></div>
    {isPhone ? <dl className="small" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 10px', margin: 0 }}>
      <dt className="dim">{t('cameras.stat.resolution')}</dt><dd style={{ margin: 0 }}>{fmtRes(s)}</dd>
      <dt className="dim">{t('cameras.stat.bitrate')}</dt><dd style={{ margin: 0 }}>{fmtKbps(s?.bitrateKbps)}</dd>
      <dt className="dim">{t('cameras.stat.latency')}</dt><dd style={{ margin: 0 }}>{fmtMs(s?.rttMs)}</dd>
      <dt className="dim">{t('cameras.stat.battery')}</dt><dd style={{ margin: 0 }}>{fmtBattery(s?.battery)}</dd>
      <dt className="dim">{t('cameras.stat.lost')}</dt><dd style={{ margin: 0 }}>{s?.packetsLost ?? '—'}</dd>
      {lens && <><dt className="dim">{t('cameras.stat.lens')}</dt><dd style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lens}</dd></>}
    </dl> : <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summarize(source.settings)}</div>}
    <div className="row wrap">
      {isPhone && <Button size="sm" onClick={async () => { if (await copyText(feedUrl(source.id))) toast(t('cameras.pair.copied'), 'ok'); }} title={t('cameras.obs.hint')}>{t('cameras.action.copyObs')}</Button>}
      {isPhone && <a className="btn sm" href={feedUrl(source.id)} target="_blank" rel="noreferrer">{t('cameras.action.openFeed')}</a>}
      {canPair && <Button size="sm" onClick={() => { setName(source.label); setRenaming(true); }}>{t('cameras.action.rename')}</Button>}
      {canPair && !isPhone && onEdit && <Button size="sm" onClick={() => onEdit(source)}>{t('cameras.action.edit')}</Button>}
      {canRevoke && isPhone && source.status !== 'revoked' && <ConfirmButton label={t('cameras.action.revoke')} message={t('cameras.revoke.message', { label: source.label })} onConfirm={async () => { await wsClient.command('cameras.revoke', { sourceId: source.id }); }} />}
      {canRevoke && (!isPhone || source.status === 'revoked') && <ConfirmButton label={t('cameras.action.delete')} message={t('cameras.delete.message', { label: source.label })} irreversible onConfirm={async () => { await del(`/cameras/${source.id}`); }} />}
    </div>
    <Modal open={renaming} onClose={() => setRenaming(false)} title={t('cameras.rename.title')} footer={<><Button onClick={() => setRenaming(false)}>{t('common.action.cancel')}</Button><Button variant="primary" disabled={!name.trim()} onClick={() => void rename().catch((e) => toast((e as Error).message, 'err'))}>{t('common.action.save')}</Button></>}>
      <Field label={t('cameras.rename.label')}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void rename(); }} /></Field>
    </Modal>
  </div>;
}

function summarize(settings?: Record<string, unknown>): string {
  if (!settings) return '';
  return ['device', 'url', 'path', 'notes'].map((k) => settings[k]).filter((v) => typeof v === 'string' && v).join(' · ');
}

/** Formulaire d'une source déclarative (USB, capture, IP, écran, fichier). Le mot de passe part au coffre, jamais réaffiché. */
export function DeclaredSourceModal({ open, onClose, source }: { open: boolean; onClose: () => void; source?: SourceWithSettings | null }) {
  const { t } = useT();
  const [label, setLabel] = useState(''); const [kind, setKind] = useState<'usb' | 'capture' | 'ip' | 'screen' | 'file'>('usb');
  const [f, setF] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setErr(null); setLabel(source?.label ?? ''); setKind((source?.kind as typeof kind) ?? 'usb');
    const st = source?.settings ?? {}; setF({ device: str(st.device), url: str(st.url), username: str(st.username), path: str(st.path), notes: str(st.notes), password: '' });
  }, [open, source]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const settings: Record<string, string> = {}; for (const k of ['device', 'url', 'username', 'path', 'notes', 'password']) if (f[k]) settings[k] = f[k];
      if (source) await patch(`/cameras/${source.id}`, { label, settings }); else await post('/cameras', { label, kind, settings });
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title={t('cameras.source.title')} footer={<><Button onClick={onClose} disabled={busy}>{t('common.action.cancel')}</Button><Button variant="primary" disabled={busy || !label.trim()} onClick={() => void save()}>{t('common.action.save')}</Button></>}>
    <p className="muted small">{t('cameras.source.intro')}</p>
    <div className="col">
      <Field label={t('cameras.source.label')}><input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} autoFocus /></Field>
      <Field label={t('cameras.source.kind')}><select value={kind} disabled={!!source} onChange={(e) => setKind(e.target.value as typeof kind)}>{(['usb', 'capture', 'ip', 'screen', 'file'] as const).map((k) => <option key={k} value={k}>{t(`cameras.kind.${k}`)}</option>)}</select></Field>
      {(kind === 'usb' || kind === 'capture' || kind === 'screen') && <Field label={t('cameras.source.device')}><input value={f.device ?? ''} onChange={set('device')} maxLength={200} /></Field>}
      {kind === 'ip' && <>
        <Field label={t('cameras.source.url')}><input value={f.url ?? ''} onChange={set('url')} maxLength={500} placeholder="rtsp://192.168.1.50:554/stream" /></Field>
        <Field label={t('cameras.source.username')}><input value={f.username ?? ''} onChange={set('username')} maxLength={100} autoComplete="off" /></Field>
        <Field label={source?.settings?.hasPassword ? t('cameras.source.passwordKept') : t('cameras.source.password')}><input type="password" value={f.password ?? ''} onChange={set('password')} maxLength={200} autoComplete="new-password" /></Field>
      </>}
      {kind === 'file' && <Field label={t('cameras.source.path')}><input value={f.path ?? ''} onChange={set('path')} maxLength={1000} /></Field>}
      <Field label={t('cameras.source.notes')}><textarea value={f.notes ?? ''} onChange={set('notes')} maxLength={500} /></Field>
      {err && <p className="small" style={{ color: 'var(--err)' }}>✖ {err}</p>}
    </div>
  </Modal>;
}
const str = (v: unknown) => (typeof v === 'string' ? v : '');

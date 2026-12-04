import React, { useState } from 'react';
import { useT } from '../../i18n/index.js';
import { Badge, Button, ConfirmButton, Panel, toast } from '../ui.js';
import { get, post } from '../../lib/api.js';
import { wsClient } from '../../lib/ws.js';
import type { BroadcastSlice } from './model.js';
import { fmtMbps } from './model.js';

/**
 * Bandeau global : ingest OBS (URL + clé sur demande), FFmpeg détecté ou non, estimation du débit montant,
 * interrupteur « Mode répétition » et boutons Démarrer / Tout arrêter (confirmation listant les destinations réelles).
 */
export function IngestBanner({ b, canConfigure, canPublish, rehearsal, setRehearsal, selectedLabels, onStart, onStopAll }: {
  b: BroadcastSlice; canConfigure: boolean; canPublish: boolean; rehearsal: boolean; setRehearsal: (v: boolean) => void;
  selectedLabels: string[]; onStart: () => Promise<void>; onStopAll: () => Promise<void>;
}) {
  const { t } = useT();
  const [key, setKey] = useState<{ server: string; streamKey: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const reveal = async () => { setBusy(true); try { setKey(await get<{ server: string; streamKey: string }>('/broadcasts/ingest/key')); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); } };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast(t('broadcast.ingest.copied'), 'ok'); } catch { toast(t('common.error.generic'), 'err'); } };
  const mbps = fmtMbps(b.estimatedUplinkKbps); const warn = b.estimatedUplinkKbps > b.uplinkWarnAboveKbps;
  const list = selectedLabels.length ? selectedLabels.join(', ') : t('broadcast.confirm.noDestination');

  return <div className="grid cols-3" style={{ marginBottom: 12 }}>
    <Panel title={t('broadcast.ingest.title')} tight>
      <div className="row wrap small" style={{ marginBottom: 6 }}>
        {!b.ingest.enabled ? <Badge kind="warn">⊘ {t('broadcast.ingest.disabled')}</Badge> : b.ingest.listening ? <Badge kind="info">◉ {t('broadcast.ingest.listening')}</Badge> : <Badge kind="err">✖ {t('broadcast.ingest.down')}</Badge>}
        {b.ingest.enabled && (b.ingest.publishing ? <Badge kind="ok">▲ {t('broadcast.ingest.publishing')}</Badge> : <Badge kind="warn">○ {t('broadcast.ingest.notPublishing')}</Badge>)}
      </div>
      {b.ingest.error && <p className="small" style={{ color: 'var(--err)' }}>✖ {b.ingest.error}</p>}
      {b.ingest.publisher && <p className="small dim">{t('broadcast.ingest.publisher', { width: b.ingest.publisher.width, height: b.ingest.publisher.height, fps: b.ingest.publisher.fps, ip: b.ingest.publisher.ip })}</p>}
      <div className="small muted">{t('broadcast.ingest.server')}</div>
      <div className="row"><code className="grow mono">{b.ingest.url || '—'}</code>{b.ingest.url && <Button size="sm" onClick={() => copy(b.ingest.url)}>{t('broadcast.ingest.copy')}</Button>}</div>
      <div className="small muted" style={{ marginTop: 6 }}>{t('broadcast.ingest.key')}</div>
      <div className="row">
        <code className="grow mono" style={{ wordBreak: 'break-all' }}>{key ? key.streamKey : (b.ingest.hasKey ? '••••••••••••' : '—')}</code>
        {canConfigure && (key ? <><Button size="sm" onClick={() => copy(key.streamKey)}>{t('broadcast.ingest.copy')}</Button><Button size="sm" onClick={() => setKey(null)}>{t('broadcast.ingest.hide')}</Button></> : <Button size="sm" disabled={busy || !b.ingest.enabled} onClick={reveal}>{t('broadcast.ingest.show')}</Button>)}
      </div>
      <p className="small dim">{t('broadcast.ingest.keyHint')}</p>
      {canConfigure && b.ingest.enabled && !b.active && <ConfirmButton variant="danger" label={t('broadcast.ingest.rotate')} message={t('broadcast.ingest.rotate.confirm')} onConfirm={async () => { await wsClient.command('broadcast.rotateIngestKey'); setKey(null); }} />}
    </Panel>

    <Panel title={t('broadcast.ffmpeg.title')} tight>
      <div className="row wrap" style={{ marginBottom: 6 }}>
        {b.ffmpeg.available ? <Badge kind="ok">✔ {t('broadcast.ffmpeg.ok')} {b.ffmpeg.version}</Badge> : <Badge kind="err">✖ {t('broadcast.ffmpeg.missing')}</Badge>}
        {b.relayMode === 'simulated' && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
      </div>
      {b.ffmpeg.available ? <>
        <p className="small mono dim">{b.ffmpeg.path}</p>
        <p className="small dim">{t('broadcast.ffmpeg.encoders', { list: b.ffmpeg.encoders.join(', ') || '—' })} · {t('broadcast.ffmpeg.portraitEncoder', { enc: b.portraitEncoder })}</p>
      </> : <>
        {b.ffmpeg.error && <p className="small" style={{ color: 'var(--err)' }}>{b.ffmpeg.error}</p>}
        <p className="small">{t('broadcast.ffmpeg.install')}</p>
      </>}
      <p className="small"><strong>{t(`broadcast.relay.mode.${b.relayMode}`)}</strong></p>
      {canConfigure && <Button size="sm" onClick={async () => { try { await post('/broadcasts/ffmpeg/detect'); } catch (e) { toast((e as Error).message, 'err'); } }}>{t('broadcast.ffmpeg.detect')}</Button>}
      <hr />
      <div className="small muted">{t('broadcast.uplink.title')}</div>
      <p style={{ margin: '2px 0', fontSize: 18, fontWeight: 650 }}>{t('broadcast.uplink.value', { mbps, count: b.active ? b.running : selectedLabels.length })}</p>
      <p className="small dim">{t('broadcast.uplink.hint')}</p>
      {warn && <p className="small" style={{ color: 'var(--warn)' }}>⚠ {t('broadcast.uplink.warn')}</p>}
    </Panel>

    <Panel tight>
      <label className="row" style={{ cursor: 'pointer', padding: '10px 8px', border: `2px solid ${rehearsal ? '#d8a8ff' : 'var(--border-strong)'}`, borderRadius: 8, background: rehearsal ? '#2a1f33' : 'var(--bg-2)' }}>
        <input type="checkbox" style={{ width: 22, height: 22 }} checked={rehearsal} disabled={b.active} onChange={(e) => setRehearsal(e.target.checked)} />
        <span style={{ fontWeight: 700, fontSize: 15 }}>{t('broadcast.rehearsal.label')}</span>
      </label>
      <p className="small" style={{ color: rehearsal ? '#d8a8ff' : 'var(--fg-muted)' }}>{rehearsal ? t('broadcast.rehearsal.on') : t('broadcast.rehearsal.off')}</p>
      {b.active && <div className="row wrap" style={{ marginBottom: 8 }}>
        {b.rehearsal ? <Badge kind="sim">{t('common.status.rehearsal')}</Badge> : <Badge kind="live">{t('common.status.live')}</Badge>}
        {b.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
        <span className="small">{t('broadcast.sending.count', { n: b.sending })}</span>
      </div>}
      <div className="row wrap">
        {!b.active
          ? <ConfirmButton variant={rehearsal ? 'primary' : 'live'} disabled={!canPublish || selectedLabels.length === 0 || b.relayMode === 'unavailable'} label={`${rehearsal ? '▶ ' + t('broadcast.action.startRehearsal') : '● ' + t('broadcast.action.start')}`} message={rehearsal ? t('broadcast.confirm.startRehearsal', { list }) : t('broadcast.confirm.start', { list })} onConfirm={onStart} />
          : <ConfirmButton variant="danger" disabled={!canPublish} label={`■ ${t('broadcast.action.stopAll')}`} message={t('broadcast.confirm.stopAll')} onConfirm={onStopAll} />}
      </div>
      <p className="small dim" style={{ marginTop: 8 }}>{t('broadcast.notice.keysNever')}</p>
    </Panel>
  </div>;
}

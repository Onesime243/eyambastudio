import React from 'react';
import { useT } from '../../i18n/index.js';
import { Badge, Button, ConfirmButton } from '../ui.js';
import { wsClient } from '../../lib/ws.js';
import { toast } from '../ui.js';
import { configured, fmtDuration, isFailing, isRunning, stateBadge, type DestinationView } from './model.js';

/** Carte d'une destination : plateforme, orientation, profil, état (texte + symbole), statistiques, erreur lisible, actions. */
export function DestinationCard({ d, active, rehearsal, canControl, canConfigure, canSimulate, onEdit, onDelete }: {
  d: DestinationView; active: boolean; rehearsal: boolean; canControl: boolean; canConfigure: boolean; canSimulate: boolean; onEdit: () => void; onDelete: () => Promise<void>;
}) {
  const { t } = useT();
  const badge = stateBadge(d.state, d.rehearsal); const running = isRunning(d.state); const failing = isFailing(d.state);
  const p = d.profile;
  const mode = rehearsal ? t('broadcast.confirm.rehearsal') : t('broadcast.confirm.real');
  return <section className="panel" style={{ borderColor: failing ? 'var(--err)' : d.state === 'sending' ? (d.rehearsal ? '#d8a8ff' : 'var(--ok)') : undefined, opacity: d.enabled ? 1 : 0.65 }}>
    <div className="panel-head">
      <h2 className="grow" style={{ fontSize: 15 }}>{d.label}</h2>
      {d.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
      <Badge kind={badge.kind}>{badge.symbol} {t(badge.key)}</Badge>
    </div>
    <div className="row wrap small muted" style={{ marginBottom: 6 }}>
      <span className="pill">{t(`broadcast.platform.${d.platform}`)}</span>
      <span className="pill">{d.orientation === 'portrait' ? '▯' : '▭'} {t(`broadcast.orientation.${d.orientation}`)}</span>
      {!d.enabled && <span className="pill">{t('broadcast.card.disabled')}</span>}
      {!d.rtmpUrl && <span className="pill" style={{ color: 'var(--warn)' }}>⚠ {t('broadcast.card.noUrl')}</span>}
      {!d.hasKey && <span className="pill" style={{ color: 'var(--warn)' }}>⚠ {t('broadcast.card.noKey')}</span>}
    </div>
    <p className="small dim" style={{ margin: '0 0 6px' }}>{t('broadcast.card.profile', { w: p.width, h: p.height, fps: p.fps, v: p.videoKbps, a: p.audioKbps, codec: p.codec.toUpperCase(), acodec: p.audioCodec.toUpperCase() })}</p>
    <p className="small mono dim" style={{ margin: '0 0 6px', wordBreak: 'break-all' }}>{d.rtmpUrl || '—'}{d.hasKey ? '/••••••' : ''}</p>
    {failing && <p className="small" style={{ color: 'var(--err)', margin: '4px 0' }}>⚠ {t('broadcast.state.viewersLost')}</p>}
    {d.lastError && <p className="small" style={{ color: failing ? 'var(--err)' : 'var(--fg-muted)', margin: '4px 0' }}>{t('broadcast.stats.lastError')} : {d.lastError}</p>}
    {d.stats && (running || d.state === 'stopped') && <div className="grid cols-4 small" style={{ gap: 6, margin: '6px 0' }}>
      <Stat label={t('broadcast.stats.bitrate')} value={`${d.stats.bitrateKbps ?? 0} kbit/s`} />
      <Stat label={t('broadcast.stats.dropped')} value={String(d.stats.droppedFrames ?? 0)} />
      <Stat label={t('broadcast.stats.duration')} value={fmtDuration(d.stats.durationSec)} />
      <Stat label={t('broadcast.stats.reconnects')} value={String(d.stats.reconnects ?? 0)} />
    </div>}
    <div className="row wrap" style={{ marginTop: 6 }}>
      {canControl && (running
        ? <ConfirmButton variant="danger" label={`■ ${t('broadcast.action.stopOne')}`} message={t('broadcast.confirm.stopOne', { label: d.label })} onConfirm={async () => { await wsClient.command('broadcast.stopDestination', { id: d.id }); }} />
        : <ConfirmButton variant={rehearsal ? 'primary' : 'live'} disabled={!configured(d) || !d.enabled} label={`▶ ${t('broadcast.action.startOne')}`} message={t('broadcast.confirm.startOne', { label: d.label, mode })} onConfirm={async () => { await wsClient.command('broadcast.startDestination', { id: d.id, rehearsal: active ? undefined : rehearsal, confirm: true }); }} />)}
      {canSimulate && running && d.simulated && <Button size="sm" onClick={async () => { try { await wsClient.command('broadcast.simulateFailure', { destinationId: d.id, outageMs: 8000 }); } catch (e) { toast((e as Error).message, 'err'); } }}>⚡ {t('broadcast.action.simulateFailure')}</Button>}
      <span className="right" />
      {canConfigure && <Button size="sm" disabled={running} onClick={onEdit}>{t('broadcast.action.edit')}</Button>}
      {canConfigure && <ConfirmButton variant="danger" disabled={running} label={t('broadcast.action.delete')} message={t('broadcast.confirm.delete', { label: d.label })} irreversible onConfirm={onDelete} />}
    </div>
  </section>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div style={{ background: 'var(--bg-2)', borderRadius: 5, padding: '4px 8px' }}><div className="dim" style={{ fontSize: 10.5, textTransform: 'uppercase' }}>{label}</div><div className="mono">{value}</div></div>;
}

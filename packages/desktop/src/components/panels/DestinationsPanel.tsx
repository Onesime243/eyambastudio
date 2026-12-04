import React from 'react';
import { useT } from '../../i18n/index.js';
import { Badge, Button, ConfirmButton, Empty, Panel } from '../ui.js';
import { useSession, can } from '../../lib/session.js';
import { wsClient } from '../../lib/ws.js';
import { navigate } from '../../lib/router.js';
import { useBroadcast, stateBadge, isFailing, configured, fmtMbps } from '../broadcast/model.js';

/**
 * DestinationsPanel (compact, vue Régie) : état de chaque destination (texte + symbole), nombre en envoi,
 * bouton global « Tout arrêter » (confirmation) ou lien vers la vue Diffusion pour démarrer.
 */
export function DestinationsPanel({ compact }: { compact?: boolean }) {
  const { t } = useT(); const session = useSession(); const { broadcast: b, destinations } = useBroadcast();
  const canPublish = can(session, 'broadcasts.publish');
  const failing = destinations.filter((d) => isFailing(d.state));
  const shown = compact ? destinations.filter((d) => d.enabled) : destinations;
  return <Panel title={t('broadcast.panel.title')} tight actions={<div className="row">
    {b?.active && (b.rehearsal ? <Badge kind="sim">{t('common.status.rehearsal')}</Badge> : <Badge kind="live">{t('common.status.live')}</Badge>)}
    {b?.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
    <Button size="sm" onClick={() => navigate('/broadcast')}>{t('broadcast.panel.open')} ›</Button>
  </div>}>
    {b && <div className="row wrap small muted" style={{ marginBottom: 6 }}>
      {b.ingest.enabled && (b.ingest.publishing ? <Badge kind="ok">▲ {t('broadcast.ingest.publishing')}</Badge> : <Badge kind="warn">○ {t('broadcast.ingest.notPublishing')}</Badge>)}
      {!b.ffmpeg.available && b.relayMode === 'unavailable' && <Badge kind="err">✖ {t('broadcast.ffmpeg.missing')}</Badge>}
      {b.active && <span>{t('broadcast.sending.count', { n: b.sending })} · ≈ {fmtMbps(b.estimatedUplinkKbps)} Mbit/s</span>}
    </div>}
    {failing.length > 0 && <p role="alert" className="small" style={{ color: 'var(--err)', margin: '4px 0' }}>⚠ {failing.map((d) => d.label).join(', ')} — {t('broadcast.state.viewersLost')}</p>}
    {shown.length === 0 ? <Empty>{t('broadcast.panel.none')}</Empty> : <div className="list">
      {shown.map((d) => { const s = stateBadge(d.state, d.rehearsal); return <div key={d.id} className="list-item" style={{ cursor: 'default' }}>
        <span className="grow"><strong>{d.label}</strong> <span className="dim small">{t(`broadcast.platform.${d.platform}`)} · {d.orientation === 'portrait' ? '▯' : '▭'}{!configured(d) ? ` · ⚠ ${t('broadcast.state.unconfigured')}` : ''}</span></span>
        {d.stats && d.state === 'sending' && <span className="mono small dim">{d.stats.bitrateKbps ?? 0} kbit/s</span>}
        <Badge kind={s.kind}>{s.symbol} {t(s.key)}</Badge>
      </div>; })}
    </div>}
    {canPublish && b?.active && <div className="row" style={{ marginTop: 8 }}><ConfirmButton variant="danger" label={`■ ${t('broadcast.action.stopAll')}`} message={t('broadcast.confirm.stopAll')} onConfirm={async () => { await wsClient.command('broadcast.stop'); }} /></div>}
  </Panel>;
}

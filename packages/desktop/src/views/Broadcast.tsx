import React, { useMemo, useState } from 'react';
import { useT } from '../i18n/index.js';
import { useSession, can } from '../lib/session.js';
import { wsClient } from '../lib/ws.js';
import { del } from '../lib/api.js';
import { Button, Empty, Spinner } from '../components/ui.js';
import { useBroadcast, configured, isFailing, type DestinationView } from '../components/broadcast/model.js';
import { IngestBanner } from '../components/broadcast/IngestBanner.js';
import { DestinationCard } from '../components/broadcast/DestinationCard.js';
import { DestinationForm } from '../components/broadcast/DestinationForm.js';
import { SessionHistory } from '../components/broadcast/SessionHistory.js';

/**
 * Vue Diffusion : bandeau global (ingest OBS, FFmpeg, débit, répétition, démarrer / tout arrêter), cartes des destinations,
 * formulaire d'ajout / édition, historique des sessions. L'état vient des tranches `broadcast` et `destinations`.
 */
export function BroadcastView(_props: { id?: string; tab?: string }) {
  const { t } = useT(); const session = useSession();
  const { broadcast: b, destinations } = useBroadcast();
  const [rehearsal, setRehearsal] = useState(true); // répétition par défaut : rien ne part sans choix explicite
  const [form, setForm] = useState<{ open: boolean; editing: DestinationView | null }>({ open: false, editing: null });
  const [histKey, setHistKey] = useState(0);
  const canConfigure = can(session, 'broadcasts.configure'); const canControl = can(session, 'broadcasts.control'); const canPublish = can(session, 'broadcasts.publish');
  const canSimulate = !!session.system && session.system.mode === 'dev' && session.system.simulatedAllowed && canControl;
  const selected = useMemo(() => destinations.filter((d) => d.enabled && configured(d)), [destinations]);
  const failing = destinations.filter((d) => isFailing(d.state));
  const effectiveRehearsal = b?.active ? b.rehearsal : rehearsal;

  if (!b) return <div><div className="page-head"><h1>{t('broadcast.title')}</h1></div><Spinner /></div>;
  const start = async () => { await wsClient.command('broadcast.start', { rehearsal, confirm: true, destinationIds: selected.map((d) => d.id) }); setHistKey((k) => k + 1); };
  const stopAll = async () => { await wsClient.command('broadcast.stop'); setHistKey((k) => k + 1); };

  return <div>
    <div className="page-head"><h1>{t('broadcast.title')}</h1><span className="muted small grow">{t('broadcast.intro')}</span>{canConfigure && <Button variant="primary" onClick={() => setForm({ open: true, editing: null })}>+ {t('broadcast.action.add')}</Button>}</div>
    {b.active && failing.length > 0 && <div role="alert" className="panel" style={{ borderColor: 'var(--err)', marginBottom: 12 }}><strong style={{ color: 'var(--err)' }}>⚠ {failing.map((d) => d.label).join(', ')}</strong> — {t('broadcast.state.viewersLost')}</div>}
    <IngestBanner b={b} canConfigure={canConfigure} canPublish={canPublish} rehearsal={effectiveRehearsal} setRehearsal={setRehearsal} selectedLabels={selected.map((d) => d.label)} onStart={start} onStopAll={stopAll} />
    {destinations.length === 0 ? <Empty>{t('broadcast.panel.none')}</Empty> : <div className="grid cols-2" style={{ marginBottom: 12 }}>
      {destinations.map((d) => <DestinationCard key={d.id} d={d} active={b.active} rehearsal={effectiveRehearsal} canControl={canControl} canConfigure={canConfigure} canSimulate={canSimulate} onEdit={() => setForm({ open: true, editing: d })} onDelete={async () => { await del(`/destinations/${d.id}`); }} />)}
    </div>}
    <p className="small dim">{t('broadcast.notice.noOauth')}</p>
    <SessionHistory refreshKey={`${histKey}-${b.active}`} />
    <DestinationForm open={form.open} editing={form.editing} onClose={() => setForm((f) => ({ ...f, open: false }))} onSaved={() => { /* la tranche destinations est republiée par le serveur */ }} />
  </div>;
}

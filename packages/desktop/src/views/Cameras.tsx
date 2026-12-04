import React, { useState } from 'react';
import type { CameraSource, PairingSession } from '@eyamba/shared';
import { useT } from '../i18n/index.js';
import { Button, Panel, Empty, Badge, toast } from '../components/ui.js';
import { useSlice } from '../lib/store.js';
import { useSession, can } from '../lib/session.js';
import { wsClient } from '../lib/ws.js';
import { PairModal } from '../components/cameras/PairModal.js';
import { SourceTile, DeclaredSourceModal } from '../components/cameras/SourceTile.js';
import { IceSettingsPanel } from '../components/cameras/IceSettingsPanel.js';

type SourceWithSettings = CameraSource & { settings?: Record<string, unknown> };

/**
 * Vue Caméras : appairage des smartphones (QR), demandes en attente, grille des sources avec aperçu et statistiques,
 * sources déclaratives (USB, HDMI, IP, écran, fichier) et réglages ICE.
 */
export function CamerasView(_props: { id?: string; tab?: string }) {
  const { t } = useT(); const session = useSession();
  const cameras = useSlice<SourceWithSettings[]>('cameras') ?? [];
  const pairing = useSlice<PairingSession[]>('pairing') ?? [];
  const [pairOpen, setPairOpen] = useState(false); const [sourceOpen, setSourceOpen] = useState(false); const [editing, setEditing] = useState<SourceWithSettings | null>(null);
  const [previews, setPreviews] = useState(true);
  const canPair = can(session, 'cameras.pair'); const canRevoke = can(session, 'cameras.revoke'); const canSettings = can(session, 'settings.manage');
  const pending = pairing.filter((p) => p.state === 'pending_approval'); const waiting = pairing.filter((p) => p.state === 'waiting');
  return <div>
    <div className="page-head"><h1>{t('cameras.title')}</h1>
      <div className="row right">
        <Button size="sm" variant="ghost" onClick={() => setPreviews(!previews)} aria-pressed={previews}>{previews ? '▶ ' + t('cameras.previewsOn') : '⏸ ' + t('cameras.previewsOff')}</Button>
        {canPair && <Button onClick={() => { setEditing(null); setSourceOpen(true); }}>{t('cameras.addSource')}</Button>}
        {canPair && <Button variant="primary" onClick={() => setPairOpen(true)}>{t('cameras.addPhone')}</Button>}
      </div>
    </div>
    {(pending.length > 0 || waiting.length > 0) && <Panel title={<>{t('cameras.pending.title')} <Badge kind="warn">{pending.length}</Badge></>} className="col">
      <div className="list">
        {pending.map((p) => <PendingRow key={p.id} p={p} canPair={canPair} />)}
        {waiting.map((p) => <div key={p.id} className="list-item" style={{ cursor: 'default' }}><span className="muted small grow">○ {t('cameras.pending.waitingPhone')} — {t('cameras.pending.code', { code: p.code })}</span>{canPair && <Button size="sm" onClick={() => void wsClient.command('cameras.cancelPairing', { sessionId: p.id }).catch((e) => toast((e as Error).message, 'err'))}>{t('cameras.pair.cancel')}</Button>}</div>)}
      </div>
    </Panel>}
    <Panel title={t('cameras.sources.title')} className="col" >
      {cameras.length === 0 ? <Empty>{t('cameras.sources.empty')}</Empty> : <div className="grid cols-3">{cameras.map((c) => <SourceTile key={c.id} source={c} previews={previews} canPair={canPair} canRevoke={canRevoke} onEdit={(s) => { setEditing(s); setSourceOpen(true); }} />)}</div>}
    </Panel>
    {canSettings && <div style={{ marginTop: 12 }}><IceSettingsPanel /></div>}
    <PairModal open={pairOpen} onClose={() => setPairOpen(false)} />
    <DeclaredSourceModal open={sourceOpen} onClose={() => setSourceOpen(false)} source={editing} />
  </div>;
}

/** Ligne d'une demande d'appairage réclamée par un téléphone : nom proposé, approuver / refuser. */
function PendingRow({ p, canPair }: { p: PairingSession; canPair: boolean }) {
  const { t } = useT();
  const info = (p.deviceInfo ?? {}) as { label?: string; platform?: string; ua?: string };
  const [label, setLabel] = useState(info.label || ''); const [busy, setBusy] = useState(false);
  const run = async (name: string, payload: unknown) => { setBusy(true); try { await wsClient.command(name, payload); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); } };
  return <div className="list-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
    <div className="grow"><div><strong>{info.label || t('cameras.kind.phone')}</strong> <span className="pill">{info.platform || '?'}</span> <span className="dim small">{t('cameras.pending.code', { code: p.code })}</span></div><div className="dim small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 520 }}>{t('cameras.pending.device')} : {info.ua || '—'}</div></div>
    {canPair && <>
      <input style={{ width: 220 }} placeholder={t('cameras.pending.label')} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} />
      <Button variant="primary" disabled={busy} onClick={() => void run('cameras.approve', { sessionId: p.id, label: label.trim() || undefined })}>{t('cameras.pending.approve')}</Button>
      <Button variant="danger" disabled={busy} onClick={() => void run('cameras.reject', { sessionId: p.id })}>{t('cameras.pending.reject')}</Button>
    </>}
  </div>;
}

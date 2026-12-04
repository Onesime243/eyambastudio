import React, { useEffect, useState } from 'react';
import { useSlice } from '../../lib/store.js';
import { wsClient } from '../../lib/ws.js';
import { useT } from '../../i18n/index.js';
import { useSession } from '../../lib/session.js';
import { Badge, Button, Modal, toast } from '../ui.js';
import { formatBytes, formatDuration } from '../engine/format.js';
import { RECORDING_TOGGLE_EVENT } from '../engine/useEngineShortcuts.js';
import type { DiskState, RecordingState } from '../engine/types.js';
import type { EngineStatus } from '@eyamba/shared';
import '../engine/engine.css';

/** Bouton ENR (démarrage et arrêt confirmés), durée, taille, espace disque, chapitre rapide. Raccourci R via la vue Régie. */
export function RecordingPanel({ compact }: { compact?: boolean }) {
  const { t } = useT(); const rec = useSlice<RecordingState>('recording'); const disk = useSlice<DiskState>('disk'); const eng = useSlice<EngineStatus>('engine'); const session = useSession();
  const service = useSlice<{ serviceId?: string | null }>('service');
  const [confirm, setConfirm] = useState<'start' | 'stop' | null>(null); const [busy, setBusy] = useState(false); const [chapter, setChapter] = useState(''); const [now, setNow] = useState(Date.now());
  const active = !!rec?.active; const canControl = session.permissions.has('recordings.control');
  useEffect(() => { if (!active) return; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [active]);
  useEffect(() => { const h = () => { if (canControl) setConfirm(rec?.active ? 'stop' : 'start'); }; window.addEventListener(RECORDING_TOGGLE_EVENT, h); return () => window.removeEventListener(RECORDING_TOGGLE_EVENT, h); }, [rec?.active, canControl]);
  const go = async () => {
    setBusy(true);
    try { if (confirm === 'start') { await wsClient.command('recording.start', { serviceId: service?.serviceId ?? null }); toast(t('recordings.started'), 'ok'); } else { await wsClient.command('recording.stop'); toast(t('recordings.stopped'), 'ok'); } setConfirm(null); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  const addChapter = async () => { const label = chapter.trim(); if (!label) return; try { await wsClient.command('recording.chapter', { label }); setChapter(''); toast(t('recordings.chapterAdded'), 'ok'); } catch (e) { toast((e as Error).message, 'err'); } };
  const elapsed = active && rec?.current ? (now - Date.parse(rec.current.startedAt)) / 1000 : 0;
  const freeGb = disk ? disk.freeBytes / 1024 ** 3 : null; const pct = disk && disk.totalBytes ? Math.round((1 - disk.freeBytes / disk.totalBytes) * 100) : 0;
  return <div className="col">
    <div className="rec-state"><span className={`rec-dot ${active ? 'on' : ''}`} aria-hidden /><span>{active ? t('common.status.recording') : t('recordings.idle')}</span><span className="grow" style={{ textAlign: 'right' }}>{active ? formatDuration(elapsed) : '00:00'}</span></div>
    <div className="row wrap">
      {active ? <Button variant="danger" size={compact ? '' : 'lg'} disabled={!canControl || busy} onClick={() => setConfirm('stop')} title="R">■ {t('recordings.stop')}</Button>
        : <Button variant="live" size={compact ? '' : 'lg'} disabled={!canControl || busy || !eng?.connected || !!disk?.blocked} onClick={() => setConfirm('start')} title="R">● {t('recordings.start')}</Button>}
      {active && rec?.current && <span className="mono small">{formatBytes(rec.current.sizeBytes)}</span>}
      {!eng?.connected && <Badge kind="err">{t('engine.status.disconnected')}</Badge>}
      {eng?.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
    </div>
    {active && <div className="row"><input placeholder={t('recordings.chapterPlaceholder')} value={chapter} onChange={(e) => setChapter(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addChapter(); }} aria-label={t('recordings.chapter')} /><Button size="sm" onClick={addChapter} disabled={!chapter.trim()}>{t('recordings.chapter')}</Button></div>}
    {active && rec?.current && rec.current.chapters.length > 0 && <div className="dim small">{t('recordings.chapters')} : {rec.current.chapters.length}</div>}
    {disk && <div className="col" style={{ gap: 3 }}>
      <div className="row small"><span className="muted grow">{t('recordings.diskFree')}</span><span className={`mono ${disk.blocked ? '' : ''}`}>{formatBytes(disk.freeBytes)} / {formatBytes(disk.totalBytes)}</span></div>
      <div className={`disk-bar ${disk.blocked ? 'blocked' : disk.warning ? 'warn' : ''}`}><span style={{ width: `${pct}%` }} /></div>
      {disk.blocked && <Badge kind="err">{t('recordings.diskBlocked', { gb: freeGb!.toFixed(1) })}</Badge>}
      {!disk.blocked && disk.warning && <Badge kind="warn">{t('recordings.diskWarning', { gb: freeGb!.toFixed(1) })}</Badge>}
    </div>}
    {rec && !rec.ffmpeg.available && !compact && <div className="dim small">{t('recordings.ffmpegMissingShort')}</div>}
    <Modal open={confirm !== null} onClose={() => !busy && setConfirm(null)} title={t('common.confirm.title')} footer={<>
      <Button onClick={() => setConfirm(null)} disabled={busy}>{t('common.action.cancel')}</Button>
      <Button variant={confirm === 'start' ? 'live' : 'danger'} disabled={busy} onClick={go}>{busy ? '…' : confirm === 'start' ? `● ${t('recordings.start')}` : `■ ${t('recordings.stop')}`}</Button>
    </>}>
      <p>{confirm === 'start' ? t('recordings.confirmStart') : t('recordings.confirmStop')}</p>
      {confirm === 'start' && disk?.warning && <p className="small" style={{ color: 'var(--warn)' }}>⚠ {t('recordings.diskWarning', { gb: (freeGb ?? 0).toFixed(1) })}</p>}
    </Modal>
  </div>;
}

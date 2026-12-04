import React, { useEffect, useState } from 'react';
import type { PairingSession } from '@eyamba/shared';
import { Button, Modal, ErrorText, toast } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { post } from '../../lib/api.js';
import { wsClient } from '../../lib/ws.js';
import { useSlice } from '../../lib/store.js';
import { copyText } from './common.js';

interface Pair { id: string; code: string; url: string; qrDataUrl: string; expiresAt: string }

/** Modale d'appairage : QR + code + adresse + conseils réseau. Suit la session dans la tranche `pairing`. */
export function PairModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const [pair, setPair] = useState<Pair | null>(null); const [error, setError] = useState<unknown>(null);
  const pairing = useSlice<PairingSession[]>('pairing') ?? [];
  const live = pair ? pairing.find((p) => p.id === pair.id) : undefined;
  useEffect(() => {
    if (!open) { setPair(null); setError(null); return; }
    let alive = true;
    post<Pair>('/cameras/pair', {}).then((p) => alive && setPair(p)).catch((e) => alive && setError(e));
    return () => { alive = false; };
  }, [open]);
  const cancel = async () => { if (pair && live) { try { await wsClient.command('cameras.cancelPairing', { sessionId: pair.id }); } catch { /* déjà terminée */ } } onClose(); };
  const expires = pair ? new Date(pair.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  return <Modal open={open} onClose={onClose} title={t('cameras.pair.title')} wide footer={<>
    {pair && live && live.state === 'waiting' && <Button onClick={() => void cancel()}>{t('cameras.pair.cancel')}</Button>}
    <Button variant="primary" onClick={onClose}>{t('common.action.close')}</Button>
  </>}>
    <p className="muted">{t('cameras.pair.intro')}</p>
    <ErrorText error={error} />
    {!pair && !error && <p className="muted">{t('cameras.pair.generating')}</p>}
    {pair && <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div style={{ textAlign: 'center' }}>
        <img src={pair.qrDataUrl} alt={`QR ${pair.code}`} width={280} height={280} style={{ background: '#fff', padding: 8, borderRadius: 8 }} />
        <div className="mono" style={{ fontSize: 40, letterSpacing: '.25em', marginTop: 10, fontWeight: 700 }} aria-label={t('cameras.pair.code')}>{pair.code}</div>
        <div className="dim small">{t('cameras.pair.expires', { time: expires })}</div>
      </div>
      <div className="col">
        <div><div className="small muted">{t('cameras.pair.url')}</div><code style={{ wordBreak: 'break-all' }}>{pair.url}</code></div>
        <div className="row"><Button size="sm" onClick={async () => { if (await copyText(pair.url)) toast(t('cameras.pair.copied'), 'ok'); }}>{t('cameras.pair.copyUrl')}</Button></div>
        <p className="small">{!live || live.state === 'waiting' ? <span className="muted">○ {t('cameras.pair.waiting')}</span> : live.state === 'pending_approval' ? <span style={{ color: 'var(--ok)' }}>● {t('cameras.pair.claimed')}</span> : null}</p>
        <h3>{t('cameras.pair.tips')}</h3>
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}><li>{t('cameras.pair.tip1')}</li><li>{t('cameras.pair.tip2')}</li><li>{t('cameras.pair.tip3')}</li></ul>
      </div>
    </div>}
  </Modal>;
}

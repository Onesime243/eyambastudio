import React, { useEffect, useRef, useState } from 'react';
import type { CameraSource } from '@eyamba/shared';
import { useSlice } from '../lib/store.js';
import { useSession, login } from '../lib/session.js';
import { getToken, setToken } from '../lib/api.js';
import { wsClient } from '../lib/ws.js';
import { useT } from '../i18n/index.js';
import { useCameraStream, attachStream } from '../components/cameras/receiver.js';

/**
 * Page de réception d'une caméra smartphone (#/camfeed/<sourceId>) : fond noir, vidéo plein écran, pleine qualité.
 * Prévue comme source navigateur OBS (1920×1080) ou fenêtre Electron. Authentification : jeton hôte si `window.eyamba`
 * est présent (fenêtre Electron), sinon jeton opérateur de la session ; à défaut, un petit formulaire de connexion
 * (utilisable via « Interagir » dans OBS). Bandeau discret « signal perdu » et image de secours (noir + nom de la source).
 */
export function CameraReceiverPage({ sourceId }: { sourceId: string }) {
  const { t } = useT(); const session = useSession();
  const cameras = useSlice<CameraSource[]>('cameras'); const source = cameras?.find((c) => c.id === sourceId);
  const [ready, setReady] = useState(!!getToken());
  useEffect(() => {
    document.body.style.background = '#000'; document.body.style.cursor = 'none'; document.body.style.overflow = 'hidden';
    if (!getToken() && window.eyamba) { window.eyamba.info().then((i) => { if (i.hostToken) { setToken(i.hostToken); wsClient.reconnect(); } setReady(true); }).catch(() => setReady(true)); }
    else setReady(true);
  }, []);
  useEffect(() => { document.title = `Eyambastudio — ${source?.label ?? sourceId}`; }, [source?.label, sourceId]);
  const authed = !!getToken() || !!session.user;
  const { stream, state } = useCameraStream(ready && authed ? sourceId : undefined, 'full', ready && authed);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => attachStream(video.current, stream), [stream]);
  const live = state === 'live' && !!stream;
  const label = source?.label ?? (cameras && !source ? t('cameras.feed.unknown') : '');
  const banner = state === 'ended' ? t('cameras.feed.ended') : state === 'auth' ? t('cameras.feed.auth') : state === 'waiting' ? t('cameras.feed.waiting') : state === 'lost' ? t('cameras.feed.lost') : state === 'connecting' || state === 'subscribing' ? t('cameras.feed.connecting') : '';
  return <div style={{ position: 'fixed', inset: 0, background: '#000', color: '#fff', fontFamily: 'system-ui, sans-serif' }}>
    <video ref={video} autoPlay muted playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000', opacity: live ? 1 : 0, transition: 'opacity .3s' }} />
    {!live && <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1vh' }}>
      <div style={{ fontSize: '4vh', color: '#6f7684', letterSpacing: '.05em' }}>{label}</div>
      {!session.loading && ready && !authed && !window.eyamba && <LoginBox />}
    </div>}
    {banner && (live || state !== 'live') && <div style={{ position: 'absolute', left: '1.5vw', bottom: '1.5vh', padding: '.6vh 1.2vw', fontSize: '2vh', background: 'rgba(0,0,0,.65)', color: state === 'ended' || state === 'auth' ? '#ff5c5c' : '#f5a623', borderRadius: '.6vh', borderLeft: '.4vw solid currentColor' }}>{state === 'ended' || state === 'auth' ? '✖' : '⚠'} {banner}</div>}
  </div>;
}

/** Connexion minimale sur fond noir (source navigateur OBS sans jeton). */
function LoginBox() {
  const { t } = useT(); const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(null); try { await login(u, p); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } };
  return <form onSubmit={(e) => void submit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 'min(320px, 80vw)', cursor: 'auto' }}>
    <div style={{ color: '#a7adb8', fontSize: 14 }}>{t('cameras.feed.auth')}</div>
    <input placeholder={t('common.login.username')} value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" />
    <input type="password" placeholder={t('common.login.password')} value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" />
    {err && <div style={{ color: '#ff5c5c', fontSize: 13 }}>✖ {err}</div>}
    <button className="btn primary" disabled={busy || !u || !p} type="submit">{t('cameras.feed.login')}</button>
  </form>;
}

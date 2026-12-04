import React, { useEffect } from 'react';
import { useSlice } from '../lib/store.js';
import type { ProjectionState } from '@eyamba/shared';

interface OverlayState { lowerThird: { visible: boolean; title: string; subtitle: string }; lyrics: { visible: boolean }; verse: { visible: boolean }; logo: { visible: boolean } }

/**
 * Incrustations pour une source navigateur OBS (fond transparent, 1920×1080 conseillé) :
 *  - #/overlay/lyrics : paroles ou verset courant en bas d'image, indépendant de la projection salle (activé par overlay.set)
 *  - #/overlay/lowerthird : bandeau nom du prédicateur / référence
 *  - #/overlay/logo : logo en coin
 */
export function OverlayPage({ kind }: { kind: string }) {
  const projection = useSlice<ProjectionState>('projection'); const overlay = useSlice<OverlayState>('overlay'); const church = useSlice<{ name: string; logoAssetId?: string | null }>('church');
  useEffect(() => { document.body.style.background = 'transparent'; document.documentElement.style.background = 'transparent'; }, []);
  const live = projection?.live;
  const font = 'system-ui, "Noto Sans", sans-serif';
  if (kind === 'lowerthird') {
    const lt = overlay?.lowerThird; if (!lt?.visible) return null;
    return <div style={{ position: 'fixed', left: '4vw', bottom: '8vh', fontFamily: font, animation: 'eyIn .4s ease' }}>
      <div style={{ background: 'rgba(15,17,20,.92)', borderLeft: '0.8vh solid #f2b84b', padding: '1.2vh 2.5vw', color: '#fff' }}><div style={{ fontSize: '4vh', fontWeight: 700 }}>{lt.title}</div>{lt.subtitle && <div style={{ fontSize: '2.6vh', color: '#d0d4db' }}>{lt.subtitle}</div>}</div>
      <style>{`@keyframes eyIn { from { transform: translateX(-30px); opacity: 0 } to { transform: none; opacity: 1 } }`}</style></div>;
  }
  if (kind === 'logo') { if (!overlay?.logo.visible || !church?.logoAssetId) return null; return <img src={`/api/v1/media/${church.logoAssetId}/file`} alt="" style={{ position: 'fixed', top: '3vh', right: '2vw', height: '10vh', opacity: .9 }} />; }
  // paroles / verset
  const showLyrics = overlay?.lyrics.visible && live?.kind === 'song'; const showVerse = overlay?.verse.visible && live?.kind === 'verse';
  if (!showLyrics && !showVerse || !live) return null;
  const lines = live.kind === 'song' ? live.lines : live.kind === 'verse' ? [live.text] : [];
  return <div style={{ position: 'fixed', left: 0, right: 0, bottom: '6vh', display: 'flex', justifyContent: 'center', fontFamily: font }}>
    <div style={{ background: 'rgba(0,0,0,.72)', color: '#fff', padding: '1.5vh 3vw', borderRadius: '1vh', maxWidth: '80vw', textAlign: 'center', fontSize: '4.2vh', lineHeight: 1.25, textShadow: '0 2px 6px rgba(0,0,0,.8)' }}>
      {lines.map((l, i) => <div key={i}>{l}</div>)}
      {live.kind === 'verse' && <div style={{ fontSize: '2.4vh', color: '#f2b84b', marginTop: '0.6vh' }}>{live.reference} · {live.editionTitle}</div>}
    </div></div>;
}

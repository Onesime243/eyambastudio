import React, { useEffect, useState } from 'react';
import { useSlice } from '../lib/store.js';
import { SlideRenderer } from './SlideRenderer.js';
import { DEFAULT_THEME, type Display, type ProjectionState, type Theme } from '@eyamba/shared';
import { useT } from '../i18n/index.js';

/**
 * Fenêtre de sortie plein écran. Le rôle vient de l'état `displays` (salle, retour scène, aperçu, secondaire).
 * Si le service local tombe, la dernière diapositive reçue reste affichée (aucune page d'erreur à l'écran).
 */
export function OutputPage({ displayId }: { displayId: string }) {
  const { t } = useT();
  const displays = useSlice<Display[]>('displays'); const projection = useSlice<ProjectionState>('projection'); const themes = useSlice<Theme[]>('themes'); const church = useSlice<{ logoAssetId?: string | null }>('church');
  const role = displays?.find((d) => d.id === displayId)?.role ?? (displayId.startsWith('role:') ? displayId.slice(5) : 'audience');
  useEffect(() => { document.body.style.background = '#000'; document.body.style.cursor = 'none'; document.title = t('projection.output.title', { role: t(`settings.displays.role.${role}`) }); }, [role, t]);
  if (!projection) return <div style={{ background: '#000', height: '100vh' }} />;
  const theme = themes?.find((t) => t.id === projection.themeId) ?? DEFAULT_THEME;
  const logoUrl = church?.logoAssetId ? `/api/v1/media/${church.logoAssetId}/file` : null;
  if (role === 'stage') return <StageView projection={projection} />;
  const content = role === 'preview' ? projection.preview : projection.live;
  return <div style={{ position: 'fixed', inset: 0 }}><AspectBox aspect={projection.aspect} custom={projection.customSize}><SlideRenderer content={content} theme={theme} logoUrl={logoUrl} /></AspectBox></div>;
}

/** Zone de rendu au format demandé (16:9, 4:3, personnalisé), centrée avec bandes noires si l'écran diffère. */
export function AspectBox({ aspect, custom, children }: { aspect: '16:9' | '4:3' | 'custom'; custom?: { w: number; h: number }; children: React.ReactNode }) {
  const ratio = aspect === '4:3' ? 4 / 3 : aspect === 'custom' && custom ? custom.w / custom.h : 16 / 9;
  return <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
    <div style={{ position: 'relative', width: `min(100vw, calc(100vh * ${ratio}))`, height: `min(100vh, calc(100vw / ${ratio}))` }}>{children}</div>
  </div>;
}

function StageView({ projection }: { projection: ProjectionState }) {
  const { t } = useT();
  const [now, setNow] = useState(new Date()); useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const live = projection.live; const lines = live.kind === 'song' ? live.lines : live.kind === 'verse' ? [live.text] : live.kind === 'text' ? live.body.split('\n') : live.kind === 'freetext' ? live.text.split('\n') : [];
  const cd = projection.stage.countdownEndsAt ? Math.max(0, Math.floor((new Date(projection.stage.countdownEndsAt).getTime() - now.getTime()) / 1000)) : null;
  return <div style={{ position: 'fixed', inset: 0, background: '#000', color: '#fff', fontFamily: 'system-ui, sans-serif', display: 'grid', gridTemplateRows: 'auto 1fr auto', padding: '2vh 3vw', gap: '1vh' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '5vh', fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ color: '#f2b84b' }}>{live.kind === 'song' ? `${live.title} — ${live.sectionLabel}` : live.kind === 'verse' ? live.reference : ''}</span>
      {projection.stage.clock && <span>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>}
      {cd !== null && <span style={{ color: cd < 60 ? '#ff5c5c' : '#3ccf7a' }}>{String(Math.floor(cd / 60)).padStart(2, '0')}:{String(cd % 60).padStart(2, '0')}</span>}
    </div>
    <div style={{ display: 'grid', gridTemplateRows: '1fr auto', gap: '2vh', minHeight: 0 }}>
      <div style={{ fontSize: '7vh', lineHeight: 1.2, overflow: 'hidden' }}>{lines.map((l, i) => <div key={i}>{l || ' '}</div>)}</div>
      {projection.stage.nextLines.length > 0 && <div style={{ fontSize: '4.5vh', color: '#a7adb8', borderTop: '2px solid #333', paddingTop: '1vh' }}><div style={{ fontSize: '2.5vh', textTransform: 'uppercase', letterSpacing: '.1em' }}>{t('projection.stage.next')}</div>{projection.stage.nextLines.map((l, i) => <div key={i}>{l}</div>)}</div>}
    </div>
    {projection.stage.message && <div style={{ fontSize: '5vh', background: '#f2b84b', color: '#1a1400', padding: '1vh 2vw', borderRadius: '1vh', fontWeight: 700 }}>{projection.stage.message}</div>}
  </div>;
}

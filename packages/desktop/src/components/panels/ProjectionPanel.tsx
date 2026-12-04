import React, { useEffect } from 'react';
import { useSlice } from '../../lib/store.js';
import { wsClient } from '../../lib/ws.js';
import { useT } from '../../i18n/index.js';
import { Button, Badge, toast } from '../ui.js';
import { SlideThumb } from '../../output/SlideRenderer.js';
import { DEFAULT_THEME, type ProjectionState, type Theme } from '@eyamba/shared';

/**
 * Panneau Preview / Live de la projection salle : GO (Espace ou F5), noir (B), effacer (C), logo (L), verrou, annuler.
 * Réutilisé dans les vues Bible, Chants, Cultes et Régie.
 */
export function ProjectionPanel({ compact }: { compact?: boolean }) {
  const { t } = useT();
  const p = useSlice<ProjectionState>('projection'); const themes = useSlice<Theme[]>('themes'); const church = useSlice<{ logoAssetId?: string | null }>('church');
  const theme = themes?.find((x) => x.id === p?.themeId) ?? DEFAULT_THEME; const logoUrl = church?.logoAssetId ? `/api/v1/media/${church.logoAssetId}/file` : null;
  const run = (name: string, payload?: unknown) => wsClient.command(name, payload).catch((e) => toast((e as Error).message, 'err'));
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.key === 'F5' || (e.key === ' ' && !e.metaKey && !e.ctrlKey)) { e.preventDefault(); void run('projection.go'); }
      else if (e.key.toLowerCase() === 'b' && !e.metaKey && !e.ctrlKey) void run('projection.quick', { action: 'blank' });
      else if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey) void run('projection.quick', { action: 'clear' });
      else if (e.key.toLowerCase() === 'l' && !e.metaKey && !e.ctrlKey) void run('projection.quick', { action: 'logo' });
      else if (e.key === 'z' && (e.metaKey || e.ctrlKey) && e.shiftKey) { e.preventDefault(); void run('projection.undo'); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  return <div className="col">
    <div className={`grid ${compact ? 'cols-2' : 'cols-2'}`}>
      <div><SlideThumb content={p.preview} theme={theme} label="PREVIEW" kind="preview" logoUrl={logoUrl} /></div>
      <div><SlideThumb content={p.live} theme={theme} label="LIVE" kind="program" logoUrl={logoUrl} /></div>
    </div>
    <div className="row wrap">
      <Button variant="live" size={compact ? '' : 'lg'} onClick={() => run('projection.go')} disabled={p.locked} title={t('projection.key.go')}>{t('projection.go')} ▶</Button>
      <Button onClick={() => run('projection.quick', { action: 'blank' })} disabled={p.locked} className={p.live.kind === 'blank' ? 'primary' : ''} title="B">{t('projection.blank')}</Button>
      <Button onClick={() => run('projection.quick', { action: 'clear' })} disabled={p.locked} className={p.live.kind === 'clear' ? 'primary' : ''} title="C">{t('projection.clear')}</Button>
      <Button onClick={() => run('projection.quick', { action: 'logo' })} disabled={p.locked} className={p.live.kind === 'logo' ? 'primary' : ''} title="L">{t('projection.logo')}</Button>
      <Button onClick={() => run('projection.undo')} disabled={p.locked} title={t('projection.key.undo')}>↶ {t('projection.undo')}</Button>
      <Button onClick={() => run('projection.lock', { locked: !p.locked })} className={p.locked ? 'danger' : ''} aria-pressed={p.locked}>{p.locked ? `🔒 ${t('projection.locked')}` : `🔓 ${t('projection.lock')}`}</Button>
      <select value={p.themeId} onChange={(e) => run('projection.setTheme', { themeId: e.target.value })} style={{ width: 'auto' }} aria-label={t('projection.theme')} title={t('projection.theme')}>{(themes ?? [DEFAULT_THEME]).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      {p.locked && <Badge kind="warn">{t('projection.outputLocked')}</Badge>}
    </div>
  </div>;
}

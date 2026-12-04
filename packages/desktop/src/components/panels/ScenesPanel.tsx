import React, { useState } from 'react';
import { useSlice } from '../../lib/store.js';
import { wsClient } from '../../lib/ws.js';
import { useT } from '../../i18n/index.js';
import { Badge, Button, Empty, toast } from '../ui.js';
import type { ScenesState } from '../engine/types.js';
import type { EngineStatus } from '@eyamba/shared';
import '../engine/engine.css';

/**
 * Grille des scènes du moteur : clic = preview (PVW), double-clic ou Entrée = programme (PGM) ;
 * boutons Cut / Fade (+ durée) qui règlent la transition puis font le take. F1–F8 et T sont gérés par la vue Régie.
 */
export function ScenesPanel({ compact }: { compact?: boolean }) {
  const { t } = useT(); const sc = useSlice<ScenesState>('scenes'); const eng = useSlice<EngineStatus>('engine');
  const [fadeMs, setFadeMs] = useState(sc?.transition.durationMs ?? 300);
  const run = (name: string, payload?: unknown) => wsClient.command(name, payload).catch((e) => toast((e as Error).message, 'err'));
  const connected = !!eng?.connected;
  if (!sc) return null;
  const take = async (kind: 'cut' | 'fade') => { try { await wsClient.command('engine.transition', { kind, durationMs: kind === 'cut' ? 0 : fadeMs }); await wsClient.command('engine.cutToPreview'); } catch (e) { toast((e as Error).message, 'err'); } };
  return <div className="col">
    <div className="row wrap">
      <Badge kind="live">PGM · {sc.program ?? '—'}</Badge>
      <Badge kind="ok">PVW · {sc.preview ?? '—'}</Badge>
      {eng?.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
      {!connected && <Badge kind="err">{t('engine.status.disconnected')}</Badge>}
      <span className="right row">
        <Button size="sm" onClick={() => take('cut')} disabled={!connected} title={t('engine.scenes.hint.take')}>{t('engine.scenes.cut')}</Button>
        <Button size="sm" onClick={() => take('fade')} disabled={!connected}>{t('engine.scenes.fade')}</Button>
        <input type="number" min={0} max={5000} step={50} value={fadeMs} onChange={(e) => setFadeMs(Number(e.target.value))} onBlur={() => run('engine.transition', { kind: 'fade', durationMs: fadeMs })} style={{ width: 80, padding: '3px 6px' }} aria-label={t('engine.scenes.durationMs')} />
        <span className="dim small">ms</span>
      </span>
    </div>
    {sc.list.length === 0 ? <Empty>{connected ? t('engine.scenes.empty') : t('engine.scenes.emptyDisconnected')}</Empty>
      : <div className="scene-grid" role="listbox" aria-label={t('engine.scenes.title')}>
        {sc.list.map((s, i) => {
          const pgm = s.name === sc.program; const pvw = s.name === sc.preview;
          return <button key={s.id} type="button" role="option" aria-selected={pvw} className={`scene-tile ${pgm ? 'pgm' : pvw ? 'pvw' : ''}`} disabled={!connected}
            onClick={() => run('engine.setPreviewScene', { name: s.name })} onDoubleClick={() => run('engine.setProgramScene', { name: s.name })}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void run('engine.setProgramScene', { name: s.name }); } else if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); void run('engine.setPreviewScene', { name: s.name }); } }}
            title={t('engine.scenes.hint.tile')}>
            <span className="scene-keys">{i < 8 && <span className="kbd">F{i + 1}</span>}{pgm && <span className="scene-state pgm">PGM</span>}{pvw && !pgm && <span className="scene-state pvw">PVW</span>}</span>
            <span className="scene-name">{s.name}</span>
            {!compact && s.preset && <span className="scene-preset">{t(`engine.scenes.preset.${s.preset}`)}</span>}
          </button>;
        })}
      </div>}
    {!compact && <p className="dim small">{t('engine.scenes.help')} · {t('engine.scenes.transition')} : {sc.transition.kind === 'cut' ? t('engine.scenes.cut') : `${t('engine.scenes.fade')} ${sc.transition.durationMs} ms`}{sc.studioMode ? ` · ${t('engine.scenes.studioMode')}` : ''}</p>}
  </div>;
}

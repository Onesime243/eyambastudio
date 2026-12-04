import React from 'react';
import { formatDb } from './format.js';
import { useT } from '../../i18n/index.js';

const MIN_DB = -60; const TICKS = [-40, -20, -6, 0];
/** Vumètre horizontal : plage -60 à 0 dB, graduations -40 / -20 / -6 / 0 et valeur en texte. */
export function VuMeter({ levelDb, muted, label }: { levelDb?: number; muted?: boolean; label?: string }) {
  const { t } = useT();
  const lvl = levelDb ?? MIN_DB; const pct = Math.max(0, Math.min(100, ((lvl - MIN_DB) / -MIN_DB) * 100));
  return <div className="vu" role="meter" aria-valuemin={MIN_DB} aria-valuemax={0} aria-valuenow={Math.round(lvl)} aria-label={label ?? t('engine.audio.level')}>
    <div className="vu-track">
      <div className={`vu-fill ${muted ? 'muted' : ''}`} style={{ width: `${muted ? 0 : pct}%` }} />
      <div className="vu-ticks">{TICKS.map((x) => <span key={x} className="vu-tick" data-label={String(x)} style={{ left: `${((x - MIN_DB) / -MIN_DB) * 100}%` }} />)}</div>
    </div>
    <span className={`vu-value ${!muted && lvl > -6 ? 'hot' : ''}`}>{muted ? t('engine.audio.muted') : formatDb(levelDb)}</span>
  </div>;
}

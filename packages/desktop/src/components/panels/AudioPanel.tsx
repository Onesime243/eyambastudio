import React, { useEffect, useState } from 'react';
import { useSlice } from '../../lib/store.js';
import { wsClient } from '../../lib/ws.js';
import { useT } from '../../i18n/index.js';
import { useSession } from '../../lib/session.js';
import { Badge, Button, Empty, toast } from '../ui.js';
import { VuMeter } from '../engine/VuMeter.js';
import { formatDb } from '../engine/format.js';
import type { AudioChannelState } from '../engine/types.js';
import type { EngineStatus } from '@eyamba/shared';
import '../engine/engine.css';

/** Tranches audio (§8) : vumètre, gain, muet (état textuel), délai, limiteur, présence dans le mix du direct. */
export function AudioPanel({ compact }: { compact?: boolean }) {
  const { t } = useT(); const audio = useSlice<AudioChannelState[]>('audio'); const eng = useSlice<EngineStatus>('engine'); const session = useSession();
  const canControl = session.permissions.has('audio.control') && !!eng?.connected;
  if (!audio || audio.length === 0) return <Empty>{eng?.connected ? t('engine.audio.empty') : t('engine.audio.emptyDisconnected')}</Empty>;
  return <div className="audio-strips">{audio.map((c) => <Strip key={c.id} c={c} compact={compact} disabled={!canControl} />)}</div>;
}

function Strip({ c, compact, disabled }: { c: AudioChannelState; compact?: boolean; disabled: boolean }) {
  const { t } = useT();
  const [gain, setGain] = useState(c.gainDb); const [delay, setDelay] = useState(c.delayMs);
  useEffect(() => setGain(c.gainDb), [c.gainDb]); useEffect(() => setDelay(c.delayMs), [c.delayMs]);
  const run = (name: string, payload: unknown) => wsClient.command<{ applied?: boolean; note?: string }>(name, payload).then((r) => { if (r && r.applied === false) toast(`${c.name} : ${r.note ?? t('engine.audio.notApplied')}`, 'warn'); }).catch((e) => toast((e as Error).message, 'err'));
  return <div className={`audio-strip ${c.muted ? 'muted' : ''}`}>
    <div className="strip-head">
      <span className="name" title={c.engineRef}>{c.name}</span>
      {!c.inLive && <Badge kind="warn">{t('engine.audio.notInLive')}</Badge>}
      <Button size="sm" className={`mute ${c.muted ? 'on' : ''}`} aria-pressed={c.muted} disabled={disabled} onClick={() => run('audio.setMute', { id: c.id, muted: !c.muted })}>{c.muted ? `🔇 ${t('engine.audio.muted')}` : `🔊 ${t('engine.audio.active')}`}</Button>
    </div>
    <VuMeter levelDb={c.levelDb} muted={c.muted} label={`${t('engine.audio.level')} ${c.name}`} />
    <div className="strip-row">
      <span style={{ width: 42 }}>{t('engine.audio.gain')}</span>
      <input type="range" min={-60} max={20} step={0.5} value={gain} disabled={disabled} aria-label={`${t('engine.audio.gain')} ${c.name}`} onChange={(e) => setGain(Number(e.target.value))} onMouseUp={() => run('audio.setGain', { id: c.id, gainDb: gain })} onKeyUp={() => run('audio.setGain', { id: c.id, gainDb: gain })} onTouchEnd={() => run('audio.setGain', { id: c.id, gainDb: gain })} />
      <span className="mono" style={{ width: 64, textAlign: 'right' }}>{formatDb(gain)}</span>
    </div>
    {!compact && <div className="strip-row wrap">
      <label title={t('engine.audio.delayHint')}>{t('engine.audio.delay')} <input type="number" min={0} max={20000} step={10} value={delay} disabled={disabled} onChange={(e) => setDelay(Number(e.target.value))} onBlur={() => { if (delay !== c.delayMs) void run('audio.setDelay', { id: c.id, delayMs: delay }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /> ms{c.delayMs > 0 && !c.delayApplied && <Badge kind="warn">{t('engine.audio.notApplied')}</Badge>}</label>
      <label><input type="checkbox" checked={c.limiter} disabled={disabled} onChange={(e) => run('audio.setLimiter', { id: c.id, on: e.target.checked })} /> {t('engine.audio.limiter')}{c.limiter && !c.limiterApplied && <Badge kind="warn">{t('engine.audio.notApplied')}</Badge>}</label>
      <label title={t('engine.audio.liveMixHint')}><input type="checkbox" checked={c.inLive} disabled={disabled} onChange={(e) => run('audio.setLiveMix', { id: c.id, inLive: e.target.checked })} /> {t('engine.audio.liveMix')}{!c.liveMixApplied && c.notes.some((n) => n.startsWith('Mix')) && <Badge kind="warn">{t('engine.audio.notApplied')}</Badge>}</label>
    </div>}
    {!compact && c.notes.length > 0 && <div className="dim small">{c.notes.join(' · ')}</div>}
  </div>;
}

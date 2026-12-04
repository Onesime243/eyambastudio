import React, { useCallback, useEffect, useState } from 'react';
import { wsClient } from '../../lib/ws.js';
import { useSlice } from '../../lib/store.js';
import { Badge, Button, ConfirmButton, Panel, toast } from '../ui.js';
import { ProjectionPanel } from '../panels/ProjectionPanel.js';
import { useT } from '../../i18n/index.js';
import { fmtDuration } from '../songs/types.js';
import { summary } from './ServiceEditor.js';
import { ITEM_ICON, type ServiceFull, type ServiceState } from './types.js';

/**
 * Mode « piloter » : liste du conducteur avec l'item courant surligné, précédent / suivant (aperçu) ou suivant + GO,
 * raccourcis clavier (↑ ↓ PgUp PgDn, Entrée = GO), note privée de l'item courant, chrono, fin de culte.
 * Les avertissements renvoyés par `service.goto` (scène indisponible…) sont affichés sans bloquer.
 */
export function ServicePilot({ service, onChanged }: { service: ServiceFull; onChanged: () => void }) {
  const { t } = useT(); const st = useSlice<ServiceState>('service'); const running = st?.serviceId === service.id;
  const [startedAt, setStartedAt] = useState<number | null>(null); const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { if (running && startedAt === null) setStartedAt(Date.now()); if (!running) setStartedAt(null); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onChanged(); }, [st?.currentItemId, st?.serviceId]); // eslint-disable-line react-hooks/exhaustive-deps
  const cmd = useCallback(async (name: string, payload: unknown = {}) => {
    try { const r = await wsClient.command<{ warnings?: string[] }>(name, payload); for (const w of r?.warnings ?? []) toast(`${t('services.run.warnings')} : ${w}`, 'warn', 6000); }
    catch (e) { toast((e as Error).message, 'err'); }
  }, [t]);
  const goto = (itemId: string, go = false) => cmd('service.goto', { itemId, go });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); void (running ? cmd('service.next') : cmd('service.start', { serviceId: service.id })); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); if (running) void cmd('service.prev'); }
      else if (e.key === 'Enter') { e.preventDefault(); void cmd('projection.go'); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [running, cmd, service.id]);
  const current = service.items.find((i) => i.id === st?.currentItemId && running);
  return <div className="grid" style={{ gridTemplateColumns: 'minmax(320px, 1fr) minmax(380px, 1.2fr)' }}>
    <Panel title={<span className="row">{t('services.run.title')} {running && <Badge kind="live">{t('services.status.live')}</Badge>}{startedAt && <span className="mono small muted">{t('services.run.elapsed')} {fmtDuration(Math.floor((now - startedAt) / 1000))}</span>}</span>} actions={<span className="row wrap">
      {!running ? <Button variant="primary" onClick={() => cmd('service.start', { serviceId: service.id })}>▶ {t('services.run.start')}</Button> : <>
        <Button onClick={() => cmd('service.prev')} title="↑ / PageUp">◀ {t('services.run.prev')}</Button>
        <Button onClick={() => cmd('service.next')} title="↓ / PageDown">{t('services.run.next')} ▶</Button>
        <Button variant="live" onClick={() => cmd('service.next', { go: true })}>{t('services.run.nextGo')}</Button>
        <ConfirmButton label={t('services.run.end')} message={t('services.run.end.confirm')} variant="primary" onConfirm={async () => { await cmd('service.end', { serviceId: service.id }); onChanged(); }} />
      </>}
    </span>}>
      <div className="list">
        {service.items.map((it) => <div key={it.id} className={`list-item ${it.id === current?.id ? 'current active' : ''}`} onClick={() => goto(it.id)} onDoubleClick={() => goto(it.id, true)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); void goto(it.id, true); } }} style={{ opacity: it.state === 'done' && it.id !== current?.id ? .55 : 1 }}>
          <span className="pill">{it.position + 1}</span><span aria-hidden style={{ width: 18, textAlign: 'center' }}>{ITEM_ICON[it.type]}</span>
          <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{it.title}<span className="dim small"> · {t(`services.type.${it.type}`)}{summary(it)}</span></div>{it.notes && <div className="dim small">✎ {it.notes}</div>}</div>
          {it.state === 'current' && running && <Badge kind="live">{t('services.run.current')}</Badge>}{it.state === 'done' && <Badge kind="info">✓</Badge>}
          <span className="mono small muted">{it.durationSec ? fmtDuration(it.durationSec) : ''}</span>
        </div>)}
      </div>
      <div className="dim small" style={{ marginTop: 8 }}>{t('services.run.keys')}</div>
    </Panel>
    <div className="col">
      <Panel tight><ProjectionPanel /></Panel>
      <Panel title={current ? `${ITEM_ICON[current.type]} ${current.title}` : t('services.run.current')}>
        {current ? <div className="col"><div className="muted small">{t(`services.type.${current.type}`)}{summary(current)}</div>{current.notes && <div className="panel tight" style={{ background: 'var(--bg-2)' }}><strong>{t('services.run.notes')}</strong> : {current.notes}</div>}</div> : <div className="dim">{t('services.run.none')}</div>}
      </Panel>
    </div>
  </div>;
}

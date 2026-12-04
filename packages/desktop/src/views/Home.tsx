import React from 'react';
import { useT } from '../i18n/index.js';
import { useSession } from '../lib/session.js';
import { useSlice } from '../lib/store.js';
import { Panel, Badge } from '../components/ui.js';
import type { Display, EngineStatus, CameraSource, StreamDestination } from '@eyamba/shared';

export function HomeView() {
  const { t } = useT(); const s = useSession();
  const displays = useSlice<Display[]>('displays') ?? []; const engine = useSlice<EngineStatus>('engine'); const cameras = useSlice<CameraSource[]>('cameras') ?? []; const dests = useSlice<StreamDestination[]>('destinations') ?? []; const disk = useSlice<{ freeBytes: number; totalBytes: number; path: string }>('disk');
  const checks = [
    { k: 'displays', ok: displays.some((d) => d.connected && d.role === 'audience'), detail: `${displays.filter((d) => d.connected && d.role !== 'unassigned').length}/${displays.filter((d) => d.connected).length}` },
    { k: 'engine', ok: !!engine?.connected, detail: engine ? (engine.simulated ? t('common.status.simulated') : engine.engine) : '—' },
    { k: 'cameras', ok: cameras.some((c) => c.status === 'online'), detail: `${cameras.filter((c) => c.status === 'online').length}` },
    { k: 'destinations', ok: dests.some((d) => d.enabled && d.state !== 'unconfigured'), detail: `${dests.filter((d) => d.enabled).length}` },
    { k: 'disk', ok: !!disk && disk.freeBytes > 20e9, detail: disk ? t('common.home.diskFree', { gb: (disk.freeBytes / 1e9).toFixed(0) }) : '—' },
  ];
  const links = [['/services', 'services'], ['/bible', 'bible'], ['/songs', 'songs'], ['/cameras', 'cameras'], ['/control', 'control'], ['/broadcast', 'broadcast']] as const;
  return <div>
    <div className="page-head"><h1>{t('common.home.welcome', { name: s.user?.displayName ?? '' })}</h1></div>
    <div className="grid cols-2">
      <Panel title={t('common.home.checklist')}>
        <div className="list">{checks.map((c) => <div key={c.k} className="list-item" style={{ cursor: 'default' }}><Badge kind={c.ok ? 'ok' : 'warn'}>{c.ok ? 'OK' : '!'}</Badge><span className="grow">{t(`common.home.check.${c.k}`)}</span><span className="muted small">{c.detail}</span></div>)}</div>
      </Panel>
      <Panel title={t('common.home.quick')}>
        <div className="grid cols-2">{links.map(([p, k]) => <a key={p} href={`#${p}`} className="btn lg" style={{ justifyContent: 'center' }}>{t(`common.nav.${k}`)}</a>)}</div>
      </Panel>
    </div>
  </div>;
}

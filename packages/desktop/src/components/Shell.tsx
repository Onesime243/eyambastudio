import React, { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../i18n/index.js';
import { useHashRoute } from '../lib/router.js';
import { useSession, logout } from '../lib/session.js';
import { wsClient } from '../lib/ws.js';
import { useSlice } from '../lib/store.js';
import { Badge, Button } from './ui.js';
import { useTheme } from '../lib/theme.js';
import type { EngineStatus } from '@eyamba/shared';

const NAV: { path: string; key: string; icon: string }[] = [
  { path: '/', key: 'home', icon: '⌂' }, { path: '/services', key: 'services', icon: '▤' }, { path: '/bible', key: 'bible', icon: '✝' }, { path: '/songs', key: 'songs', icon: '♪' },
  { path: '/media', key: 'media', icon: '▣' }, { path: '/cameras', key: 'cameras', icon: '◉' }, { path: '/control', key: 'control', icon: '⊞' }, { path: '/broadcast', key: 'broadcast', icon: '⇡' },
  { path: '/recordings', key: 'recordings', icon: '●' }, { path: '/settings', key: 'settings', icon: '⚙' },
];

export function Shell({ children }: { children: ReactNode }) {
  const { t, locale, setLocale } = useT(); const { path } = useHashRoute(); const session = useSession(); const { resolved, setTheme } = useTheme();
  const [ws, setWs] = useState(wsClient.status);
  useEffect(() => wsClient.onStatus(setWs), []);
  const engine = useSlice<EngineStatus>('engine'); const broadcast = useSlice<{ active: boolean; rehearsal: boolean; sending: number }>('broadcast'); const recording = useSlice<{ active: boolean }>('recording');
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && /^[0-9]$/.test(e.key)) { const i = Number(e.key) === 0 ? 9 : Number(e.key) - 1; if (NAV[i]) { e.preventDefault(); location.hash = `#${NAV[i].path}`; } } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  return <div className="shell">
    <header className="topbar">
      <span className="brand">EYAMBASTUDIO</span>
      <span className="dim small">{session.system?.church?.name}</span>
      <span className="row" style={{ marginLeft: 12, gap: 6 }}>
        <Badge kind={ws === 'open' ? 'ok' : ws === 'connecting' ? 'warn' : 'err'}>{t(`common.status.${ws === 'open' ? 'connected' : ws === 'connecting' ? 'connecting' : 'disconnected'}`)}</Badge>
        {engine && <Badge kind={engine.connected ? (engine.simulated ? 'sim' : 'ok') : 'warn'}>{t('common.status.engine')} {engine.simulated ? t('common.status.simulated') : engine.engine.toUpperCase()}{engine.connected ? '' : ' ✖'}</Badge>}
        {recording?.active && <Badge kind="live">● {t('common.status.recording')}</Badge>}
        {broadcast?.active && <Badge kind={broadcast.rehearsal ? 'warn' : 'live'}>{broadcast.rehearsal ? t('common.status.rehearsal') : t('common.status.live')} {broadcast.sending ? `(${broadcast.sending})` : ''}</Badge>}
        {session.system?.mode === 'dev' && <Badge kind="sim">{t('common.status.devMode')}</Badge>}
      </span>
      <span className="right row">
        <span className="small muted">{session.user?.displayName} · {session.user?.roles.map((r) => t(`common.role.${r}`)).join(', ')}</span>
        <Button size="sm" variant="ghost" onClick={() => setLocale(locale === 'fr' ? 'en' : 'fr')} title={t('common.appearance.language')} aria-label={t('common.appearance.language')}>{locale === 'fr' ? 'FR' : 'EN'}</Button>
        <Button size="sm" variant="ghost" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')} title={t('common.theme.label')} aria-label={t('common.theme.label')}>{resolved === 'dark' ? '☾' : '☀'}</Button>
        <Button size="sm" variant="ghost" onClick={() => void logout()}>{t('common.action.logout')}</Button>
      </span>
    </header>
    <nav aria-label={t('common.nav.label')}>
      {NAV.map((n, i) => <a key={n.path} href={`#${n.path}`} className={(n.path === '/' ? path === '/' : path.startsWith(n.path)) ? 'active' : ''}><span aria-hidden>{n.icon}</span>{t(`common.nav.${n.key}`)}<span className="kbd nav-key">{i === 9 ? 0 : i + 1}</span></a>)}
    </nav>
    <main>{children}</main>
  </div>;
}

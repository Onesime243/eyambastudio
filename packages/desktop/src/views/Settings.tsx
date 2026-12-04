import React from 'react';
import { useT } from '../i18n/index.js';
import { useSession } from '../lib/session.js';
import { ChurchTab } from '../components/settings/ChurchTab.js';
import { UsersTab } from '../components/settings/UsersTab.js';
import { DisplaysTab } from '../components/settings/DisplaysTab.js';
import { EngineTab } from '../components/settings/EngineTab.js';
import { NetworkTab } from '../components/settings/NetworkTab.js';
import { BackupsTab } from '../components/settings/BackupsTab.js';
import { AuditTab } from '../components/settings/AuditTab.js';
import { AboutTab } from '../components/settings/AboutTab.js';
import { AppearanceTab } from '../components/settings/AppearanceTab.js';

const TABS = [['church', 'church.manage'], ['users', 'users.manage'], ['displays', 'displays.read'], ['engine', 'scenes.read'], ['network', 'cameras.read'], ['backups', 'backup.manage'], ['audit', 'audit.read'], ['appearance', null], ['about', null]] as const;

export function SettingsView({ tab = 'church' }: { tab?: string }) {
  const { t } = useT(); const s = useSession();
  const visible = TABS.filter(([, perm]) => perm === null || s.permissions.has(perm));
  const current = visible.some(([k]) => k === tab) ? tab : visible[0]?.[0];
  return <div>
    <div className="page-head"><h1>{t('common.nav.settings')}</h1></div>
    <div className="tabs">{visible.map(([k]) => <a key={k} href={`#/settings/${k}`} className={`btn sm ${current === k ? 'primary' : ''}`}>{t(`common.settings.tab.${k}`)}</a>)}</div>
    {current === 'church' && <ChurchTab />}{current === 'users' && <UsersTab />}{current === 'displays' && <DisplaysTab />}{current === 'engine' && <EngineTab />}{current === 'network' && <NetworkTab />}{current === 'backups' && <BackupsTab />}{current === 'audit' && <AuditTab />}{current === 'appearance' && <AppearanceTab />}{current === 'about' && <AboutTab />}
  </div>;
}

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

const TABS = [['church', 'Église', 'church.manage'], ['users', 'Comptes et rôles', 'users.manage'], ['displays', 'Écrans', 'displays.read'], ['engine', 'Moteur vidéo', 'scenes.read'], ['network', 'Réseau et téléphones', 'cameras.read'], ['backups', 'Sauvegardes', 'backup.manage'], ['audit', 'Journal', 'audit.read']] as const;

export function SettingsView({ tab = 'church' }: { tab?: string }) {
  const { t } = useT(); const s = useSession();
  const visible = TABS.filter(([, , perm]) => s.permissions.has(perm));
  const current = visible.some(([k]) => k === tab) ? tab : visible[0]?.[0];
  return <div>
    <div className="page-head"><h1>{t('common.nav.settings')}</h1></div>
    <div className="row" style={{ gap: 4, marginBottom: 12, flexWrap: 'wrap' }}>{visible.map(([k, label]) => <a key={k} href={`#/settings/${k}`} className={`btn sm ${current === k ? 'primary' : ''}`}>{label}</a>)}</div>
    {current === 'church' && <ChurchTab />}{current === 'users' && <UsersTab />}{current === 'displays' && <DisplaysTab />}{current === 'engine' && <EngineTab />}{current === 'network' && <NetworkTab />}{current === 'backups' && <BackupsTab />}{current === 'audit' && <AuditTab />}
  </div>;
}

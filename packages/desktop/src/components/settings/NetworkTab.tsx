import React from 'react';
import { useSlice } from '../../lib/store.js';
import { Panel } from '../ui.js';
import { useT } from '../../i18n/index.js';

/** Adresses d'accès pour les téléphones et certificat local. Le module caméras ajoute le QR d'appairage dans la vue Caméras. */
export function NetworkTab() {
  const { t } = useT();
  const net = useSlice<{ httpUrl: string; httpsUrl?: string; lanUrls: string[]; caPath: string; hosts: string[] }>('network');
  return <div className="grid cols-2">
    <Panel title={t('settings.network.title')}>
      {net ? <>
        <p>{t('settings.network.operator')} <code>{net.httpUrl}</code></p>
        <p>{t('settings.network.phones')}</p><ul>{net.lanUrls.map((u) => <li key={u}><code>{u}</code></li>)}</ul>
        <p className="dim small">{t('settings.network.note')}</p>
      </> : <p className="muted">{t('settings.network.unavailable')}</p>}
    </Panel>
    <Panel title={t('settings.network.ca.title')}>
      <p className="small">{t('settings.network.ca.intro')}</p>
      <ol className="small"><li>{t('settings.network.ca.option1')}</li><li>{t('settings.network.ca.option2.before')} <code>{net?.caPath ?? '…/tls/ca.crt'}</code>{t('settings.network.ca.option2.middle')} <code>/api/v1/network/ca.crt</code>{t('settings.network.ca.option2.after')} <em>docs/reseau.md</em>.</li></ol>
      <p className="dim small">{t('settings.network.hosts', { hosts: net?.hosts.join(', ') ?? '' })}</p>
    </Panel>
  </div>;
}

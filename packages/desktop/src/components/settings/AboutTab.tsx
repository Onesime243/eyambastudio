import React from 'react';
import { Panel } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { useSession } from '../../lib/session.js';

/** À propos : origine, mission et auteur de l'application. */
export function AboutTab() {
  const { t } = useT(); const s = useSession();
  return <div className="col" style={{ gap: 14 }}>
    <div className="about-hero">
      <div className="about-logo" aria-hidden>E</div>
      <div className="col" style={{ gap: 4 }}>
        <h1 style={{ margin: 0 }}>Eyambastudio <span className="pill mono">{s.system?.version ?? ''}</span></h1>
        <p className="muted" style={{ margin: 0, fontSize: 15 }}>{t('common.about.mission')}</p>
      </div>
    </div>
    <div className="grid cols-2">
    <Panel title={t('common.about.title')}>
      <p>{t('common.about.designedBy')} <strong>Mission Charismatique Les Affranchis — Mica Church</strong>.</p>
      <p>{t('common.about.developedBy')} <strong>Onesime Mbulayi</strong>.</p>
      <p className="muted small">{t('common.about.offline')}</p>
    </Panel>
    <Panel title={t('common.about.version')}>
      <table className="tbl"><tbody>
        <tr><th>{t('common.about.app')}</th><td>Eyambastudio {s.system?.version ?? ''}</td></tr>
        <tr><th>{t('common.about.mode')}</th><td>{s.system?.mode === 'dev' ? t('common.status.devMode') : t('common.about.modeProd')}</td></tr>
        <tr><th>{t('common.about.license')}</th><td>AGPL-3.0-only</td></tr>
        <tr><th>{t('common.about.thirdParty')}</th><td>OBS Studio (GPL-2.0), FFmpeg (LGPL/GPL), Electron, Node.js, React, Fastify, SQLite</td></tr>
      </tbody></table>
      <p className="dim small">{t('common.about.docs')}</p>
    </Panel>
    </div>
  </div>;
}

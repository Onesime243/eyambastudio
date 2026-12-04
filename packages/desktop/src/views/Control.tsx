import React from 'react';
import { useT } from '../i18n/index.js';
import { useSlice } from '../lib/store.js';
import { Badge, Panel } from '../components/ui.js';
import { CameraSourcesPanel } from '../components/panels/CameraSourcesPanel.js';
import { ProjectionPanel } from '../components/panels/ProjectionPanel.js';
import { ScenesPanel } from '../components/panels/ScenesPanel.js';
import { AudioPanel } from '../components/panels/AudioPanel.js';
import { DestinationsPanel } from '../components/panels/DestinationsPanel.js';
import { RecordingPanel } from '../components/panels/RecordingPanel.js';
import { Multiview } from '../components/engine/Multiview.js';
import { useEngineShortcuts } from '../components/engine/useEngineShortcuts.js';
import type { ScenesState } from '../components/engine/types.js';
import type { EngineStatus } from '@eyamba/shared';
import '../components/engine/engine.css';

/**
 * Vue Régie (§11) : sources à gauche, Preview / Programme du moteur au centre avec, dessous, la projection salle
 * (indépendante), scènes et audio en bas, destinations et enregistrement à droite. Raccourcis : F1–F8, T, R.
 */
export function ControlView(_props: { id?: string; tab?: string }) {
  const { t } = useT(); const sc = useSlice<ScenesState>('scenes'); const eng = useSlice<EngineStatus>('engine');
  useEngineShortcuts(true);
  const presetOf = (name?: string) => sc?.list.find((s) => s.name === name)?.preset;
  return <div>
    <div className="page-head"><h1>{t('common.nav.control')}</h1>
      <Badge kind={eng?.connected ? 'ok' : 'err'}>{t('common.status.engine')} · {eng?.connected ? t('engine.status.connected') : t('engine.status.disconnected')}</Badge>
      {eng?.simulated && <Badge kind="sim">{t('common.status.simulated')}</Badge>}
      <span className="right dim small">{t('control.shortcuts')}</span>
    </div>
    <div className="control-layout">
      <div className="ctl-sources col">
        <Panel title={t('control.sources')} tight><CameraSourcesPanel compact /></Panel>
        <Panel title={t('control.multiview.title')} tight><Multiview /></Panel>
      </div>
      <div className="ctl-center col">
        <Panel title={t('control.pgmPvw')} tight>
          <div className="pgm-pvw">
            <div className="preview-box preview"><span className="tag">PREVIEW</span><div className="scene-thumb">{sc?.preview ?? '—'}{presetOf(sc?.preview) && <small>{t(`engine.scenes.preset.${presetOf(sc?.preview)}`)}</small>}</div></div>
            <div className="preview-box program"><span className="tag">PROGRAM</span><div className="scene-thumb">{sc?.program ?? '—'}{presetOf(sc?.program) && <small>{t(`engine.scenes.preset.${presetOf(sc?.program)}`)}</small>}</div></div>
          </div>
          <div className="projection-separator"><span>{t('control.projectionIndependent')}</span><span className="grow" style={{ borderTop: '1px solid var(--border)' }} /></div>
          <ProjectionPanel compact />
        </Panel>
      </div>
      <div className="ctl-right col">
        <Panel title={t('control.destinations')} tight><DestinationsPanel compact /></Panel>
        <Panel title={t('control.recording')} tight><RecordingPanel compact /></Panel>
      </div>
      <div className="ctl-bottom">
        <Panel title={t('engine.scenes.title')} tight><ScenesPanel compact /></Panel>
        <Panel title={t('engine.audio.title')} tight><AudioPanel compact /></Panel>
      </div>
    </div>
  </div>;
}

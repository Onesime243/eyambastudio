import React from 'react';
import { useSlice } from '../../lib/store.js';
import { wsClient } from '../../lib/ws.js';
import { post, del } from '../../lib/api.js';
import { Button, Panel, Badge, toast, Empty } from '../ui.js';
import type { Display, DisplayRole } from '@eyamba/shared';

const ROLES: [DisplayRole, string][] = [['unassigned', 'Non utilisé'], ['audience', 'Salle (projection)'], ['stage', 'Retour scène'], ['preview', 'Aperçu'], ['secondary', 'Sortie secondaire']];

/** Affectation des moniteurs. Les branchements sont détectés par l'application de bureau ; un écran débranché garde son rôle. */
export function DisplaysTab() {
  const displays = useSlice<Display[]>('displays') ?? [];
  return <Panel title="Écrans et moniteurs" actions={<><Button onClick={() => post('/displays/identify').catch((e) => toast(e.message, 'err'))}>Identifier les écrans</Button><Button onClick={() => window.eyamba?.displays().then((d) => post('/displays/sync', { displays: d })).catch((e) => toast(e.message, 'err'))}>Redétecter</Button></>}>
    {displays.length === 0 ? <Empty>Aucun écran détecté. Lancez l'application de bureau (Electron) pour la détection automatique.</Empty> :
      <table className="tbl"><thead><tr><th>Écran</th><th>Résolution</th><th>État</th><th>Rôle</th><th></th></tr></thead><tbody>
        {displays.map((d) => <tr key={d.id}><td>{d.label}{d.internal && <span className="pill" style={{ marginLeft: 6 }}>intégré</span>}<div className="dim small mono">{d.id}</div></td><td>{d.bounds.width}×{d.bounds.height} @{d.scaleFactor}x</td><td><Badge kind={d.connected ? 'ok' : 'warn'}>{d.connected ? 'Branché' : 'Débranché'}</Badge></td>
          <td><select value={d.role} onChange={(e) => wsClient.command('displays.setRole', { id: d.id, role: e.target.value }).catch((er) => toast(er.message, 'err'))}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
          <td>{!d.connected && <Button size="sm" onClick={() => del(`/displays/${d.id}`).catch((e) => toast(e.message, 'err'))}>Oublier</Button>}</td></tr>)}
      </tbody></table>}
    <p className="dim small">Un seul écran « Salle » et un seul « Retour scène » à la fois. Les fenêtres de sortie s'ouvrent en plein écran sur l'écran choisi ; la projection salle est indépendante du programme vidéo diffusé.</p>
  </Panel>;
}

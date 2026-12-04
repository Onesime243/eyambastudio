import React from 'react';
import { get } from '../../lib/api.js';
import { Panel, useLoad, Button } from '../ui.js';
import type { AuditEvent } from '@eyamba/shared';
export function AuditTab() {
  const { data, reload } = useLoad(() => get<AuditEvent[]>('/audit?limit=300'));
  return <Panel title="Journal d'audit (sans secrets)" actions={<Button onClick={reload}>Actualiser</Button>}>
    <table className="tbl"><thead><tr><th>Date</th><th>Action</th><th>Cible</th><th>Utilisateur</th><th>Détails</th></tr></thead><tbody>{(data ?? []).map((e) => <tr key={e.id}><td className="small mono">{new Date(e.at).toLocaleString()}</td><td>{e.action}</td><td className="small mono">{e.target ?? ''}</td><td className="small mono">{e.userId?.slice(0, 8) ?? ''}</td><td className="small mono">{e.details ? JSON.stringify(e.details) : ''}</td></tr>)}</tbody></table>
  </Panel>;
}

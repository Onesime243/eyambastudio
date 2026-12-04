import React from 'react';
import { get, post } from '../../lib/api.js';
import { Button, Panel, toast, useLoad } from '../ui.js';
export function BackupsTab() {
  const { data, reload } = useLoad(() => get<{ file: string; name: string; sizeBytes: number; at: string }[]>('/backups'));
  return <Panel title="Sauvegardes de la base" actions={<Button variant="primary" onClick={async () => { try { const r = await post<{ file: string }>('/backup'); toast(`Sauvegarde créée : ${r.file}`, 'ok'); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>Sauvegarder maintenant</Button>}>
    <table className="tbl"><thead><tr><th>Fichier</th><th>Date</th><th>Taille</th><th></th></tr></thead><tbody>{(data ?? []).map((b) => <tr key={b.name}><td className="mono small">{b.name}</td><td>{new Date(b.at).toLocaleString()}</td><td>{(b.sizeBytes / 1e6).toFixed(1)} Mo</td><td>{window.eyamba && <Button size="sm" onClick={() => window.eyamba!.showInFolder(b.file)}>Afficher</Button>}</td></tr>)}</tbody></table>
    <p className="dim small">Restauration : arrêter l'application, remplacer <code>eyambastudio.db</code> dans le dossier de données par la sauvegarde (voir docs/06_sauvegarde_restauration.md). Les secrets restent chiffrés avec la clé du coffre (<code>vault.key</code>), à sauvegarder séparément et de façon sécurisée.</p>
  </Panel>;
}

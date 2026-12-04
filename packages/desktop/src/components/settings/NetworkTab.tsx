import React from 'react';
import { useSlice } from '../../lib/store.js';
import { Panel } from '../ui.js';

/** Adresses d'accès pour les téléphones et certificat local. Le module caméras ajoute le QR d'appairage dans la vue Caméras. */
export function NetworkTab() {
  const net = useSlice<{ httpUrl: string; httpsUrl?: string; lanUrls: string[]; caPath: string; hosts: string[] }>('network');
  return <div className="grid cols-2">
    <Panel title="Accès réseau local">
      {net ? <>
        <p>Régie (ce poste) : <code>{net.httpUrl}</code></p>
        <p>Téléphones et autres postes (HTTPS) :</p><ul>{net.lanUrls.map((u) => <li key={u}><code>{u}</code></li>)}</ul>
        <p className="dim small">Le service écoute sur toutes les interfaces en HTTPS avec un certificat local. Ne pas exposer ce port sur Internet (pas de redirection de port sur la box).</p>
      </> : <p className="muted">Informations réseau indisponibles (HTTPS local non démarré ?).</p>}
    </Panel>
    <Panel title="Certificat local (AC)">
      <p className="small">Les navigateurs mobiles exigent HTTPS pour accéder à la caméra. Deux options :</p>
      <ol className="small"><li>Accepter l'avertissement de sécurité sur le téléphone à la première visite (Safari iOS : « Afficher les détails » → « Visiter ce site web »).</li><li>Installer l'autorité locale sur les téléphones (sans avertissement) : fichier <code>{net?.caPath ?? '…/tls/ca.crt'}</code>, téléchargeable depuis <code>/api/v1/network/ca.crt</code> ; voir <em>docs/reseau.md</em>.</li></ol>
      <p className="dim small">Hôtes couverts : {net?.hosts.join(', ')}</p>
    </Panel>
  </div>;
}

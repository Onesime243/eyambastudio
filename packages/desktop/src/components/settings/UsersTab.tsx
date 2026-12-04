import React, { useState } from 'react';
import { get, post, patch, del } from '../../lib/api.js';
import { Button, Field, Panel, Modal, ConfirmButton, toast, useLoad, ErrorText } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { ROLES, type Role, type UserPublic } from '@eyamba/shared';

export function UsersTab() {
  const { t } = useT(); const { data: users, reload } = useLoad(() => get<UserPublic[]>('/users')); const [editing, setEditing] = useState<Partial<UserPublic> & { password?: string } | null>(null); const [err, setErr] = useState<unknown>(null);
  const save = async () => { setErr(null); try { if (editing!.id) await patch(`/users/${editing!.id}`, { displayName: editing!.displayName, roles: editing!.roles, password: editing!.password || undefined }); else await post('/users', { username: editing!.username, displayName: editing!.displayName, password: editing!.password, roles: editing!.roles }); setEditing(null); reload(); toast('Compte enregistré', 'ok'); } catch (e) { setErr(e); } };
  return <Panel title="Comptes locaux" actions={<Button variant="primary" onClick={() => setEditing({ username: '', displayName: '', roles: ['projection'], password: '' })}>{t('common.action.add')}</Button>}>
    <table className="tbl"><thead><tr><th>Identifiant</th><th>Nom</th><th>Rôles</th><th>État</th><th></th></tr></thead><tbody>
      {(users ?? []).map((u) => <tr key={u.id}><td className="mono">{u.username}</td><td>{u.displayName}</td><td>{u.roles.map((r) => t(`common.role.${r}`)).join(', ')}</td><td>{u.disabled ? '✖ désactivé' : '✔ actif'}</td>
        <td className="row" style={{ justifyContent: 'flex-end' }}><Button size="sm" onClick={() => setEditing({ ...u, password: '' })}>{t('common.action.edit')}</Button><Button size="sm" onClick={async () => { try { await patch(`/users/${u.id}`, { disabled: !u.disabled }); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>{u.disabled ? 'Réactiver' : 'Désactiver'}</Button><ConfirmButton label={t('common.action.delete')} message={`Supprimer le compte ${u.username} ?`} irreversible onConfirm={async () => { await del(`/users/${u.id}`); reload(); }} /></td></tr>)}
    </tbody></table>
    <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Modifier le compte' : 'Nouveau compte'} footer={<><Button onClick={() => setEditing(null)}>{t('common.action.cancel')}</Button><Button variant="primary" onClick={save}>{t('common.action.save')}</Button></>}>
      {editing && <div className="col">
        {!editing.id && <Field label="Identifiant"><input value={editing.username ?? ''} onChange={(e) => setEditing({ ...editing, username: e.target.value })} /></Field>}
        <Field label="Nom affiché"><input value={editing.displayName ?? ''} onChange={(e) => setEditing({ ...editing, displayName: e.target.value })} /></Field>
        <Field label={editing.id ? 'Nouveau mot de passe (laisser vide pour conserver)' : 'Mot de passe (10 caractères minimum)'}><input type="password" value={editing.password ?? ''} onChange={(e) => setEditing({ ...editing, password: e.target.value })} /></Field>
        <Field label="Rôles"><div className="row wrap">{ROLES.map((r) => <label key={r} className="row" style={{ gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} checked={editing.roles?.includes(r) ?? false} onChange={(e) => { const set = new Set<Role>(editing.roles ?? []); e.target.checked ? set.add(r) : set.delete(r); setEditing({ ...editing, roles: [...set] }); }} />{t(`common.role.${r}`)}</label>)}</div></Field>
        <ErrorText error={err} />
      </div>}
    </Modal>
  </Panel>;
}

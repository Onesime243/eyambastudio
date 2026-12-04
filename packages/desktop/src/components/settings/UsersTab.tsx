import React, { useState } from 'react';
import { get, post, patch, del } from '../../lib/api.js';
import { Button, Field, Panel, Modal, ConfirmButton, toast, useLoad, ErrorText } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { ROLES, type Role, type UserPublic } from '@eyamba/shared';

export function UsersTab() {
  const { t } = useT(); const { data: users, reload } = useLoad(() => get<UserPublic[]>('/users')); const [editing, setEditing] = useState<Partial<UserPublic> & { password?: string } | null>(null); const [err, setErr] = useState<unknown>(null);
  const save = async () => { setErr(null); try { if (editing!.id) await patch(`/users/${editing!.id}`, { displayName: editing!.displayName, roles: editing!.roles, password: editing!.password || undefined }); else await post('/users', { username: editing!.username, displayName: editing!.displayName, password: editing!.password, roles: editing!.roles }); setEditing(null); reload(); toast(t('settings.users.saved'), 'ok'); } catch (e) { setErr(e); } };
  return <Panel title={t('settings.users.title')} actions={<Button variant="primary" onClick={() => setEditing({ username: '', displayName: '', roles: ['projection'], password: '' })}>{t('common.action.add')}</Button>}>
    <table className="tbl"><thead><tr><th>{t('settings.users.col.username')}</th><th>{t('settings.users.col.name')}</th><th>{t('settings.users.col.roles')}</th><th>{t('settings.users.col.state')}</th><th></th></tr></thead><tbody>
      {(users ?? []).map((u) => <tr key={u.id}><td className="mono">{u.username}</td><td>{u.displayName}</td><td>{u.roles.map((r) => t(`common.role.${r}`)).join(', ')}</td><td>{u.disabled ? `✖ ${t('settings.users.disabled')}` : `✔ ${t('settings.users.active')}`}</td>
        <td className="row" style={{ justifyContent: 'flex-end' }}><Button size="sm" onClick={() => setEditing({ ...u, password: '' })}>{t('common.action.edit')}</Button><Button size="sm" onClick={async () => { try { await patch(`/users/${u.id}`, { disabled: !u.disabled }); reload(); } catch (e) { toast((e as Error).message, 'err'); } }}>{u.disabled ? t('settings.users.enable') : t('settings.users.disable')}</Button><ConfirmButton label={t('common.action.delete')} message={t('settings.users.delete.confirm', { username: u.username })} irreversible onConfirm={async () => { await del(`/users/${u.id}`); reload(); }} /></td></tr>)}
    </tbody></table>
    <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? t('settings.users.edit') : t('settings.users.new')} footer={<><Button onClick={() => setEditing(null)}>{t('common.action.cancel')}</Button><Button variant="primary" onClick={save}>{t('common.action.save')}</Button></>}>
      {editing && <div className="col">
        {!editing.id && <Field label={t('settings.users.username')}><input value={editing.username ?? ''} onChange={(e) => setEditing({ ...editing, username: e.target.value })} /></Field>}
        <Field label={t('settings.users.displayName')}><input value={editing.displayName ?? ''} onChange={(e) => setEditing({ ...editing, displayName: e.target.value })} /></Field>
        <Field label={editing.id ? t('settings.users.password.new') : t('settings.users.password')}><input type="password" value={editing.password ?? ''} onChange={(e) => setEditing({ ...editing, password: e.target.value })} /></Field>
        <Field label={t('settings.users.roles')}><div className="row wrap">{ROLES.map((r) => <label key={r} className="row" style={{ gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} checked={editing.roles?.includes(r) ?? false} onChange={(e) => { const set = new Set<Role>(editing.roles ?? []); e.target.checked ? set.add(r) : set.delete(r); setEditing({ ...editing, roles: [...set] }); }} />{t(`common.role.${r}`)}</label>)}</div></Field>
        <ErrorText error={err} />
      </div>}
    </Modal>
  </Panel>;
}

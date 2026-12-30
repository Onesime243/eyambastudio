import React, { useEffect, useState } from 'react';
import { useT } from '../../i18n/index.js';
import { Button, Field, Modal, ErrorText, toast } from '../ui.js';
import type { UserPublic } from '@eyamba/shared';

/** Récupération de compte depuis le poste de régie (application de bureau uniquement).
 *  Le pont Electron fournit le jeton hôte, identité locale du poste : qui contrôle l'ordinateur contrôle déjà ses données.
 *  Depuis un navigateur du réseau (téléphone, autre PC), la récupération est refusée. Toute action est consignée dans le journal. */
type Step = 'list' | 'reset' | 'create';

async function hostApi<T>(token: string, method: string, p: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/v1${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-eyamba-client': 'operator-ui' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => null) as { error?: { message?: string } } | null;
  if (!r.ok) throw new Error(data?.error?.message ?? `HTTP ${r.status}`);
  return data as T;
}

export function RecoveryModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (username: string) => void }) {
  const { t } = useT();
  const [token, setToken] = useState<string | null>(null); const [unavailable, setUnavailable] = useState(false);
  const [users, setUsers] = useState<UserPublic[]>([]); const [step, setStep] = useState<Step>('list'); const [target, setTarget] = useState<UserPublic | null>(null);
  const [p1, setP1] = useState(''); const [p2, setP2] = useState(''); const [username, setUsername] = useState(''); const [displayName, setDisplayName] = useState('');
  const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('list'); setTarget(null); setP1(''); setP2(''); setErr(null); setUsername(''); setDisplayName(''); setUnavailable(false); setUsers([]);
    if (!window.eyamba?.info) { setUnavailable(true); return; }
    window.eyamba.info().then(async (i) => {
      if (!i.hostToken) { setUnavailable(true); return; }
      setToken(i.hostToken); setUsers(await hostApi<UserPublic[]>(i.hostToken, 'GET', '/users'));
    }).catch((e) => setErr(e));
  }, [open]);

  const mismatch = p1 !== p2 && p2.length > 0;
  const submitReset = async () => {
    if (!token || !target) return; if (p1 !== p2) { setErr(new Error(t('common.recovery.mismatch'))); return; }
    setBusy(true); setErr(null);
    try { await hostApi(token, 'PATCH', `/users/${target.id}`, { password: p1, ...(target.disabled ? { disabled: false } : {}) }); toast(t('common.recovery.done', { u: target.username }), 'ok'); onDone(target.username); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const submitCreate = async () => {
    if (!token) return; if (p1 !== p2) { setErr(new Error(t('common.recovery.mismatch'))); return; }
    setBusy(true); setErr(null);
    try { await hostApi(token, 'POST', '/users', { username, displayName: displayName || username, password: p1, roles: ['admin'] }); toast(t('common.recovery.created', { u: username }), 'ok'); onDone(username); } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  return <Modal open={open} onClose={() => !busy && onClose()} title={t('common.recovery.title')}>
    {unavailable ? <>
      <p>{t('common.recovery.unavailable')}</p>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Button onClick={onClose}>{t('common.action.close')}</Button></div>
    </> : step === 'list' ? <>
      <p className="muted">{t('common.recovery.intro')}</p>
      <h3>{t('common.recovery.accounts')}</h3>
      {token && users.length === 0 && <p className="dim small">{t('common.loading')}</p>}
      <div className="list">
        {users.map((u) => <div key={u.id} className="list-item" style={{ cursor: 'default' }}>
          <div className="grow"><strong>{u.username}</strong> <span className="muted">· {u.displayName}</span><div className="small dim">{u.roles.map((r) => t(`common.role.${r}`)).join(', ')}{u.disabled ? ` · ${t('common.recovery.disabled')}` : ''}</div></div>
          <Button size="sm" variant="primary" onClick={() => { setTarget(u); setP1(''); setP2(''); setErr(null); setStep('reset'); }}>{t('common.recovery.reset')}</Button>
        </div>)}
      </div>
      <ErrorText error={err} />
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 14 }}>
        <Button onClick={() => { setErr(null); setStep('create'); }}>+ {t('common.recovery.create')}</Button>
        <Button variant="ghost" onClick={onClose}>{t('common.action.close')}</Button>
      </div>
    </> : step === 'reset' ? <form className="col" onSubmit={(e) => { e.preventDefault(); void submitReset(); }}>
      <p>{t('common.recovery.resetFor')} <strong>{target?.username}</strong> ({target?.displayName})</p>
      <Field label={t('common.recovery.newPassword')}><input type="password" autoFocus value={p1} onChange={(e) => setP1(e.target.value)} minLength={10} required autoComplete="new-password" /></Field>
      <Field label={t('common.recovery.confirm')} hint={mismatch ? t('common.recovery.mismatch') : undefined}><input type="password" value={p2} onChange={(e) => setP2(e.target.value)} minLength={10} required autoComplete="new-password" /></Field>
      <ErrorText error={err} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
        <Button variant="ghost" onClick={() => setStep('list')} disabled={busy}>{t('common.action.back')}</Button>
        <Button variant="primary" type="submit" disabled={busy || p1.length < 10 || p1 !== p2}>{busy ? '…' : t('common.recovery.reset')}</Button>
      </div>
    </form> : <form className="col" onSubmit={(e) => { e.preventDefault(); void submitCreate(); }}>
      <p className="muted">{t('common.recovery.createIntro')}</p>
      <Field label={t('common.recovery.username')} hint={t('common.recovery.usernameHint')}><input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} pattern="[A-Za-z0-9._-]{2,40}" required autoComplete="username" /></Field>
      <Field label={t('common.recovery.displayName')}><input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
      <Field label={t('common.recovery.newPassword')}><input type="password" value={p1} onChange={(e) => setP1(e.target.value)} minLength={10} required autoComplete="new-password" /></Field>
      <Field label={t('common.recovery.confirm')} hint={mismatch ? t('common.recovery.mismatch') : undefined}><input type="password" value={p2} onChange={(e) => setP2(e.target.value)} minLength={10} required autoComplete="new-password" /></Field>
      <ErrorText error={err} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
        <Button variant="ghost" onClick={() => setStep('list')} disabled={busy}>{t('common.action.back')}</Button>
        <Button variant="primary" type="submit" disabled={busy || !username || p1.length < 10 || p1 !== p2}>{busy ? '…' : t('common.recovery.create')}</Button>
      </div>
    </form>}
  </Modal>;
}

import React, { useState } from 'react';
import { useT } from '../i18n/index.js';
import { login } from '../lib/session.js';
import { Button, Field, ErrorText } from '../components/ui.js';
import { AuthLayout } from '../components/auth/AuthLayout.js';
import { RecoveryModal } from '../components/auth/RecoveryModal.js';

export function LoginView() {
  const { t } = useT(); const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false); const [recovery, setRecovery] = useState(false);
  return <AuthLayout title={t('common.login.title')}>
    <form className="col" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(null); try { await login(u, p); } catch (e2) { setErr(e2); } finally { setBusy(false); } }}>
      <Field label={t('common.login.username')} hint={t('common.login.usernameHint')}><input autoFocus value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} /></Field>
      <Field label={t('common.login.password')}><input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" /></Field>
      <ErrorText error={err} />
      <Button variant="primary" size="lg" type="submit" disabled={busy || !u || !p}>{busy ? '…' : t('common.login.submit')}</Button>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <span className="dim small">{t('common.login.hint')}</span>
        <button type="button" className="link-btn" onClick={() => setRecovery(true)}>{t('common.login.forgot')}</button>
      </div>
    </form>
    <RecoveryModal open={recovery} onClose={() => setRecovery(false)} onDone={(username) => { setRecovery(false); setU(username); setP(''); setErr(null); }} />
  </AuthLayout>;
}

import React, { useState } from 'react';
import { useT } from '../i18n/index.js';
import { post, setToken } from '../lib/api.js';
import { refreshSession } from '../lib/session.js';
import { wsClient } from '../lib/ws.js';
import { Button, Field, ErrorText } from '../components/ui.js';
import { AuthLayout } from '../components/auth/AuthLayout.js';

export function SetupView() {
  const { t, locale } = useT();
  const [f, setF] = useState({ churchName: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Kinshasa', username: 'admin', displayName: '', password: '', password2: '' });
  const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const mismatch = f.password2.length > 0 && f.password !== f.password2;
  return <AuthLayout title={t('common.setup.title')} width={560}>
    <p className="muted">{t('common.setup.intro')}</p>
    <form className="col" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (mismatch) return; setBusy(true); setErr(null); try { const r = await post<{ token: string }>('/setup', { churchName: f.churchName, locale, timezone: f.timezone, admin: { username: f.username, displayName: f.displayName || f.username, password: f.password } }); setToken(r.token); await refreshSession(); wsClient.reconnect(); } catch (e2) { setErr(e2); } finally { setBusy(false); } }}>
      <div className="grid cols-2">
        <Field label={t('common.setup.churchName')}><input autoFocus value={f.churchName} onChange={up('churchName')} required /></Field>
        <Field label={t('common.setup.timezone')}><input value={f.timezone} onChange={up('timezone')} /></Field>
      </div>
      <hr />
      <h3>{t('common.setup.adminSection')}</h3>
      <div className="grid cols-2">
        <Field label={t('common.setup.adminUser')} hint={t('common.recovery.usernameHint')}><input value={f.username} onChange={up('username')} pattern="[A-Za-z0-9._-]{2,40}" required autoCapitalize="none" /></Field>
        <Field label={t('common.setup.adminName')}><input value={f.displayName} onChange={up('displayName')} /></Field>
        <Field label={t('common.setup.adminPassword')}><input type="password" value={f.password} onChange={up('password')} minLength={10} required autoComplete="new-password" /></Field>
        <Field label={t('common.recovery.confirm')} hint={mismatch ? t('common.recovery.mismatch') : undefined}><input type="password" value={f.password2} onChange={up('password2')} minLength={10} required autoComplete="new-password" /></Field>
      </div>
      <p className="dim small">{t('common.setup.rememberHint')}</p>
      <ErrorText error={err} />
      <Button variant="primary" size="lg" type="submit" disabled={busy || mismatch || f.password.length < 10}>{busy ? '…' : t('common.setup.submit')}</Button>
    </form>
  </AuthLayout>;
}

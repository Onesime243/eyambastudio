import React, { useState } from 'react';
import { useT } from '../i18n/index.js';
import { login } from '../lib/session.js';
import { Button, Field, Panel, ErrorText } from '../components/ui.js';
export function LoginView() {
  const { t, locale, setLocale } = useT(); const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  return <div className="center"><Panel className="auth-card" title={t('common.login.title')} actions={<select value={locale} onChange={(e) => setLocale(e.target.value as 'fr' | 'en')} style={{ width: 'auto' }}><option value="fr">{t('common.lang.fr')}</option><option value="en">{t('common.lang.en')}</option></select>}>
    <form className="col" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(null); try { await login(u, p); } catch (e2) { setErr(e2); } finally { setBusy(false); } }}>
      <Field label={t('common.login.username')}><input autoFocus value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" /></Field>
      <Field label={t('common.login.password')}><input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" /></Field>
      <ErrorText error={err} />
      <Button variant="primary" type="submit" disabled={busy || !u || !p}>{t('common.login.submit')}</Button>
      <p className="dim small">{t('common.login.hint')}</p>
    </form></Panel></div>;
}

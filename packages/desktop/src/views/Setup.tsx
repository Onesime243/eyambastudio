import React, { useState } from 'react';
import { useT } from '../i18n/index.js';
import { post, setToken } from '../lib/api.js';
import { refreshSession } from '../lib/session.js';
import { wsClient } from '../lib/ws.js';
import { Button, Field, Panel, ErrorText } from '../components/ui.js';
export function SetupView() {
  const { t, locale, setLocale } = useT();
  const [f, setF] = useState({ churchName: '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Kinshasa', username: 'admin', displayName: '', password: '' });
  const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return <div className="center"><Panel className="auth-card" title={t('common.setup.title')}>
    <p className="muted">{t('common.setup.intro')}</p>
    <form className="col" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(null); try { const r = await post<{ token: string }>('/setup', { churchName: f.churchName, locale, timezone: f.timezone, admin: { username: f.username, displayName: f.displayName || f.username, password: f.password } }); setToken(r.token); await refreshSession(); wsClient.reconnect(); } catch (e2) { setErr(e2); } finally { setBusy(false); } }}>
      <Field label={t('common.setup.churchName')}><input autoFocus value={f.churchName} onChange={up('churchName')} required /></Field>
      <Field label={t('common.setup.locale')}><select value={locale} onChange={(e) => setLocale(e.target.value as 'fr' | 'en')}><option value="fr">{t('common.lang.fr')}</option><option value="en">{t('common.lang.en')}</option></select></Field>
      <Field label={t('common.setup.timezone')}><input value={f.timezone} onChange={up('timezone')} /></Field>
      <hr />
      <Field label={t('common.setup.adminUser')}><input value={f.username} onChange={up('username')} required /></Field>
      <Field label={t('common.setup.adminName')}><input value={f.displayName} onChange={up('displayName')} /></Field>
      <Field label={t('common.setup.adminPassword')}><input type="password" value={f.password} onChange={up('password')} minLength={10} required /></Field>
      <ErrorText error={err} />
      <Button variant="primary" type="submit" disabled={busy}>{t('common.setup.submit')}</Button>
    </form></Panel></div>;
}

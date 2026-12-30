import React, { type ReactNode } from 'react';
import { useT } from '../../i18n/index.js';
import { useTheme } from '../../lib/theme.js';
import { Button } from '../ui.js';

/** Mise en page des écrans sans session (connexion, première configuration) : panneau de marque + carte. */
export function AuthLayout({ title, children, width }: { title: ReactNode; children: ReactNode; width?: number }) {
  const { t, locale, setLocale } = useT(); const { resolved, setTheme } = useTheme();
  return <div className="auth-layout">
    <aside className="auth-brand" aria-hidden>
      <div className="auth-brand-inner">
        <div className="about-logo">E</div>
        <h1>Eyambastudio</h1>
        <p className="auth-tagline">{t('common.auth.tagline')}</p>
        <ul className="auth-features">
          {['projection', 'cameras', 'control', 'stream'].map((k) => <li key={k}><span className="auth-check">✓</span>{t(`common.auth.feature.${k}`)}</li>)}
        </ul>
        <p className="auth-credits">{t('common.auth.credits')}</p>
      </div>
    </aside>
    <main className="auth-main">
      <section className="auth-card panel" style={width ? { width: `min(${width}px, 94vw)` } : undefined}>
        <header className="auth-card-head">
          <h2>{title}</h2>
          <span className="row" style={{ gap: 4 }}>
            <Button size="sm" variant="ghost" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')} title={t('common.theme.label')} aria-label={t('common.theme.label')}>{resolved === 'dark' ? '☾' : '☀'}</Button>
            <select value={locale} onChange={(e) => setLocale(e.target.value as 'fr' | 'en')} aria-label={t('common.appearance.language')} style={{ width: 'auto', padding: '4px 28px 4px 8px', fontSize: 12.5 }}><option value="fr">{t('common.lang.fr')}</option><option value="en">{t('common.lang.en')}</option></select>
          </span>
        </header>
        {children}
      </section>
    </main>
  </div>;
}

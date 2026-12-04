import React from 'react';
import { Panel, Field } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { useTheme, type ThemePref } from '../../lib/theme.js';

export function AppearanceTab() {
  const { t, locale, setLocale } = useT(); const { pref, setTheme } = useTheme();
  return <Panel title={t('common.appearance.title')}>
    <div className="grid cols-2">
      <Field label={t('common.appearance.language')}><select value={locale} onChange={(e) => setLocale(e.target.value as 'fr' | 'en')}><option value="fr">{t('common.lang.fr')}</option><option value="en">{t('common.lang.en')}</option></select></Field>
      <Field label={t('common.appearance.theme')} hint={t('common.appearance.hint')}><select value={pref} onChange={(e) => setTheme(e.target.value as ThemePref)}><option value="dark">{t('common.theme.dark')}</option><option value="light">{t('common.theme.light')}</option><option value="system">{t('common.theme.system')}</option></select></Field>
    </div>
  </Panel>;
}

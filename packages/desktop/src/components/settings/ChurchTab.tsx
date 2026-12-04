import React, { useEffect, useState } from 'react';
import { get, patch } from '../../lib/api.js';
import { refreshSession } from '../../lib/session.js';
import { Button, Field, Panel, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { useSlice } from '../../lib/store.js';
import type { Church, MediaAsset } from '@eyamba/shared';

export function ChurchTab() {
  const { t, locale, setLocale } = useT(); const { data, reload } = useLoad(() => get<Church>('/church')); const [f, setF] = useState<Partial<Church>>({});
  const media = useSlice<MediaAsset[]>('media') ?? [];
  useEffect(() => { if (data) setF(data); }, [data]);
  return <div className="grid cols-2"><Panel title={t('settings.church.title')}>
    <form className="col" onSubmit={async (e) => { e.preventDefault(); try { await patch('/church', { name: f.name, timezone: f.timezone, locale: f.locale, primaryColor: f.primaryColor, logoAssetId: f.logoAssetId ?? null }); toast(t('common.saved'), 'ok'); await refreshSession(); reload(); } catch (e2) { toast((e2 as Error).message, 'err'); } }}>
      <Field label={t('common.setup.churchName')}><input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label={t('common.setup.timezone')}><input value={f.timezone ?? ''} onChange={(e) => setF({ ...f, timezone: e.target.value })} /></Field>
      <Field label={t('common.setup.locale')}><select value={f.locale ?? 'fr'} onChange={(e) => { setF({ ...f, locale: e.target.value as 'fr' | 'en' }); setLocale(e.target.value as 'fr' | 'en'); }}><option value="fr">{t('common.lang.fr')}</option><option value="en">{t('common.lang.en')}</option></select></Field>
      <Field label={t('settings.church.color')}><input type="color" value={f.primaryColor ?? '#f2b84b'} onChange={(e) => setF({ ...f, primaryColor: e.target.value })} style={{ width: 80, padding: 2 }} /></Field>
      <Field label={t('settings.church.logo')} hint={t('settings.church.logoHint')}><select value={f.logoAssetId ?? ''} onChange={(e) => setF({ ...f, logoAssetId: e.target.value || null })}><option value="">{t('settings.church.logoNone')}</option>{media.filter((m) => m.kind === 'image').map((m) => <option key={m.id} value={m.id}>{m.filename}</option>)}</select></Field>
      <div className="row"><Button variant="primary" type="submit">{t('common.action.save')}</Button><span className="dim small">{t('settings.church.interface', { locale })}</span></div>
    </form></Panel></div>;
}

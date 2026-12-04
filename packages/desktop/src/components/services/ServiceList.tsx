import React, { useState } from 'react';
import { get, post, del } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import { useSlice } from '../../lib/store.js';
import { Badge, Button, ConfirmButton, Empty, Field, Modal, Panel, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { fmtDuration } from '../songs/types.js';
import { STATUS_BADGE, fmtDate, fromLocalInput, toLocalInput, type ServiceFull, type ServiceState, type ServiceSummary, type ServiceTemplate } from './types.js';

/** Liste / calendrier des cultes (à venir, passés), création, duplication, création depuis un modèle, gestion des modèles. */
export function ServiceList() {
  const { t, locale } = useT(); const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming');
  const list = useLoad(() => get<ServiceSummary[]>(`/services?when=${when}`), [when]); const templates = useLoad(() => get<ServiceTemplate[]>('/services/templates'));
  const live = useSlice<ServiceState>('service');
  const [create, setCreate] = useState<null | { templateId?: string }>(null); const [title, setTitle] = useState(''); const [startsAt, setStartsAt] = useState(() => toLocalInput(new Date(Date.now() + 86_400_000).toISOString()));
  const submit = async () => {
    try {
      const body = { title: title.trim(), startsAt: fromLocalInput(startsAt) };
      const s = create?.templateId ? await post<ServiceFull>('/services/from-template', { templateId: create.templateId, ...(body.title ? { title: body.title } : {}), startsAt: body.startsAt }) : await post<ServiceFull>('/services', body);
      setCreate(null); navigate(`/services/${s.id}`);
    } catch (e) { toast((e as Error).message, 'err'); }
  };
  return <div className="grid" style={{ gridTemplateColumns: '1fr minmax(260px, 360px)' }}>
    <Panel title={t('services.title')} actions={<span className="row">
      <Button size="sm" className={when === 'upcoming' ? 'primary' : ''} onClick={() => setWhen('upcoming')}>{t('services.upcoming')}</Button>
      <Button size="sm" className={when === 'past' ? 'primary' : ''} onClick={() => setWhen('past')}>{t('services.past')}</Button>
      <Button size="sm" variant="primary" onClick={() => { setTitle(''); setCreate({}); }}>+ {t('services.new')}</Button>
    </span>}>
      {list.data?.length === 0 ? <Empty>{t('services.none')}</Empty> : <table className="tbl"><thead><tr><th>{t('services.field.startsAt')}</th><th>{t('services.field.title')}</th><th>{t('services.items')}</th><th>{t('services.field.status')}</th><th></th></tr></thead>
        <tbody>{(list.data ?? []).map((s) => <tr key={s.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/services/${s.id}`)}>
          <td className="mono small">{fmtDate(s.startsAt, locale)}</td><td><strong>{s.title}</strong></td><td className="small muted">{t('services.items.count', { n: s.itemCount })} · {fmtDuration(s.plannedDurationSec)}</td>
          <td><Badge kind={live?.serviceId === s.id ? 'live' : STATUS_BADGE[s.status]}>{t(`services.status.${live?.serviceId === s.id ? 'live' : s.status}`)}</Badge></td>
          <td><span className="row" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" onClick={() => navigate(`/services/${s.id}/run`)}>▶ {t('services.run')}</Button>
            <Button size="sm" onClick={async () => { try { const d = await post<ServiceFull>(`/services/${s.id}/duplicate`, {}); navigate(`/services/${d.id}`); } catch (e) { toast((e as Error).message, 'err'); } }}>{t('services.duplicate')}</Button>
          </span></td>
        </tr>)}</tbody></table>}
    </Panel>
    <Panel title={t('services.templates')}>
      {templates.data?.length === 0 ? <div className="empty">{t('services.template.none')}</div> : <div className="list">{(templates.data ?? []).map((tp) => <div key={tp.id} className="list-item" style={{ cursor: 'default' }}>
        <div className="grow"><div style={{ fontWeight: 600 }}>{tp.name}</div><div className="dim small">{t('services.template.items', { n: tp.items.length })}</div></div>
        <Button size="sm" variant="primary" onClick={() => { setTitle(''); setCreate({ templateId: tp.id }); }}>{t('services.template.use')}</Button>
        <ConfirmButton label="✕" message={`${tp.name} — ${t('services.template.delete.confirm')}`} onConfirm={async () => { await del(`/services/templates/${tp.id}`); templates.reload(); }} />
      </div>)}</div>}
    </Panel>
    <Modal open={!!create} onClose={() => setCreate(null)} title={create?.templateId ? t('services.fromTemplate') : t('services.new')} footer={<><Button onClick={() => setCreate(null)}>{t('common.action.cancel')}</Button><Button variant="primary" onClick={submit} disabled={!create?.templateId && !title.trim()}>{t('common.action.confirm')}</Button></>}>
      <div className="col">
        <Field label={t('services.field.title')}><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={create?.templateId ? templates.data?.find((x) => x.id === create.templateId)?.name : ''} autoFocus /></Field>
        <Field label={t('services.field.startsAt')}><input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></Field>
      </div>
    </Modal>
  </div>;
}

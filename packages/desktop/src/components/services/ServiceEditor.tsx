import React, { useEffect, useState } from 'react';
import { get, post, put, del } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import { useSlice } from '../../lib/store.js';
import { Badge, Button, ConfirmButton, Field, Modal, Panel, toast } from '../ui.js';
import { useT, t as tr } from '../../i18n/index.js';
import type { BibleEditionManifest, Scene } from '@eyamba/shared';
import { SongPicker } from '../songs/SongLibrary.js';
import { downloadFile, fmtDuration, type SongDetail } from '../songs/types.js';
import { MediaPicker } from '../media/MediaPicker.js';
import type { MediaAssetFull } from '../media/MediaGrid.js';
import { ITEM_TYPES, ITEM_ICON, STATUS_BADGE, fromLocalInput, toLocalInput, type ItemInput, type ServiceFull, type ServiceItem, type ServiceItemType, type ServiceStatus } from './types.js';
import { ServiceReportModal } from './ServiceReport.js';

/** Formulaire d'un item : type + champs spécifiques (sélecteurs chant/média, référence biblique, textes, durée, scène). */
export function ItemForm({ open, initial, onClose, onSubmit }: { open: boolean; initial: ItemInput | null; onClose: () => void; onSubmit: (it: ItemInput) => Promise<void> }) {
  const { t } = useT(); const [f, setF] = useState<ItemInput>(initial ?? { type: 'song', title: '', payload: {}, durationSec: null, notes: null });
  const [songPick, setSongPick] = useState(false); const [mediaPick, setMediaPick] = useState(false); const [song, setSong] = useState<SongDetail | null>(null); const [busy, setBusy] = useState(false);
  const editions = useSlice<BibleEditionManifest[]>('bibles') ?? []; const scenes = useSlice<{ list?: Scene[] }>('scenes')?.list ?? []; const media = useSlice<MediaAssetFull[]>('media') ?? [];
  useEffect(() => { if (open) { setF(initial ?? { type: 'song', title: '', payload: {}, durationSec: null, notes: null }); setSong(null); } }, [open, initial]);
  useEffect(() => { const id = f.payload.songId; if (f.type === 'song' && typeof id === 'string') get<SongDetail>(`/songs/${id}`).then(setSong).catch(() => setSong(null)); }, [f.type, f.payload.songId]);
  const p = (k: string, v: unknown) => setF((x) => ({ ...x, payload: { ...x.payload, [k]: v } }));
  const minutes = f.durationSec === null ? '' : String(Math.round(f.durationSec / 60 * 10) / 10);
  const pickedMedia = media.find((m) => m.id === f.payload.assetId);
  return <Modal open={open} onClose={onClose} title={initial?.title ? t('services.item.edit') : t('services.item.add')} footer={<><Button onClick={onClose}>{t('common.action.cancel')}</Button><Button variant="primary" disabled={busy || !f.title.trim()} onClick={async () => { setBusy(true); try { await onSubmit(f); onClose(); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); } }}>{t('common.action.save')}</Button></>}>
    <div className="col">
      <div className="grid cols-2">
        <Field label={t('services.field.type')}><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ServiceItemType, payload: {} })}>{ITEM_TYPES.map((k) => <option key={k} value={k}>{ITEM_ICON[k]} {t(`services.type.${k}`)}</option>)}</select></Field>
        <Field label={t('services.field.title')}><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></Field>
      </div>
      {f.type === 'song' && <>
        <Field label={t('services.payload.song')}><div className="row"><span className="grow">{song ? <><strong>{song.title}</strong> <span className="dim small">{song.author ?? ''} · {song.language}</span></> : <span className="dim">{typeof f.payload.songTitle === 'string' ? f.payload.songTitle : '—'}</span>}</span><Button size="sm" onClick={() => setSongPick(true)}>{t('services.payload.song.pick')}</Button></div></Field>
        {song && song.translations.length > 0 && <Field label={t('services.payload.translation')}><select value={String(f.payload.translationId ?? '')} onChange={(e) => p('translationId', e.target.value || undefined)}><option value="">—</option>{song.translations.map((x) => <option key={x.id} value={x.id}>{x.title} ({x.language})</option>)}</select></Field>}
        {song && song.arrangements.length > 1 && <Field label={t('songs.arrangement')}><select value={String(f.payload.arrangementId ?? '')} onChange={(e) => p('arrangementId', e.target.value || undefined)}><option value="">★</option>{song.arrangements.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
        <SongPicker open={songPick} onClose={() => setSongPick(false)} onPick={(s) => { setF((x) => ({ ...x, title: x.title || s.title, payload: { ...x.payload, songId: s.id, songTitle: s.title } })); }} />
      </>}
      {f.type === 'verse' && <div className="grid cols-2">
        <Field label={t('services.payload.ref')}><input value={String(f.payload.ref ?? '')} onChange={(e) => p('ref', e.target.value)} placeholder={t('services.payload.ref.placeholder')} /></Field>
        <Field label={t('services.payload.edition')}><select value={String(f.payload.editionId ?? '')} onChange={(e) => p('editionId', e.target.value || undefined)}><option value="">{t('services.payload.edition.default')}</option>{editions.filter((e) => e.status === 'installed').map((e) => <option key={e.id} value={e.id}>{e.abbreviation} — {e.title}</option>)}</select></Field>
      </div>}
      {f.type === 'media' && <>
        <Field label={t('services.payload.media')}><div className="row"><span className="grow">{pickedMedia ? <><strong>{pickedMedia.filename}</strong> <span className="dim small">{pickedMedia.kind}</span></> : <span className="dim">—</span>}</span><Button size="sm" onClick={() => setMediaPick(true)}>{t('services.payload.media.pick')}</Button></div></Field>
        {pickedMedia?.kind === 'video' && <label className="row small"><input type="checkbox" checked={f.payload.loop === true} onChange={(e) => p('loop', e.target.checked)} style={{ width: 'auto' }} /> {t('services.payload.loop')}</label>}
        <MediaPicker open={mediaPick} onClose={() => setMediaPick(false)} onPick={(m) => setF((x) => ({ ...x, title: x.title || m.filename, payload: { ...x.payload, assetId: m.id } }))} />
      </>}
      {f.type === 'announcement' && <Field label={t('services.payload.body')}><textarea value={String(f.payload.body ?? '')} onChange={(e) => p('body', e.target.value)} /></Field>}
      {f.type === 'freetext' && <Field label={t('services.payload.text')}><textarea value={String(f.payload.text ?? '')} onChange={(e) => p('text', e.target.value)} /></Field>}
      {f.type === 'scene' && <Field label={t('services.payload.scene')}><input list="eyamba-scenes" value={String(f.payload.sceneName ?? '')} onChange={(e) => p('sceneName', e.target.value)} /><datalist id="eyamba-scenes">{scenes.map((s) => <option key={s.id} value={s.name} />)}</datalist></Field>}
      <div className="grid cols-2">
        <Field label={f.type === 'countdown' ? t('services.payload.countdown') : t('services.field.duration')}><input type="number" min={0} step={0.5} value={minutes} onChange={(e) => setF({ ...f, durationSec: e.target.value === '' ? null : Math.round(Number(e.target.value) * 60) })} /></Field>
        <Field label={t('services.field.itemNotes')}><input value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value || null })} /></Field>
      </div>
    </div>
  </Modal>;
}

/** Éditeur du conducteur : en-tête (titre, date, état, notes), items réordonnables (HTML5 DnD), actions (modèle, exports, rapport, pilotage). */
export function ServiceEditor({ service, onChanged }: { service: ServiceFull; onChanged: () => void }) {
  const { t } = useT();
  const [head, setHead] = useState({ title: service.title, startsAt: toLocalInput(service.startsAt), notes: service.notes ?? '', status: service.status });
  useEffect(() => setHead({ title: service.title, startsAt: toLocalInput(service.startsAt), notes: service.notes ?? '', status: service.status }), [service.id, service.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState<{ open: boolean; item: ServiceItem | null; initial: ItemInput | null }>({ open: false, item: null, initial: null });
  const [drag, setDrag] = useState<string | null>(null); const [report, setReport] = useState(false); const [tplName, setTplName] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); onChanged(); } catch (e) { toast((e as Error).message, 'err'); } };
  const saveHead = () => run(async () => { await put(`/services/${service.id}`, { title: head.title.trim(), startsAt: fromLocalInput(head.startsAt), notes: head.notes || null, status: head.status }); toast(t('services.saved'), 'ok'); });
  const reorder = (fromId: string, toId: string) => { if (fromId === toId) return; const ids = service.items.map((i) => i.id); const a = ids.indexOf(fromId); const b = ids.indexOf(toId); ids.splice(a, 1); ids.splice(b, 0, fromId); void run(() => post(`/services/${service.id}/items/reorder`, { ids })); };
  let clock = new Date(service.startsAt).getTime(); const planned = service.items.reduce((a, i) => a + (i.durationSec ?? 0), 0);
  return <div className="col">
    <Panel title={t('services.field.title')} actions={<span className="row wrap">
      <Button variant="live" onClick={() => navigate(`/services/${service.id}/run`)}>▶ {t('services.run')}</Button>
      <Button size="sm" onClick={() => setTplName(service.title)}>{t('services.toTemplate')}</Button>
      <Button size="sm" onClick={() => downloadFile(`/services/${service.id}/export`, `${t('services.export.file')}-${service.startsAt.slice(0, 10)}.json`).catch((e) => toast((e as Error).message, 'err'))}>{t('services.export.json')}</Button>
      <Button size="sm" onClick={() => downloadFile(`/services/${service.id}/export.csv`, `${t('services.export.file')}-${service.startsAt.slice(0, 10)}.csv`).catch((e) => toast((e as Error).message, 'err'))}>{t('services.export.csv')}</Button>
      <Button size="sm" onClick={() => setReport(true)}>{t('services.report')}</Button>
    </span>}>
      <div className="grid cols-4">
        <Field label={t('services.field.title')}><input value={head.title} onChange={(e) => setHead({ ...head, title: e.target.value })} /></Field>
        <Field label={t('services.field.startsAt')}><input type="datetime-local" value={head.startsAt} onChange={(e) => setHead({ ...head, startsAt: e.target.value })} /></Field>
        <Field label={t('services.field.status')}><select value={head.status} onChange={(e) => setHead({ ...head, status: e.target.value as ServiceStatus })}>{(['draft', 'ready', 'live', 'done'] as const).map((s) => <option key={s} value={s}>{t(`services.status.${s}`)}</option>)}</select></Field>
        <div className="col" style={{ justifyContent: 'flex-end' }}><div className="row"><Button variant="primary" onClick={saveHead} disabled={!head.title.trim()}>{t('services.save')}</Button><ConfirmButton label={t('services.delete')} message={t('services.delete.confirm')} irreversible onConfirm={async () => { await del(`/services/${service.id}`); navigate('/services'); }} /></div></div>
      </div>
      <Field label={t('services.field.notes')}><textarea value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} rows={2} /></Field>
    </Panel>
    <Panel title={<span className="row">{t('services.items')} <Badge kind={STATUS_BADGE[service.status]}>{t(`services.status.${service.status}`)}</Badge><span className="dim small">{t('services.items.count', { n: service.items.length })} · {t('services.items.planned', { d: fmtDuration(planned) })}</span></span>} actions={<span className="row wrap">{ITEM_TYPES.map((k) => <Button key={k} size="sm" onClick={() => setForm({ open: true, item: null, initial: { type: k, title: k === 'blank' || k === 'logo' ? t(`services.type.${k}`) : '', payload: {}, durationSec: k === 'countdown' ? 300 : null, notes: null } })}>{ITEM_ICON[k]} {t(`services.type.${k}`)}</Button>)}</span>}>
      {service.items.length === 0 ? <div className="empty">{t('services.items.empty')}</div> : <div className="list">
        {service.items.map((it) => { const start = clock; clock += (it.durationSec ?? 0) * 1000; return <div key={it.id} className={`list-item ${it.state === 'current' ? 'current' : ''}`} draggable onDragStart={() => setDrag(it.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag) reorder(drag, it.id); setDrag(null); }} style={{ opacity: drag === it.id ? .5 : 1, cursor: 'grab' }} onDoubleClick={() => setForm({ open: true, item: it, initial: { type: it.type, title: it.title, payload: it.payload, durationSec: it.durationSec ?? null, notes: it.notes ?? null } })}>
          <span className="pill mono">{new Date(start).toTimeString().slice(0, 5)}</span><span className="pill">{it.position + 1}</span><span aria-hidden style={{ width: 18, textAlign: 'center' }}>{ITEM_ICON[it.type]}</span>
          <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{it.title} <span className="dim small">· {t(`services.type.${it.type}`)}{summary(it)}</span></div>{it.notes && <div className="dim small">✎ {it.notes}</div>}</div>
          {it.state !== 'pending' && <Badge kind={it.state === 'current' ? 'live' : 'info'}>{it.state === 'current' ? t('services.run.current') : '✓'}</Badge>}
          <span className="mono small muted">{it.durationSec ? fmtDuration(it.durationSec) : '—'}</span>
          <Button size="sm" variant="ghost" className="icon" onClick={() => setForm({ open: true, item: it, initial: { type: it.type, title: it.title, payload: it.payload, durationSec: it.durationSec ?? null, notes: it.notes ?? null } })} aria-label={t('services.item.edit')}>✎</Button>
          <Button size="sm" variant="ghost" className="icon" onClick={() => run(() => del(`/services/${service.id}/items/${it.id}`))} aria-label={t('services.item.delete')}>✕</Button>
        </div>; })}
      </div>}
      <div className="dim small" style={{ marginTop: 6 }}>{t('services.item.hint')}</div>
    </Panel>
    <ItemForm open={form.open} initial={form.initial} onClose={() => setForm({ ...form, open: false })} onSubmit={(it) => run(() => form.item ? put(`/services/${service.id}/items/${form.item.id}`, it) : post(`/services/${service.id}/items`, it))} />
    <ServiceReportModal open={report} onClose={() => setReport(false)} serviceId={service.id} />
    <Modal open={tplName !== null} onClose={() => setTplName(null)} title={t('services.toTemplate')} footer={<><Button onClick={() => setTplName(null)}>{t('common.action.cancel')}</Button><Button variant="primary" disabled={!tplName?.trim()} onClick={() => run(async () => { await post(`/services/${service.id}/to-template`, { name: tplName!.trim() }); toast(t('services.template.created'), 'ok'); setTplName(null); })}>{t('common.action.save')}</Button></>}>
      <Field label={t('services.template.name')}><input value={tplName ?? ''} onChange={(e) => setTplName(e.target.value)} autoFocus /></Field>
    </Modal>
  </div>;
}

/** Résumé court de la charge utile d'un item pour la liste. */
export function summary(it: ServiceItem): string {
  const p = it.payload;
  if (it.type === 'song' && typeof p.songTitle === 'string') return ` : ${p.songTitle}${p.translationId ? ` ${tr('services.summary.bilingual')}` : ''}`;
  if (it.type === 'verse') return ` : ${String(p.ref ?? '')}`;
  if (it.type === 'scene') return ` : ${String(p.sceneName ?? '')}`;
  if (it.type === 'announcement' || it.type === 'freetext') { const s = String(p.body ?? p.text ?? ''); return s ? ` : ${s.slice(0, 50)}${s.length > 50 ? '…' : ''}` : ''; }
  return '';
}

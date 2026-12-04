import React, { useEffect, useState } from 'react';
import type { StreamPlatform } from '@eyamba/shared';
import { useT } from '../../i18n/index.js';
import { Button, Field, Modal, toast } from '../ui.js';
import { get, patch, post } from '../../lib/api.js';
import { PLATFORMS, type DestinationView, type PlatformDefaults } from './model.js';

/**
 * Formulaire d'ajout / édition d'une destination. La clé est saisie en champ mot de passe, jamais réaffichée ;
 * en édition, « Remplacer la clé » ouvre un champ vide (laisser vide = conserver).
 */
interface FormState { label: string; platform: StreamPlatform; orientation: 'landscape' | 'portrait'; rtmpUrl: string; streamKey: string; enabled: boolean; width: number; height: number; fps: number; videoKbps: number; audioKbps: number; portraitOffsetX: number }

const fromDest = (d: DestinationView): FormState => ({ label: d.label, platform: d.platform, orientation: d.orientation, rtmpUrl: d.rtmpUrl, streamKey: '', enabled: d.enabled, width: d.profile.width, height: d.profile.height, fps: d.profile.fps, videoKbps: d.profile.videoKbps, audioKbps: d.profile.audioKbps, portraitOffsetX: d.portraitOffsetX });
const fromDefaults = (p: StreamPlatform, def?: PlatformDefaults): FormState => ({ label: '', platform: p, orientation: def?.orientation ?? 'landscape', rtmpUrl: def?.rtmpUrl ?? '', streamKey: '', enabled: true, width: def?.profile.width ?? 1920, height: def?.profile.height ?? 1080, fps: def?.profile.fps ?? 30, videoKbps: def?.profile.videoKbps ?? 4500, audioKbps: def?.profile.audioKbps ?? 128, portraitOffsetX: 0 });

export function DestinationForm({ open, onClose, editing, onSaved }: { open: boolean; onClose: () => void; editing: DestinationView | null; onSaved: () => void }) {
  const { t } = useT();
  const [defs, setDefs] = useState<Record<StreamPlatform, PlatformDefaults> | null>(null);
  const [f, setF] = useState<FormState>(fromDefaults('youtube'));
  const [replaceKey, setReplaceKey] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!defs) get<Record<StreamPlatform, PlatformDefaults>>('/destinations/platforms').then(setDefs).catch(() => { /* valeurs internes */ }); }, [defs]);
  useEffect(() => { if (!open) return; setErr(null); setReplaceKey(false); setF(editing ? fromDest(editing) : fromDefaults('youtube', defs?.youtube)); }, [open, editing, defs]);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const choosePlatform = (p: StreamPlatform) => { const d = defs?.[p]; setF((s) => ({ ...s, platform: p, ...(editing ? {} : { orientation: d?.orientation ?? s.orientation, rtmpUrl: d?.rtmpUrl ?? '', width: d?.profile.width ?? s.width, height: d?.profile.height ?? s.height, videoKbps: d?.profile.videoKbps ?? s.videoKbps, audioKbps: d?.profile.audioKbps ?? s.audioKbps }) })); };
  const chooseOrientation = (o: 'landscape' | 'portrait') => setF((s) => ({ ...s, orientation: o, width: o === 'portrait' ? Math.min(s.width, s.height) : Math.max(s.width, s.height), height: o === 'portrait' ? Math.max(s.width, s.height) : Math.min(s.width, s.height) }));

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body: Record<string, unknown> = { label: f.label, platform: f.platform, orientation: f.orientation, rtmpUrl: f.rtmpUrl.trim(), enabled: f.enabled, portraitOffsetX: f.portraitOffsetX, profile: { width: f.width, height: f.height, fps: f.fps, videoKbps: f.videoKbps, audioKbps: f.audioKbps, codec: 'h264', audioCodec: 'aac' } };
      if (f.streamKey.trim()) body.streamKey = f.streamKey.trim();
      if (editing) await patch(`/destinations/${editing.id}`, body); else await post('/destinations', body);
      toast(t('broadcast.form.saved'), 'ok'); onSaved(); onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const note = defs?.[f.platform]?.note;
  return <Modal open={open} onClose={() => !busy && onClose()} title={editing ? t('broadcast.form.edit') : t('broadcast.form.add')} wide footer={<>
    <Button onClick={onClose} disabled={busy}>{t('common.action.cancel')}</Button>
    <Button variant="primary" disabled={busy || !f.label.trim()} onClick={save}>{busy ? '…' : t('broadcast.form.save')}</Button>
  </>}>
    <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="grid cols-2">
        <Field label={t('broadcast.form.label')}><input value={f.label} onChange={(e) => set('label', e.target.value)} maxLength={80} required /></Field>
        <Field label={t('broadcast.form.platform')}><select value={f.platform} onChange={(e) => choosePlatform(e.target.value as StreamPlatform)}>{PLATFORMS.map((p) => <option key={p} value={p}>{t(`broadcast.platform.${p}`)}</option>)}</select></Field>
        <Field label={t('broadcast.form.orientation')}><select value={f.orientation} onChange={(e) => chooseOrientation(e.target.value as 'landscape' | 'portrait')}><option value="landscape">{t('broadcast.orientation.landscape')}</option><option value="portrait">{t('broadcast.orientation.portrait')}</option></select></Field>
        <Field label={t('broadcast.form.enabled')}><label className="row" style={{ minHeight: 34 }}><input type="checkbox" style={{ width: 18 }} checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> <span>{f.enabled ? '✔' : '○'}</span></label></Field>
      </div>
      {note && <p className="small muted"><strong>{t('broadcast.form.platformNote')} :</strong> {note}</p>}
      <Field label={t('broadcast.form.rtmpUrl')} hint={t('broadcast.form.rtmpUrl.hint')}><input value={f.rtmpUrl} onChange={(e) => set('rtmpUrl', e.target.value)} placeholder="rtmps://…" spellCheck={false} /></Field>
      {editing?.hasKey && !replaceKey
        ? <div className="row small" style={{ margin: '6px 0' }}><span className="muted">🔒 {t('broadcast.form.key.set')}</span><Button size="sm" onClick={() => setReplaceKey(true)}>{t('broadcast.action.replaceKey')}</Button></div>
        : <Field label={editing?.hasKey ? t('broadcast.form.key.replace') : t('broadcast.form.key')} hint={t('broadcast.form.key.hint')}><input type="password" value={f.streamKey} onChange={(e) => set('streamKey', e.target.value)} autoComplete="new-password" spellCheck={false} /></Field>}
      <h3 style={{ marginTop: 10 }}>{t('broadcast.form.profile')}</h3>
      <div className="grid cols-4">
        <Field label={t('broadcast.form.width')}><input type="number" min={160} value={f.width} onChange={(e) => set('width', Number(e.target.value))} /></Field>
        <Field label={t('broadcast.form.height')}><input type="number" min={90} value={f.height} onChange={(e) => set('height', Number(e.target.value))} /></Field>
        <Field label={t('broadcast.form.fps')}><input type="number" min={1} max={120} value={f.fps} onChange={(e) => set('fps', Number(e.target.value))} /></Field>
        <Field label="H.264 / AAC"><input value="h264 / aac" disabled /></Field>
        <Field label={t('broadcast.form.videoKbps')}><input type="number" min={100} step={100} value={f.videoKbps} onChange={(e) => set('videoKbps', Number(e.target.value))} /></Field>
        <Field label={t('broadcast.form.audioKbps')}><input type="number" min={32} step={16} value={f.audioKbps} onChange={(e) => set('audioKbps', Number(e.target.value))} /></Field>
        {f.orientation === 'portrait' && <Field label={t('broadcast.form.portraitOffset')} hint={t('broadcast.form.portraitOffset.hint')}><input type="number" min={-4000} max={4000} value={f.portraitOffsetX} onChange={(e) => set('portraitOffsetX', Number(e.target.value))} /></Field>}
      </div>
      {err && <p role="alert" className="small" style={{ color: 'var(--err)' }}>✖ {err}</p>}
    </form>
  </Modal>;
}

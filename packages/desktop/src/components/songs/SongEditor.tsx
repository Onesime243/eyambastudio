import React, { useEffect, useMemo, useState } from 'react';
import { get, post, put, del } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import { Button, ConfirmButton, Field, Panel, toast, useLoad } from '../ui.js';
import { useT } from '../../i18n/index.js';
import { SECTION_KINDS, RIGHTS, emptySong, detailToInput, sectionToText, textToSection, type SongDetail, type SongInput, type SongSummary, type SongArrangement } from './types.js';

/**
 * Éditeur de chant : métadonnées et droits, sections (type, libellé, paroles multi-lignes, coupures « --- »),
 * arrangements (ordre des sections, glisser-déposer natif ou ↑↓), lien de traduction.
 */
export function SongEditor({ song, onSaved }: { song: SongDetail | null; onSaved: (s: SongDetail) => void }) {
  const { t } = useT();
  const [f, setF] = useState<SongInput>(() => song ? detailToInput(song) : emptySong());
  const [texts, setTexts] = useState<string[]>(() => (song ? detailToInput(song) : emptySong()).sections.map(sectionToText));
  const [arrIdx, setArrIdx] = useState(0); const [busy, setBusy] = useState(false); const [tagsText, setTagsText] = useState(f.tags.join(', '));
  const originals = useLoad(() => get<SongSummary[]>('/songs?limit=2000'), []);
  useEffect(() => { const i = song ? detailToInput(song) : emptySong(); setF(i); setTexts(i.sections.map(sectionToText)); setTagsText(i.tags.join(', ')); setArrIdx(0); }, [song?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const labels = f.sections.map((s) => s.label.trim()).filter(Boolean);
  const upd = (p: Partial<SongInput>) => setF((x) => ({ ...x, ...p }));
  const setSection = (i: number, p: Partial<SongInput['sections'][number]>) => setF((x) => ({ ...x, sections: x.sections.map((s, k) => k === i ? { ...s, ...p } : s) }));
  const moveSection = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= f.sections.length) return; const sec = [...f.sections]; const tx = [...texts]; [sec[i], sec[j]] = [sec[j], sec[i]]; [tx[i], tx[j]] = [tx[j], tx[i]]; upd({ sections: sec }); setTexts(tx); };
  const addSection = () => { const n = f.sections.filter((s) => s.kind === 'verse').length + 1; upd({ sections: [...f.sections, { label: `${t('songs.kind.verse')} ${n}`, kind: 'verse', lines: [], slideBreaks: [] }] }); setTexts([...texts, '']); };
  const removeSection = (i: number) => { const label = f.sections[i].label; upd({ sections: f.sections.filter((_, k) => k !== i), arrangements: f.arrangements.map((a) => ({ ...a, order: a.order.filter((o) => o !== label) })) }); setTexts(texts.filter((_, k) => k !== i)); };

  const arrangements: SongArrangement[] = f.arrangements.length ? f.arrangements : [{ name: t('songs.arrangement'), order: [], isDefault: true }];
  const arr = arrangements[Math.min(arrIdx, arrangements.length - 1)];
  const setArr = (p: Partial<SongArrangement>) => upd({ arrangements: arrangements.map((a, i) => i === Math.min(arrIdx, arrangements.length - 1) ? { ...a, ...p } : (p.isDefault ? { ...a, isDefault: false } : a)) });
  const moveOrder = (i: number, j: number) => { if (j < 0 || j >= arr.order.length) return; const o = [...arr.order]; const [x] = o.splice(i, 1); o.splice(j, 0, x); setArr({ order: o }); };
  const [drag, setDrag] = useState<number | null>(null);

  const save = async () => {
    setBusy(true);
    try {
      const sections = f.sections.map((s, i) => { const { lines, slideBreaks } = textToSection(texts[i] ?? ''); return { ...s, label: s.label.trim(), lines, slideBreaks }; });
      const body: SongInput = { ...f, tags: tagsText.split(',').map((x) => x.trim()).filter(Boolean), sections, arrangements: arrangements.map((a) => ({ ...a, order: a.order.filter((o) => labels.includes(o)) })) };
      const saved = song ? await put<SongDetail>(`/songs/${song.id}`, body) : await post<SongDetail>('/songs', body);
      toast(t('songs.saved'), 'ok'); onSaved(saved);
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  const family = useMemo(() => (originals.data ?? []).filter((s) => s.id !== song?.id && !s.translationOf), [originals.data, song?.id]);

  return <div className="col">
    <div className="grid cols-2">
      <Panel title={t('songs.meta')}>
        <div className="col">
          <Field label={t('songs.meta.title')}><input value={f.title} onChange={(e) => upd({ title: e.target.value })} required /></Field>
          <div className="grid cols-2">
            <Field label={t('songs.meta.author')}><input value={f.author ?? ''} onChange={(e) => upd({ author: e.target.value || null })} /></Field>
            <Field label={t('songs.meta.language')}><input value={f.language} onChange={(e) => upd({ language: e.target.value })} maxLength={8} placeholder="fr, en, ln…" /></Field>
            <Field label={t('songs.meta.key')}><input value={f.key ?? ''} onChange={(e) => upd({ key: e.target.value || null })} maxLength={12} /></Field>
            <Field label={t('songs.meta.tags')}><input value={tagsText} onChange={(e) => setTagsText(e.target.value)} /></Field>
          </div>
          <Field label={t('songs.meta.translationOf')}><select value={f.translationOf ?? ''} onChange={(e) => upd({ translationOf: e.target.value || null })}><option value="">{t('songs.meta.translationOf.none')}</option>{family.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.language})</option>)}</select></Field>
        </div>
      </Panel>
      <Panel title={t('songs.meta.rights')}>
        <div className="col">
          <Field label={t('songs.meta.rights')}><select value={f.rightsStatus} onChange={(e) => upd({ rightsStatus: e.target.value as SongInput['rightsStatus'] })}>{RIGHTS.map((r) => <option key={r} value={r}>{t(`songs.rights.${r}`)}</option>)}</select></Field>
          <Field label={t('songs.meta.copyright')}><input value={f.copyright ?? ''} onChange={(e) => upd({ copyright: e.target.value || null })} /></Field>
          <Field label={t('songs.meta.license')}><input value={f.licenseNumber ?? ''} onChange={(e) => upd({ licenseNumber: e.target.value || null })} /></Field>
        </div>
      </Panel>
    </div>

    <Panel title={t('songs.sections')} actions={<Button size="sm" onClick={addSection}>+ {t('songs.section.add')}</Button>}>
      <div className="col">
        {f.sections.map((s, i) => <div key={i} className="panel tight" style={{ background: 'var(--bg-2)' }}>
          <div className="row wrap" style={{ marginBottom: 6 }}>
            <select value={s.kind} onChange={(e) => setSection(i, { kind: e.target.value as SongInput['sections'][number]['kind'] })} style={{ width: 'auto' }} aria-label={t('songs.section.kind')}>{SECTION_KINDS.map((k) => <option key={k} value={k}>{t(`songs.kind.${k}`)}</option>)}</select>
            <input value={s.label} onChange={(e) => setSection(i, { label: e.target.value })} style={{ width: 200 }} aria-label={t('songs.section.label')} placeholder={t('songs.section.label')} />
            <span className="right row">
              <Button size="sm" className="icon" onClick={() => moveSection(i, -1)} disabled={i === 0} title={t('songs.section.up')}>↑</Button>
              <Button size="sm" className="icon" onClick={() => moveSection(i, 1)} disabled={i === f.sections.length - 1} title={t('songs.section.down')}>↓</Button>
              <Button size="sm" variant="danger" onClick={() => removeSection(i)} disabled={f.sections.length <= 1}>{t('songs.section.remove')}</Button>
            </span>
          </div>
          <textarea value={texts[i] ?? ''} onChange={(e) => setTexts(texts.map((x, k) => k === i ? e.target.value : x))} rows={Math.max(3, (texts[i] ?? '').split('\n').length + 1)} aria-label={t('songs.section.lines')} className="mono" />
          <div className="dim small">{t('songs.section.lines')}</div>
        </div>)}
      </div>
    </Panel>

    <Panel title={t('songs.arrangements')} actions={<span className="row">
      <select value={Math.min(arrIdx, arrangements.length - 1)} onChange={(e) => setArrIdx(Number(e.target.value))} style={{ width: 'auto' }}>{arrangements.map((a, i) => <option key={i} value={i}>{a.name}{a.isDefault ? ' ★' : ''}</option>)}</select>
      <Button size="sm" onClick={() => { upd({ arrangements: [...arrangements, { name: `${t('songs.arrangement')} ${arrangements.length + 1}`, order: [...labels], isDefault: false }] }); setArrIdx(arrangements.length); }}>+ {t('songs.arrangement.new')}</Button>
      <Button size="sm" variant="danger" disabled={arrangements.length <= 1} onClick={() => { const rest = arrangements.filter((_, i) => i !== arrIdx); if (!rest.some((a) => a.isDefault)) rest[0].isDefault = true; upd({ arrangements: rest }); setArrIdx(0); }}>{t('songs.arrangement.remove')}</Button>
    </span>}>
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <input value={arr.name} onChange={(e) => setArr({ name: e.target.value })} style={{ width: 200 }} aria-label={t('songs.arrangement.name')} />
        <label className="row small"><input type="checkbox" checked={arr.isDefault} onChange={(e) => setArr({ isDefault: e.target.checked })} style={{ width: 'auto' }} /> {t('songs.arrangement.default')}</label>
        <span className="dim small">{t('songs.arrangement.add')}</span>{labels.map((l) => <Button key={l} size="sm" onClick={() => setArr({ order: [...arr.order, l] })}>+ {l}</Button>)}
      </div>
      {arr.order.length === 0 ? <div className="dim small">{t('songs.arrangement.empty')}</div> : <div className="row wrap" role="list">
        {arr.order.map((l, i) => <div key={i} role="listitem" draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null) moveOrder(drag, i); setDrag(null); }} className="list-item" style={{ padding: '4px 8px', gap: 4, cursor: 'grab', opacity: drag === i ? .5 : 1 }}>
          <span className="pill">{i + 1}</span><span>{l}</span>
          <Button size="sm" variant="ghost" className="icon" onClick={() => moveOrder(i, i - 1)} disabled={i === 0} aria-label={t('songs.order.left')} title={t('songs.order.left')}>←</Button>
          <Button size="sm" variant="ghost" className="icon" onClick={() => moveOrder(i, i + 1)} disabled={i === arr.order.length - 1} aria-label={t('songs.order.right')} title={t('songs.order.right')}>→</Button>
          <Button size="sm" variant="ghost" className="icon" onClick={() => setArr({ order: arr.order.filter((_, k) => k !== i) })} aria-label={t('songs.order.remove')} title={t('songs.order.remove')}>✕</Button>
        </div>)}
      </div>}
      <div className="dim small" style={{ marginTop: 6 }}>{t('songs.arrangement.hint')}</div>
    </Panel>

    <div className="row">
      <Button variant="primary" onClick={save} disabled={busy || !f.title.trim()}>{busy ? '…' : t('songs.save')}</Button>
      {song && <ConfirmButton label={t('songs.delete')} message={t('songs.delete.confirm')} irreversible onConfirm={async () => { await del(`/songs/${song.id}`); toast(t('songs.deleted'), 'ok'); navigate('/songs'); }} />}
    </div>
  </div>;
}

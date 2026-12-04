import React, { useRef, useState } from 'react';
import { post } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import { Badge, Button, Panel, toast } from '../ui.js';
import { useT } from '../../i18n/index.js';
import type { ImportPreviewItem } from './types.js';

/** Import de chants : fichiers (glisser-déposer ou sélecteur) → prévisualisation serveur → validation de la sélection. */
export function SongImport() {
  const { t } = useT(); const fileRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]); const [items, setItems] = useState<ImportPreviewItem[] | null>(null); const [checked, setChecked] = useState<boolean[]>([]);
  const [replace, setReplace] = useState(false); const [busy, setBusy] = useState(false); const [over, setOver] = useState(false);

  const analyze = async (list: File[]) => {
    if (!list.length) return; setBusy(true); setItems(null);
    try {
      const fd = new FormData(); for (const f of list) fd.append('file', f, f.name);
      const r = await post<{ items: ImportPreviewItem[] }>('/songs/import/preview', fd);
      setItems(r.items); setChecked(r.items.map((i) => !!i.song && !i.duplicateOf));
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  const pick = (list: FileList | null) => { const arr = list ? [...list] : []; setFiles(arr); void analyze(arr); };
  const validate = async () => {
    if (!items) return; const songs = items.filter((it, i) => it.song && checked[i]).map((it) => it.song!); if (!songs.length) return;
    setBusy(true);
    try {
      const r = await post<{ created: unknown[]; replaced: unknown[]; skipped: unknown[]; errors: { title: string; message: string }[] }>('/songs/import', { songs, replace });
      toast(t('songs.import.done', { created: r.created.length, replaced: r.replaced.length, skipped: r.skipped.length, errors: r.errors.length }), r.errors.length ? 'warn' : 'ok', 7000);
      for (const e of r.errors) toast(`${e.title} : ${e.message}`, 'err', 8000);
      if (r.created.length || r.replaced.length) navigate('/songs');
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  const selectedCount = items ? items.filter((it, i) => it.song && checked[i]).length : 0;

  return <div className="col">
    <Panel title={t('songs.import.title')}>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
        className="empty" style={{ borderColor: over ? 'var(--accent)' : undefined, cursor: 'pointer' }} onClick={() => fileRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}>
        <div>{t('songs.import.drop')}</div>
        <div style={{ marginTop: 8 }}><Button size="sm" onClick={(e) => { e.stopPropagation(); fileRef.current?.click(); }}>{t('songs.import.choose')}</Button></div>
        <input ref={fileRef} type="file" multiple accept=".txt,.md,.markdown,.csv,.xml,.ol,.pptx,text/plain,text/markdown,text/csv,application/xml,text/xml" style={{ display: 'none' }} onChange={(e) => pick(e.target.files)} />
        {files.length > 0 && <div className="dim small" style={{ marginTop: 8 }}>{files.map((f) => f.name).join(', ')}</div>}
      </div>
      {busy && !items && <p className="muted">{t('songs.import.analyzing')}</p>}
    </Panel>
    {items && <Panel title={t('songs.import.results')} actions={<span className="row">
      <label className="row small"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} style={{ width: 'auto' }} /> {t('songs.import.replace')}</label>
      <Button variant="primary" disabled={busy || !selectedCount} onClick={validate}>{t('songs.import.validate', { n: selectedCount })}</Button>
    </span>}>
      <table className="tbl"><thead><tr><th></th><th>{t('songs.import.file')}</th><th>{t('songs.import.format')}</th><th>{t('songs.import.song')}</th><th>{t('songs.import.sections')}</th><th>{t('songs.import.status')}</th></tr></thead>
        <tbody>{items.map((it, i) => <tr key={i}>
          <td><input type="checkbox" checked={!!checked[i]} disabled={!it.song} onChange={(e) => setChecked(checked.map((c, k) => k === i ? e.target.checked : c))} style={{ width: 'auto' }} aria-label={it.file} /></td>
          <td className="mono small">{it.file}</td><td><span className="pill">{it.format ?? '?'}</span></td>
          <td>{it.song ? <><strong>{it.song.title}</strong>{it.song.author && <span className="dim small"> · {it.song.author}</span>}{it.song.language && <span className="pill" style={{ marginLeft: 6 }}>{it.song.language}</span>}</> : <span className="dim">—</span>}</td>
          <td>{it.song ? <span className="small">{it.song.sections.map((s) => s.label).join(', ')}{it.song.order?.length ? <div className="dim">{t('songs.arrangement')} : {it.song.order.join(' → ')}</div> : null}</span> : ''}</td>
          <td>
            {it.errors.length > 0 && <div><Badge kind="err">{t('songs.import.errors')}</Badge>{it.errors.map((e, k) => <div key={k} className="small" style={{ color: 'var(--err)' }}>{e}</div>)}</div>}
            {it.duplicateOf && <div><Badge kind="warn">{t('songs.import.duplicate', { title: it.duplicateOf.title })}</Badge></div>}
            {it.warnings.map((w, k) => <div key={k} className="small muted">⚠ {w}</div>)}
            {it.song && !it.errors.length && !it.duplicateOf && !it.warnings.length && <Badge kind="ok">{t('songs.import.ok')}</Badge>}
          </td>
        </tr>)}</tbody></table>
    </Panel>}
  </div>;
}

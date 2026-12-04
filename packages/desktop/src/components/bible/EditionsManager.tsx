import React, { useRef, useState } from 'react';
import { useT } from '../../i18n/index.js';
import { Button, ConfirmButton, ErrorText, Field, Modal, toast } from '../ui.js';
import { del, post } from '../../lib/api.js';
import { RightsBadge, StatusBadge } from './RightsBadge.js';
import type { EditionInfo, ImportResponse } from './types.js';

const FILTERS = [{ name: 'Bible (USFM, USX, OSIS, JSON, CSV)', extensions: ['usfm', 'sfm', 'ptx', 'usx', 'xml', 'osis', 'json', 'csv', 'tsv', 'txt'] }];

/**
 * Gestion des éditions : statut, droits, désinstallation, import local (fichier multipart ou chemin choisi via le bureau).
 * Rien n'est téléchargé : l'import se fait uniquement à partir d'un fichier fourni par l'opérateur.
 */
export function EditionsManager({ open, onClose, editions, canImport, maxImportBytes, importDir, onChanged }: { open: boolean; onClose: () => void; editions: EditionInfo[]; canImport: boolean; maxImportBytes: number; importDir: string; onChanged: () => void }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null); const [result, setResult] = useState<ImportResponse | null>(null);
  const [editionId, setEditionId] = useState(''); const [title, setTitle] = useState(''); const [language, setLanguage] = useState('fr'); const [format, setFormat] = useState('');
  const [rights, setRights] = useState<'unknown' | 'true' | 'false'>('unknown'); const [attribution, setAttribution] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const meta = () => { const m: Record<string, string> = {}; if (editionId) m.editionId = editionId; if (title) m.title = title; if (language) m.language = language; if (format) m.format = format; if (attribution) m.attribution = attribution; m.projectionAllowed = rights; return m; };
  const finish = (r: ImportResponse) => { setResult(r); toast(t('bible.import.done', { verses: r.verseCount, books: r.bookCount }), 'ok'); onChanged(); };
  const importFile = async (file: File) => {
    if (file.size > maxImportBytes) { setError(new Error(t('bible.import.maxSize', { mb: Math.round(maxImportBytes / 1048576) }))); return; }
    setBusy(true); setError(null); setResult(null);
    try { const fd = new FormData(); for (const [k, v] of Object.entries(meta())) fd.append(k, v); fd.append('file', file, file.name); finish(await post<ImportResponse>('/bibles/import', fd)); }
    catch (e) { setError(e); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const importDesktop = async () => {
    const paths = await window.eyamba?.chooseFiles(FILTERS); if (!paths?.length) return;
    setBusy(true); setError(null); setResult(null);
    try { const m = meta(); const body: Record<string, unknown> = { ...m, path: paths[0], chosen: true, projectionAllowed: m.projectionAllowed === 'true' ? true : m.projectionAllowed === 'false' ? false : 'unknown' }; finish(await post<ImportResponse>('/bibles/import-path', body)); }
    catch (e) { setError(e); } finally { setBusy(false); }
  };
  const uninstall = async (e: EditionInfo) => { await del(`/bibles/${encodeURIComponent(e.id)}`); toast(`${e.title} : ${t('bible.edition.not_installed').toLowerCase()}`, 'ok'); onChanged(); };
  const pickManifest = (id: string) => { setEditionId(id); const e = editions.find((x) => x.id === id); if (e) { setTitle(e.title); setLanguage(e.language); setAttribution(e.attribution); } };
  return <Modal open={open} onClose={onClose} title={t('bible.manage.title')} wide>
    <p className="muted small">{t('bible.manage.intro')}</p>
    <table className="tbl"><thead><tr><th>{t('bible.manage.table.edition')}</th><th>{t('bible.manage.table.language')}</th><th>{t('bible.manage.table.status')}</th><th>{t('bible.manage.table.rights')}</th><th>{t('bible.manage.table.actions')}</th></tr></thead>
      <tbody>{editions.map((e) => <tr key={e.id}>
        <td><strong>{e.title}</strong> <span className="pill">{e.abbreviation}</span><div className="dim small">{e.id}{e.variant ? ` · ${e.variant}` : ''}{e.verseCount ? ` · ${t('bible.edition.verses', { n: e.verseCount })}` : ''}</div>{e.notes && <details className="small muted"><summary>{t('bible.rights.notes')}</summary>{e.notes}<br /><span className="dim">{t('bible.rights.source')} : {e.source}</span></details>}</td>
        <td>{e.language}</td><td><StatusBadge edition={e} /></td>
        <td><RightsBadge edition={e} /><div className="dim small">{e.license}</div></td>
        <td>{e.status === 'installed' && canImport && <ConfirmButton label={t('bible.action.uninstall')} message={t('bible.uninstall.confirm', { title: e.title })} onConfirm={() => uninstall(e)} />}
          {e.status !== 'installed' && canImport && e.status !== 'blocked' && <Button size="sm" onClick={() => pickManifest(e.id)}>{t('bible.action.import')}…</Button>}</td>
      </tr>)}</tbody></table>
    {canImport && <>
      <hr />
      <h3>{t('bible.import.title')}</h3>
      <p className="muted small">{t('bible.import.intro')} {t('bible.import.maxSize', { mb: Math.round(maxImportBytes / 1048576) })}</p>
      <div className="grid cols-3">
        <Field label={t('bible.import.editionId')} hint={t('bible.import.editionIdHint')}>
          <input list="bible-edition-ids" value={editionId} onChange={(e) => pickManifest(e.target.value)} placeholder={t('bible.import.editionIdPlaceholder')} />
          <datalist id="bible-edition-ids">{editions.filter((e) => e.status !== 'blocked').map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</datalist>
        </Field>
        <Field label={t('bible.import.editionTitle')}><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label={t('bible.import.language')}><input value={language} onChange={(e) => setLanguage(e.target.value)} placeholder="fr, en, ln, kg, ktu, lua" /></Field>
        <Field label={t('bible.import.format')}><select value={format} onChange={(e) => setFormat(e.target.value)}><option value="">{t('bible.import.formatAuto')}</option><option value="usfm">USFM</option><option value="usx">USX</option><option value="osis">OSIS</option><option value="json">JSON</option><option value="csv">CSV</option></select></Field>
        <Field label={t('bible.import.projectionAllowed')}><select value={rights} onChange={(e) => setRights(e.target.value as typeof rights)}><option value="unknown">{t('bible.import.rights.unknown')}</option><option value="true">{t('bible.import.rights.true')}</option><option value="false">{t('bible.import.rights.false')}</option></select></Field>
        <Field label={t('bible.import.attribution')}><input value={attribution} onChange={(e) => setAttribution(e.target.value)} /></Field>
      </div>
      <div className="row wrap" style={{ marginTop: 10 }}>
        <label className="btn primary" style={{ cursor: busy ? 'wait' : 'pointer' }}>{busy ? t('bible.import.running') : t('bible.action.chooseFile')}<input ref={fileRef} type="file" accept=".usfm,.sfm,.ptx,.usx,.xml,.osis,.json,.csv,.tsv,.txt" style={{ display: 'none' }} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); }} /></label>
        {window.eyamba?.chooseFiles && <Button onClick={() => void importDesktop()} disabled={busy}>{t('bible.action.chooseFileDesktop')}</Button>}
        <span className="dim small">{t('bible.import.pathHint', { dir: importDir })}</span>
      </div>
      <ErrorText error={error} />
      {result && <div className="panel tight" style={{ marginTop: 10 }}>
        <strong>{t('bible.import.report')}</strong> — {t('bible.import.done', { verses: result.verseCount, books: result.bookCount })} <span className="pill">{result.report.format.toUpperCase()}</span>
        <div className="dim small">{t('bible.import.skipped', { n: result.report.skippedLines })} · {t('bible.import.duplicates', { n: result.report.duplicates })} · {t('bible.import.empty', { n: result.report.emptyVerses })}{result.report.unknownBooks.length ? ` · ${t('bible.import.unknownBooks', { list: result.report.unknownBooks.join(', ') })}` : ''}</div>
        {result.report.warnings.length > 0 && <details className="small"><summary>{t('bible.import.warnings', { n: result.report.warnings.length })}</summary><ul className="muted">{result.report.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
      </div>}
    </>}
  </Modal>;
}

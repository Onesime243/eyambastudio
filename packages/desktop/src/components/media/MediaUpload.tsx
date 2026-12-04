import React, { useRef, useState } from 'react';
import { post } from '../../lib/api.js';
import { Button, Field, Panel, toast } from '../ui.js';
import { useT } from '../../i18n/index.js';

/** Import de médias : glisser-déposer ou sélecteur, étiquettes communes, envoi multipart vers POST /api/v1/media. */
export function MediaUpload({ onDone }: { onDone?: () => void }) {
  const { t } = useT(); const ref = useRef<HTMLInputElement>(null); const [tags, setTags] = useState(''); const [busy, setBusy] = useState(0); const [over, setOver] = useState(false);
  const send = async (files: FileList | File[] | null) => {
    const list = files ? [...files] : []; if (!list.length) return; setBusy(list.length);
    try {
      const fd = new FormData(); fd.append('tags', tags); for (const f of list) fd.append('file', f, f.name);
      const r = await post<unknown[]>('/media', fd); toast(t('media.uploaded', { n: r.length }), 'ok'); onDone?.();
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(0); if (ref.current) ref.current.value = ''; }
  };
  return <Panel title={t('media.upload')}>
    <div className="col">
      <Field label={t('media.tags')}><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('media.tags.placeholder')} /></Field>
      <div className="empty" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void send(e.dataTransfer.files); }} onClick={() => ref.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') ref.current?.click(); }} style={{ borderColor: over ? 'var(--accent)' : undefined, cursor: 'pointer' }}>
        {busy ? t('media.uploading', { n: busy }) : t('media.drop')}
        <div style={{ marginTop: 8 }}><Button size="sm" disabled={!!busy} onClick={(e) => { e.stopPropagation(); ref.current?.click(); }}>{t('media.choose')}</Button></div>
        <input ref={ref} type="file" multiple accept="image/*,video/*,audio/*" style={{ display: 'none' }} onChange={(e) => void send(e.target.files)} />
      </div>
    </div>
  </Panel>;
}

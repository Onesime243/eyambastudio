import React, { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../i18n/index.js';

export function Button({ variant = '', size = '', className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: '' | 'primary' | 'danger' | 'live' | 'ghost'; size?: '' | 'sm' | 'lg' }) {
  return <button type="button" className={`btn ${variant} ${size} ${className}`} {...p} />;
}
export function Panel({ title, actions, children, className = '', tight }: { title?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; tight?: boolean }) {
  return <section className={`panel ${tight ? 'tight' : ''} ${className}`}>{(title || actions) && <div className="panel-head"><h2 className="grow">{title}</h2>{actions}</div>}{children}</section>;
}
export function Badge({ kind = '', children, className = '' }: { kind?: '' | 'ok' | 'warn' | 'err' | 'live' | 'info' | 'sim'; children: ReactNode; className?: string }) {
  return <span className={`badge ${kind} ${className}`}>{children}</span>;
}
export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return <label className="field"><span className="lbl">{label}</span>{children}{hint && <span className="dim small">{hint}</span>}</label>;
}
export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title?: ReactNode; children?: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => { if (!open) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [open, onClose]);
  if (!open) return null;
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">{title && <h2>{title}</h2>}{children}{footer && <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>{footer}</div>}</div></div>;
}
/** Bouton d'action critique : demande une confirmation explicite (texte + état), jamais la couleur seule. */
export function ConfirmButton({ label, message, onConfirm, variant = 'danger', disabled, confirmLabel, irreversible }: { label: ReactNode; message: ReactNode; onConfirm: () => Promise<void> | void; variant?: 'danger' | 'live' | 'primary'; disabled?: boolean; confirmLabel?: string; irreversible?: boolean }) {
  const { t } = useT(); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return <>
    <Button variant={variant} disabled={disabled} onClick={() => { setErr(null); setOpen(true); }}>{label}</Button>
    <Modal open={open} onClose={() => !busy && setOpen(false)} title={t('common.confirm.title')} footer={<>
      <Button onClick={() => setOpen(false)} disabled={busy}>{t('common.action.cancel')}</Button>
      <Button variant={variant} disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await onConfirm(); setOpen(false); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}>{busy ? '…' : (confirmLabel ?? t('common.action.confirm'))}</Button>
    </>}>
      <p>{message}</p>{irreversible && <p className="muted small">⚠ {t('common.confirm.irreversible')}</p>}{err && <p className="small" style={{ color: 'var(--err)' }}>✖ {err}</p>}
    </Modal>
  </>;
}
export function Empty({ children }: { children?: ReactNode }) { const { t } = useT(); return <div className="empty">{children ?? t('common.empty')}</div>; }
export function Spinner() { const { t } = useT(); return <span className="muted">{t('common.loading')}</span>; }
export function ErrorText({ error }: { error: unknown }) { if (!error) return null; return <p role="alert" style={{ color: 'var(--err)' }}>✖ {(error as Error).message ?? String(error)}</p>; }

/* Toasts */
type Toast = { id: number; kind: 'info' | 'ok' | 'warn' | 'err'; text: string };
const toastListeners = new Set<(t: Toast[]) => void>(); let toasts: Toast[] = []; let seq = 1;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 4500) { const t = { id: seq++, kind, text }; toasts = [...toasts, t]; for (const l of toastListeners) l(toasts); setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); for (const l of toastListeners) l(toasts); }, ms); }
export function ToastHost() { const [list, setList] = useState<Toast[]>([]); useEffect(() => { toastListeners.add(setList); return () => { toastListeners.delete(setList); }; }, []); return <div className="toast-host" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.kind === 'err' ? '✖ ' : t.kind === 'ok' ? '✔ ' : t.kind === 'warn' ? '⚠ ' : ''}{t.text}</div>)}</div>; }

/** Hook générique de chargement d'une ressource (avec rechargement). */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; error: unknown; loading: boolean; reload: () => void } {
  const [state, set] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true }); const [n, setN] = useState(0);
  useEffect(() => { let alive = true; set((s) => ({ ...s, loading: true })); fn().then((data) => alive && set({ data, loading: false })).catch((error) => alive && set((s) => ({ ...s, error, loading: false }))); return () => { alive = false; }; }, [n, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data: state.data, error: state.error, loading: state.loading, reload: () => setN((x) => x + 1) };
}

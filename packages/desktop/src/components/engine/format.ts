import { t } from '../../i18n/index.js';

/** Formats lisibles pour la régie : octets, durées, horodatages. Les unités d'octets suivent la langue de l'interface. */
export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const units = t('common.unit.bytes').split('|'); let v = n; let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
export function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.floor(sec)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  const p = (x: number) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'; const d = new Date(iso); if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
export function formatTime(iso: string): string { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
export function formatDb(db: number | null | undefined): string { if (db === null || db === undefined || !Number.isFinite(db)) return '— dB'; return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`; }

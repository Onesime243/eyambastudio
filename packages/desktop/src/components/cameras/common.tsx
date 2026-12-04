import React from 'react';
import type { CameraSource } from '@eyamba/shared';
import { Badge } from '../ui.js';
import { useT, t as tr } from '../../i18n/index.js';

/** Badge d'état d'une source : texte + couleur (jamais la couleur seule). */
export function StatusBadge({ status }: { status: CameraSource['status'] }) {
  const { t } = useT();
  const kind = status === 'online' ? 'ok' : status === 'degraded' ? 'warn' : status === 'revoked' ? 'err' : status === 'connecting' ? 'info' : '';
  return <Badge kind={kind}>{t(`cameras.status.${status}`)}</Badge>;
}

/** Adresse de la page de réception pour OBS (source navigateur) : même origine que l'UI, routage par fragment. */
export function feedUrl(sourceId: string): string { return `${location.origin}${location.pathname}#/camfeed/${encodeURIComponent(sourceId)}`; }

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; }
}

export const fmtRes = (s?: CameraSource['stats']) => (s?.width && s?.height ? `${s.width}×${s.height}${s.fps ? ` · ${Math.round(s.fps)} ${tr('common.unit.fps')}` : ''}` : '—');
export const fmtKbps = (v?: number) => (v === undefined ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} Mbit/s` : `${Math.round(v)} kbit/s`);
export const fmtMs = (v?: number) => (v === undefined ? '—' : `${Math.round(v)} ms`);
export const fmtBattery = (v?: number | null) => (v === undefined || v === null ? '—' : `${Math.round(v * 100)} %`);

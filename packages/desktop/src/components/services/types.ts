import type { Service, ServiceItem, ServiceItemType, ServiceStatus } from '@eyamba/shared';

/** Types côté UI du conducteur de culte (miroir des réponses de l'API). */
export type { Service, ServiceItem, ServiceItemType, ServiceStatus };
export interface ServiceSummary extends Service { itemCount: number; plannedDurationSec: number }
export interface ServiceFull extends Service { items: ServiceItem[] }
export interface TemplateItem { type: ServiceItemType; title: string; payload: Record<string, unknown>; durationSec?: number | null; notes?: string | null }
export interface ServiceTemplate { id: string; name: string; items: TemplateItem[]; createdAt: string; updatedAt: string }
export interface ServiceState { serviceId: string | null; currentItemId: string | null; title: string | null }
export interface ItemInput { type: ServiceItemType; title: string; payload: Record<string, unknown>; durationSec: number | null; notes: string | null; position?: number }
export interface ServiceReport { service: { id: string; title: string; startsAt: string; status: ServiceStatus }; itemCount: number; plannedDurationSec: number; byType: Record<string, number>; done: number; songs: { id: string | null; title: string; author: string | null; licenseNumber: string | null; rightsStatus: string; itemTitle: string; missing?: boolean }[]; usage: { at: string; context: string; title: string }[]; audit: { id: string; at: string; userId: string | null; action: string; details: Record<string, unknown> | null }[] }

export const ITEM_TYPES: ServiceItemType[] = ['song', 'verse', 'media', 'announcement', 'freetext', 'countdown', 'blank', 'logo', 'scene'];
export const ITEM_ICON: Record<ServiceItemType, string> = { song: '♪', verse: '✝', media: '▣', announcement: '📣', freetext: '¶', countdown: '⏱', blank: '■', logo: '◆', scene: '⊞' };
export const STATUS_BADGE: Record<ServiceStatus, '' | 'ok' | 'live' | 'info'> = { draft: '', ready: 'ok', live: 'live', done: 'info' };

/** Date ISO → valeur d'un <input type="datetime-local"> (heure locale) et retour. */
export const toLocalInput = (iso: string): string => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
export const fromLocalInput = (v: string): string => new Date(v).toISOString();
export const fmtDate = (iso: string, locale: string): string => new Date(iso).toLocaleString(locale === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

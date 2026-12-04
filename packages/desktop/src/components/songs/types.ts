import { api } from '../../lib/api.js';
import { t } from '../../i18n/index.js';

/** Types côté UI du module chants (miroir des réponses de l'API, non partagés dans @eyamba/shared). */
export type SectionKind = 'verse' | 'chorus' | 'bridge' | 'pre' | 'tag' | 'intro' | 'outro' | 'other';
export type RightsStatus = 'original' | 'public_domain' | 'licensed' | 'unknown';
export const SECTION_KINDS: SectionKind[] = ['verse', 'chorus', 'bridge', 'pre', 'tag', 'intro', 'outro', 'other'];
export const RIGHTS: RightsStatus[] = ['original', 'public_domain', 'licensed', 'unknown'];

export interface SongSummary { id: string; title: string; author?: string | null; language: string; tags: string[]; key?: string | null; copyright?: string | null; licenseNumber?: string | null; rightsStatus: RightsStatus; favorite: boolean; translationOf: string | null; sectionCount: number; firstLine: string; createdAt: string; updatedAt: string }
export interface SongSection { id?: string; label: string; kind: SectionKind; lines: string[]; slideBreaks: number[] }
export interface SongArrangement { id?: string; name: string; order: string[]; isDefault: boolean }
export interface SongDetail extends Omit<SongSummary, 'sectionCount' | 'firstLine'> { translations: { id: string; title: string; language: string }[]; sections: SongSection[]; arrangements: SongArrangement[] }
export interface SongInput { title: string; author: string | null; language: string; tags: string[]; key: string | null; copyright: string | null; licenseNumber: string | null; rightsStatus: RightsStatus; translationOf: string | null; sections: SongSection[]; arrangements: SongArrangement[] }
export interface SongSlide { kind: 'song'; songId: string; title: string; sectionLabel: string; lines: string[]; secondaryLines?: string[]; copyright?: string; sectionIndex: number }
export interface SongsCurrent { songId: string; title: string; slideIndex: number; slides: SongSlide[]; arrangementId: string | null; translationId: string | null; serviceId: string | null }
export interface Playlist { id: string; name: string; songIds: string[]; createdAt: string; updatedAt: string }
export interface ParsedSong { title: string; author?: string; language?: string; key?: string; copyright?: string; licenseNumber?: string; rightsStatus?: RightsStatus; tags?: string[]; sections: { label: string; kind: SectionKind; lines: string[]; slideBreaks: number[] }[]; order?: string[] }
export interface ImportPreviewItem { file: string; format: string | null; song: ParsedSong | null; errors: string[]; warnings: string[]; duplicateOf: { id: string; title: string } | null }
export interface UsageRow { at: string; songId: string; title: string; author: string | null; licenseNumber: string | null; copyright: string | null; rightsStatus: string; context: string; serviceId: string | null; serviceTitle: string | null }

export const emptySong = (): SongInput => ({ title: '', author: null, language: 'fr', tags: [], key: null, copyright: null, licenseNumber: null, rightsStatus: 'unknown', translationOf: null, sections: [{ label: `${t('songs.kind.verse')} 1`, kind: 'verse', lines: [], slideBreaks: [] }], arrangements: [] });
export const detailToInput = (s: SongDetail): SongInput => ({ title: s.title, author: s.author ?? null, language: s.language, tags: s.tags, key: s.key ?? null, copyright: s.copyright ?? null, licenseNumber: s.licenseNumber ?? null, rightsStatus: s.rightsStatus, translationOf: s.translationOf, sections: s.sections.map((x) => ({ id: x.id, label: x.label, kind: x.kind, lines: x.lines, slideBreaks: x.slideBreaks })), arrangements: s.arrangements.map((a) => ({ id: a.id, name: a.name, order: a.order, isDefault: a.isDefault })) });

/** Texte éditable d'une section : les coupures manuelles sont représentées par une ligne « --- ». */
export function sectionToText(s: SongSection): string {
  const out: string[] = []; s.lines.forEach((l, i) => { if (s.slideBreaks.includes(i) && i > 0) out.push('---'); out.push(l); }); return out.join('\n');
}
export function textToSection(text: string): { lines: string[]; slideBreaks: number[] } {
  const lines: string[] = []; const slideBreaks: number[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) { const l = raw.replace(/\s+$/, ''); if (/^-{3,}$/.test(l.trim())) { if (lines.length) slideBreaks.push(lines.length); continue; } lines.push(l); }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return { lines, slideBreaks: [...new Set(slideBreaks.filter((b) => b < lines.length))] };
}

/** Téléchargement authentifié d'un export (CSV/JSON) via l'API, sans dépendre du cookie. */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const r = await api<Response>('GET', path, undefined, { raw: true });
  if (!r.ok) { let msg = t('common.error.http', { status: r.status }); try { msg = (await r.json() as { error?: { message?: string } }).error?.message ?? msg; } catch { /* ignore */ } throw new Error(msg); }
  const blob = await r.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const fmtDuration = (sec: number): string => { const m = Math.floor(sec / 60); const s = sec % 60; return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };

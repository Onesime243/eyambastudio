import type { SlideContent } from '@eyamba/shared';

/** Formes minimales attendues par le découpage (compatibles avec les lignes de la base et les structures importées). */
export interface SlideSection { label: string; lines: string[]; slideBreaks?: number[] }
export interface SlideSong { id: string; title: string; copyright?: string | null; licenseNumber?: string | null; sections: SlideSection[] }
export interface SlideArrangement { order: string[] }
export interface SongSlide extends Record<string, unknown> { kind: 'song'; songId: string; title: string; sectionLabel: string; lines: string[]; secondaryLines?: string[]; copyright?: string; sectionIndex: number }

/** Découpe une liste de lignes selon des coupures manuelles (index de début de diapositive) puis selon maxLines. */
export function chunkLines(lines: string[], slideBreaks: number[] = [], maxLines = 6): { start: number; lines: string[] }[] {
  const max = Math.max(1, Math.floor(maxLines));
  const breaks = [...new Set(slideBreaks.filter((b) => Number.isInteger(b) && b > 0 && b < lines.length))].sort((a, b) => a - b);
  const manual: { start: number; lines: string[] }[] = []; let prev = 0;
  for (const b of [...breaks, lines.length]) { if (b > prev) manual.push({ start: prev, lines: lines.slice(prev, b) }); prev = b; }
  const out: { start: number; lines: string[] }[] = [];
  for (const m of manual) {
    // Répartition équilibrée : 7 lignes avec max 6 → 4 + 3 plutôt que 6 + 1 ; jamais de ligne coupée.
    const parts = Math.ceil(m.lines.length / max); const per = Math.ceil(m.lines.length / parts);
    for (let i = 0; i < m.lines.length; i += per) out.push({ start: m.start + i, lines: m.lines.slice(i, i + per) });
  }
  return out;
}

const sameLabel = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/**
 * Transforme un chant en diapositives selon un ordre (arrangement) : chaque section est découpée par ses coupures
 * manuelles puis par `maxLines` (thème). L'affichage bilingue prend, pour la section de même position dans la
 * traduction, les lignes de mêmes index (secondaryLines). Fonction pure, testée unitairement.
 */
export function songToSlides(song: SlideSong, arrangement: SlideArrangement | null | undefined, opts: { maxLines: number; translation?: SlideSong | null }): SlideContent[] {
  const order = arrangement?.order?.length ? arrangement.order : song.sections.map((s) => s.label);
  const copyright = [song.copyright, song.licenseNumber ? `Licence ${song.licenseNumber}` : ''].filter(Boolean).join(' · ') || undefined;
  const slides: SlideContent[] = [];
  for (const label of order) {
    const idx = song.sections.findIndex((s) => sameLabel(s.label, label)); if (idx < 0) continue;
    const section = song.sections[idx]; const tr = opts.translation?.sections[idx];
    for (const chunk of chunkLines(section.lines, section.slideBreaks ?? [], opts.maxLines)) {
      const slide: SongSlide = { kind: 'song', songId: song.id, title: song.title, sectionLabel: section.label, lines: chunk.lines, sectionIndex: idx };
      if (copyright) slide.copyright = copyright;
      if (tr) { const sec = tr.lines.slice(chunk.start, chunk.start + chunk.lines.length).filter((l) => l !== undefined); if (sec.length) slide.secondaryLines = sec; }
      slides.push(slide as unknown as SlideContent);
    }
  }
  return slides;
}

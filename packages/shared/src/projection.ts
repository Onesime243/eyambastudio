/** État de projection : contenu, thème, et distinction Preview / Live. */
export type DisplayRole = 'audience' | 'stage' | 'preview' | 'secondary' | 'unassigned';

export type SlideContent =
  | { kind: 'blank' }
  | { kind: 'clear' } // garde l'arrière-plan, efface le texte
  | { kind: 'logo' }
  | { kind: 'text'; title?: string; body: string; footer?: string }
  | { kind: 'verse'; reference: string; editionId: string; editionTitle: string; text: string; attribution?: string; secondary?: { reference: string; editionTitle: string; text: string; attribution?: string } }
  | { kind: 'song'; songId: string; title: string; sectionLabel: string; lines: string[]; secondaryLines?: string[]; copyright?: string }
  | { kind: 'image'; assetId: string; url: string }
  | { kind: 'video'; assetId: string; url: string; loop?: boolean }
  | { kind: 'announcement'; title: string; body: string }
  | { kind: 'countdown'; endsAt: string; label?: string }
  | { kind: 'freetext'; text: string };

export interface Theme {
  id: string;
  name: string;
  fontFamily: string;
  fontSizeVh: number; // taille de base en % de hauteur
  maxLines: number;
  color: string;
  background: string; // couleur ou url(...)
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  marginPct: number;
  shadow: boolean;
  transitionMs: number;
  safeArea: boolean;
}

export interface ProjectionState {
  live: SlideContent;
  preview: SlideContent;
  themeId: string;
  stage: { nextLines: string[]; message?: string; countdownEndsAt?: string; clock: boolean };
  locked: boolean;
  aspect: '16:9' | '4:3' | 'custom';
  customSize?: { w: number; h: number };
}

export const DEFAULT_THEME: Theme = {
  id: 'default', name: 'Sombre par défaut', fontFamily: 'system-ui, "Noto Sans", sans-serif',
  fontSizeVh: 7, maxLines: 6, color: '#ffffff', background: '#000000', align: 'center', valign: 'middle',
  marginPct: 6, shadow: true, transitionMs: 300, safeArea: true,
};

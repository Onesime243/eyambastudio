import React from 'react';
import type { Verse } from '@eyamba/shared';
import { useT } from '../../i18n/index.js';
import type { EditionInfo } from './types.js';

export interface Selection { start: number; end: number }

/**
 * Liste des versets d'un chapitre : clic = un verset, Maj+clic = plage, double-clic = aperçu immédiat.
 * En comparaison, l'édition secondaire est affichée côte à côte ou superposée ; un verset absent est signalé en toutes lettres.
 */
export function VerseList({ verses, secondary, secondaryEdition, layout, selection, lastVerse, onSelect, onPreview }: {
  verses: Verse[]; secondary?: Verse[]; secondaryEdition?: EditionInfo; layout: 'side' | 'stacked'; selection: Selection | null; lastVerse?: number;
  onSelect: (v: number, extend: boolean) => void; onPreview: (v: number) => void;
}) {
  const { t } = useT();
  const sec = new Map((secondary ?? []).map((v) => [v.verse, v.text]));
  const inSel = (v: number) => !!selection && v >= selection.start && v <= selection.end;
  const Missing = () => <span className="dim small">— {t('bible.verses.missing')}</span>;
  const side = layout === 'side' && !!secondaryEdition;
  return <div className="list" role="listbox" aria-multiselectable="true" style={{ gap: 2 }}>
    {verses.map((v) => <div key={v.verse} role="option" aria-selected={inSel(v.verse)} tabIndex={0}
      className={`list-item ${inSel(v.verse) ? 'active' : ''} ${v.verse === lastVerse ? 'current' : ''}`}
      style={{ alignItems: 'flex-start', cursor: 'pointer', userSelect: 'none' }}
      onClick={(e) => onSelect(v.verse, e.shiftKey)} onDoubleClick={() => onPreview(v.verse)}
      onKeyDown={(e) => { if (e.key === ' ') { e.preventDefault(); onSelect(v.verse, e.shiftKey); } }}>
      <span className="mono dim" style={{ minWidth: 28, textAlign: 'right' }}>{v.verse}</span>
      {side
        ? <div className="grid cols-2 grow" style={{ gap: 10 }}><span>{v.text}</span><span className="muted">{sec.has(v.verse) ? sec.get(v.verse) : <Missing />}</span></div>
        : <div className="grow"><div>{v.text}</div>{secondaryEdition && <div className="muted" style={{ marginTop: 3 }}>{sec.has(v.verse) ? sec.get(v.verse) : <Missing />}</div>}</div>}
    </div>)}
    {secondaryEdition && (secondary ?? []).filter((s) => !verses.some((v) => v.verse === s.verse)).map((s) => <div key={`b-${s.verse}`} className="list-item" style={{ alignItems: 'flex-start', opacity: .8 }}>
      <span className="mono dim" style={{ minWidth: 28, textAlign: 'right' }}>{s.verse}</span>
      <div className="grow"><span className="dim small">— {t('bible.compare.missingA')}</span><div className="muted">{s.text}</div></div>
    </div>)}
  </div>;
}

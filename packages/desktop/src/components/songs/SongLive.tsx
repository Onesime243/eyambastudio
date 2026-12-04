import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { get } from '../../lib/api.js';
import { wsClient } from '../../lib/ws.js';
import { useSlice } from '../../lib/store.js';
import { Badge, Button, Panel, toast } from '../ui.js';
import { ProjectionPanel } from '../panels/ProjectionPanel.js';
import { useT } from '../../i18n/index.js';
import type { ProjectionState } from '@eyamba/shared';
import type { SongDetail, SongSlide, SongsCurrent } from './types.js';

/**
 * Mode « chant en cours » : grille des diapositives (clic = aperçu, double-clic = projeter), navigation clavier
 * (flèches / PageUp / PageDown, chiffres = section, Entrée = GO), affichage bilingue et choix de l'arrangement.
 * Les lignes de la diapositive suivante partent automatiquement au retour scène (côté serveur).
 */
export function SongLive({ song, serviceId }: { song: SongDetail; serviceId?: string | null }) {
  const { t } = useT();
  const current = useSlice<SongsCurrent | null>('songs.current'); const projection = useSlice<ProjectionState>('projection');
  const isCurrent = current?.songId === song.id;
  const [arrangementId, setArrangementId] = useState<string>(() => song.arrangements.find((a) => a.isDefault)?.id ?? song.arrangements[0]?.id ?? '');
  const [translationId, setTranslationId] = useState<string>('');
  const [slides, setSlides] = useState<SongSlide[]>([]);
  useEffect(() => {
    // Chant déjà en cours : reprendre l'arrangement et la traduction projetés ; sinon valeurs par défaut.
    if (isCurrent && current) { setArrangementId(current.arrangementId ?? ''); setTranslationId(current.translationId ?? ''); return; }
    setArrangementId(song.arrangements.find((a) => a.isDefault)?.id ?? song.arrangements[0]?.id ?? ''); setTranslationId('');
  }, [song.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const sameSelection = isCurrent && current && (current.arrangementId ?? '') === arrangementId && (current.translationId ?? '') === translationId;
  useEffect(() => {
    if (sameSelection && current) { setSlides(current.slides); return; }
    const p = new URLSearchParams(); if (arrangementId) p.set('arrangementId', arrangementId); if (translationId) p.set('translationId', translationId);
    get<{ slides: SongSlide[] }>(`/songs/${song.id}/slides?${p}`).then((r) => setSlides(r.slides)).catch((e) => toast((e as Error).message, 'err'));
  }, [song.id, arrangementId, translationId, sameSelection, current]);

  const cmd = useCallback((name: string, payload: unknown) => wsClient.command(name, payload).catch((e) => toast((e as Error).message, 'err')), []);
  const project = useCallback((slideIndex: number, go = false) => cmd('songs.project', { songId: song.id, slideIndex, arrangementId: arrangementId || undefined, translationId: translationId || undefined, go, serviceId: serviceId ?? undefined }), [cmd, song.id, arrangementId, translationId, serviceId]);
  const sections = useMemo(() => { const out: { label: string; index: number }[] = []; slides.forEach((s, i) => { if (!out.some((o) => o.label === s.sectionLabel)) out.push({ label: s.sectionLabel, index: i }); }); return out; }, [slides]);
  const selected = sameSelection ? current!.slideIndex : -1;
  const liveSlide = projection?.live.kind === 'song' ? projection.live : null;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); void (isCurrent ? cmd('songs.next', {}) : project(0)); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); void (isCurrent ? cmd('songs.prev', {}) : project(0)); }
      else if (e.key === 'Enter') { e.preventDefault(); void (isCurrent ? cmd('projection.go', {}) : project(0, true)); }
      else if (/^[1-9]$/.test(e.key)) { const sec = sections[Number(e.key) - 1]; if (sec) { e.preventDefault(); void project(sec.index); } }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [isCurrent, cmd, project, sections]);

  return <div className="col">
    <Panel tight>
      <ProjectionPanel compact />
    </Panel>
    <Panel title={<span className="row">{t('songs.live')} {isCurrent && <Badge kind="live">{t('songs.slide')} {selected + 1}/{slides.length}</Badge>}</span>} actions={<span className="row wrap">
      <select value={arrangementId} onChange={(e) => setArrangementId(e.target.value)} style={{ width: 'auto' }} aria-label={t('songs.arrangement')}>{song.arrangements.map((a) => <option key={a.id} value={a.id}>{t('songs.arrangement')} : {a.name}</option>)}</select>
      <select value={translationId} onChange={(e) => setTranslationId(e.target.value)} style={{ width: 'auto' }} aria-label={t('songs.bilingual')} disabled={!song.translations.length}><option value="">{t('songs.bilingual.none')}</option>{song.translations.map((x) => <option key={x.id} value={x.id}>{t('songs.bilingual')} : {x.title} ({x.language})</option>)}</select>
      <Button onClick={() => isCurrent ? cmd('songs.prev', {}) : project(0)} title="← / PageUp">◀ {t('songs.prev')}</Button>
      <Button onClick={() => isCurrent ? cmd('songs.next', {}) : project(0)} title="→ / PageDown">{t('songs.next')} ▶</Button>
      <Button variant="primary" onClick={() => project(Math.max(selected, 0), true)} title={t('common.key.enter')}>{t('songs.project')} ▶</Button>
    </span>}>
      <div className="row wrap" style={{ marginBottom: 8 }}>{sections.map((s, i) => <Button key={s.label} size="sm" onClick={() => project(s.index)} className={slides[selected]?.sectionLabel === s.label ? 'primary' : ''}>{i < 9 && <span className="kbd">{i + 1}</span>} {s.label}</Button>)}</div>
      <div className="grid cols-4" style={{ gap: 8 }}>
        {slides.map((s, i) => {
          const isLive = !!liveSlide && liveSlide.songId === s.songId && liveSlide.sectionLabel === s.sectionLabel && liveSlide.lines.join('\n') === s.lines.join('\n');
          return <div key={i} role="button" tabIndex={0} onClick={() => project(i)} onDoubleClick={() => project(i, true)} onKeyDown={(e) => { if (e.key === 'Enter') void project(i, true); }} className="panel tight" title={t('songs.keys')}
            style={{ cursor: 'pointer', background: '#000', borderColor: isLive ? 'var(--live)' : i === selected ? 'var(--preview)' : undefined, borderWidth: isLive || i === selected ? 2 : 1, minHeight: 96, position: 'relative' }}>
            <div className="row small" style={{ marginBottom: 4 }}><span className="pill">{i + 1}</span><span className="muted">{s.sectionLabel}</span>{isLive && <Badge kind="live" className="right">LIVE</Badge>}{!isLive && i === selected && <Badge kind="ok" className="right">PREVIEW</Badge>}</div>
            <div style={{ textAlign: 'center', fontSize: 13, lineHeight: 1.3 }}>{s.lines.map((l, k) => <div key={k}>{l || ' '}</div>)}{s.secondaryLines?.length ? <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>{s.secondaryLines.map((l, k) => <div key={k}>{l}</div>)}</div> : null}</div>
          </div>;
        })}
      </div>
      {!slides.length && <div className="empty">{t('songs.arrangement.empty')}</div>}
      <div className="dim small" style={{ marginTop: 8 }}>{t('songs.keys')}</div>
    </Panel>
  </div>;
}

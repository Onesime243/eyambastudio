import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_THEME, type SlideContent, type Theme } from '@eyamba/shared';

/**
 * Rendu d'une diapositive selon un thème. Le texte est ajusté pour ne jamais être tronqué :
 * la taille de police diminue jusqu'à ce que le contenu tienne dans la zone utile (marges + zone de sécurité).
 */
export function SlideRenderer({ content, theme = DEFAULT_THEME, logoUrl, scaleRef, transition = true }: { content: SlideContent; theme?: Theme; logoUrl?: string | null; scaleRef?: React.RefObject<HTMLDivElement | null>; transition?: boolean }) {
  const margin = theme.marginPct + (theme.safeArea ? 3 : 0);
  const bg = content.kind === 'blank' ? '#000' : theme.background;
  const [key, setKey] = useState(0);
  useEffect(() => { setKey((k) => k + 1); }, [content]);
  return <div ref={scaleRef} style={{ position: 'absolute', inset: 0, background: bg.startsWith('url(') || bg.startsWith('http') ? `center / cover no-repeat ${bg.startsWith('http') ? `url(${bg})` : bg}` : bg, color: theme.color, fontFamily: theme.fontFamily, overflow: 'hidden' }}>
    <div key={key} style={{ position: 'absolute', inset: `${margin}%`, display: 'flex', flexDirection: 'column', justifyContent: theme.valign === 'top' ? 'flex-start' : theme.valign === 'bottom' ? 'flex-end' : 'center', textAlign: theme.align, animation: transition && theme.transitionMs ? `eyFade ${theme.transitionMs}ms ease` : undefined }}>
      <Body content={content} theme={theme} logoUrl={logoUrl} />
    </div>
    <style>{`@keyframes eyFade { from { opacity: 0 } to { opacity: 1 } }`}</style>
  </div>;
}

function Body({ content, theme, logoUrl }: { content: SlideContent; theme: Theme; logoUrl?: string | null }) {
  const shadow = theme.shadow ? '0 0.06em 0.25em rgba(0,0,0,.8)' : 'none';
  switch (content.kind) {
    case 'blank': case 'clear': return null;
    case 'logo': return logoUrl ? <img src={logoUrl} alt="" style={{ maxWidth: '60%', maxHeight: '60%', margin: 'auto', objectFit: 'contain' }} /> : null;
    case 'image': return <img src={content.url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />;
    case 'video': return <video src={content.url} autoPlay loop={content.loop} playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000' }} />;
    case 'verse': return <FitText theme={theme} lines={[]} html={<>
      <div style={{ textShadow: shadow }}>{content.text}</div>
      {content.secondary && <div style={{ textShadow: shadow, opacity: .92, marginTop: '0.6em', fontSize: '0.85em' }}>{content.secondary.text}</div>}
      <div style={{ fontSize: '0.45em', opacity: .85, marginTop: '0.8em', textShadow: shadow }}>{content.reference} · {content.editionTitle}{content.secondary ? ` / ${content.secondary.editionTitle}` : ''}</div>
      {(content.attribution || content.secondary?.attribution) && <div style={{ fontSize: '0.28em', opacity: .7, marginTop: '0.4em' }}>{[content.attribution, content.secondary?.attribution].filter(Boolean).join(' · ')}</div>}
    </>} />;
    case 'song': return <FitText theme={theme} lines={content.lines} html={<>
      {content.lines.map((l, i) => <div key={i} style={{ textShadow: shadow }}>{l || ' '}</div>)}
      {content.secondaryLines?.length ? <div style={{ fontSize: '0.8em', opacity: .9, marginTop: '0.5em' }}>{content.secondaryLines.map((l, i) => <div key={i} style={{ textShadow: shadow }}>{l || ' '}</div>)}</div> : null}
      {content.copyright && <div style={{ fontSize: '0.25em', opacity: .65, marginTop: '0.8em' }}>{content.copyright}</div>}
    </>} />;
    case 'text': return <FitText theme={theme} lines={content.body.split('\n')} html={<>{content.title && <div style={{ fontWeight: 700, marginBottom: '0.4em', textShadow: shadow }}>{content.title}</div>}{content.body.split('\n').map((l, i) => <div key={i} style={{ textShadow: shadow }}>{l || ' '}</div>)}{content.footer && <div style={{ fontSize: '0.4em', opacity: .8, marginTop: '0.6em' }}>{content.footer}</div>}</>} />;
    case 'announcement': return <FitText theme={theme} lines={content.body.split('\n')} html={<><div style={{ fontWeight: 700, marginBottom: '0.4em', textShadow: shadow }}>{content.title}</div>{content.body.split('\n').map((l, i) => <div key={i} style={{ textShadow: shadow, fontSize: '0.8em' }}>{l || ' '}</div>)}</>} />;
    case 'freetext': return <FitText theme={theme} lines={content.text.split('\n')} html={<>{content.text.split('\n').map((l, i) => <div key={i} style={{ textShadow: shadow }}>{l || ' '}</div>)}</>} />;
    case 'countdown': return <Countdown endsAt={content.endsAt} label={content.label} theme={theme} />;
    default: return null;
  }
}

/** Ajuste la taille de police pour que le bloc tienne dans son conteneur (jamais de troncature). */
export function FitText({ theme, html, lines }: { theme: Theme; html: React.ReactNode; lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null); const [size, setSize] = useState<number>(theme.fontSizeVh);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return; const parent = el.parentElement!; let s = theme.fontSizeVh;
    const fits = () => el.scrollHeight <= parent.clientHeight + 1 && el.scrollWidth <= parent.clientWidth + 1;
    el.style.fontSize = `${s}vh`;
    for (let i = 0; i < 40 && !fits() && s > 1.2; i++) { s *= 0.93; el.style.fontSize = `${s}vh`; }
    setSize(s);
  }, [html, theme, lines.length]);
  return <div ref={ref} style={{ fontSize: `${size}vh`, lineHeight: 1.25, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{html}</div>;
}

export function Countdown({ endsAt, label, theme }: { endsAt: string; label?: string; theme: Theme }) {
  const [now, setNow] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.floor((new Date(endsAt).getTime() - now) / 1000)); const mm = String(Math.floor(left / 60)).padStart(2, '0'); const ss = String(left % 60).padStart(2, '0');
  return <div style={{ textAlign: 'center' }}>{label && <div style={{ fontSize: `${theme.fontSizeVh * 0.7}vh`, marginBottom: '0.3em' }}>{label}</div>}<div style={{ fontSize: `${theme.fontSizeVh * 2.6}vh`, fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{mm}:{ss}</div></div>;
}

/** Aperçu miniature 16:9 d'une diapositive (régie). */
export function SlideThumb({ content, theme, label, kind, logoUrl, onClick }: { content: SlideContent | undefined; theme?: Theme; label: string; kind: 'program' | 'preview' | ''; logoUrl?: string | null; onClick?: () => void }) {
  return <div className={`preview-box ${kind}`} onClick={onClick} style={{ cursor: onClick ? 'pointer' : undefined }}>
    <div style={{ position: 'absolute', inset: 0 }}>{content && <SlideRenderer content={content} theme={theme} logoUrl={logoUrl} transition={false} />}</div>
    <span className="tag">{label}</span>
  </div>;
}

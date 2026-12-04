import { useSyncExternalStore } from 'react';
/** i18n : dictionnaires par module (src/i18n/<locale>/<module>.json), clés « module.cle ». Repli sur le français. */
const dicts: Record<string, Record<string, string>> = { fr: {}, en: {} };
const modules = import.meta.glob('./*/*.json', { eager: true }) as Record<string, { default: Record<string, string> }>;
for (const [p, mod] of Object.entries(modules)) {
  const m = p.match(/\.\/(\w+)\/(\w+)\.json$/); if (!m) continue;
  const [, locale, ns] = m; dicts[locale] ??= {};
  for (const [k, v] of Object.entries(mod.default)) dicts[locale][`${ns}.${k}`] = v;
}
let locale: 'fr' | 'en' = (localStorage.getItem('eyamba.locale') as 'fr' | 'en') || 'fr';
const listeners = new Set<() => void>();
export function setLocale(l: 'fr' | 'en') { locale = l; localStorage.setItem('eyamba.locale', l); document.documentElement.lang = l; for (const f of listeners) f(); }
export function getLocale() { return locale; }
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = dicts[locale]?.[key] ?? dicts.fr[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  return s;
}
export function useT() {
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => locale, () => locale);
  return { t, locale, setLocale };
}

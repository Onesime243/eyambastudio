import { useSyncExternalStore } from 'react';
/** Thème d'interface : sombre (régie) ou clair ; « système » suit prefers-color-scheme. Les fenêtres de sortie restent toujours noires. */
export type ThemePref = 'dark' | 'light' | 'system';
const KEY = 'eyamba.theme';
let pref: ThemePref = (localStorage.getItem(KEY) as ThemePref) || 'dark';
const listeners = new Set<() => void>();
const media = window.matchMedia?.('(prefers-color-scheme: light)');
export function resolvedTheme(p: ThemePref = pref): 'dark' | 'light' { return p === 'system' ? (media?.matches ? 'light' : 'dark') : p; }
export function applyTheme() { document.documentElement.dataset.theme = resolvedTheme(); document.documentElement.style.colorScheme = resolvedTheme(); }
export function setTheme(p: ThemePref) { pref = p; localStorage.setItem(KEY, p); applyTheme(); for (const l of listeners) l(); }
export function getTheme(): ThemePref { return pref; }
media?.addEventListener?.('change', () => { if (pref === 'system') { applyTheme(); for (const l of listeners) l(); } });
export function useTheme() {
  const p = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => pref, () => pref);
  return { pref: p, resolved: resolvedTheme(p), setTheme };
}
applyTheme();

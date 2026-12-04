import { useEffect, useState } from 'react';
/** Routeur par fragment (#/chemin) : fonctionne en fichier local, Electron et Vite sans configuration serveur. */
export function useHashRoute(): { path: string; parts: string[]; navigate: (p: string) => void } {
  const [path, setPath] = useState(() => currentPath());
  useEffect(() => { const h = () => setPath(currentPath()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  return { path, parts: path.split('/').filter(Boolean), navigate: (p: string) => { location.hash = p.startsWith('#') ? p : `#${p.startsWith('/') ? p : '/' + p}`; } };
}
function currentPath(): string { const h = location.hash.replace(/^#/, ''); return h.startsWith('/') ? h : `/${h}`; }
export function navigate(p: string) { location.hash = `#${p.startsWith('/') ? p : '/' + p}`; }

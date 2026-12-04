import { useEffect } from 'react';
import { wsClient } from '../../lib/ws.js';
import { store } from '../../lib/store.js';
import { toast } from '../ui.js';
import type { ScenesState } from './types.js';

export const RECORDING_TOGGLE_EVENT = 'eyamba:recording-toggle';
/** Raccourcis de la vue Régie : F1–F8 = scène au programme, T = take (preview → programme), R = enregistrement (confirmation). */
export function useEngineShortcuts(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target as HTMLElement)?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const m = /^F([1-8])$/.exec(e.key);
      if (m) { e.preventDefault(); const sc = store.get<ScenesState>('scenes'); const scene = sc?.list[Number(m[1]) - 1]; if (scene) wsClient.command('engine.setProgramScene', { name: scene.name }).catch((err) => toast((err as Error).message, 'err')); return; }
      if (e.key.toLowerCase() === 't') { e.preventDefault(); wsClient.command('engine.cutToPreview').catch((err) => toast((err as Error).message, 'err')); return; }
      if (e.key.toLowerCase() === 'r') { e.preventDefault(); window.dispatchEvent(new CustomEvent(RECORDING_TOGGLE_EVENT)); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [enabled]);
}

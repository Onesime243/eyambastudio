import { useSyncExternalStore } from 'react';

/** Magasin minimal : tranches d'état reçues du serveur (snapshot + événements) et état local de l'UI. */
type Listener = () => void;
class Store {
  private slices: Record<string, unknown> = {};
  private listeners = new Set<Listener>();
  rev = 0;
  get<T>(k: string): T | undefined { return this.slices[k] as T | undefined; }
  set(k: string, v: unknown, rev?: number) { this.slices = { ...this.slices, [k]: v }; if (rev !== undefined) this.rev = rev; this.emit(); }
  replace(all: Record<string, unknown>, rev: number) { this.slices = { ...this.slices, ...all }; this.rev = rev; this.emit(); }
  snapshot() { return this.slices; }
  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit() { for (const l of this.listeners) l(); }
}
export const store = new Store();
export function useSlice<T>(k: string): T | undefined {
  return useSyncExternalStore(store.subscribe.bind(store), () => store.get<T>(k), () => store.get<T>(k));
}

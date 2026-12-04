import { EventEmitter } from 'node:events';

/**
 * Magasin d'état partagé et révisionné : chaque modification incrémente `rev` et émet un événement.
 * Les clients WebSocket reçoivent les événements avec la révision ; un snapshot complet est envoyé à la (re)connexion.
 */
export class StateStore extends EventEmitter {
  private _rev = 0;
  private slices = new Map<string, unknown>();
  get rev(): number { return this._rev; }
  get<T>(slice: string): T | undefined { return this.slices.get(slice) as T | undefined; }
  snapshot(): Record<string, unknown> { return Object.fromEntries(this.slices); }
  /** Remplace une tranche d'état et publie `state.<slice>`. */
  set<T>(slice: string, value: T): number { this.slices.set(slice, value); return this.emitEvent(`state.${slice}`, value); }
  /** Publie un événement ponctuel (non persistant dans le snapshot). */
  emitEvent(name: string, payload: unknown): number {
    this._rev += 1; const ev = { name, payload, rev: this._rev, at: new Date().toISOString() };
    this.emit('event', ev); return this._rev;
  }
}
export interface StateEvent { name: string; payload: unknown; rev: number; at: string }

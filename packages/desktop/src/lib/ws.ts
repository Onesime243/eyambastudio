import { store } from './store.js';
import { getToken } from './api.js';
import { t } from '../i18n/index.js';

/**
 * Client WebSocket : reconnexion automatique, `hello` avec jeton, snapshot → magasin, événements → tranches,
 * commandes avec identifiant idempotent et promesse d'accusé. Les messages bruts (ex. signalisation) passent par `onRaw`.
 */
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; msg: string; timer: number };
export class CommandError extends Error { constructor(public code: string, message: string) { super(message); } }

class WsClient {
  private ws?: WebSocket;
  private pending = new Map<string, Pending>();
  private rawHandlers = new Map<string, Set<(m: Record<string, unknown>) => void>>();
  private eventHandlers = new Map<string, Set<(payload: unknown) => void>>();
  private kind = 'operator';
  private retry = 500;
  status: 'connecting' | 'open' | 'closed' = 'closed';
  private statusListeners = new Set<(s: WsClient['status']) => void>();

  connect(kind = 'operator') {
    this.kind = kind;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.setStatus('connecting');
    const ws = new WebSocket(`${proto}://${location.host}/ws?kind=${kind}`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 500; this.setStatus('open'); ws.send(JSON.stringify({ type: 'hello', token: getToken() ?? undefined, lastRev: store.rev, client: `ui-${kind}` })); for (const [, p] of this.pending) ws.send(p.msg); };
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    ws.onclose = () => { this.setStatus('closed'); setTimeout(() => this.connect(this.kind), this.retry); this.retry = Math.min(this.retry * 2, 8000); };
    ws.onerror = () => ws.close();
  }
  /** Reconnecte après connexion/déconnexion (changement de jeton). */
  reconnect() { this.ws?.close(); }
  private setStatus(s: WsClient['status']) { this.status = s; for (const l of this.statusListeners) l(s); }
  onStatus(l: (s: WsClient['status']) => void) { this.statusListeners.add(l); return () => { this.statusListeners.delete(l); }; }

  private onMessage(m: Record<string, unknown>) {
    switch (m.type) {
      case 'snapshot': store.replace(m.state as Record<string, unknown>, m.rev as number); break;
      case 'event': {
        const name = m.name as string;
        if (name.startsWith('state.')) store.set(name.slice(6), m.payload, m.rev as number);
        for (const h of this.eventHandlers.get(name) ?? []) h(m.payload);
        break;
      }
      case 'ack': {
        const p = this.pending.get(m.id as string); if (!p) break; this.pending.delete(m.id as string); clearTimeout(p.timer);
        if (m.ok) p.resolve(m.result); else { const err = m.error as { code: string; message: string }; p.reject(new CommandError(err.code, err.message)); }
        break;
      }
      case 'pong': break;
      default: for (const h of this.rawHandlers.get(String(m.type)) ?? []) h(m);
    }
  }
  command<R = unknown>(name: string, payload: unknown = {}, opts: { expectedRev?: number; timeoutMs?: number } = {}): Promise<R> {
    const id = crypto.randomUUID();
    const msg = JSON.stringify({ type: 'cmd', id, name, payload, expectedRev: opts.expectedRev });
    return new Promise<R>((resolve, reject) => {
      const timer = window.setTimeout(() => { this.pending.delete(id); reject(new CommandError('timeout', t('common.error.timeout'))); }, opts.timeoutMs ?? 15000);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, msg, timer });
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(msg);
    });
  }
  sendRaw(m: Record<string, unknown>) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  onRaw(type: string, h: (m: Record<string, unknown>) => void) { if (!this.rawHandlers.has(type)) this.rawHandlers.set(type, new Set()); this.rawHandlers.get(type)!.add(h); return () => { this.rawHandlers.get(type)?.delete(h); }; }
  onEvent(name: string, h: (payload: unknown) => void) { if (!this.eventHandlers.has(name)) this.eventHandlers.set(name, new Set()); this.eventHandlers.get(name)!.add(h); return () => { this.eventHandlers.get(name)?.delete(h); }; }
}
export const wsClient = new WsClient();

/**
 * Client WebSocket du téléphone : reconnexion automatique avec repli exponentiel, ré-enregistrement à chaque ouverture,
 * distribution des messages bruts `rtc.*` par type. Aucune dépendance : WebSocket natif.
 */
export type RawMessage = Record<string, unknown> & { type: string };
type Handler = (m: RawMessage) => void;

export class PhoneSignaling {
  private ws?: WebSocket;
  private handlers = new Map<string, Set<Handler>>();
  private retry = 500;
  private closedByUser = false;
  private timer?: number;
  status: 'connecting' | 'open' | 'closed' = 'closed';
  onStatus: (s: PhoneSignaling['status']) => void = () => {};
  /** Appelé à chaque ouverture : envoyer rtc.register. */
  onOpen: () => void = () => {};

  connect(): void {
    this.closedByUser = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.setStatus('connecting');
    const ws = new WebSocket(`${proto}://${location.host}/ws?kind=phone`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 500; this.setStatus('open'); this.onOpen(); };
    ws.onmessage = (e) => { try { const m = JSON.parse(String(e.data)) as RawMessage; this.dispatch(m); } catch { /* message illisible */ } };
    ws.onclose = () => { this.setStatus('closed'); if (this.closedByUser) return; this.timer = window.setTimeout(() => this.connect(), this.retry); this.retry = Math.min(this.retry * 2, 8000); };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }
  close(): void { this.closedByUser = true; if (this.timer) clearTimeout(this.timer); try { this.ws?.close(); } catch { /* ignore */ } this.ws = undefined; this.setStatus('closed'); }
  send(m: Record<string, unknown>): boolean { if (this.ws?.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(m)); return true; } return false; }
  on(type: string, h: Handler): () => void { if (!this.handlers.has(type)) this.handlers.set(type, new Set()); this.handlers.get(type)!.add(h); return () => { this.handlers.get(type)?.delete(h); }; }
  private dispatch(m: RawMessage) { for (const h of this.handlers.get(m.type) ?? []) h(m); }
  private setStatus(s: PhoneSignaling['status']) { this.status = s; this.onStatus(s); }
}

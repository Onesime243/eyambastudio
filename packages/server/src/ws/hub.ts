import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import type { AppContext } from '../context.js';
import type { AuthContext } from '../auth/users.js';
import type { WsServerMessage } from '@eyamba/shared';
import { PROTOCOL_VERSION } from '@eyamba/shared';
import { HttpError } from '../auth/users.js';

interface Client { ws: WebSocket; auth?: AuthContext; client: string; seen: Map<string, { rev: number; result?: unknown }>; alive: boolean; kind: 'operator' | 'output' | 'phone' | 'overlay' }

/**
 * Hub WebSocket : authentification par jeton, commandes avec accusé idempotent, diffusion des événements d'état,
 * snapshot à la connexion, ping/pong de survie. Les pages de sortie (/output) et incrustations reçoivent seulement l'état.
 */
export class WsHub {
  private wss = new WebSocketServer({ noServer: true });
  private clients = new Set<Client>();
  private pingTimer?: NodeJS.Timeout;
  /** Gestionnaires de messages bruts par type (ex. signalisation WebRTC `rtc.*`). */
  private rawHandlers = new Map<string, (client: Client, msg: Record<string, unknown>) => void>();

  constructor(private ctx: AppContext) {
    // Les clients non authentifiés (sorties, incrustations) ne reçoivent que les tranches publiques, en snapshot comme en événements.
    ctx.state.on('event', (ev) => this.broadcast({ type: 'event', name: ev.name, rev: ev.rev, payload: ev.payload, at: ev.at }, (c) => !!c.auth || WsHub.isPublicEvent(ev.name)));
    this.pingTimer = setInterval(() => {
      for (const c of this.clients) { if (!c.alive) { c.ws.terminate(); this.clients.delete(c); continue; } c.alive = false; try { c.ws.ping(); } catch { /* ignore */ } }
    }, 15000);
  }

  attach(server: HttpServer | HttpsServer, pathname = '/ws'): void {
    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://x');
      if (url.pathname !== pathname) return; // laisser d'autres gestionnaires (Vite) répondre
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, req));
    });
  }

  onRaw(type: string, handler: (client: Client, msg: Record<string, unknown>) => void): void { this.rawHandlers.set(type, handler); }

  private onConnection(ws: WebSocket, req: IncomingMessage) {
    const url = new URL(req.url ?? '/', 'http://x');
    const kind = (url.searchParams.get('kind') as Client['kind']) || 'operator';
    const client: Client = { ws, client: '', seen: new Map(), alive: true, kind };
    this.clients.add(client);
    ws.on('pong', () => { client.alive = true; });
    ws.on('close', () => this.clients.delete(client));
    ws.on('error', () => this.clients.delete(client));
    ws.on('message', (data) => { void this.onMessage(client, data.toString()); });
    this.send(client, { type: 'event', name: 'protocol', rev: this.ctx.state.rev, payload: { version: PROTOCOL_VERSION }, at: new Date().toISOString() });
  }

  private async onMessage(client: Client, raw: string) {
    let msg: Record<string, unknown> & { type?: string };
    try { msg = JSON.parse(raw); } catch { return this.send(client, { type: 'error', code: 'bad_json', message: 'Message illisible.' }); }
    if (msg.type === 'ping') return this.send(client, { type: 'pong', t: Number(msg.t) });
    if (msg.type === 'hello') {
      client.client = String(msg.client ?? '');
      if (typeof msg.token === 'string') client.auth = this.ctx.users.authenticate(msg.token);
      // Les pages de sortie et incrustations locales lisent l'état sans compte (elles tournent sur le poste de régie).
      this.send(client, { type: 'snapshot', rev: this.ctx.state.rev, state: this.publicSnapshot(client), at: new Date().toISOString() });
      return;
    }
    if (msg.type === 'cmd') return this.onCommand(client, msg as unknown as { id: string; name: string; payload: unknown; expectedRev?: number });
    const h = this.rawHandlers.get(String(msg.type));
    if (h) return h(client, msg);
    this.send(client, { type: 'error', code: 'unknown_type', message: `Type inconnu : ${String(msg.type)}` });
  }

  private async onCommand(client: Client, msg: { id: string; name: string; payload: unknown; expectedRev?: number }) {
    const rev0 = this.ctx.state.rev;
    const prior = client.seen.get(msg.id);
    if (prior) return this.send(client, { type: 'ack', id: msg.id, ok: true, rev: prior.rev, result: prior.result });
    const def = this.ctx.commands.get(msg.name);
    if (!def) return this.send(client, { type: 'ack', id: msg.id, ok: false, rev: rev0, error: { code: 'unknown_command', message: `Commande inconnue : ${msg.name}` } });
    if (!client.auth) return this.send(client, { type: 'ack', id: msg.id, ok: false, rev: rev0, error: { code: 'unauthenticated', message: 'Connexion requise.' } });
    if (def.permission && !client.auth.permissions.has(def.permission)) return this.send(client, { type: 'ack', id: msg.id, ok: false, rev: rev0, error: { code: 'forbidden', message: `Permission requise : ${def.permission}` } });
    if (msg.expectedRev !== undefined && msg.expectedRev !== rev0) return this.send(client, { type: 'ack', id: msg.id, ok: false, rev: rev0, error: { code: 'stale', message: 'État modifié entre-temps ; rechargez.' } });
    try {
      const result = await def.handler(msg.payload, { user: client.auth.user, permissions: client.auth.permissions });
      const rev = this.ctx.state.rev;
      client.seen.set(msg.id, { rev, result }); if (client.seen.size > 500) client.seen.delete(client.seen.keys().next().value as string);
      this.send(client, { type: 'ack', id: msg.id, ok: true, rev, result });
    } catch (e) {
      const err = e instanceof HttpError ? { code: e.code, message: e.message } : { code: 'error', message: (e as Error).message };
      this.ctx.log.warn(`commande ${msg.name} refusée`, err);
      this.send(client, { type: 'ack', id: msg.id, ok: false, rev: this.ctx.state.rev, error: err });
    }
  }

  /** Tranches visibles sans compte : strictement ce qu'il faut aux fenêtres de sortie et incrustations. */
  static readonly PUBLIC_SLICES = ['projection', 'themes', 'overlay', 'church', 'displays'];
  static isPublicEvent(name: string): boolean { return name === 'clock' || name === 'protocol' || (name.startsWith('state.') && WsHub.PUBLIC_SLICES.includes(name.slice(6))); }
  private publicSnapshot(client: Client): Record<string, unknown> {
    const snap = this.ctx.state.snapshot();
    if (client.auth) return snap;
    return Object.fromEntries(Object.entries(snap).filter(([k]) => WsHub.PUBLIC_SLICES.includes(k)));
  }

  send(client: Client, msg: WsServerMessage): void { if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(msg)); }
  broadcast(msg: WsServerMessage, filter?: (c: Client) => boolean): void {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.ws.readyState === WebSocket.OPEN && (!filter || filter(c))) c.ws.send(s);
  }
  /** Envoie à un client précis (signalisation). */
  sendRaw(client: Client, msg: Record<string, unknown>): void { if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(msg)); }
  get clientCount(): number { return this.clients.size; }
  close(): void { clearInterval(this.pingTimer); for (const c of this.clients) c.ws.close(); this.wss.close(); }
}
export type { Client as WsClient };

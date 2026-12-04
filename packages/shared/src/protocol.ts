/**
 * Contrat WebSocket Eyambastudio v1.
 * - Le client envoie des commandes avec un identifiant idempotent (`id`).
 * - Le serveur répond par un accusé (`ack`) portant le numéro de révision global.
 * - Les événements d'état portent aussi la révision ; après reconnexion, le client reçoit un `snapshot`.
 */
export const PROTOCOL_VERSION = 1;

export interface WsHello { type: 'hello'; token?: string; lastRev?: number; client: string }
export interface WsCommand<P = unknown> { type: 'cmd'; id: string; name: string; payload: P; expectedRev?: number }
export interface WsAck<R = unknown> { type: 'ack'; id: string; ok: true; rev: number; result?: R }
export interface WsNack { type: 'ack'; id: string; ok: false; rev: number; error: { code: string; message: string } }
export interface WsEvent<P = unknown> { type: 'event'; name: string; rev: number; payload: P; at: string }
export interface WsSnapshot { type: 'snapshot'; rev: number; state: Record<string, unknown>; at: string }
export interface WsPing { type: 'ping'; t: number }
export interface WsPong { type: 'pong'; t: number }
export type WsClientMessage = WsHello | WsCommand | WsPing;
export type WsServerMessage = WsAck | WsNack | WsEvent | WsSnapshot | WsPong | { type: 'error'; code: string; message: string };

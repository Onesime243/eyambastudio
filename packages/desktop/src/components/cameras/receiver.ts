import { useEffect, useState } from 'react';
import { wsClient } from '../../lib/ws.js';

/**
 * Récepteur WebRTC d'une source smartphone : s'abonne via le hub (`rtc.subscribe`), répond à l'offre du téléphone,
 * reçoit le média, et renégocie automatiquement (perte de signal, reconnexion WebSocket, échec ICE).
 * Qualité `full` pour la page #/camfeed (OBS), `preview` pour les tuiles de la vue Caméras.
 */
export type Quality = 'full' | 'preview';
export type ReceiverState = 'idle' | 'subscribing' | 'waiting' | 'connecting' | 'live' | 'lost' | 'ended' | 'auth' | 'error';
interface Callbacks { onStream(s: MediaStream | null): void; onState(s: ReceiverState, detail?: string): void }

export class CameraReceiver {
  private receiverId = crypto.randomUUID();
  private pc?: RTCPeerConnection;
  private iceServers: RTCIceServer[] = [];
  private pending: RTCIceCandidateInit[] = [];
  private remoteSet = false;
  private offs: (() => void)[] = [];
  private retryTimer?: number;
  private retry = 1000;
  private stopped = false;
  state: ReceiverState = 'idle';

  constructor(private sourceId: string, private quality: Quality, private cb: Callbacks) {}

  start(): void {
    this.stopped = false;
    const mine = (m: Record<string, unknown>) => m.receiverId === this.receiverId;
    this.offs.push(
      wsClient.onRaw('rtc.subscribed', (m) => { if (!mine(m)) return; this.iceServers = (m.iceServers as RTCIceServer[]) ?? []; this.set(m.online ? 'connecting' : 'waiting'); }),
      wsClient.onRaw('rtc.offer', (m) => { if (mine(m)) void this.onOffer(m.sdp as RTCSessionDescriptionInit); }),
      wsClient.onRaw('rtc.candidate', (m) => { if (mine(m)) void this.onCandidate(m.candidate as RTCIceCandidateInit | null); }),
      wsClient.onRaw('rtc.ended', (m) => { if (!mine(m)) return; const reason = String(m.reason); if (reason === 'revoked' || reason === 'deleted') this.end('ended'); else { this.closePc(); this.set('lost', reason); } }),
      wsClient.onRaw('rtc.error', (m) => { const code = String(m.code); if (code === 'unauthenticated') this.set('auth'); else if (code === 'unknown_source' || code === 'revoked') this.end('ended', code); }),
      wsClient.onStatus((s) => { if (s === 'open' && !this.stopped) this.subscribe(); }),
    );
    this.subscribe();
  }
  stop(): void {
    this.stopped = true; if (this.retryTimer) clearTimeout(this.retryTimer);
    wsClient.sendRaw({ type: 'rtc.unsubscribe', receiverId: this.receiverId });
    for (const o of this.offs) o(); this.offs = [];
    this.closePc(); this.set('idle');
  }
  private set(s: ReceiverState, detail?: string) { this.state = s; this.cb.onState(s, detail); }
  private end(s: ReceiverState, detail?: string) { this.closePc(); this.set(s, detail); }
  private subscribe() {
    if (this.stopped) return;
    if (wsClient.status !== 'open') { this.set('subscribing'); return; } // réessai à l'ouverture
    this.set('subscribing');
    wsClient.sendRaw({ type: 'rtc.subscribe', sourceId: this.sourceId, receiverId: this.receiverId, quality: this.quality });
  }
  /** Nouvel abonnement avec un identifiant neuf (après échec ICE) : le téléphone recrée une connexion. */
  private resubscribe() {
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      wsClient.sendRaw({ type: 'rtc.unsubscribe', receiverId: this.receiverId });
      this.receiverId = crypto.randomUUID(); this.subscribe();
      this.retry = Math.min(this.retry * 2, 8000);
    }, this.retry);
  }
  private closePc() { if (this.pc) { try { this.pc.close(); } catch { /* ignore */ } this.pc = undefined; } this.remoteSet = false; this.pending = []; this.cb.onStream(null); }
  private async onOffer(sdp: RTCSessionDescriptionInit) {
    this.closePc();
    const pc = new RTCPeerConnection({ iceServers: this.iceServers }); this.pc = pc;
    pc.ontrack = (e) => { const s = e.streams[0] ?? new MediaStream([e.track]); this.cb.onStream(s); };
    pc.onicecandidate = (e) => wsClient.sendRaw({ type: 'rtc.candidate', receiverId: this.receiverId, candidate: e.candidate ? e.candidate.toJSON() : null });
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'connected') { this.retry = 1000; this.set('live'); }
      else if (pc.connectionState === 'disconnected') this.set('lost', 'ice_disconnected');
      else if (pc.connectionState === 'failed') { this.set('lost', 'ice_failed'); this.resubscribe(); }
    };
    try {
      await pc.setRemoteDescription(sdp); this.remoteSet = true;
      for (const c of this.pending) await pc.addIceCandidate(c).catch(() => undefined); this.pending = [];
      const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
      wsClient.sendRaw({ type: 'rtc.answer', receiverId: this.receiverId, sdp: { type: answer.type, sdp: answer.sdp } });
      this.set('connecting');
    } catch (e) { this.set('error', (e as Error).message); this.resubscribe(); }
  }
  private async onCandidate(c: RTCIceCandidateInit | null) {
    if (!c || !this.pc) return;
    if (!this.remoteSet) { this.pending.push(c); return; }
    await this.pc.addIceCandidate(c).catch(() => undefined);
  }
}

/** Hook React : flux et état d'une source smartphone (abonnement tant que `enabled`). */
export function useCameraStream(sourceId: string | undefined, quality: Quality, enabled = true): { stream: MediaStream | null; state: ReceiverState; detail?: string } {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [st, setSt] = useState<{ state: ReceiverState; detail?: string }>({ state: 'idle' });
  useEffect(() => {
    if (!sourceId || !enabled) { setStream(null); setSt({ state: 'idle' }); return; }
    const r = new CameraReceiver(sourceId, quality, { onStream: setStream, onState: (state, detail) => setSt({ state, detail }) });
    r.start();
    return () => r.stop();
  }, [sourceId, quality, enabled]);
  return { stream, state: st.state, detail: st.detail };
}

/** Attache un MediaStream à un <video> (lecture automatique, silencieuse). */
export function attachStream(el: HTMLVideoElement | null, stream: MediaStream | null): void {
  if (!el) return;
  if (el.srcObject !== stream) el.srcObject = stream;
  if (stream) void el.play().catch(() => undefined);
}

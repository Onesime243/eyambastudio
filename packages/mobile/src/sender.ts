import type { PhoneSignaling, RawMessage } from './signaling.js';

/**
 * Émetteur WebRTC : une RTCPeerConnection par récepteur demandé par la régie (`rtc.subscribe`).
 * - qualité `full` : page #/camfeed (source OBS) → résolution native, débit plafonné selon le réglage ;
 * - qualité `preview` : tuile d'aperçu de la régie → résolution réduite (scaleResolutionDownBy) et débit faible.
 * Les contraintes passent par `RTCRtpSender.setParameters` (Safari iOS et Chrome Android), avec repli silencieux.
 */
export type Quality = 'full' | 'preview';
export interface SenderStats { width?: number; height?: number; fps?: number; bitrateKbps?: number; rttMs?: number; packetsLost?: number; receivers: number; connected: number }
interface Peer { pc: RTCPeerConnection; quality: Quality; pendingCandidates: RTCIceCandidateInit[]; remoteSet: boolean; lastBytes: number; lastAt: number }

export class CameraSender {
  private peers = new Map<string, Peer>();
  iceServers: RTCIceServer[] = [];
  /** Plafond de débit (kbit/s) pour la qualité pleine, selon le réglage choisi. */
  fullMaxKbps = 2500;
  onChange: () => void = () => {};
  private unsubscribers: (() => void)[] = [];

  constructor(private sig: PhoneSignaling, private auth: () => { token: string; sourceId: string } | undefined, private stream: () => MediaStream | undefined) {}

  attach(): void {
    this.unsubscribers.push(
      this.sig.on('rtc.subscribe', (m) => void this.onSubscribe(m)),
      this.sig.on('rtc.unsubscribe', (m) => this.closePeer(String(m.receiverId))),
      this.sig.on('rtc.answer', (m) => void this.onAnswer(m)),
      this.sig.on('rtc.candidate', (m) => void this.onCandidate(m)),
    );
  }
  detach(): void { for (const u of this.unsubscribers) u(); this.unsubscribers = []; this.closeAll(); }

  get count(): number { return this.peers.size; }
  get connectedCount(): number { let n = 0; for (const p of this.peers.values()) if (p.pc.connectionState === 'connected') n++; return n; }

  private send(m: Record<string, unknown>) { const a = this.auth(); if (!a) return; this.sig.send({ ...m, token: a.token, sourceId: a.sourceId }); }

  private async onSubscribe(m: RawMessage) {
    const receiverId = String(m.receiverId ?? ''); const quality: Quality = m.quality === 'preview' ? 'preview' : 'full';
    const stream = this.stream(); if (!receiverId || !stream) return;
    const existing = this.peers.get(receiverId);
    // Rejeu d'un abonnement après reconnexion : on garde une connexion encore vivante.
    if (existing && (existing.pc.connectionState === 'connected' || existing.pc.connectionState === 'connecting')) return;
    if (existing) this.closePeer(receiverId);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer: Peer = { pc, quality, pendingCandidates: [], remoteSet: false, lastBytes: 0, lastAt: 0 };
    this.peers.set(receiverId, peer);
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.onicecandidate = (e) => { this.send({ type: 'rtc.candidate', receiverId, candidate: e.candidate ? e.candidate.toJSON() : null }); };
    pc.onconnectionstatechange = () => { this.onChange(); if (pc.connectionState === 'failed') this.closePeer(receiverId); };
    try {
      await this.applyEncoding(pc, quality);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.send({ type: 'rtc.offer', receiverId, sdp: { type: offer.type, sdp: offer.sdp } });
    } catch (e) { console.warn('offre impossible', e); this.closePeer(receiverId); }
    this.onChange();
  }
  /** Contraintes d'encodage par qualité (setParameters ; ignoré si non pris en charge). */
  private async applyEncoding(pc: RTCPeerConnection, quality: Quality) {
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      try {
        const p = sender.getParameters();
        if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
        const enc = p.encodings[0];
        if (quality === 'preview') { enc.scaleResolutionDownBy = 3; enc.maxBitrate = 350_000; enc.maxFramerate = 15; }
        else { enc.scaleResolutionDownBy = 1; enc.maxBitrate = this.fullMaxKbps * 1000; }
        await sender.setParameters(p);
      } catch (e) { console.warn('setParameters non pris en charge', e); }
    }
  }
  private async onAnswer(m: RawMessage) {
    const peer = this.peers.get(String(m.receiverId)); if (!peer) return;
    const sdp = m.sdp as RTCSessionDescriptionInit;
    try {
      await peer.pc.setRemoteDescription(sdp); peer.remoteSet = true;
      for (const c of peer.pendingCandidates) await peer.pc.addIceCandidate(c).catch(() => undefined);
      peer.pendingCandidates = [];
    } catch (e) { console.warn('réponse SDP refusée', e); }
  }
  private async onCandidate(m: RawMessage) {
    const peer = this.peers.get(String(m.receiverId)); if (!peer) return;
    const c = m.candidate as RTCIceCandidateInit | null; if (!c) return;
    if (!peer.remoteSet) { peer.pendingCandidates.push(c); return; }
    await peer.pc.addIceCandidate(c).catch(() => undefined);
  }
  closePeer(receiverId: string): void { const p = this.peers.get(receiverId); if (!p) return; this.peers.delete(receiverId); try { p.pc.close(); } catch { /* ignore */ } this.onChange(); }
  closeAll(): void { for (const id of [...this.peers.keys()]) this.closePeer(id); }

  /** Remplace la piste vidéo (changement d'objectif) ou audio sur toutes les connexions, sans renégociation. */
  async replaceTrack(track: MediaStreamTrack): Promise<void> {
    for (const p of this.peers.values()) for (const s of p.pc.getSenders()) if (s.track?.kind === track.kind) await s.replaceTrack(track).catch(() => undefined);
  }
  /** Réapplique les plafonds de débit (changement de qualité pendant l'envoi). */
  async reapplyEncodings(): Promise<void> { for (const p of this.peers.values()) await this.applyEncoding(p.pc, p.quality); }

  /** Statistiques agrégées : résolution/fps de la connexion pleine qualité (sinon la meilleure), débit total, RTT max, pertes cumulées. */
  async collectStats(): Promise<SenderStats> {
    const out: SenderStats = { receivers: this.peers.size, connected: this.connectedCount };
    let totalKbps = 0; let rtt = 0; let lost = 0; let any = false;
    for (const peer of this.peers.values()) {
      if (peer.pc.connectionState !== 'connected') continue;
      let report: RTCStatsReport; try { report = await peer.pc.getStats(); } catch { continue; }
      const now = performance.now(); let bytes = 0;
      report.forEach((s: Record<string, unknown> & { type: string }) => {
        if (s.type === 'outbound-rtp' && (s.kind === 'video' || s.mediaType === 'video')) {
          bytes += Number(s.bytesSent ?? 0);
          const w = Number(s.frameWidth ?? 0), h = Number(s.frameHeight ?? 0), f = Number(s.framesPerSecond ?? 0);
          if (peer.quality === 'full' || !any) { if (w) out.width = w; if (h) out.height = h; if (f) out.fps = Math.round(f); }
        }
        if (s.type === 'candidate-pair' && (s.nominated === true || s.selected === true) && typeof s.currentRoundTripTime === 'number') rtt = Math.max(rtt, s.currentRoundTripTime * 1000);
        if (s.type === 'remote-inbound-rtp' && (s.kind === 'video' || s.mediaType === 'video')) lost += Number(s.packetsLost ?? 0);
      });
      if (peer.lastAt) { const dt = (now - peer.lastAt) / 1000; if (dt > 0 && bytes >= peer.lastBytes) totalKbps += ((bytes - peer.lastBytes) * 8) / 1000 / dt; }
      peer.lastBytes = bytes; peer.lastAt = now; any = true;
    }
    if (any) { out.bitrateKbps = Math.round(totalKbps); out.rttMs = Math.round(rtt); out.packetsLost = lost; }
    return out;
  }
}

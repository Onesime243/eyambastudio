import type { DestinationState, StreamDestination, StreamPlatform } from '@eyamba/shared';
import { useSlice } from '../../lib/store.js';

/** Types des tranches `broadcast` / `destinations` publiées par le module serveur (miroir de manager.ts). */
export interface DestinationView extends StreamDestination { portraitOffsetX: number; position: number; simulated: boolean; rehearsal: boolean; createdAt: string; updatedAt: string }
export interface BroadcastSlice {
  active: boolean; rehearsal: boolean; sessionId: string | null; startedAt: string | null; serviceId: string | null;
  sending: number; running: number; simulated: boolean;
  ingest: { enabled: boolean; listening: boolean; url: string; streamPath: string; hasKey: boolean; publishing: boolean; publisher: { ip: string; since: string; width: number; height: number; fps: number } | null; error: string | null };
  ffmpeg: { available: boolean; version: string | null; path: string | null; encoders: string[]; error: string | null; checkedAt: string };
  relayMode: 'ffmpeg' | 'simulated' | 'unavailable'; portraitEncoder: string;
  estimatedUplinkKbps: number; uplinkWarnAboveKbps: number; maxAttempts: number;
}
export interface PlatformDefaults { orientation: 'landscape' | 'portrait'; profile: StreamDestination['profile']; rtmpUrl: string; note: string }
export interface SessionView { id: string; serviceId: string | null; startedAt: string; endedAt: string | null; rehearsal: boolean; startedBy: string | null; runs: RunView[] }
export interface RunView { id: string; destinationId: string; destinationLabel: string; platform: StreamPlatform | null; orientation: 'landscape' | 'portrait' | null; startedAt: string; endedAt: string | null; finalState: DestinationState; errors: string[]; reconnects: number; stats: { bitrateKbps?: number; droppedFrames?: number; durationSec?: number; simulated?: boolean } }

export const PLATFORMS: StreamPlatform[] = ['youtube', 'facebook', 'tiktok', 'instagram', 'custom'];

export function useBroadcast(): { broadcast: BroadcastSlice | undefined; destinations: DestinationView[] } {
  return { broadcast: useSlice<BroadcastSlice>('broadcast'), destinations: useSlice<DestinationView[]>('destinations') ?? [] };
}

/** Badge d'état : toujours un symbole + un texte (jamais la couleur seule). */
export function stateBadge(state: DestinationState, rehearsal: boolean): { kind: '' | 'ok' | 'warn' | 'err' | 'live' | 'info' | 'sim'; symbol: string; key: string } {
  switch (state) {
    case 'unconfigured': return { kind: '', symbol: '○', key: 'broadcast.state.unconfigured' };
    case 'ready': return { kind: 'info', symbol: '◌', key: 'broadcast.state.ready' };
    case 'connecting': return { kind: 'warn', symbol: '…', key: 'broadcast.state.connecting' };
    case 'sending': return rehearsal ? { kind: 'sim', symbol: '▲', key: 'broadcast.state.sending.rehearsal' } : { kind: 'ok', symbol: '▲', key: 'broadcast.state.sending' };
    case 'live_confirmed': return { kind: 'live', symbol: '●', key: 'broadcast.state.live_confirmed' };
    case 'error': return { kind: 'err', symbol: '✖', key: 'broadcast.state.error' };
    case 'reconnecting': return { kind: 'warn', symbol: '↻', key: 'broadcast.state.reconnecting' };
    case 'stopped': default: return { kind: '', symbol: '■', key: 'broadcast.state.stopped' };
  }
}
export const isFailing = (s: DestinationState) => s === 'error' || s === 'reconnecting';
export const isRunning = (s: DestinationState) => s === 'connecting' || s === 'sending' || s === 'live_confirmed' || s === 'error' || s === 'reconnecting';
export const configured = (d: DestinationView) => !!d.rtmpUrl && d.hasKey;

export function fmtMbps(kbps: number): string { return (kbps / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 }); }
export function fmtDuration(sec: number | undefined): string { const s = Math.max(0, Math.round(sec ?? 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60; return h ? `${h}h${String(m).padStart(2, '0')}m${String(r).padStart(2, '0')}s` : `${m}m${String(r).padStart(2, '0')}s`; }
export function fmtDate(iso: string | null | undefined): string { if (!iso) return '—'; try { return new Date(iso).toLocaleString(); } catch { return iso; } }

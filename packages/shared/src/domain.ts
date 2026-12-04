import type { Role } from './roles.js';
import type { DisplayRole } from './projection.js';

export interface UserPublic { id: string; username: string; displayName: string; roles: Role[]; createdAt: string; disabled: boolean }
export interface Church { id: string; name: string; timezone: string; locale: 'fr' | 'en'; logoAssetId?: string | null; primaryColor?: string }

export type ServiceStatus = 'draft' | 'ready' | 'live' | 'done';
export interface Service { id: string; title: string; startsAt: string; status: ServiceStatus; notes?: string; templateId?: string | null; createdAt: string; updatedAt: string }
export type ServiceItemType = 'song' | 'verse' | 'media' | 'announcement' | 'freetext' | 'countdown' | 'blank' | 'logo' | 'scene';
export interface ServiceItem { id: string; serviceId: string; position: number; type: ServiceItemType; title: string; payload: Record<string, unknown>; durationSec?: number | null; notes?: string | null; state: 'pending' | 'current' | 'done' }

export interface BibleEditionManifest {
  id: string; language: string; variant?: string; title: string; abbreviation: string;
  canon: 'protestant' | 'catholic' | 'orthodox' | 'other'; source: string; license: string; attribution: string;
  projectionAllowed: boolean | 'unknown'; broadcastAllowed: boolean | 'unknown'; offlineAllowed: boolean | 'unknown';
  verifiedAt?: string; status: 'installed' | 'not_installed' | 'to_verify' | 'blocked'; notes?: string; installedAt?: string; verseCount?: number;
}
export interface Verse { editionId: string; bookId: string; chapter: number; verse: number; text: string }
export interface VerseRef { bookId: string; chapter: number; verseStart: number; verseEnd?: number }

export interface Song { id: string; title: string; author?: string | null; language: string; tags: string[]; key?: string | null; copyright?: string | null; licenseNumber?: string | null; rightsStatus: 'original' | 'public_domain' | 'licensed' | 'unknown'; createdAt: string; updatedAt: string }
export interface SongSection { id: string; songId: string; label: string; kind: 'verse' | 'chorus' | 'bridge' | 'pre' | 'tag' | 'intro' | 'outro' | 'other'; position: number; lines: string[] }
export interface SongArrangement { id: string; songId: string; name: string; order: string[] }

export interface MediaAsset { id: string; kind: 'image' | 'video' | 'audio' | 'other'; filename: string; path: string; mime: string; sizeBytes: number; width?: number | null; height?: number | null; durationSec?: number | null; createdAt: string }

export interface Display { id: string; label: string; bounds: { x: number; y: number; width: number; height: number }; scaleFactor: number; internal: boolean; role: DisplayRole; connected: boolean; lastSeenAt: string }

export type CameraSourceKind = 'phone' | 'usb' | 'capture' | 'ip' | 'screen' | 'file';
export interface CameraSource { id: string; label: string; kind: CameraSourceKind; status: 'offline' | 'connecting' | 'online' | 'degraded' | 'revoked'; stats?: { width?: number; height?: number; fps?: number; bitrateKbps?: number; rttMs?: number; battery?: number | null; packetsLost?: number }; approvedAt?: string | null; lastSeenAt?: string }
export interface PairingSession { id: string; code: string; createdAt: string; expiresAt: string; state: 'waiting' | 'pending_approval' | 'approved' | 'rejected' | 'expired' | 'revoked'; sourceId?: string | null; deviceInfo?: Record<string, unknown> }

export interface Scene { id: string; name: string; preset?: 'wide' | 'preacher' | 'choir' | 'split' | 'bible' | 'lyrics' | 'announcement' | 'waiting' | null; sources: SceneSource[] }
export interface SceneSource { id: string; sceneId: string; name: string; kind: string; enabled: boolean; settings: Record<string, unknown> }
export interface AudioChannel { id: string; name: string; muted: boolean; gainDb: number; levelDb?: number; delayMs: number; limiter: boolean }

export type StreamPlatform = 'youtube' | 'facebook' | 'tiktok' | 'instagram' | 'custom';
export type DestinationState = 'unconfigured' | 'ready' | 'connecting' | 'sending' | 'live_confirmed' | 'error' | 'reconnecting' | 'stopped';
export interface StreamDestination { id: string; label: string; platform: StreamPlatform; orientation: 'landscape' | 'portrait'; profile: { width: number; height: number; fps: number; videoKbps: number; audioKbps: number; codec: 'h264'; audioCodec: 'aac' }; rtmpUrl: string; hasKey: boolean; enabled: boolean; state: DestinationState; lastError?: string | null; stats?: { bitrateKbps?: number; droppedFrames?: number; durationSec?: number; reconnects?: number } }
export interface BroadcastSession { id: string; serviceId?: string | null; startedAt: string; endedAt?: string | null; rehearsal: boolean }
export interface DestinationRun { id: string; broadcastId: string; destinationId: string; startedAt: string; endedAt?: string | null; finalState: DestinationState; errors: string[]; reconnects: number }
export interface Recording { id: string; serviceId?: string | null; path: string; startedAt: string; endedAt?: string | null; sizeBytes?: number | null; status: 'recording' | 'stopped' | 'remuxing' | 'done' | 'error'; container: 'mkv' | 'mp4'; chapters: { at: string; label: string }[] }
export interface AuditEvent { id: string; at: string; userId?: string | null; action: string; target?: string | null; details?: Record<string, unknown> | null }

export interface EngineStatus { engine: 'obs' | 'simulated'; connected: boolean; simulated: boolean; version?: string; studioMode?: boolean; programScene?: string; previewScene?: string; recording: boolean; streaming: boolean; stats?: { cpu?: number; fps?: number; droppedFrames?: number; memoryMb?: number } ; lastError?: string | null }

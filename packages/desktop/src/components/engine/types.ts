import type { AudioChannel, Recording, Scene } from '@eyamba/shared';

/** Formes des tranches d'état publiées par les modules engine et recordings (miroir côté UI). */
export interface ScenesState { list: Scene[]; program?: string; preview?: string; transition: { kind: 'cut' | 'fade'; durationMs: number }; studioMode: boolean }
export interface AudioChannelState extends AudioChannel { engineRef: string; inLive: boolean; delayApplied: boolean; limiterApplied: boolean; liveMixApplied: boolean; notes: string[] }
export interface FfmpegInfo { available: boolean; path?: string; version?: string; checkedAt: string }
export interface RecordingView extends Recording { note?: string | null; durationSec?: number | null; mp4Path?: string | null; sceneLog?: { at: string; scene: string; userId?: string | null }[] }
export interface RecordingState { active: boolean; current: RecordingView | null; ffmpeg: FfmpegInfo }
export interface DiskState { freeBytes: number; totalBytes: number; path: string; warning: boolean; blocked: boolean; checkedAt: string }
export interface EngineSettings { kind: 'obs' | 'simulated'; host: string; port: number; autoConnect: boolean; hasPassword: boolean; simulatedAllowed: boolean }
export interface RecordingSettings { directory: string; format: 'mkv'; quality: 'high' | 'medium' | 'low'; remuxToMp4: boolean; ffmpegPath: string | null; ffmpeg: FfmpegInfo; disk: DiskState }

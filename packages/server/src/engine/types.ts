import { EventEmitter } from 'node:events';
import type { EngineStatus, Scene } from '@eyamba/shared';

/**
 * Abstraction du moteur média (OBS via obs-websocket v5, ou adaptateur simulé en mode développeur).
 * Les modules (engine, recordings, broadcasts) ne parlent jamais directement à OBS : ils passent par cette interface.
 */
export type ScenePreset = NonNullable<Scene['preset']>;
export type TransitionKind = 'cut' | 'fade';

export interface EngineScene { name: string; preset?: ScenePreset | null }
export interface EngineInput { name: string; kind: string; muted: boolean; volumeDb: number }
export interface EngineStats { cpu?: number; fps?: number; droppedFrames?: number; memoryMb?: number; freeDiskMb?: number }
/** Résultat d'une opération « au mieux » : appliquée dans le moteur, ou seulement mémorisée avec une raison. */
export interface Applied { applied: boolean; note?: string }

export type EngineEvent =
  | { type: 'connection'; connected: boolean; error?: string | null }
  | { type: 'sceneChanged'; program: string }
  | { type: 'previewChanged'; preview: string }
  | { type: 'sceneListChanged' }
  | { type: 'inputListChanged' }
  | { type: 'inputMuteChanged'; name: string; muted: boolean }
  | { type: 'inputVolumeChanged'; name: string; volumeDb: number }
  | { type: 'recordState'; active: boolean; path?: string | null }
  | { type: 'streamState'; active: boolean; reconnecting?: boolean }
  | { type: 'volumeMeters'; levels: Record<string, number> }  // nom d'entrée → niveau crête en dB (≤ 0)
  | { type: 'exit' };

export interface MediaEngine {
  readonly kind: 'obs' | 'simulated';
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  status(): EngineStatus;
  listScenes(): Promise<EngineScene[]>;
  createScene(name: string): Promise<void>;
  setProgramScene(name: string): Promise<void>;
  setPreviewScene(name: string): Promise<void>;
  setStudioMode(enabled: boolean): Promise<void>;
  /** Règle la transition courante (type + durée) et déclenche le passage Preview → Programme si `take` est vrai. */
  transition(kind: TransitionKind, durationMs: number, take?: boolean): Promise<void>;
  listInputs(): Promise<EngineInput[]>;
  setInputMute(name: string, muted: boolean): Promise<void>;
  setInputVolume(name: string, db: number): Promise<void>;
  setInputDelay(name: string, delayMs: number): Promise<Applied>;
  setInputLimiter(name: string, on: boolean): Promise<Applied>;
  /** Mix distinct pour le direct : piste 2 d'OBS (la piste 1 reste l'enregistrement). */
  setInputLiveMix(name: string, inLive: boolean): Promise<Applied>;
  /** Abonnement aux vumètres (niveaux dB) ; renvoie la fonction de désabonnement. */
  onVolumeMeters(handler: (levels: Record<string, number>) => void): () => void;
  startRecord(opts?: { filenameBase?: string }): Promise<void>;
  /** Arrête l'enregistrement et renvoie le chemin réel du fichier produit. */
  stopRecord(): Promise<{ outputPath: string }>;
  startStream(): Promise<void>;
  stopStream(): Promise<void>;
  setRecordDirectory(dir: string): Promise<Applied>;
  setRecordFormat(format: 'mkv' | 'mp4'): Promise<Applied>;
  createBrowserSource(sceneName: string, name: string, url: string, width: number, height: number): Promise<{ created: boolean }>;
  /** Crée les sources navigateur d'incrustation (paroles, bandeau, logo) et une source par caméra, si elles manquent. */
  ensureOverlaySources(httpUrl: string, cameras: { id: string; label: string }[]): Promise<{ created: string[]; existing: string[] }>;
  getStats(): Promise<EngineStats>;
  on(handler: (ev: EngineEvent) => void): () => void;
}

/** Socle commun : émission d'événements typés. */
export abstract class BaseEngine implements Partial<MediaEngine> {
  protected emitter = new EventEmitter();
  on(handler: (ev: EngineEvent) => void): () => void { this.emitter.on('event', handler); return () => { this.emitter.off('event', handler); }; }
  onVolumeMeters(handler: (levels: Record<string, number>) => void): () => void { return this.on((ev) => { if (ev.type === 'volumeMeters') handler(ev.levels); }); }
  protected emit(ev: EngineEvent): void { this.emitter.emit('event', ev); }
}

/** Scènes recommandées par le cahier des charges (nom affiché → préréglage). */
export const PRESET_SCENES: { name: string; preset: ScenePreset }[] = [
  { name: 'Plan large', preset: 'wide' },
  { name: 'Prédicateur', preset: 'preacher' },
  { name: 'Chorale', preset: 'choir' },
  { name: 'Écran partagé', preset: 'split' },
  { name: 'Bible plein écran', preset: 'bible' },
  { name: 'Paroles incrustées', preset: 'lyrics' },
  { name: 'Annonce', preset: 'announcement' },
  { name: 'Attente', preset: 'waiting' },
];

/** Devine le préréglage d'une scène d'après son nom (tolérant aux accents et à la casse). */
export function guessPreset(name: string): ScenePreset | null {
  const n = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/plan large|wide/.test(n)) return 'wide';
  if (/predicateur|preacher|pasteur/.test(n)) return 'preacher';
  if (/chorale|choir/.test(n)) return 'choir';
  if (/partage|split/.test(n)) return 'split';
  if (/bible/.test(n)) return 'bible';
  if (/paroles|lyrics/.test(n)) return 'lyrics';
  if (/annonce|announcement/.test(n)) return 'announcement';
  if (/attente|waiting|starting|pause/.test(n)) return 'waiting';
  return null;
}

/** Noms des sources navigateur d'incrustation créées dans le moteur (cf. docs/obs_et_enregistrement.md). */
export const OVERLAY_SOURCES: { name: string; path: string }[] = [
  { name: 'Eyamba – Paroles', path: '/#/overlay/lyrics' },
  { name: 'Eyamba – Bandeau', path: '/#/overlay/lowerthird' },
  { name: 'Eyamba – Logo', path: '/#/overlay/logo' },
];
export const cameraSourceName = (label: string): string => `Eyamba – Caméra ${label}`;

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { EngineStatus } from '@eyamba/shared';
import { BaseEngine, PRESET_SCENES, OVERLAY_SOURCES, cameraSourceName, guessPreset, type Applied, type EngineInput, type EngineScene, type EngineStats, type MediaEngine, type TransitionKind } from './types.js';

interface SimInput extends EngineInput { delayMs: number; limiter: boolean; liveMix: boolean; browser?: { scene: string; url: string; width: number; height: number } }

/**
 * Moteur simulé (mode développeur uniquement) : tout est en mémoire, étiqueté `simulated: true`.
 * L'enregistrement écrit réellement un fichier .mkv factice qui grossit (quelques Ko toutes les 2 s) pour exercer
 * la chaîne enregistrement → taille → remux → journal, sans OBS ni FFmpeg.
 */
export class SimulatedEngine extends BaseEngine implements MediaEngine {
  readonly kind = 'simulated' as const;
  private connected = false;
  private scenes: EngineScene[] = PRESET_SCENES.map((s) => ({ ...s }));
  private program = 'Attente';
  private preview = 'Plan large';
  private studioMode = true;
  private transitionKind: TransitionKind = 'cut';
  private transitionMs = 300;
  private inputs: SimInput[] = [
    { name: 'Console de mixage', kind: 'wasapi_input_capture', muted: false, volumeDb: 0, delayMs: 0, limiter: true, liveMix: true },
    { name: 'Micro ambiance', kind: 'wasapi_input_capture', muted: false, volumeDb: -12, delayMs: 0, limiter: true, liveMix: false },
    { name: 'Téléphone', kind: 'browser_source', muted: true, volumeDb: -6, delayMs: 0, limiter: false, liveMix: false },
  ];
  private meterTimer?: NodeJS.Timeout;
  private recordTimer?: NodeJS.Timeout;
  private recordPath: string | null = null;
  private recordDir: string;
  private recordFormat: 'mkv' | 'mp4' = 'mkv';
  private streaming = false;
  private startedAt = Date.now();
  private phase = 0;

  constructor(recordDir: string) { super(); this.recordDir = recordDir; }

  async connect(): Promise<void> {
    if (this.connected) return;
    this.connected = true; this.startedAt = Date.now();
    // Vumètres animés : 20 fois par seconde côté moteur (le module throttle à 10/s pour les clients).
    this.meterTimer = setInterval(() => this.tickMeters(), 50); this.meterTimer.unref();
    this.emit({ type: 'connection', connected: true });
  }
  async disconnect(): Promise<void> {
    if (!this.connected) return;
    if (this.recordPath) await this.stopRecord();
    this.connected = false; this.streaming = false;
    if (this.meterTimer) clearInterval(this.meterTimer); this.meterTimer = undefined;
    this.emit({ type: 'connection', connected: false });
  }
  private requireConnected(): void { if (!this.connected) throw new Error('Moteur simulé non connecté.'); }

  private tickMeters(): void {
    this.phase += 0.08;
    const levels: Record<string, number> = {};
    for (const [i, inp] of this.inputs.entries()) {
      if (inp.muted) { levels[inp.name] = -60; continue; }
      // Courbe pseudo-musicale : porteuse lente + jitter, plafonnée par le gain et le limiteur.
      const base = -22 + 14 * Math.sin(this.phase + i * 1.7) + (Math.random() * 6 - 3);
      let lvl = base + inp.volumeDb;
      if (inp.limiter) lvl = Math.min(lvl, -3);
      levels[inp.name] = Math.max(-60, Math.min(0, lvl));
    }
    this.emit({ type: 'volumeMeters', levels });
  }

  status(): EngineStatus {
    return { engine: 'simulated', simulated: true, connected: this.connected, version: 'Simulateur Eyambastudio 1.0', studioMode: this.studioMode, programScene: this.program, previewScene: this.preview, recording: !!this.recordPath, streaming: this.streaming, stats: this.connected ? this.fakeStats() : undefined, lastError: null };
  }
  private fakeStats(): EngineStats { const up = (Date.now() - this.startedAt) / 1000; return { cpu: Math.round(80 + 40 * Math.sin(up / 7)) / 10, fps: 30, droppedFrames: 0, memoryMb: 412 }; }

  async listScenes(): Promise<EngineScene[]> { return this.scenes.map((s) => ({ ...s })); }
  async createScene(name: string): Promise<void> { this.requireConnected(); if (!this.scenes.some((s) => s.name === name)) { this.scenes.push({ name, preset: guessPreset(name) }); this.emit({ type: 'sceneListChanged' }); } }
  private requireScene(name: string): void { if (!this.scenes.some((s) => s.name === name)) throw new Error(`Scène inconnue dans le moteur : ${name}`); }
  async setProgramScene(name: string): Promise<void> { this.requireConnected(); this.requireScene(name); if (this.program !== name) { this.program = name; this.emit({ type: 'sceneChanged', program: name }); } }
  async setPreviewScene(name: string): Promise<void> { this.requireConnected(); this.requireScene(name); if (this.preview !== name) { this.preview = name; this.emit({ type: 'previewChanged', preview: name }); } }
  async setStudioMode(enabled: boolean): Promise<void> { this.requireConnected(); this.studioMode = enabled; }
  async transition(kind: TransitionKind, durationMs: number, take = false): Promise<void> {
    this.requireConnected(); this.transitionKind = kind; this.transitionMs = Math.max(0, Math.min(5000, durationMs));
    if (!take) return;
    // Mode studio : Preview → Programme (l'ancien programme devient la preview, comme OBS « swap »).
    const next = this.preview; const prev = this.program;
    if (kind === 'fade' && this.transitionMs > 0) await new Promise((r) => setTimeout(r, Math.min(this.transitionMs, 50)));
    if (next !== prev) { this.program = next; this.preview = prev; this.emit({ type: 'sceneChanged', program: next }); this.emit({ type: 'previewChanged', preview: prev }); }
  }
  get currentTransition(): { kind: TransitionKind; durationMs: number } { return { kind: this.transitionKind, durationMs: this.transitionMs }; }

  async listInputs(): Promise<EngineInput[]> { return this.inputs.filter((i) => !i.browser).map(({ name, kind, muted, volumeDb }) => ({ name, kind, muted, volumeDb })); }
  private input(name: string): SimInput { const i = this.inputs.find((x) => x.name === name); if (!i) throw new Error(`Entrée audio inconnue : ${name}`); return i; }
  async setInputMute(name: string, muted: boolean): Promise<void> { this.requireConnected(); const i = this.input(name); i.muted = muted; this.emit({ type: 'inputMuteChanged', name, muted }); }
  async setInputVolume(name: string, db: number): Promise<void> { this.requireConnected(); const i = this.input(name); i.volumeDb = Math.max(-100, Math.min(26, db)); this.emit({ type: 'inputVolumeChanged', name, volumeDb: i.volumeDb }); }
  async setInputDelay(name: string, delayMs: number): Promise<Applied> { this.requireConnected(); this.input(name).delayMs = delayMs; return { applied: true, note: 'simulé' }; }
  async setInputLimiter(name: string, on: boolean): Promise<Applied> { this.requireConnected(); this.input(name).limiter = on; return { applied: true, note: 'simulé' }; }
  async setInputLiveMix(name: string, inLive: boolean): Promise<Applied> { this.requireConnected(); this.input(name).liveMix = inLive; return { applied: true, note: 'simulé' }; }

  async startRecord(opts: { filenameBase?: string } = {}): Promise<void> {
    this.requireConnected();
    if (this.recordPath) throw new Error('Un enregistrement est déjà en cours.');
    fs.mkdirSync(this.recordDir, { recursive: true });
    const base = opts.filenameBase ?? `Culte_${new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '')}`;
    const file = path.join(this.recordDir, `${base}.${this.recordFormat}`);
    // En-tête EBML/Matroska minimal (identifie le fichier comme MKV factice), puis blocs aléatoires toutes les 2 s.
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('EyambastudioSimulatedRecording\n')]));
    this.recordPath = file;
    this.recordTimer = setInterval(() => { try { if (this.recordPath) fs.appendFileSync(this.recordPath, randomBytes(4096)); } catch { /* disque plein ou fichier déplacé : ignoré en simulation */ } }, 2000);
    this.recordTimer.unref();
    this.emit({ type: 'recordState', active: true, path: file });
  }
  async stopRecord(): Promise<{ outputPath: string }> {
    const p = this.recordPath; if (!p) throw new Error('Aucun enregistrement en cours.');
    if (this.recordTimer) clearInterval(this.recordTimer); this.recordTimer = undefined;
    try { fs.appendFileSync(p, randomBytes(2048)); } catch { /* ignoré */ }
    this.recordPath = null;
    this.emit({ type: 'recordState', active: false, path: p });
    return { outputPath: p };
  }
  async startStream(): Promise<void> { this.requireConnected(); this.streaming = true; this.emit({ type: 'streamState', active: true }); }
  async stopStream(): Promise<void> { this.streaming = false; this.emit({ type: 'streamState', active: false }); }
  async setRecordDirectory(dir: string): Promise<Applied> { this.recordDir = dir; return { applied: true }; }
  async setRecordFormat(format: 'mkv' | 'mp4'): Promise<Applied> { this.recordFormat = format; return { applied: true }; }

  async createBrowserSource(sceneName: string, name: string, url: string, width: number, height: number): Promise<{ created: boolean }> {
    this.requireConnected(); this.requireScene(sceneName);
    if (this.inputs.some((i) => i.name === name)) return { created: false };
    this.inputs.push({ name, kind: 'browser_source', muted: true, volumeDb: 0, delayMs: 0, limiter: false, liveMix: false, browser: { scene: sceneName, url, width, height } });
    return { created: true };
  }
  async ensureOverlaySources(httpUrl: string, cameras: { id: string; label: string }[]): Promise<{ created: string[]; existing: string[] }> {
    const created: string[] = []; const existing: string[] = [];
    const lyricsScene = this.scenes.find((s) => s.preset === 'lyrics')?.name ?? this.scenes[0].name;
    for (const o of OVERLAY_SOURCES) { const r = await this.createBrowserSource(lyricsScene, o.name, `${httpUrl}${o.path}`, 1920, 1080); (r.created ? created : existing).push(o.name); }
    for (const c of cameras) { const n = cameraSourceName(c.label); const r = await this.createBrowserSource(this.scenes[0].name, n, `${httpUrl}/#/camfeed/${encodeURIComponent(c.id)}`, 1920, 1080); (r.created ? created : existing).push(n); }
    return { created, existing };
  }
  /** Sources navigateur créées (pour les tests et l'inspection). */
  browserSources(): { name: string; scene: string; url: string }[] { return this.inputs.filter((i) => i.browser).map((i) => ({ name: i.name, scene: i.browser!.scene, url: i.browser!.url })); }
  async getStats(): Promise<EngineStats> { return this.fakeStats(); }
}

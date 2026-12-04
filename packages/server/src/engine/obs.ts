import OBSWebSocket, { EventSubscription, OBSWebSocketError } from 'obs-websocket-js';
import type { EngineStatus } from '@eyamba/shared';
import type { Logger } from '../log.js';
import { BaseEngine, OVERLAY_SOURCES, cameraSourceName, guessPreset, type Applied, type EngineInput, type EngineScene, type EngineStats, type MediaEngine, type TransitionKind } from './types.js';

export interface ObsEngineOptions {
  host: string; port: number;
  /** Lecture du mot de passe à chaque tentative (coffre) : jamais conservé en clair dans l'objet. */
  getPassword: () => string | undefined;
  log: Logger;
}

type Json = Record<string, string | number | boolean>;
const DELAY_FILTER = 'Eyamba – Délai audio';
const LIMITER_FILTER = 'Eyamba – Limiteur';
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const mulToDb = (mul: number): number => (mul <= 0 ? -60 : Math.max(-60, Math.min(0, 20 * Math.log10(mul))));

/**
 * Adaptateur OBS Studio (≥ 30) via obs-websocket v5 : reconnexion automatique à backoff borné, mot de passe lu dans le
 * coffre, `lastError` lisible pour l'UI. Chaque méthode traduit une intention de régie en requêtes obs-websocket.
 */
export class ObsEngine extends BaseEngine implements MediaEngine {
  readonly kind = 'obs' as const;
  private obs = new OBSWebSocket();
  private connected = false;
  private wantConnected = false;
  private attempt = 0;
  private retryTimer?: NodeJS.Timeout;
  private version?: string;
  private studioMode = false;
  private program?: string;
  private preview?: string;
  private recording = false;
  private streaming = false;
  private stats?: EngineStats;
  private lastError: string | null = null;
  private transitionMs = 300;

  constructor(private opts: ObsEngineOptions) {
    super();
    const o = this.obs;
    o.on('ConnectionClosed', (err) => this.onClosed(err));
    o.on('ConnectionError', (err) => { this.lastError = this.describe(err); });
    o.on('CurrentProgramSceneChanged', (d) => { this.program = d.sceneName; this.emit({ type: 'sceneChanged', program: d.sceneName }); });
    o.on('CurrentPreviewSceneChanged', (d) => { this.preview = d.sceneName; this.emit({ type: 'previewChanged', preview: d.sceneName }); });
    o.on('StudioModeStateChanged', (d) => { this.studioMode = d.studioModeEnabled; });
    o.on('SceneListChanged', () => this.emit({ type: 'sceneListChanged' }));
    o.on('SceneCreated', () => this.emit({ type: 'sceneListChanged' }));
    o.on('SceneRemoved', () => this.emit({ type: 'sceneListChanged' }));
    o.on('SceneNameChanged', () => this.emit({ type: 'sceneListChanged' }));
    o.on('InputCreated', () => this.emit({ type: 'inputListChanged' }));
    o.on('InputRemoved', () => this.emit({ type: 'inputListChanged' }));
    o.on('InputNameChanged', () => this.emit({ type: 'inputListChanged' }));
    o.on('InputMuteStateChanged', (d) => this.emit({ type: 'inputMuteChanged', name: d.inputName, muted: d.inputMuted }));
    o.on('InputVolumeChanged', (d) => this.emit({ type: 'inputVolumeChanged', name: d.inputName, volumeDb: d.inputVolumeDb }));
    o.on('RecordStateChanged', (d) => { this.recording = d.outputActive; if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED' || d.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') this.emit({ type: 'recordState', active: d.outputActive, path: d.outputPath ?? null }); });
    o.on('StreamStateChanged', (d) => { this.streaming = d.outputActive; this.emit({ type: 'streamState', active: d.outputActive, reconnecting: d.outputState === 'OBS_WEBSOCKET_OUTPUT_RECONNECTING' }); });
    o.on('InputVolumeMeters', (d) => {
      const levels: Record<string, number> = {};
      for (const inp of d.inputs as { inputName: string; inputLevelsMul: number[][] }[]) {
        // inputLevelsMul : par canal [magnitude, crête, crête d'entrée] ; on retient la crête maximale (post-fader).
        const peak = Math.max(0, ...inp.inputLevelsMul.map((c) => c[1] ?? 0));
        levels[inp.inputName] = inp.inputLevelsMul.length ? mulToDb(peak) : -60;
      }
      this.emit({ type: 'volumeMeters', levels });
    });
    o.on('ExitStarted', () => { this.lastError = 'OBS est en train de se fermer.'; this.emit({ type: 'exit' }); });
  }

  get url(): string { return `ws://${this.opts.host}:${this.opts.port}`; }
  private describe(err: unknown): string {
    const e = err as OBSWebSocketError | Error | undefined;
    const code = (e as OBSWebSocketError)?.code;
    if (code === 4009) return 'Mot de passe obs-websocket refusé.';
    if (code === 4008) return 'Authentification obs-websocket requise : renseignez le mot de passe.';
    if (code === 4010 || code === 4011) return 'Version du protocole obs-websocket incompatible (version 5 requise).';
    const msg = e?.message ?? '';
    if (!msg || /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT|closed|socket/i.test(msg)) return `OBS injoignable sur ${this.url}`;
    return msg;
  }

  async connect(): Promise<void> {
    this.wantConnected = true;
    if (this.connected) return;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = undefined; }
    try {
      const hello = await this.obs.connect(this.url, this.opts.getPassword(), { rpcVersion: 1, eventSubscriptions: EventSubscription.All | EventSubscription.InputVolumeMeters });
      this.connected = true; this.attempt = 0; this.lastError = null;
      const v = await this.obs.call('GetVersion');
      this.version = `OBS ${v.obsVersion} · obs-websocket ${v.obsWebSocketVersion} (rpc ${hello.negotiatedRpcVersion})`;
      await this.refresh();
      this.opts.log.info(`OBS connecté : ${this.version}`);
      this.emit({ type: 'connection', connected: true });
    } catch (e) {
      this.connected = false; this.lastError = this.describe(e);
      this.opts.log.warn(`connexion OBS impossible : ${this.lastError}`);
      this.scheduleRetry();
      throw new Error(this.lastError);
    }
  }
  /** Synchronise l'état (mode studio, scènes courantes, enregistrement, flux) après connexion. */
  private async refresh(): Promise<void> {
    const sm = await this.obs.call('GetStudioModeEnabled'); this.studioMode = sm.studioModeEnabled;
    const sl = await this.obs.call('GetSceneList'); this.program = sl.currentProgramSceneName; this.preview = sl.currentPreviewSceneName || undefined;
    const rs = await this.obs.call('GetRecordStatus'); this.recording = rs.outputActive;
    const ss = await this.obs.call('GetStreamStatus'); this.streaming = ss.outputActive;
    try { this.stats = await this.getStats(); } catch { /* facultatif */ }
  }
  private onClosed(err?: OBSWebSocketError): void {
    const was = this.connected; this.connected = false;
    if (this.wantConnected) { this.lastError = err && err.code !== 1000 ? this.describe(err) : `Connexion OBS fermée (${this.url})`; this.scheduleRetry(); }
    if (was) { this.opts.log.warn(`OBS déconnecté : ${this.lastError ?? 'arrêt demandé'}`); this.emit({ type: 'connection', connected: false, error: this.lastError }); }
  }
  private scheduleRetry(): void {
    if (!this.wantConnected || this.retryTimer) return;
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]; this.attempt += 1;
    this.retryTimer = setTimeout(() => { this.retryTimer = undefined; if (this.wantConnected && !this.connected) this.connect().catch(() => { /* déjà journalisé */ }); }, delay);
    this.retryTimer.unref();
  }
  async disconnect(): Promise<void> {
    this.wantConnected = false;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = undefined; }
    this.attempt = 0;
    try { await this.obs.disconnect(); } catch { /* déjà fermé */ }
    if (this.connected) { this.connected = false; this.emit({ type: 'connection', connected: false }); }
    this.lastError = null;
  }
  private requireConnected(): void { if (!this.connected) throw new Error(this.lastError ?? `OBS non connecté (${this.url})`); }

  status(): EngineStatus {
    return { engine: 'obs', simulated: false, connected: this.connected, version: this.version, studioMode: this.studioMode, programScene: this.program, previewScene: this.preview, recording: this.recording, streaming: this.streaming, stats: this.stats, lastError: this.lastError };
  }

  async listScenes(): Promise<EngineScene[]> {
    this.requireConnected();
    const r = await this.obs.call('GetSceneList');
    // OBS numérote de bas en haut : on restitue l'ordre visuel (haut de la liste en premier).
    const scenes = (r.scenes as { sceneName: string; sceneIndex: number }[]).slice().sort((a, b) => b.sceneIndex - a.sceneIndex);
    this.program = r.currentProgramSceneName; this.preview = r.currentPreviewSceneName || undefined;
    return scenes.map((s) => ({ name: s.sceneName, preset: guessPreset(s.sceneName) }));
  }
  async createScene(name: string): Promise<void> { this.requireConnected(); await this.obs.call('CreateScene', { sceneName: name }); }
  async setProgramScene(name: string): Promise<void> { this.requireConnected(); await this.obs.call('SetCurrentProgramScene', { sceneName: name }); }
  async setPreviewScene(name: string): Promise<void> {
    this.requireConnected();
    if (!this.studioMode) await this.setStudioMode(true);
    await this.obs.call('SetCurrentPreviewScene', { sceneName: name });
  }
  async setStudioMode(enabled: boolean): Promise<void> { this.requireConnected(); await this.obs.call('SetStudioModeEnabled', { studioModeEnabled: enabled }); this.studioMode = enabled; }
  async transition(kind: TransitionKind, durationMs: number, take = false): Promise<void> {
    this.requireConnected();
    this.transitionMs = Math.max(0, Math.min(5000, durationMs));
    // Les transitions par défaut d'OBS portent un nom localisé (« Coupure » / « Fondu » en français) : on les retrouve par type.
    const wanted = kind === 'cut' ? 'cut_transition' : 'fade_transition';
    const list = await this.obs.call('GetSceneTransitionList');
    const found = (list.transitions as { transitionName: string; transitionKind: string }[]).find((t) => t.transitionKind === wanted);
    await this.obs.call('SetCurrentSceneTransition', { transitionName: found?.transitionName ?? (kind === 'cut' ? 'Cut' : 'Fade') });
    if (kind === 'fade') await this.obs.call('SetCurrentSceneTransitionDuration', { transitionDuration: this.transitionMs });
    if (take) { if (!this.studioMode) await this.setStudioMode(true); await this.obs.call('TriggerStudioModeTransition'); }
  }

  async listInputs(): Promise<EngineInput[]> {
    this.requireConnected();
    const r = await this.obs.call('GetInputList');
    const out: EngineInput[] = [];
    for (const i of r.inputs as { inputName: string; inputKind: string }[]) {
      if (i.inputKind === 'browser_source' && i.inputName.startsWith('Eyamba – ')) continue; // nos incrustations, sans audio utile
      try {
        const [m, v] = await Promise.all([this.obs.call('GetInputMute', { inputName: i.inputName }), this.obs.call('GetInputVolume', { inputName: i.inputName })]);
        out.push({ name: i.inputName, kind: i.inputKind, muted: m.inputMuted, volumeDb: v.inputVolumeDb });
      } catch { /* entrée sans audio (image, texte…) : ignorée */ }
    }
    return out;
  }
  async setInputMute(name: string, muted: boolean): Promise<void> { this.requireConnected(); await this.obs.call('SetInputMute', { inputName: name, inputMuted: muted }); }
  async setInputVolume(name: string, db: number): Promise<void> { this.requireConnected(); await this.obs.call('SetInputVolume', { inputName: name, inputVolumeDb: Math.max(-100, Math.min(26, db)) }); }

  /** Crée ou met à jour un filtre nommé sur une entrée ; renvoie faux si OBS refuse (type de filtre absent, etc.). */
  private async upsertFilter(input: string, filterName: string, filterKind: string, settings: Json, enabled: boolean): Promise<Applied> {
    try {
      const list = await this.obs.call('GetSourceFilterList', { sourceName: input });
      const exists = (list.filters as { filterName: string }[]).some((f) => f.filterName === filterName);
      if (!exists) await this.obs.call('CreateSourceFilter', { sourceName: input, filterName, filterKind, filterSettings: settings });
      else await this.obs.call('SetSourceFilterSettings', { sourceName: input, filterName, filterSettings: settings, overlay: true });
      await this.obs.call('SetSourceFilterEnabled', { sourceName: input, filterName, filterEnabled: enabled });
      return { applied: true };
    } catch (e) { return { applied: false, note: `Filtre « ${filterName} » non appliqué dans OBS : ${(e as Error).message}` }; }
  }
  async setInputDelay(name: string, delayMs: number): Promise<Applied> { this.requireConnected(); return this.upsertFilter(name, DELAY_FILTER, 'async_delay_filter', { delay_ms: Math.max(0, Math.min(20000, delayMs)) }, delayMs > 0); }
  async setInputLimiter(name: string, on: boolean): Promise<Applied> { this.requireConnected(); return this.upsertFilter(name, LIMITER_FILTER, 'limiter_filter', { threshold: -6, release_time: 60 }, on); }
  async setInputLiveMix(name: string, inLive: boolean): Promise<Applied> {
    this.requireConnected();
    try { await this.obs.call('SetInputAudioTracks', { inputName: name, inputAudioTracks: { '1': true, '2': inLive } }); return { applied: true }; }
    catch (e) { return { applied: false, note: `Pistes audio non modifiées dans OBS : ${(e as Error).message}` }; }
  }

  async startRecord(opts: { filenameBase?: string } = {}): Promise<void> {
    this.requireConnected();
    if (opts.filenameBase) { try { await this.obs.call('SetProfileParameter', { parameterCategory: 'Output', parameterName: 'FilenameFormatting', parameterValue: opts.filenameBase }); } catch (e) { this.opts.log.warn('nom de fichier OBS non appliqué', (e as Error).message); } }
    await this.obs.call('StartRecord'); this.recording = true;
  }
  async stopRecord(): Promise<{ outputPath: string }> { this.requireConnected(); const r = await this.obs.call('StopRecord'); this.recording = false; return { outputPath: r.outputPath }; }
  async startStream(): Promise<void> { this.requireConnected(); await this.obs.call('StartStream'); }
  async stopStream(): Promise<void> { this.requireConnected(); await this.obs.call('StopStream'); }
  async setRecordDirectory(dir: string): Promise<Applied> { this.requireConnected(); try { await this.obs.call('SetRecordDirectory', { recordDirectory: dir }); return { applied: true }; } catch (e) { return { applied: false, note: (e as Error).message }; } }
  async setRecordFormat(format: 'mkv' | 'mp4'): Promise<Applied> {
    this.requireConnected();
    // OBS 30+ : clé de profil « RecFormat2 » (mode simple et avancé) ; la valeur n'est lue qu'au prochain démarrage d'enregistrement.
    try { await this.obs.call('SetProfileParameter', { parameterCategory: 'Output', parameterName: 'RecFormat2', parameterValue: format }); await this.obs.call('SetProfileParameter', { parameterCategory: 'AdvOut', parameterName: 'RecFormat2', parameterValue: format }); return { applied: true }; }
    catch (e) { return { applied: false, note: (e as Error).message }; }
  }

  async createBrowserSource(sceneName: string, name: string, url: string, width: number, height: number): Promise<{ created: boolean }> {
    this.requireConnected();
    const list = await this.obs.call('GetInputList', { inputKind: 'browser_source' });
    if ((list.inputs as { inputName: string }[]).some((i) => i.inputName === name)) {
      await this.obs.call('SetInputSettings', { inputName: name, inputSettings: { url, width, height, shutdown: false, restart_when_active: false }, overlay: true });
      return { created: false };
    }
    await this.obs.call('CreateInput', { sceneName, inputName: name, inputKind: 'browser_source', inputSettings: { url, width, height, fps_custom: false, shutdown: false, css: 'body { background: transparent; margin: 0; }' }, sceneItemEnabled: true });
    return { created: true };
  }
  async ensureOverlaySources(httpUrl: string, cameras: { id: string; label: string }[]): Promise<{ created: string[]; existing: string[] }> {
    this.requireConnected();
    const scenes = await this.listScenes(); if (!scenes.length) throw new Error('Aucune scène dans OBS : créez-en une (ou appliquez les scènes recommandées).');
    const lyricsScene = scenes.find((s) => s.preset === 'lyrics')?.name ?? this.program ?? scenes[0].name;
    const created: string[] = []; const existing: string[] = [];
    for (const o of OVERLAY_SOURCES) { const r = await this.createBrowserSource(lyricsScene, o.name, `${httpUrl}${o.path}`, 1920, 1080); (r.created ? created : existing).push(o.name); }
    for (const c of cameras) { const n = cameraSourceName(c.label); const r = await this.createBrowserSource(scenes[0].name, n, `${httpUrl}/#/camfeed/${encodeURIComponent(c.id)}`, 1920, 1080); (r.created ? created : existing).push(n); }
    return { created, existing };
  }
  async getStats(): Promise<EngineStats> {
    this.requireConnected();
    const s = await this.obs.call('GetStats');
    this.stats = { cpu: Math.round(s.cpuUsage * 10) / 10, fps: Math.round(s.activeFps * 10) / 10, droppedFrames: s.outputSkippedFrames + s.renderSkippedFrames, memoryMb: Math.round(s.memoryUsage), freeDiskMb: Math.round(s.availableDiskSpace) };
    return this.stats;
  }
}

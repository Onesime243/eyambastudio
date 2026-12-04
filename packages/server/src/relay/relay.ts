import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import type { DestinationState } from '@eyamba/shared';
import { backoffDelay, buildFfmpegArgs, ProgressParser, type RelaySpec } from './ffmpeg.js';
import { maskSecrets, type Logger } from '../log.js';

/**
 * Relais par destination : un processus FFmpeg (ou une simulation en mode développeur) qui lit le flux programme
 * sur l'ingest local et l'envoie vers UNE plateforme. Chaque relais est isolé : sa panne ne touche pas les autres.
 * États (cahier §9) : ready → connecting → sending → (error → reconnecting → connecting …) → stopped.
 * `live_confirmed` n'est jamais émis ici : aucune plateforme ne confirme la publication à ce stade.
 */
export type RelayState = DestinationState;
export interface RelayStats { bitrateKbps: number; droppedFrames: number; durationSec: number; reconnects: number; fps?: number | null }
export interface RelayEvents { state: [RelayState, string | null]; stats: [RelayStats]; log: [string] }

export abstract class BaseRelay extends EventEmitter<RelayEvents> {
  state: RelayState = 'ready';
  lastError: string | null = null;
  attempts = 0;
  readonly errors: string[] = [];
  stats: RelayStats = { bitrateKbps: 0, droppedFrames: 0, durationSec: 0, reconnects: 0, fps: null };
  protected stopping = false;
  protected sendingSince: number | null = null;
  protected accumulatedSec = 0;
  protected reconnectTimer?: NodeJS.Timeout;

  constructor(readonly spec: RelaySpec, readonly simulated: boolean) { super(); }

  get rehearsal(): boolean { return this.spec.outputUrl === null; }

  start(): void { this.stopping = false; this.launch(); }
  abstract stop(): Promise<void>;
  protected abstract launch(): void;

  protected setState(s: RelayState, err: string | null = null): void {
    if (s === 'sending' && this.sendingSince === null) this.sendingSince = Date.now();
    if (s !== 'sending' && this.sendingSince !== null) { this.accumulatedSec += (Date.now() - this.sendingSince) / 1000; this.sendingSince = null; }
    if (err) { this.lastError = err; if (this.errors[this.errors.length - 1] !== err) this.errors.push(err); if (this.errors.length > 50) this.errors.shift(); }
    this.state = s;
    this.emit('state', s, this.lastError);
  }
  protected durationSec(): number { return Math.round(this.accumulatedSec + (this.sendingSince !== null ? (Date.now() - this.sendingSince) / 1000 : 0)); }
  protected publishStats(partial: Partial<RelayStats>): void { this.stats = { ...this.stats, ...partial, durationSec: this.durationSec() }; this.emit('stats', this.stats); }

  /** Panne : passe en `error`, puis `reconnecting` avec délai borné ; abandon après `maxAttempts` (reste en `error`). */
  protected fail(reason: string): void {
    if (this.stopping) return;
    this.clearReconnect();
    this.setState('error', reason);
    this.attempts += 1;
    if (this.attempts > this.spec.maxAttempts) { this.emit('log', `abandon après ${this.spec.maxAttempts} tentatives`); return; }
    const delay = backoffDelay(this.attempts, this.spec.baseBackoffMs, this.spec.maxBackoffMs);
    this.stats = { ...this.stats, reconnects: this.stats.reconnects + 1 }; this.emit('stats', this.stats);
    this.setState('reconnecting', reason);
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = undefined; if (!this.stopping) this.launch(); }, delay);
  }
  protected clearReconnect(): void { if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = undefined; } }
  /** Remise à zéro du compteur de tentatives dès qu'un envoi reprend durablement. */
  protected markRecovered(): void { this.attempts = 0; }
}

/** Relais réel : un processus FFmpeg par destination, progression lue sur stdout, erreurs sur stderr (masquées). */
export class FfmpegRelay extends BaseRelay {
  private proc?: ChildProcess;
  private stderrTail: string[] = [];
  private exitWaiters: (() => void)[] = [];
  constructor(spec: RelaySpec, private ffmpegPath: string, private log?: Logger) { super(spec, false); }

  protected launch(): void {
    const args = buildFfmpegArgs(this.spec);
    this.stderrTail = [];
    this.setState('connecting');
    this.log?.debug(`ffmpeg ${maskSecrets(args.join(' '))}`);
    let proc: ChildProcess;
    try { proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { this.attempts = this.spec.maxAttempts; this.fail(`Impossible de lancer FFmpeg : ${(e as Error).message}`); return; }
    this.proc = proc;
    const parser = new ProgressParser();
    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk: string) => {
      for (const b of parser.push(chunk)) {
        if (b.outTimeSec > 0 && this.state !== 'sending') { this.setState('sending'); this.markRecovered(); }
        this.publishStats({ bitrateKbps: b.bitrateKbps ?? this.stats.bitrateKbps, droppedFrames: b.droppedFrames, fps: b.fps });
      }
    });
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => {
      for (const line of chunk.split('\n')) { const l = maskSecrets(line.trim()); if (!l) continue; this.stderrTail.push(l); if (this.stderrTail.length > 8) this.stderrTail.shift(); this.emit('log', l); }
    });
    proc.on('error', (e: NodeJS.ErrnoException) => {
      // ENOENT : le binaire a disparu ; inutile de réessayer
      if (e.code === 'ENOENT') this.attempts = this.spec.maxAttempts;
      this.onExit(null, `Erreur FFmpeg : ${e.message}`);
    });
    proc.on('exit', (code, signal) => this.onExit(code, signal ? `FFmpeg interrompu (${signal})` : null));
  }

  private onExit(code: number | null, forced: string | null): void {
    this.proc = undefined;
    for (const w of this.exitWaiters.splice(0)) w();
    if (this.stopping) return;
    const detail = this.stderrTail.length ? this.stderrTail[this.stderrTail.length - 1] : null;
    const reason = forced ?? (detail ? `FFmpeg arrêté (code ${code ?? '?'}) : ${detail}` : `FFmpeg arrêté (code ${code ?? '?'}) : flux source absent ou destination injoignable`);
    this.fail(reason);
  }

  async stop(): Promise<void> {
    this.stopping = true; this.clearReconnect();
    const p = this.proc;
    if (p && p.exitCode === null && !p.killed) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* ignore */ } }, 3000);
        this.exitWaiters.push(() => { clearTimeout(t); resolve(); });
        try { p.kill('SIGINT'); } catch { clearTimeout(t); resolve(); }
      });
    }
    this.setState('stopped');
    this.publishStats({});
  }
}

export interface SimulatedTiming { connectMs: number; tickMs: number }

/** Relais SIMULÉ (mode développeur uniquement) : états et statistiques plausibles, panne déclenchable à la demande. */
export class SimulatedRelay extends BaseRelay {
  private connectTimer?: NodeJS.Timeout;
  private tick?: NodeJS.Timeout;
  /** Fin de la panne persistante simulée (les reconnexions échouent jusque-là, comme une coupure Internet). */
  private outageUntil = 0;
  constructor(spec: RelaySpec, private timing: SimulatedTiming = { connectMs: 400, tickMs: 1000 }) { super(spec, true); }

  protected launch(): void {
    this.setState('connecting');
    this.connectTimer = setTimeout(() => {
      this.connectTimer = undefined; if (this.stopping) return;
      if (Date.now() < this.outageUntil) { this.fail(this.lastError ?? 'SIMULÉ : destination toujours injoignable'); return; }
      this.setState('sending'); this.markRecovered();
      const target = this.spec.profile.videoKbps + this.spec.profile.audioKbps;
      this.publishStats({ bitrateKbps: target, fps: this.spec.profile.fps });
      this.tick = setInterval(() => {
        const jitter = 0.92 + Math.random() * 0.12;
        const dropped = this.stats.droppedFrames + (Math.random() < 0.08 ? 1 : 0);
        this.publishStats({ bitrateKbps: Math.round(target * jitter), droppedFrames: dropped, fps: this.spec.profile.fps });
      }, this.timing.tickMs);
    }, this.timing.connectMs);
  }

  /**
   * Simule une panne (destination injoignable) : error → reconnecting → connecting → sending.
   * Avec `outageMs` > 0, les reconnexions échouent pendant cette durée (coupure Internet) jusqu'à l'abandon après `maxAttempts`.
   */
  simulateFailure(reason = 'SIMULÉ : connexion refusée par la plateforme', outageMs = 0): void {
    if (this.stopping) return;
    this.outageUntil = outageMs > 0 ? Date.now() + outageMs : 0;
    this.clearTimers();
    this.fail(reason);
  }

  private clearTimers(): void {
    if (this.connectTimer) { clearTimeout(this.connectTimer); this.connectTimer = undefined; }
    if (this.tick) { clearInterval(this.tick); this.tick = undefined; }
  }
  async stop(): Promise<void> {
    this.stopping = true; this.clearReconnect(); this.clearTimers();
    this.setState('stopped'); this.publishStats({});
  }
}

export type Relay = FfmpegRelay | SimulatedRelay;

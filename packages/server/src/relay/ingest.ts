import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import net from 'node:net';
import type { Logger } from '../log.js';

/**
 * Ingest RTMP local : le moteur vidéo (OBS) publie UN flux programme sur `rtmp://127.0.0.1:<port>/live/program`.
 * Implémenté avec node-media-server v4 (serveur RTMP seul : pas d'HTTP, pas de magasin, pas de console web).
 * Isolé derrière l'interface `IngestServer` pour pouvoir être remplacé (tests, autre serveur RTMP).
 */
export const INGEST_APP = 'live';
export const INGEST_STREAM = 'program';
export const INGEST_PATH = `/${INGEST_APP}/${INGEST_STREAM}`;

export interface IngestPublisher { ip: string; since: string; width: number; height: number; fps: number; videoCodec: number; audioCodec: number }
export interface IngestStatus { enabled: boolean; listening: boolean; url: string; streamPath: string; publishing: boolean; publisher: IngestPublisher | null; error: string | null }
export interface IngestEvents { change: [IngestStatus] }

export interface IngestServer extends EventEmitter<IngestEvents> {
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): IngestStatus;
}

/**
 * Clé de flux signée pour OBS : `program?sign=<exp>-<md5(streamPath-exp-secret)>` (schéma d'authentification
 * de node-media-server). La clé d'ingest (secret) ne quitte jamais le coffre ; seule la signature est remise à l'opérateur.
 */
export function signedStreamKey(secret: string, ttlSec = 10 * 365 * 24 * 3600, streamPath = INGEST_PATH, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + ttlSec;
  const hash = createHash('md5').update(`${streamPath}-${exp}-${secret}`).digest('hex');
  return `${INGEST_STREAM}?sign=${exp}-${hash}`;
}

/** Vérifie qu'un port TCP local est libre (node-media-server quitte le processus sur EADDRINUSE : on teste avant). */
export function probePort(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}

/** Ingest désactivé (port 0) : utile pour les tests et les postes sans moteur vidéo. */
export class NullIngest extends EventEmitter<IngestEvents> implements IngestServer {
  async start(): Promise<void> { /* rien */ }
  async stop(): Promise<void> { /* rien */ }
  status(): IngestStatus { return { enabled: false, listening: false, url: '', streamPath: INGEST_PATH, publishing: false, publisher: null, error: 'Ingest désactivé (port 0).' }; }
}

interface NmsSession { id: string; ip: string; streamPath: string; createTime: number; videoWidth: number; videoHeight: number; videoFramerate: number; videoCodec: number; audioCodec: number }
interface NmsLike { rtmpServer: { run(): void; stop(): void; tcpServer?: net.Server; handleListenError: (name: string, port: number) => (err: Error) => void }; stop(): Promise<void> }

let activeInstance: NodeMediaIngest | null = null;

export class NodeMediaIngest extends EventEmitter<IngestEvents> implements IngestServer {
  private nms?: NmsLike;
  private listening = false;
  private publisher: IngestPublisher | null = null;
  private error: string | null = null;
  private nmsListeners: [string, (s: NmsSession) => void][] = [];
  private nmsContext?: { eventEmitter: EventEmitter; broadcasts: Map<string, unknown> };

  constructor(private opts: { port: number; bind?: string; secret: string; log?: Logger }) { super(); }

  status(): IngestStatus {
    return { enabled: true, listening: this.listening, url: `rtmp://127.0.0.1:${this.opts.port}/${INGEST_APP}`, streamPath: INGEST_PATH, publishing: this.publisher !== null, publisher: this.publisher, error: this.error };
  }

  async start(): Promise<void> {
    if (this.nms) return;
    // node-media-server garde une configuration globale (Context) : un seul ingest par processus.
    if (activeInstance && activeInstance !== this) throw new Error('Un ingest RTMP est déjà actif dans ce processus.');
    const bind = this.opts.bind ?? '127.0.0.1';
    if (!(await probePort(this.opts.port, bind))) { this.error = `Port RTMP ${this.opts.port} déjà utilisé.`; this.emitChange(); throw new Error(this.error); }
    const require = createRequire(import.meta.url);
    const NodeMediaServer = require('node-media-server') as new (cfg: Record<string, unknown>) => NmsLike & { on(ev: string, l: (s: NmsSession) => void): void };
    const nmsLogger = require('node-media-server/src/core/logger.js') as { level: string };
    this.nmsContext = require('node-media-server/src/core/context.js') as { eventEmitter: EventEmitter; broadcasts: Map<string, unknown> };
    // Le constructeur force le niveau debug et imprime une bannière : on le rend silencieux, puis on ne garde que les avertissements.
    const origLog = console.log; console.log = () => { /* bannière node-media-server */ };
    let nms: NmsLike & { on(ev: string, l: (s: NmsSession) => void): void };
    try {
      nms = new NodeMediaServer({ bind, rtmp: { port: this.opts.port }, auth: { play: false, publish: true, secret: this.opts.secret }, webadmin: { enable: false }, record: { auto: false }, notify: { url: '' } });
    } finally { console.log = origLog; }
    nmsLogger.level = 'warn';
    this.nms = nms;
    // Seul le serveur RTMP est lancé (pas de magasin JSON ni de crochets SIGINT/SIGTERM que le `run()` complet installerait).
    await new Promise<void>((resolve, reject) => {
      nms.rtmpServer.handleListenError = (name, port) => (err) => { this.error = `${name} : impossible d'écouter sur ${bind}:${port} (${err.message})`; reject(new Error(this.error)); };
      nms.rtmpServer.run();
      nms.rtmpServer.tcpServer?.once('listening', () => resolve());
      if (!nms.rtmpServer.tcpServer) reject(new Error('Serveur RTMP non créé.'));
    });
    this.listening = true; this.error = null; activeInstance = this;
    const onPublish = (s: NmsSession) => {
      if (s.streamPath !== INGEST_PATH) return;
      this.publisher = { ip: s.ip, since: new Date(s.createTime || Date.now()).toISOString(), width: s.videoWidth, height: s.videoHeight, fps: s.videoFramerate, videoCodec: s.videoCodec, audioCodec: s.audioCodec };
      this.opts.log?.info(`ingest : flux programme reçu (${s.ip})`); this.emitChange();
    };
    const onDone = (s: NmsSession) => { if (s.streamPath !== INGEST_PATH) return; this.publisher = null; this.opts.log?.warn('ingest : flux programme terminé (OBS a cessé d\'envoyer)'); this.emitChange(); };
    this.nmsListeners = [['postPublish', onPublish], ['donePublish', onDone]];
    for (const [ev, l] of this.nmsListeners) nms.on(ev, l);
    this.opts.log?.info(`ingest RTMP en écoute sur ${bind}:${this.opts.port}${INGEST_PATH}`);
    this.emitChange();
  }

  /** Rafraîchit les métadonnées vidéo du publieur (largeur, hauteur, ips : connues après le premier paquet). */
  refreshPublisher(): void {
    if (!this.publisher || !this.nmsContext) return;
    const b = this.nmsContext.broadcasts.get(INGEST_PATH) as { publisher?: NmsSession | null } | undefined;
    const p = b?.publisher; if (!p) return;
    this.publisher = { ...this.publisher, width: p.videoWidth, height: p.videoHeight, fps: p.videoFramerate, videoCodec: p.videoCodec, audioCodec: p.audioCodec };
  }

  async stop(): Promise<void> {
    const nms = this.nms; if (!nms) return;
    for (const [ev, l] of this.nmsListeners) this.nmsContext?.eventEmitter.off(ev, l);
    this.nmsListeners = [];
    const origLog = console.log; console.log = () => { /* silence */ };
    try { await nms.stop(); } catch { /* ignore */ } finally { console.log = origLog; }
    this.nms = undefined; this.listening = false; this.publisher = null;
    if (activeInstance === this) activeInstance = null;
    this.emitChange();
  }

  private emitChange(): void { this.emit('change', this.status()); }
}

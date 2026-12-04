import { execFile } from 'node:child_process';
import fs from 'node:fs';

/**
 * FFmpeg : détection (chemin configuré ou PATH), construction des lignes de commande de relais
 * et analyse de la sortie `-progress`. Fonctions pures autant que possible pour être testables sans FFmpeg.
 */

export interface RelayProfile { width: number; height: number; fps: number; videoKbps: number; audioKbps: number; codec: 'h264'; audioCodec: 'aac' }

/** Description d'un relais (une destination). `outputUrl` null = répétition : puits nul, rien ne part vers une plateforme. */
export interface RelaySpec {
  id: string;
  label: string;
  inputUrl: string;
  outputUrl: string | null;
  orientation: 'landscape' | 'portrait';
  profile: RelayProfile;
  /** Décalage horizontal (px source) du recadrage portrait ; 0 = centré. */
  portraitOffsetX: number;
  /** Encodeur vidéo pour le portrait (libx264, h264_videotoolbox…). Ignoré en paysage (copie). */
  encoder: string;
  preset: string;
  maxAttempts: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
}

export interface FfmpegInfo { available: boolean; path: string | null; version: string | null; encoders: string[]; error: string | null; checkedAt: string }

const H264_ENCODERS = ['libx264', 'h264_videotoolbox', 'h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_vaapi', 'libopenh264'];

function exec(file: string, args: string[], timeoutMs = 5000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(err);
      resolve(`${stdout}\n${stderr}`);
    });
  });
}

/** Candidats de chemin : réglage explicite, PATH, puis emplacements usuels (Homebrew, /usr/local). */
export function ffmpegCandidates(preferred?: string | null): string[] {
  const out: string[] = [];
  if (preferred && preferred.trim()) out.push(preferred.trim());
  else {
    out.push(process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (process.platform !== 'win32') out.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg');
  }
  return out;
}

/** Détecte FFmpeg et ses encodeurs H.264. Jamais d'exception : `available:false` + `error` lisible. */
export async function detectFfmpeg(preferred?: string | null): Promise<FfmpegInfo> {
  const checkedAt = new Date().toISOString();
  let lastError: string | null = null;
  for (const candidate of ffmpegCandidates(preferred)) {
    // un chemin absolu inexistant est écarté sans tenter l'exécution
    if (candidate.includes('/') || candidate.includes('\\')) { if (!fs.existsSync(candidate)) { lastError = `Fichier introuvable : ${candidate}`; continue; } }
    try {
      const out = await exec(candidate, ['-version']);
      const m = out.match(/ffmpeg version\s+(\S+)/i);
      const version = m ? m[1] : 'inconnue';
      let encoders: string[] = [];
      try { const enc = await exec(candidate, ['-hide_banner', '-encoders']); encoders = H264_ENCODERS.filter((e) => new RegExp(`\\s${e}\\s`).test(enc)); } catch { encoders = []; }
      return { available: true, path: candidate, version, encoders, error: null, checkedAt };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      lastError = err.code === 'ENOENT' ? `FFmpeg introuvable (${candidate})` : `FFmpeg inutilisable (${candidate}) : ${err.message}`;
    }
  }
  return { available: false, path: null, version: null, encoders: [], error: lastError ?? 'FFmpeg introuvable', checkedAt };
}

/** Choix de l'encodeur portrait : matériel Apple si présent, sinon libx264, sinon le premier H.264 disponible. */
export function chooseEncoder(info: Pick<FfmpegInfo, 'encoders'>, preference: string = 'auto'): string {
  if (preference !== 'auto' && preference.trim()) return preference.trim();
  if (process.platform === 'darwin' && info.encoders.includes('h264_videotoolbox')) return 'h264_videotoolbox';
  if (info.encoders.includes('libx264')) return 'libx264';
  return info.encoders[0] ?? 'libx264';
}

/** Délai de reconnexion borné : 1 s, 2 s, 4 s … jusqu'à `maxMs`. `attempt` commence à 1. */
export function backoffDelay(attempt: number, baseMs = 1000, maxMs = 30000): number {
  const a = Math.max(1, Math.floor(attempt));
  return Math.min(baseMs * 2 ** (a - 1), maxMs);
}

/** Filtre vidéo portrait : recadrage centré (décalage borné) au ratio cible, puis mise à l'échelle sans étirement. */
export function portraitFilter(profile: RelayProfile, offsetX = 0): string {
  const ratio = `${profile.width}/${profile.height}`;
  const off = Math.round(Number.isFinite(offsetX) ? offsetX : 0);
  const cropW = `trunc(min(iw,ih*${ratio})/2)*2`;
  const cropH = `trunc(min(ih,iw/(${ratio}))/2)*2`;
  const x = `clip((iw-ow)/2+(${off}),0,iw-ow)`;
  const y = `(ih-oh)/2`;
  return `crop=${cropW}:${cropH}:${x}:${y},scale=${profile.width}:${profile.height}:flags=lanczos,format=yuv420p`;
}

/** Arguments d'encodage vidéo selon l'encodeur (débit, GOP de 2 s, faible latence). */
export function encoderArgs(encoder: string, profile: RelayProfile, preset: string): string[] {
  const v = `${profile.videoKbps}k`; const buf = `${profile.videoKbps * 2}k`; const gop = String(Math.max(1, Math.round(profile.fps * 2)));
  const common = ['-b:v', v, '-maxrate', v, '-bufsize', buf, '-g', gop, '-r', String(profile.fps), '-pix_fmt', 'yuv420p'];
  if (encoder === 'h264_videotoolbox') return ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-profile:v', 'high', ...common];
  if (encoder === 'libx264') return ['-c:v', 'libx264', '-preset', preset, '-tune', 'zerolatency', '-profile:v', 'high', '-sc_threshold', '0', '-keyint_min', String(profile.fps), ...common];
  return ['-c:v', encoder, ...common];
}

/**
 * Ligne de commande d'un relais.
 * - paysage : copie des flux (`-c copy`), aucun ré-encodage ;
 * - portrait : transcodage avec composition contrôlée (recadrage + mise à l'échelle) ;
 * - répétition (`outputUrl` null) : puits nul `-f null -`, aucune donnée n'est envoyée.
 */
export function buildFfmpegArgs(spec: RelaySpec): string[] {
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-progress', 'pipe:1', '-stats_period', '1', '-rw_timeout', '15000000', '-i', spec.inputUrl];
  if (spec.orientation === 'portrait') {
    args.push('-vf', portraitFilter(spec.profile, spec.portraitOffsetX), ...encoderArgs(spec.encoder, spec.profile, spec.preset), '-c:a', 'aac', '-b:a', `${spec.profile.audioKbps}k`, '-ar', '44100', '-ac', '2');
  } else {
    args.push('-c', 'copy');
  }
  if (spec.outputUrl === null) args.push('-f', 'null', '-');
  else args.push('-flvflags', 'no_duration_filesize', '-f', 'flv', spec.outputUrl);
  return args;
}

/** Bloc de progression FFmpeg (`-progress pipe:1`) : une ligne clé=valeur par champ, terminé par `progress=`. */
export interface ProgressBlock { bitrateKbps: number | null; droppedFrames: number; outTimeSec: number; fps: number | null; speed: number | null; progress: 'continue' | 'end' }

export class ProgressParser {
  private buf = '';
  private acc: Record<string, string> = {};
  /** Ajoute des octets ; renvoie les blocs complets. */
  push(chunk: string): ProgressBlock[] {
    this.buf += chunk; const out: ProgressBlock[] = [];
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      const eq = line.indexOf('='); if (eq <= 0) continue;
      const k = line.slice(0, eq).trim(); const v = line.slice(eq + 1).trim();
      this.acc[k] = v;
      if (k === 'progress') { out.push(toBlock(this.acc)); this.acc = {}; }
    }
    return out;
  }
}

function toBlock(a: Record<string, string>): ProgressBlock {
  const br = a.bitrate ?? 'N/A'; const m = br.match(/([\d.]+)\s*kbits\/s/i);
  const outUs = a.out_time_us ?? a.out_time_ms; // out_time_ms est en réalité en µs sur les versions courantes
  const sec = outUs && /^-?\d+$/.test(outUs) ? Number(outUs) / 1_000_000 : parseOutTime(a.out_time);
  return {
    bitrateKbps: m ? Math.round(Number(m[1])) : null,
    droppedFrames: Number(a.drop_frames ?? 0) || 0,
    outTimeSec: Math.max(0, sec),
    fps: a.fps !== undefined && a.fps !== 'N/A' ? Number(a.fps) : null,
    speed: a.speed ? Number(String(a.speed).replace('x', '')) || null : null,
    progress: a.progress === 'end' ? 'end' : 'continue',
  };
}

function parseOutTime(s?: string): number {
  if (!s) return 0; const m = s.match(/^(\d+):(\d+):(\d+(?:\.\d+)?)/); if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

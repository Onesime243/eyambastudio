import fs from 'node:fs';
import path from 'node:path';

type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SECRET_PATTERNS: RegExp[] = [
  /(rtmps?:\/\/[^\s"']+\/)([^\s"'/?]{8,})/gi,                 // clé de flux dans une URL RTMP
  /("?(?:streamKey|password|token|secret|key|authorization)"?\s*[:=]\s*"?)([^\s"',}]{4,})/gi,
  /(Bearer\s+)[A-Za-z0-9._-]{8,}/g,
];

/** Masque les secrets connus dans une chaîne (journaux, exports). */
export function maskSecrets(s: string): string {
  let out = s;
  for (const re of SECRET_PATTERNS) out = out.replace(re, (_m, p1: string) => `${p1}***`);
  return out;
}

export class Logger {
  private stream?: fs.WriteStream;
  constructor(private level: Level, private file?: string, private scope = 'eyamba') {
    if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); this.stream = fs.createWriteStream(file, { flags: 'a' }); }
  }
  child(scope: string): Logger { const l = new Logger(this.level, undefined, `${this.scope}:${scope}`); l.stream = this.stream; return l; }
  private write(level: Level, msg: string, data?: unknown) {
    if (ORDER[level] < ORDER[this.level]) return;
    const line = maskSecrets(`${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${this.scope}] ${msg}${data !== undefined ? ' ' + safeJson(data) : ''}`);
    (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(line + '\n');
    this.stream?.write(line + '\n');
  }
  debug(m: string, d?: unknown) { this.write('debug', m, d); }
  info(m: string, d?: unknown) { this.write('info', m, d); }
  warn(m: string, d?: unknown) { this.write('warn', m, d); }
  error(m: string, d?: unknown) { this.write('error', m, d instanceof Error ? { message: d.message, stack: d.stack } : d); }
}

function safeJson(v: unknown): string { try { return JSON.stringify(v); } catch { return String(v); } }

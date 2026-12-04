import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import { HttpError } from '../../auth/users.js';
import type { DestinationState, StreamDestination, StreamPlatform } from '@eyamba/shared';
import type { RelayProfile } from '../../relay/ffmpeg.js';

/**
 * Destinations de diffusion : CRUD SQLite (`stream_destinations`), clé de flux dans le coffre
 * (`destination.<id>.key`), jamais renvoyée (`hasKey` suffit). Profils par défaut par plateforme.
 */
export const PLATFORMS: StreamPlatform[] = ['youtube', 'facebook', 'tiktok', 'instagram', 'custom'];

export interface PlatformDefaults { orientation: 'landscape' | 'portrait'; profile: RelayProfile; rtmpUrl: string; note: string }

const P = (width: number, height: number, videoKbps: number, audioKbps = 128, fps = 30): RelayProfile => ({ width, height, fps, videoKbps, audioKbps, codec: 'h264', audioCodec: 'aac' });

/** Valeurs initiales (1080p30, 4–6 Mbit/s H.264/AAC ; portrait 1080×1920 pour TikTok/Instagram). URL à vérifier dans la doc officielle. */
export const PLATFORM_DEFAULTS: Record<StreamPlatform, PlatformDefaults> = {
  youtube: { orientation: 'landscape', profile: P(1920, 1080, 4500), rtmpUrl: 'rtmps://a.rtmps.youtube.com:443/live2', note: 'YouTube Studio → Mise en ligne en direct → Flux : URL et clé de flux (RTMPS recommandé).' },
  facebook: { orientation: 'landscape', profile: P(1920, 1080, 4000), rtmpUrl: 'rtmps://live-api-s.facebook.com:443/rtmp', note: 'Facebook Live Producer → Diffuser avec un logiciel de streaming : URL du serveur + clé (RTMPS obligatoire).' },
  tiktok: { orientation: 'portrait', profile: P(1080, 1920, 4000), rtmpUrl: '', note: 'TikTok LIVE Studio ou accès « serveur RTMP » (soumis à éligibilité du compte) : URL + clé fournies par TikTok.' },
  instagram: { orientation: 'portrait', profile: P(1080, 1920, 3500), rtmpUrl: '', note: 'Instagram Live Producer (si disponible sur le compte) : URL + clé fournies par Instagram.' },
  custom: { orientation: 'landscape', profile: P(1920, 1080, 4500), rtmpUrl: '', note: 'Serveur RTMP/RTMPS quelconque (relais distant, CDN, serveur de test).' },
};

/** URL RTMP/RTMPS uniquement ; http(s) et autres schémas refusés. Vide autorisé (destination non configurée). */
export function validateRtmpUrl(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  if (!/^rtmps?:\/\//i.test(u)) return 'L\'URL doit commencer par rtmp:// ou rtmps:// (http et https sont refusés).';
  if (/\s/.test(u)) return 'L\'URL ne doit pas contenir d\'espace.';
  try { const p = new URL(u.replace(/^rtmps?/i, 'http')); if (!p.hostname) return 'Nom d\'hôte manquant.'; } catch { return 'URL RTMP invalide.'; }
  return null;
}

export const ProfileSchema = z.object({
  width: z.number().int().min(160).max(7680), height: z.number().int().min(90).max(7680), fps: z.number().min(1).max(120),
  videoKbps: z.number().int().min(100).max(100000), audioKbps: z.number().int().min(32).max(1024), codec: z.literal('h264').default('h264'), audioCodec: z.literal('aac').default('aac'),
});
const KeySchema = z.string().min(1).max(512).refine((k) => !/[\s]/.test(k), 'La clé ne doit pas contenir d\'espace ni de retour à la ligne.');
export const DestinationCreate = z.object({
  label: z.string().trim().min(1).max(80),
  platform: z.enum(['youtube', 'facebook', 'tiktok', 'instagram', 'custom']),
  orientation: z.enum(['landscape', 'portrait']).optional(),
  profile: ProfileSchema.partial().optional(),
  rtmpUrl: z.string().max(2048).optional(),
  streamKey: KeySchema.optional(),
  enabled: z.boolean().optional(),
  portraitOffsetX: z.number().int().min(-4000).max(4000).optional(),
});
export const DestinationPatch = DestinationCreate.partial().extend({ clearKey: z.boolean().optional() });
export type DestinationCreateInput = z.infer<typeof DestinationCreate>;
export type DestinationPatchInput = z.infer<typeof DestinationPatch>;

interface Row { id: string; label: string; platform: StreamPlatform; orientation: 'landscape' | 'portrait'; profile: string; rtmp_url: string; key_secret_name: string | null; enabled: number; position: number; created_at: string; updated_at: string }

/** Destination stockée (sans état d'exécution). */
export interface DestinationRecord { id: string; label: string; platform: StreamPlatform; orientation: 'landscape' | 'portrait'; profile: RelayProfile; portraitOffsetX: number; rtmpUrl: string; hasKey: boolean; enabled: boolean; position: number; createdAt: string; updatedAt: string }
/** Destination publiée dans la tranche `destinations` (état + statistiques + étiquette SIMULÉ). */
export interface DestinationView extends StreamDestination { portraitOffsetX: number; position: number; simulated: boolean; rehearsal: boolean; createdAt: string; updatedAt: string }

export const secretName = (id: string) => `destination.${id}.key`;

export class DestinationStore {
  constructor(private ctx: AppContext) {}

  private fromRow(r: Row): DestinationRecord {
    const raw = pj<Partial<RelayProfile> & { portraitOffsetX?: number }>(r.profile, {});
    const def = PLATFORM_DEFAULTS[r.platform] ?? PLATFORM_DEFAULTS.custom;
    const { portraitOffsetX, ...p } = raw;
    const profile: RelayProfile = { ...def.profile, ...p, codec: 'h264', audioCodec: 'aac' };
    return { id: r.id, label: r.label, platform: r.platform, orientation: r.orientation, profile, portraitOffsetX: Number(portraitOffsetX ?? 0) || 0, rtmpUrl: r.rtmp_url ?? '', hasKey: !!r.key_secret_name && this.ctx.vault.has(r.key_secret_name), enabled: !!r.enabled, position: r.position, createdAt: r.created_at, updatedAt: r.updated_at };
  }
  list(): DestinationRecord[] { return this.ctx.db.all<Row>('SELECT * FROM stream_destinations ORDER BY position, created_at').map((r) => this.fromRow(r)); }
  get(id: string): DestinationRecord | undefined { const r = this.ctx.db.get<Row>('SELECT * FROM stream_destinations WHERE id = ?', id); return r && this.fromRow(r); }
  require(id: string): DestinationRecord { const d = this.get(id); if (!d) throw new HttpError(404, 'not_found', 'Destination inconnue.'); return d; }
  /** Clé de flux (uniquement pour construire la commande de relais ; jamais exposée). */
  key(id: string): string | undefined { return this.ctx.vault.get(secretName(id)); }
  isConfigured(d: DestinationRecord): boolean { return !!d.rtmpUrl && d.hasKey; }

  create(input: DestinationCreateInput): DestinationRecord {
    const def = PLATFORM_DEFAULTS[input.platform];
    const rtmpUrl = (input.rtmpUrl ?? def.rtmpUrl).trim();
    const urlErr = validateRtmpUrl(rtmpUrl); if (urlErr) throw new HttpError(400, 'invalid_url', urlErr);
    const orientation = input.orientation ?? def.orientation;
    const base = orientation === def.orientation ? def.profile : (orientation === 'portrait' ? P(1080, 1920, def.profile.videoKbps) : P(1920, 1080, def.profile.videoKbps));
    const profile: RelayProfile = { ...base, ...(input.profile ?? {}), codec: 'h264', audioCodec: 'aac' };
    const id = newId(); const now = nowIso();
    const pos = Number(this.ctx.db.get<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM stream_destinations')?.n ?? 0);
    let secret: string | null = null;
    if (input.streamKey) { secret = secretName(id); this.ctx.vault.set(secret, input.streamKey); }
    this.ctx.db.run('INSERT INTO stream_destinations (id, label, platform, orientation, profile, rtmp_url, key_secret_name, enabled, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id, input.label, input.platform, orientation, j({ ...profile, portraitOffsetX: input.portraitOffsetX ?? 0 }), rtmpUrl, secret, input.enabled === false ? 0 : 1, pos, now, now);
    return this.get(id)!;
  }

  update(id: string, patch: DestinationPatchInput): DestinationRecord {
    const cur = this.require(id);
    const rtmpUrl = patch.rtmpUrl !== undefined ? patch.rtmpUrl.trim() : cur.rtmpUrl;
    const urlErr = validateRtmpUrl(rtmpUrl); if (urlErr) throw new HttpError(400, 'invalid_url', urlErr);
    const platform = patch.platform ?? cur.platform;
    const orientation = patch.orientation ?? cur.orientation;
    let profile: RelayProfile = { ...cur.profile, ...(patch.profile ?? {}), codec: 'h264', audioCodec: 'aac' };
    // changement d'orientation sans profil explicite : on bascule les dimensions par défaut
    if (patch.orientation && patch.orientation !== cur.orientation && !patch.profile) profile = { ...profile, width: orientation === 'portrait' ? 1080 : 1920, height: orientation === 'portrait' ? 1920 : 1080 };
    const sec = secretName(id);
    if (patch.clearKey) this.ctx.vault.delete(sec);
    if (patch.streamKey) this.ctx.vault.set(sec, patch.streamKey);
    const hasKey = this.ctx.vault.has(sec);
    this.ctx.db.run('UPDATE stream_destinations SET label = ?, platform = ?, orientation = ?, profile = ?, rtmp_url = ?, key_secret_name = ?, enabled = ?, updated_at = ? WHERE id = ?',
      patch.label ?? cur.label, platform, orientation, j({ ...profile, portraitOffsetX: patch.portraitOffsetX ?? cur.portraitOffsetX }), rtmpUrl, hasKey ? sec : null, (patch.enabled ?? cur.enabled) ? 1 : 0, nowIso(), id);
    return this.get(id)!;
  }

  remove(id: string): void {
    this.require(id);
    this.ctx.vault.delete(secretName(id));
    this.ctx.db.run('DELETE FROM stream_destinations WHERE id = ?', id);
  }

  reorder(ids: string[]): void {
    this.ctx.db.transaction(() => { ids.forEach((id, i) => this.ctx.db.run('UPDATE stream_destinations SET position = ?, updated_at = ? WHERE id = ?', i, nowIso(), id)); });
  }

  /** Vue publique : état d'exécution fourni par le gestionnaire de sessions. */
  toView(d: DestinationRecord, run?: { state: DestinationState; lastError: string | null; stats: StreamDestination['stats']; simulated: boolean; rehearsal: boolean }, idleState?: DestinationState): DestinationView {
    const state: DestinationState = run ? run.state : (!this.isConfigured(d) ? 'unconfigured' : (idleState ?? 'ready'));
    return {
      id: d.id, label: d.label, platform: d.platform, orientation: d.orientation, profile: d.profile, rtmpUrl: d.rtmpUrl, hasKey: d.hasKey, enabled: d.enabled,
      state, lastError: run?.lastError ?? null, stats: run?.stats, portraitOffsetX: d.portraitOffsetX, position: d.position, simulated: run?.simulated ?? false, rehearsal: run?.rehearsal ?? false, createdAt: d.createdAt, updatedAt: d.updatedAt,
    };
  }
}

/** Estimation du débit montant : somme vidéo + audio des destinations retenues (hors marge ; conseiller 1,5× en pratique). */
export function estimateUplinkKbps(dests: Pick<DestinationRecord, 'profile'>[]): number {
  return dests.reduce((s, d) => s + d.profile.videoKbps + d.profile.audioKbps, 0);
}

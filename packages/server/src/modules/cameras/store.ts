import type { AppContext } from '../../context.js';
import { j, pj } from '../../db/database.js';
import { newId, nowIso } from '../../ids.js';
import type { CameraSource, CameraSourceKind, PairingSession } from '@eyamba/shared';

/**
 * Accès aux tables `camera_sources` et `pairing_sessions` (migration 006) et publication des tranches d'état
 * `cameras` (CameraSource[]) et `pairing` (PairingSession[] en cours).
 *
 * Réglages internes d'une source (colonne `settings`, JSON) :
 * - `deviceTokenHash` : empreinte SHA-256 du jeton d'appareil (téléphones) — jamais le jeton lui-même ;
 * - `deviceInfo` : { ua, label, platform } déclaré par le téléphone à l'appairage ;
 * - `hasPassword` : une source IP dont le mot de passe est dans le coffre (`cameras.<id>.password`) ;
 * - autres clés déclaratives (device, url, username, path, notes) pour les sources non smartphone.
 */
export interface SourceRow { id: string; label: string; kind: CameraSourceKind; status: CameraSource['status']; settings: string; approved_at: string | null; revoked_at: string | null; last_seen_at: string | null; created_at: string }
export interface SessionRow { id: string; code: string; secret_hash: string; created_at: string; expires_at: string; state: PairingSession['state']; source_id: string | null; device_info: string | null; created_by: string | null }
export type SourceSettings = Record<string, unknown> & { deviceTokenHash?: string; deviceInfo?: Record<string, unknown>; hasPassword?: boolean };
export type CameraStats = NonNullable<CameraSource['stats']> & { lens?: string };

/** Statistiques vivantes (mémoire seulement) : dernier rapport du téléphone et horodatage de réception. */
const liveStats = new Map<string, { stats: CameraStats; at: number }>();

export function statsOf(id: string): { stats: CameraStats; at: number } | undefined { return liveStats.get(id); }
export function setStats(id: string, stats: CameraStats, at = Date.now()): void { liveStats.set(id, { stats, at }); }
export function clearStats(id: string): void { liveStats.delete(id); }
export function allStats(): Map<string, { stats: CameraStats; at: number }> { return liveStats; }

export function rowToSource(r: SourceRow): CameraSource {
  const s = pj<SourceSettings>(r.settings, {});
  const live = liveStats.get(r.id);
  const out: CameraSource = { id: r.id, label: r.label, kind: r.kind, status: r.status, approvedAt: r.approved_at, lastSeenAt: r.last_seen_at ?? undefined };
  if (live) out.stats = live.stats;
  // Les réglages publics (sans empreinte de jeton) sont exposés pour les sources déclaratives.
  const pub: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (k !== 'deviceTokenHash') pub[k] = v;
  return Object.assign(out, { settings: pub }) as CameraSource;
}

export function getSourceRow(ctx: AppContext, id: string): SourceRow | undefined { return ctx.db.get<SourceRow>('SELECT * FROM camera_sources WHERE id = ?', id); }
export function getSource(ctx: AppContext, id: string): CameraSource | undefined { const r = getSourceRow(ctx, id); return r && rowToSource(r); }
export function listSources(ctx: AppContext): CameraSource[] { return ctx.db.all<SourceRow>('SELECT * FROM camera_sources ORDER BY created_at').map(rowToSource); }
export function sourceSettings(ctx: AppContext, id: string): SourceSettings { const r = getSourceRow(ctx, id); return r ? pj<SourceSettings>(r.settings, {}) : {}; }
export function setSourceSettings(ctx: AppContext, id: string, settings: SourceSettings): void { ctx.db.run('UPDATE camera_sources SET settings = ? WHERE id = ?', j(settings), id); }
export function setSourceStatus(ctx: AppContext, id: string, status: CameraSource['status'], seen = false): boolean {
  const r = seen
    ? ctx.db.run('UPDATE camera_sources SET status = ?, last_seen_at = ? WHERE id = ? AND status <> ?', status, nowIso(), id, status)
    : ctx.db.run('UPDATE camera_sources SET status = ? WHERE id = ? AND status <> ?', status, id, status);
  return r.changes > 0;
}
export function touchSource(ctx: AppContext, id: string): void { ctx.db.run('UPDATE camera_sources SET last_seen_at = ? WHERE id = ?', nowIso(), id); }

export function createSource(ctx: AppContext, input: { label: string; kind: CameraSourceKind; settings?: SourceSettings; status?: CameraSource['status']; approvedAt?: string | null }): CameraSource {
  const id = newId(); const now = nowIso();
  ctx.db.run('INSERT INTO camera_sources (id, label, kind, status, settings, approved_at, created_at) VALUES (?,?,?,?,?,?,?)', id, input.label, input.kind, input.status ?? 'offline', j(input.settings ?? {}), input.approvedAt ?? null, now);
  return getSource(ctx, id)!;
}
export function deleteSource(ctx: AppContext, id: string): boolean { liveStats.delete(id); return ctx.db.run('DELETE FROM camera_sources WHERE id = ?', id).changes > 0; }

/* ---- sessions d'appairage ---- */
export function rowToSession(r: SessionRow): PairingSession {
  return { id: r.id, code: r.code, createdAt: r.created_at, expiresAt: r.expires_at, state: r.state, sourceId: r.source_id, deviceInfo: pj<Record<string, unknown> | undefined>(r.device_info, undefined) };
}
export function getSessionRow(ctx: AppContext, id: string): SessionRow | undefined { return ctx.db.get<SessionRow>('SELECT * FROM pairing_sessions WHERE id = ?', id); }
/** Sessions non terminées (en attente de téléphone ou d'approbation). */
export function listOpenSessions(ctx: AppContext): PairingSession[] {
  return ctx.db.all<SessionRow>("SELECT * FROM pairing_sessions WHERE state IN ('waiting','pending_approval') ORDER BY created_at").map(rowToSession);
}
export function findWaitingByCode(ctx: AppContext, code: string): SessionRow | undefined {
  return ctx.db.get<SessionRow>("SELECT * FROM pairing_sessions WHERE code = ? AND state = 'waiting' ORDER BY created_at DESC LIMIT 1", code);
}
export function codeInUse(ctx: AppContext, code: string): boolean { return !!ctx.db.get("SELECT 1 AS x FROM pairing_sessions WHERE code = ? AND state IN ('waiting','pending_approval')", code); }
export function setSessionState(ctx: AppContext, id: string, state: PairingSession['state'], extra: { sourceId?: string | null; deviceInfo?: Record<string, unknown> } = {}): void {
  ctx.db.run('UPDATE pairing_sessions SET state = ?, source_id = COALESCE(?, source_id), device_info = COALESCE(?, device_info) WHERE id = ?', state, extra.sourceId ?? null, extra.deviceInfo ? j(extra.deviceInfo) : null, id);
}
/** Sessions ouvertes dont l'échéance est passée (à expirer). */
export function expiredOpenSessions(ctx: AppContext): SessionRow[] {
  return ctx.db.all<SessionRow>("SELECT * FROM pairing_sessions WHERE state IN ('waiting','pending_approval') AND expires_at < ?", nowIso());
}

export function publishCameras(ctx: AppContext): CameraSource[] { const l = listSources(ctx); ctx.state.set('cameras', l); return l; }
export function publishPairing(ctx: AppContext): PairingSession[] { const l = listOpenSessions(ctx); ctx.state.set('pairing', l); return l; }

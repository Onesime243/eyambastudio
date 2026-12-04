import { useEffect, useState } from 'react';
import { get, post, setToken } from './api.js';
import { wsClient } from './ws.js';
import type { Permission, UserPublic } from '@eyamba/shared';

export interface SystemInfo { name: string; version: string; mode: 'dev' | 'prod'; simulatedAllowed: boolean; needsSetup: boolean; church: { name: string; locale: 'fr' | 'en'; timezone: string } | null; vaultProvider: string }
export interface Session { user: UserPublic | null; permissions: Set<Permission>; system: SystemInfo | null; loading: boolean; error?: string }

const listeners = new Set<() => void>();
let current: Session = { user: null, permissions: new Set(), system: null, loading: true };
function setSession(s: Partial<Session>) { current = { ...current, ...s }; for (const l of listeners) l(); }

export async function refreshSession(): Promise<void> {
  try {
    const [system, me] = await Promise.all([get<SystemInfo>('/system'), get<{ user: UserPublic | null; permissions: Permission[] }>('/auth/me')]);
    setSession({ system, user: me.user, permissions: new Set(me.permissions), loading: false, error: undefined });
  } catch (e) { setSession({ loading: false, error: (e as Error).message }); }
}
export async function login(username: string, password: string): Promise<void> {
  const r = await post<{ token: string }>('/auth/login', { username, password, client: 'operator-ui' });
  setToken(r.token); await refreshSession(); wsClient.reconnect();
}
export async function logout(): Promise<void> { try { await post('/auth/logout'); } finally { setToken(null); await refreshSession(); wsClient.reconnect(); } }
export function useSession(): Session {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((x) => x + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  return current;
}
export function can(s: Session, p: Permission): boolean { return s.permissions.has(p); }

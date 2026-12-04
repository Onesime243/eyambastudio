import { t } from '../i18n/index.js';

/** Client HTTP de l'API locale (cookie de session + en-tête anti-CSRF). */
export class ApiError extends Error { constructor(public status: number, public code: string, message: string, public issues?: unknown) { super(message); } }

let bearer: string | null = sessionStorage.getItem('eyamba.token');
export function setToken(t: string | null) { bearer = t; if (t) sessionStorage.setItem('eyamba.token', t); else sessionStorage.removeItem('eyamba.token'); }
export function getToken() { return bearer; }

export async function api<T = unknown>(method: string, path: string, body?: unknown, opts: { raw?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-eyamba-client': 'operator-ui' };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(`/api/v1${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  if (opts.raw) return r as unknown as T;
  const text = await r.text(); let data: unknown = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) { const e = (data as { error?: { code: string; message: string; issues?: unknown } })?.error; throw new ApiError(r.status, e?.code ?? 'http_error', e?.message ?? t('common.error.http', { status: r.status }), e?.issues); }
  return data as T;
}
export const get = <T = unknown>(p: string) => api<T>('GET', p);
export const post = <T = unknown>(p: string, b?: unknown) => api<T>('POST', p, b);
export const patch = <T = unknown>(p: string, b?: unknown) => api<T>('PATCH', p, b);
export const put = <T = unknown>(p: string, b?: unknown) => api<T>('PUT', p, b);
export const del = <T = unknown>(p: string) => api<T>('DELETE', p);

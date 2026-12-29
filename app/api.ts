import { QueryClient, keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Settings } from '../shared/types';
import { sessionEnded, token } from './session';

export class ApiError extends Error { constructor(message: string, readonly status: number, /** Seconds to wait, when the server says so. */ readonly wait = 0) { super(message); } }

/** Calls the API as the owner. `json` sends an object, `file` sends a picture. Errors have a message the owner can read. */
export async function api<T = unknown>(path: string, x: { method?: string; json?: unknown; file?: Blob; keepalive?: boolean } = {}): Promise<T> {
  const t = await token(), headers: Record<string, string> = t ? { authorization: `Bearer ${t}` } : {};
  if (x.json !== undefined) headers['content-type'] = 'application/json'; else if (x.file) headers['content-type'] = x.file.type;
  let r: Response;
  try { r = await fetch(`/api${path}`, { method: x.method ?? (x.json !== undefined || x.file ? 'POST' : 'GET'), headers, body: x.json !== undefined ? JSON.stringify(x.json) : x.file, keepalive: x.keepalive }); } catch { throw new ApiError('No connection. Check your internet and try again.', 0); }
  if (r.ok) return (r.headers.get('content-type')?.includes('json') ? r.json() : r.blob()) as Promise<T>;
  if (r.status === 401) sessionEnded();
  throw new ApiError(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.', r.status, Number(r.headers.get('retry-after')) || 0);
}

export const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500), placeholderData: keepPreviousData } } });
/** Reads a path and keeps it fresh. Pass null to wait. */
export const useGet = <T,>(path: string | null) => useQuery({ queryKey: [path ?? ''], queryFn: () => api<T>(path!), enabled: path !== null });
/** Reads again everything whose path starts with one of these, for example refresh('/orgs', '/invoices'). */
export const refresh = (...starts: string[]) => queries.invalidateQueries({ predicate: (q) => starts.some((s) => String(q.queryKey[0]).startsWith(s)) });
export const useSettings = () => useGet<Settings>('/settings').data;
/** ?a=1&b=2, without empty values. */
export function qs(o: Record<string, string | number | null | undefined | false>) { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v) p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ''; }

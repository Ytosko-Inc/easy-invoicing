import type { Context, Next } from 'hono';
import { Oops, type App } from './http';
import type { Env } from './env';

type Claims = { sub?: string; email?: string; exp?: number; iss?: string; aud?: string | string[]; role?: string };
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(bytes(s)));

/** Asks Supabase. When it does not answer for a moment, that is not the same as being signed out: the app tries again and the owner stays in. */
async function ask(url: string, x?: RequestInit) {
  const r = await fetch(url, x).catch(() => null); if (!r || r.status === 429 || r.status >= 500) throw new Oops('Your sign-in could not be checked. Please try again in a moment.', 503);
  return r;
}
let keys: { url: string; at: number; list: (JsonWebKey & { kid?: string })[] } | null = null;
async function keyFor(env: Env, kid: string) {
  const url = `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`, find = () => keys?.list.find((k) => k.kid === kid);
  if (!keys || keys.url !== url || Date.now() - keys.at > 6e5 || (!find() && Date.now() - keys.at > 3e4)) {
    const r = await ask(url); if (!r.ok) return null;
    keys = { url, at: Date.now(), list: ((await r.json()) as { keys: JsonWebKey[] }).keys };
  }
  return find() ?? null;
}
const seen = new Map<string, { claims: Claims; until: number }>();

/** Checks a Supabase session. New projects sign with ES256; older ones are checked by asking Supabase. */
export async function claimsOf(token: string, env: Env): Promise<Claims | null> {
  try {
    const [h, p, s] = token.split('.'); if (!h || !p || !s) return null;
    const head = json(h) as { alg: string; kid?: string }, claims = json(p) as Claims;
    if (!claims.exp || claims.exp * 1000 < Date.now() || claims.iss !== `${env.SUPABASE_URL}/auth/v1`) return null;
    if (head.alg === 'ES256' && head.kid) {
      const k = await keyFor(env, head.kid); if (!k) return null;
      const key = await crypto.subtle.importKey('jwk', k, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(s), new TextEncoder().encode(`${h}.${p}`))) ? claims : null;
    }
    const known = seen.get(token); if (known && known.until > Date.now()) return known.claims;
    const r = await ask(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_KEY, authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = (await r.json()) as { id: string; email?: string }, ok = { ...claims, sub: u.id, email: u.email };
    if (seen.size > 20) seen.clear();
    seen.set(token, { claims: ok, until: Date.now() + 6e4 }); return ok;
  } catch (e) { if (e instanceof Oops) throw e; return null; } // text that is not a session at all
}
export const isOwner = (c: Claims | null, env: Env) => !!c && c.role !== 'anon' && (env.OWNER_ID ? c.sub === env.OWNER_ID : !!env.OWNER_EMAIL && c.email?.toLowerCase() === env.OWNER_EMAIL.toLowerCase());

const open = /^\/api\/(config$|public\/|postmark\/)/;
export async function ownerOnly(c: Context<App>, next: Next) {
  if (open.test(c.req.path)) return next();
  const t = c.req.header('authorization')?.match(/^Bearer (.+)$/)?.[1], claims = t ? await claimsOf(t, c.env) : null;
  if (!claims) return c.json({ error: 'Please sign in' }, 401);
  if (!isOwner(claims, c.env)) return c.json({ error: 'This account can not use this app' }, 403);
  c.set('email', claims.email ?? '');
  return next();
}

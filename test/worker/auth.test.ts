import { Hono } from 'hono';
import { afterEach, expect, test, vi } from 'vitest';
import { ownerOnly } from '../../worker/auth';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';

const app = new Hono<App>().use('/api/*', ownerOnly).get('/api/settings', (c) => c.json({ ok: true })); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
const env = { SUPABASE_URL: 'https://s.test', SUPABASE_KEY: 'k', OWNER_ID: 'me' } as unknown as Env, part = (x: object) => btoa(JSON.stringify(x)).replace(/=+$/, '');
let n = 0; const session = () => `${part({ alg: 'HS256' })}.${part({ exp: Date.now() / 1000 + 3600, iss: 'https://s.test/auth/v1', n: n++ })}.x`;
const ask = async (answer: () => Promise<Response>, token = session()) => { vi.stubGlobal('fetch', answer); return (await app.request('/api/settings', { headers: { authorization: `Bearer ${token}` } }, env)).status; };
afterEach(() => vi.unstubAllGlobals());

test('only the owner gets in', async () => {
  expect(await ask(async () => Response.json({ id: 'me' }))).toBe(200); expect(await ask(async () => Response.json({ id: 'other' }))).toBe(403);
  expect(await ask(async () => new Response('{}', { status: 403 }))).toBe(401); expect(await ask(async () => Response.json({ id: 'me' }), 'nonsense')).toBe(401); expect((await app.request('/api/settings', {}, env)).status).toBe(401);
});
test('when Supabase does not answer, the owner is asked to try again and is not signed out', async () => {
  expect(await ask(async () => { throw new TypeError('no network'); })).toBe(503); for (const status of [429, 500, 503]) expect(await ask(async () => new Response('', { status }))).toBe(503);
});

import { expect, test, vi } from 'vitest';

const answer = vi.hoisted(() => ({ now: {} as object }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { onAuthStateChange: () => {}, getSession: async () => answer.now } }) }));
test('no connection to Supabase is not the same as being signed out', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ supabaseUrl: 'https://x', supabaseKey: 'k' })); const { token } = await import('../../app/session');
  answer.now = { data: { session: null }, error: { name: 'AuthRetryableFetchError' } }; await expect(token()).rejects.toThrow('No connection');
  answer.now = { data: { session: null }, error: null }; expect(await token()).toBeNull(); answer.now = { data: { session: { access_token: 't' } }, error: null }; expect(await token()).toBe('t');
});

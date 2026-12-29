import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';

/** Signed in until the owner logs out: the session is kept in this browser and renews itself. */
let client: Promise<SupabaseClient> | null = null, state: 'loading' | 'in' | 'out' | 'offline' = 'loading', checking = false;
const watchers = new Set<() => void>(), set = (s: typeof state) => { if (s !== state) { state = s; watchers.forEach((f) => f()); } };

/** From the server, once the app has started. */
export const config = { brandfetchId: '' };

export function supabase() {
  return (client ??= fetch('/api/config', { cache: 'no-store' }).then(async (r) => {
    if (!r.ok) throw new Error('No connection');
    const c = (await r.json()) as { supabaseUrl: string; supabaseKey: string; brandfetchId?: string };
    config.brandfetchId = c.brandfetchId ?? '';
    const { createClient } = await import('@supabase/supabase-js'); // not loaded on the client's page
    const s = createClient(c.supabaseUrl, c.supabaseKey, { auth: { storageKey: 'easy-invoicing', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    s.auth.onAuthStateChange((e, session) => { if (e === 'SIGNED_OUT') set('out'); else if (!checking) set(session ? 'in' : 'out'); });
    return s;
  }).catch((e) => { client = null; if (state === 'loading' || state === 'offline') set('offline'); throw e; }));
}
/** Null when signed out. Without a connection to Supabase the session can't be renewed for a moment; that is not the same as being signed out. */
export async function token(): Promise<string | null> {
  const { data, error } = await (await supabase()).auth.getSession(); if (error?.name === 'AuthRetryableFetchError') throw new Error('No connection. Check your internet and try again.');
  return data.session?.access_token ?? null;
}
export async function signIn(email: string, password: string): Promise<string | null> {
  const { auth } = await supabase(); checking = true;
  try {
    const { data, error } = await auth.signInWithPassword({ email, password });
    if (error) return error.status === 400 ? 'The email or password is not right' : error.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'Could not sign in. Please try again.';
    // The Supabase project may have other users. They stay on the sign-in page.
    const r = await fetch('/api/settings', { headers: { authorization: `Bearer ${data.session.access_token}` } });
    if (r.status === 403) { await auth.signOut({ scope: 'local' }); return 'This account can not use this app'; }
    set('in'); return null;
  } finally { checking = false; }
}
export const signOut = async () => { await (await supabase()).auth.signOut({ scope: 'local' }); set('out'); };
/** The API said the session is over. The page stays as it is, with sign-in on top. */
export const sessionEnded = () => set('out');
export const useSession = () => useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => state);

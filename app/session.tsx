import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';

/** Signed in until the owner logs out: the session is kept in this browser and renews itself. */
let client: Promise<SupabaseClient> | null = null, state: 'loading' | 'in' | 'out' | 'offline' = 'loading';
const watchers = new Set<() => void>(), set = (s: typeof state) => { if (s !== state) { state = s; watchers.forEach((f) => f()); } };

export function supabase() {
  return (client ??= fetch('/api/config', { cache: 'no-store' }).then(async (r) => {
    if (!r.ok) throw new Error('No connection');
    const c = (await r.json()) as { supabaseUrl: string; supabaseKey: string };
    const { createClient } = await import('@supabase/supabase-js'); // not loaded on the client's page
    const s = createClient(c.supabaseUrl, c.supabaseKey, { auth: { storageKey: 'easy-invoicing', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    s.auth.onAuthStateChange((e, session) => { if (e === 'SIGNED_OUT') set('out'); else set(session ? 'in' : 'out'); });
    return s;
  }).catch((e) => { client = null; if (state === 'loading' || state === 'offline') set('offline'); throw e; }));
}
export const token = async () => (await (await supabase()).auth.getSession()).data.session?.access_token ?? null;
export async function signIn(email: string, password: string): Promise<string | null> {
  const { error } = await (await supabase()).auth.signInWithPassword({ email, password });
  return error ? (error.status === 400 ? 'The email or password is not right' : 'Could not sign in. Please try again.') : null;
}
export const signOut = async () => { await (await supabase()).auth.signOut({ scope: 'local' }); set('out'); };
/** The API said the session is over. The page stays as it is, with sign-in on top. */
export const sessionEnded = () => set('out');
export const useSession = () => useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => state);

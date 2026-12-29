import { useSyncExternalStore } from 'react';
import type { Settings } from '../../../shared/types';
import { api, queries, refresh } from '../../api';

/** What was changed but not saved. It is kept here, not in a tab, so it survives moving between tabs and pages. */
type Parts = Pick<Settings, 'profile' | 'business' | 'signature' | 'texts' | 'sending'> & { keys: { server: string; account: string; gemini: string } };
export type PartName = keyof Parts;
let drafts: { [P in PartName]?: Partial<Parts[P]> } = {};
const watchers = new Set<() => void>(), watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
const put = (part: PartName, x: object) => { drafts = { ...drafts, [part]: x }; watchers.forEach((f) => f()); };
window.addEventListener('beforeunload', (e) => { if (Object.values(drafts).some((x) => Object.keys(x).length)) e.preventDefault(); });

/** The same values, whatever order their fields are in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const k = Object.keys(a), o = b as Record<string, unknown>; return k.length === Object.keys(b).length && k.every((x) => same((a as Record<string, unknown>)[x], o[x]));
}
export const useChanged = () => { const d = useSyncExternalStore(watch, () => drafts); return (part: PartName) => Object.keys(d[part] ?? {}).length > 0; };

export function usePart<P extends PartName>(part: P, saved: Parts[P]) {
  type T = Parts[P]; type K = keyof T & string;
  const mine = (useSyncExternalStore(watch, () => drafts)[part] ?? {}) as Partial<T>, now = () => ({ ...drafts[part] }) as Partial<T>;
  const undo = (...keys: K[]) => { const d = now(); for (const k of keys) delete d[k]; put(part, d); };
  return {
    value: { ...saved, ...mine } as T,
    set: (x: Partial<T>) => { const d = { ...now(), ...x }; for (const k of Object.keys(x) as K[]) if (same(d[k], saved[k])) delete d[k]; put(part, d); },
    changed: (...keys: K[]) => keys.some((k) => k in mine), undo,
    /** Saves these fields. What was typed while saving stays as not saved. */
    save: async (...keys: K[]) => {
      const d = now(), sent = Object.fromEntries(keys.filter((k) => k in d).map((k) => [k, d[k]])) as Partial<T>;
      await saveSettings(part, sent); undo(...keys.filter((k) => same(now()[k], sent[k])));
    },
  };
}
export async function saveSettings(part: PartName, x: object) {
  const s = await api<Settings>(`/settings/${part}`, { method: 'PUT', json: x });
  await queries.cancelQueries({ queryKey: ['/settings'] }); queries.setQueryData(['/settings'], s); void refresh('/invoices');
}

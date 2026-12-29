import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { same, usePart } from '../../app/screens/settings/draft';
import { defaultBusiness } from '../../shared/defaults';

vi.mock('../../app/session', () => ({ token: async () => 't', sessionEnded: () => {} }));
afterEach(() => vi.unstubAllGlobals());
const saved = { ...defaultBusiness, business: 'Sample', city: 'Old town' }, use = () => renderHook(() => usePart('business', saved)).result;

test('changes stay when the tab is left, and go away when they are typed back', () => {
  const first = renderHook(() => usePart('business', saved)); act(() => first.result.current.set({ city: 'New town', phone: '1' })); first.unmount();
  const again = use(); expect(again.current.value).toMatchObject({ business: 'Sample', city: 'New town', phone: '1' }); expect(again.current.changed('city')).toBe(true); expect(again.current.changed('business')).toBe(false);
  act(() => again.current.set({ city: 'Old town', phone: '' })); expect(again.current.changed('city', 'phone')).toBe(false);
});
test('saving sends only what changed; what is typed meanwhile stays not saved', async () => {
  let answer = (_: Response) => {}; const asked: unknown[] = [];
  vi.stubGlobal('fetch', (_: string, x: RequestInit) => { asked.push(JSON.parse(String(x.body))); return new Promise<Response>((r) => { answer = r; }); });
  const p = use(); act(() => p.current.set({ city: 'New town', phone: '1' })); let done: Promise<void>; await act(async () => { done = p.current.save('city', 'phone'); await new Promise((r) => setTimeout(r)); });
  act(() => p.current.set({ phone: '12' })); await act(async () => { answer(Response.json({})); await done; });
  expect(asked).toEqual([{ city: 'New town', phone: '1' }]); expect(p.current.changed('city')).toBe(false); expect(p.current.value.phone).toBe('12'); act(() => p.current.undo('phone'));
});
test('a failed save keeps the changes', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ error: 'No' }, { status: 400 })); const p = use(); act(() => p.current.set({ city: 'X' }));
  await act(async () => { await expect(p.current.save('city')).rejects.toThrow('No'); }); expect(p.current.changed('city')).toBe(true);
});
test('the order of fields does not matter', () => { expect(same({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ d: 3, c: 2 }], a: 1 })).toBe(true); expect(same({ a: 1 }, { a: 1, b: undefined })).toBe(false); expect(same([1], [1, 2])).toBe(false); });

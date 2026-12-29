import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { readMoney, readPercent, readQty, showMoney } from '../../app/screens/editor/numbers';
import type { InvoiceToEdit, Line } from '../../shared/types';
import { at, base, it, kept, line, main, mina, no, org, price, show } from './editor';

vi.mock('../../app/session', () => ({ token: async () => 't', sessionEnded: () => {}, config: {} }));

test('numbers: read what is clear, refuse what could mean two things', () => {
  expect(['1,250.50', '1250.5', '12,34,567.8', '.5', ' 75 ', ''].map(readMoney)).toEqual([125_050, 125_050, 123_456_780, 50, 7_500, 0]);
  expect(['12,50', '1.250,50', '1,2', 'abc', '-5', '1e5', '99999999999999'].map(readMoney)).toEqual(Array(7).fill(null));
  expect(['1.125', '1,000', '0', '1.0001', '', '-1'].map(readQty)).toEqual([1.125, 1000, null, null, null, null]);
  expect(['12.5', '100', '100.1', ''].map(readPercent)).toEqual([12.5, 100, null, 0]); expect([showMoney(125_050), showMoney(0)]).toEqual(['1,250.50', '']);
});

test('nothing is made until an organization is chosen; then the address is the draft, once', async () => {
  it.v = base({ people: { to: [], cc: [], bcc: [] }, chosen: [] }); const router = show('/invoices/new'); const row = await screen.findByText('Acme'); expect(it.puts).toEqual([]);
  await userEvent.dblClick(row); await waitFor(() => expect(router.state.location.pathname).toBe(`/invoices/${it.v.id}/edit/client`)); expect(it.puts).toEqual([{ orgId: 'o1' }]);
  await userEvent.click(await screen.findByRole('button', { name: 'Use the same people' })); expect(screen.getByRole('button', { name: 'Remove Mina' })).toBeTruthy();
});

test('it saves by itself a moment after typing, only what changed, and shows it nicely after leaving the box', async () => {
  show(`/invoices/${it.v.id}/edit/items`); const p = await price(); await userEvent.clear(p); await userEvent.type(p, '1,250.5'); expect(p.value).toBe('1,250.5'); expect(it.puts).toHaveLength(0); expect(kept()).toContain('125050');
  await waitFor(() => expect(it.puts).toHaveLength(1), { timeout: 2500 }); expect(Object.keys(it.puts[0]!).sort()).toEqual(['content', 'currency', 'updatedAt']); expect((it.puts[0]!.content as { lines: Line[] }).lines[0]!.price).toBe(125_050);
  await screen.findByText('Saved'); expect(kept()).toBeNull(); await userEvent.tab(); expect(p.value).toBe('1,250.50');
});
test('an unclear price brings the old one back', async () => { show(`/invoices/${it.v.id}/edit/items`); const p = await price(); await userEvent.clear(p); await userEvent.type(p, '12,50'); expect(p.getAttribute('aria-invalid')).toBe('true'); await userEvent.tab(); expect(p.value).toBe('100.00'); });

test('no connection: it stays in this browser, and the next visit saves it', async () => {
  it.put = () => { throw new TypeError('offline'); }; const router = show(`/invoices/${it.v.id}/edit/items`), p = await price(); await userEvent.clear(p); await userEvent.type(p, '75');
  await screen.findByText(/Not saved, trying again/, {}, { timeout: 2500 }); expect(kept()).toContain('7500');
  await act(async () => { await router.navigate('/invoices'); }); it.put = () => Response.json({ updatedAt: at(9), nextAt: null });
  await act(async () => { await router.navigate(`/invoices/${it.v.id}/edit/items`); }); expect((await price()).value).toBe('75.00'); await waitFor(() => expect(kept()).toBeNull(), { timeout: 7000 }); expect((it.puts.at(-1)!.content as { lines: Line[] }).lines[0]!.price).toBe(7_500);
}, 15_000);
test('after a refresh, what was not saved is there again and is saved', async () => {
  localStorage.setItem(`invoice:${it.v.id}`, JSON.stringify({ base: it.v.updatedAt, edit: { content: { ...it.v.content, po: 'PO-7', lines: [{ ...line({ price: 4_200 }), key: 'a' }] } }, org, known: { p1: mina } }));
  show(`/invoices/${it.v.id}/edit/items`); expect((await price()).value).toBe('42.00'); await waitFor(() => expect(it.puts).toHaveLength(1)); expect(it.puts[0]!.updatedAt).toBe(it.v.updatedAt);
});
test('changed in another tab: it asks, and keeps what was chosen', async () => {
  it.put = () => (it.puts.length === 1 ? no(409, 'This invoice was changed in another tab') : Response.json({ updatedAt: at(9), nextAt: null }));
  show(`/invoices/${it.v.id}/edit/items`); const p = await price(); it.v = { ...it.v, updatedAt: at(5), content: { ...it.v.content, po: 'THEIRS' } }; await userEvent.clear(p); await userEvent.type(p, '5');
  await screen.findByText(/Which one do you want to keep/, {}, { timeout: 2500 }); expect(main('Send now').disabled).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: 'Keep this one' })); await waitFor(() => expect(it.puts).toHaveLength(2)); expect(it.puts[1]).toMatchObject({ updatedAt: at(5), content: { po: '' } }); expect(screen.queryByText(/Which one/)).toBeNull();
});
test('an answer that got lost is not taken for another tab', async () => {
  it.put = () => { if (it.puts.length === 1) { it.v = { ...it.v, updatedAt: at(5), content: it.puts[0]!.content as InvoiceToEdit['content'] }; throw new TypeError('lost'); } return it.puts.length === 2 ? no(409, 'changed') : Response.json({ updatedAt: at(9), nextAt: null }); };
  show(`/invoices/${it.v.id}/edit/items`); const p = await price(); await userEvent.clear(p); await userEvent.type(p, '5'); await screen.findByText(/trying again/, {}, { timeout: 2500 }); await userEvent.type(p, '0');
  await waitFor(() => expect(it.puts).toHaveLength(3), { timeout: 4000 }); expect(it.puts[2]).toMatchObject({ updatedAt: at(5) }); expect((it.puts[2]!.content as { lines: Line[] }).lines[0]!.price).toBe(5_000); expect(screen.queryByText(/Which one/)).toBeNull();
}, 10_000);


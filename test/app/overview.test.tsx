import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { queries } from '../../app/api';
import { Bars } from '../../app/screens/overview/Bars';
import Overview, { period } from '../../app/screens/overview/Overview';
import type { Overview as Data } from '../../shared/overview';

vi.mock('../../app/session', () => ({ token: async () => 't', sessionEnded: () => {} }));
const data: Data = { today: '2026-12-29', first: '2026-10-05', from: '2026-10-05', to: '2026-12-29', currency: 'BDT', show: '', totals: { paid: 1_274_510_050, unpaid: 100, overdue: 0 }, unit: 'month', bars: [{ from: '2026-10-05', to: '2026-10-31', amount: 1_274_510_150 }, { from: '2026-11-01', to: '2026-11-30', amount: 0 }, { from: '2026-12-01', to: '2026-12-29', amount: -100 }], rows: [], count: 0, next: [], converted: false, rateDay: null, estimated: false, missing: [], start: null };
let asked: string[] = [], answer: Partial<Data> = {}, alerts: unknown = null;
beforeEach(() => { asked = []; answer = {}; alerts = null; queries.clear(); localStorage.clear();
  vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return u.startsWith('/api/alerts') ? Response.json(alerts ?? { error: 'This was not found' }, { status: alerts ? 200 : 404 }) : u.startsWith('/api/settings') ? Response.json({ today: '2026-12-29' }) : Response.json({ ...data, show: new URL(u, 'http://x').searchParams.get('show') ?? '', ...answer }); }); });
afterEach(() => vi.unstubAllGlobals());
const Where = () => <output>{useLocation().search}</output>, open = (at = '') => render(<QueryClientProvider client={queries}><MemoryRouter initialEntries={[`/overview${at}`]}><Overview /><Where /></MemoryRouter></QueryClientProvider>);
const where = () => document.querySelector('output')!.textContent, last = () => asked.filter((u) => u.startsWith('/api/overview')).at(-1);

test('the bars: arrow keys read each one, Esc hides it, and a table has every exact amount', () => {
  render(<Bars d={data} title="Income by month" color={{ bar: '#fff', strong: '#000' }} />);
  const chart = screen.getByRole('group', { name: /Income by month/ }), tip = () => screen.queryByRole('status')?.textContent;
  fireEvent.keyDown(chart, { key: 'ArrowRight' }); expect(tip()).toBe('-৳1.00 1 Dec to 29 Dec 2026'); fireEvent.keyDown(chart, { key: 'ArrowLeft' }); expect(tip()).toBe('৳0.00 November 2026');
  fireEvent.keyDown(chart, { key: 'Home' }); fireEvent.keyDown(chart, { key: 'ArrowLeft' }); expect(tip()).toBe('৳12,745,101.50 5 Oct to 31 Oct 2026'); fireEvent.keyDown(chart, { key: 'Escape' }); expect(tip()).toBeUndefined();
  expect(within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.lastChild!.textContent)).toEqual(['৳12,745,101.50', '৳0.00', '-৳1.00']);
  expect([...chart.querySelectorAll('.gl')].map((g) => g.textContent)).toEqual(['-৳5M', '৳0', '৳5M', '৳10M', '৳15M']); expect(chart.querySelectorAll('.bs i')).toHaveLength(2);
});
test('a choice goes into the address, asks again, and can be taken back', async () => {
  open(); await userEvent.click(await screen.findByRole('button', { name: /Not paid yet/ })); expect(where()).toBe('?show=unpaid'); await waitFor(() => expect(last()).toContain('show=unpaid'));
  expect(await screen.findByText('Not paid yet: 0 invoices')).toBeTruthy(); expect(screen.getByRole('link', { name: 'See all in Invoices' }).getAttribute('href')).toBe('/invoices?status=unpaid%2Cpart');
  await userEvent.click(screen.getByRole('button', { name: /Not paid yet/ })); expect(where()).toBe('');
});
test('the currency is remembered, and the address wins over it', async () => {
  open(); await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Currency' }), 'GBP'); expect(where()).toBe('?currency=GBP'); document.body.innerHTML = '';
  open(); await waitFor(() => expect(last()).toContain('currency=GBP')); document.body.innerHTML = ''; open('?currency=EUR'); await waitFor(() => expect(last()).toContain('currency=EUR'));
});
test('periods in the address, also wrong ones', () => {
  const p = (q: string) => { const x = period((k) => new URLSearchParams(q).get(k) ?? '', '2026-12-29'); return [x.from, x.to, x.label]; };
  expect(p('')).toEqual(['', '', 'Lifetime income']); expect(p('range=year&year=2024')).toEqual(['2024-01-01', '2024-12-31', 'Income in 2024']); expect(p('range=month&month=2024-02')).toEqual(['2024-02-01', '2024-02-29', 'Income in February 2024']);
  expect(p('range=days&days=7')).toEqual(['2026-12-23', '2026-12-29', 'Income, last 7 days']); expect(p('range=month&month=2024-13')[0]).toBe('2026-12-01'); expect(p('range=days&days=x')[0]).toBe('2026-11-30'); expect(p('range=custom&from=2026-02-30&to=2026-03-01')).toEqual(['', '2026-03-01', 'Income in this period']); expect(p('range=toString')[2]).toBe('Lifetime income');
});
test('a new installation shows three steps instead of charts', async () => {
  answer = { first: null, start: { business: true, method: false, mail: false } }; open();
  expect(await screen.findByText('Get ready for your first invoice')).toBeTruthy(); expect(screen.getByText('Done')).toBeTruthy(); expect(screen.getByRole('link', { name: 'Add one: A payment method' }).getAttribute('href')).toBe('/payment-methods/add'); expect(screen.queryByLabelText('Currency')).toBeNull();
});
test('open problems show on top with a link; without that part of the API there are none', async () => {
  open(); await screen.findByText('Latest invoices'); expect(screen.queryByText(/need/)).toBeNull(); document.body.innerHTML = ''; queries.clear();
  alerts = [{ key: 'a', invoiceId: 'a', number: 'INVEXS2026001', link: '/invoices/INVEXS2026001', text: 'Email not delivered' }]; open(); expect(await screen.findByText('1 invoice needs you')).toBeTruthy(); expect(screen.getByRole('link', { name: 'INVEXS2026001' }).getAttribute('href')).toBe('/invoices/INVEXS2026001');
});
test('says when rates are an estimate, and names their source only when rates are used', async () => {
  answer = { converted: true, rateDay: '2026-12-29', estimated: true, missing: ['INR'] }; open();
  expect((await screen.findByText(/Some amounts are estimates/)).textContent).toBe('Some amounts are estimates with the exchange rates of 29 Dec 2026. Amounts in INR are left out until their exchange rate is here. Rates By Exchange Rate API');
});

import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { emptyContent } from '../../shared/defaults';
import { todayIn } from '../../shared/dates';
import type { Overview, Show } from '../../shared/overview';
import type { Currency } from '../../shared/types';
import { newCode } from '../../worker/load';
import { overview } from '../../worker/routes/overview';
import { testDb } from './db';

let db: Awaited<ReturnType<typeof testDb>>, org: string, n = 0;
const now = { USD: 1, BDT: 125, GBP: 0.8, EUR: 0.9, INR: 90 }, then = { USD: 1, BDT: 100, GBP: 0.5, EUR: 0.8, INR: 80 };
beforeAll(async () => { db = await testDb(); org = (await db.q<{ id: string }>(`insert into invoice.orgs (name, unit, currency) values ('Example Studio','EXS','GBP') returning id`))[0]!.id; });
afterAll(() => db.close());
beforeEach(async () => { vi.useRealTimers(); await db.q('delete from invoice.invoices'); await db.q('delete from invoice.rates'); await db.q('insert into invoice.rates values ($1,$2)', ['2026-12-29', now]); vi.useFakeTimers({ now: Date.parse('2026-12-29T06:00Z'), toFake: ['Date'] }); });

type Pay = [day: string, amount: number, rates?: object | null];
async function add(x: { cur?: Currency; total: number; issued?: string; due?: string; status?: string; pays?: Pay[]; shown?: boolean; next?: string; paused?: boolean; rule?: object }) {
  const pays = x.pays ?? [], got = pays.reduce((a, p) => a + p[1], 0), number = x.issued ? `INVEXS2026${String(++n).padStart(3, '0')}` : null;
  const id = (await db.q<{ id: string }>(`insert into invoice.invoices (code, org_id, number, status, content, texts, currency, total, received, issued_on, due_on, overdue_shown, next_at, paused, schedule) values ($1,$2,$3,$4,$5,'{}',$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
    [newCode(), org, number, x.status ?? (got >= x.total ? 'paid' : got > 0 ? 'part' : 'unpaid'), emptyContent(), x.cur ?? 'USD', x.total, got, x.issued ?? null, x.due ?? '2027-01-31', x.shown ?? false, x.next ?? null, x.paused ?? false, x.next ? { rule: x.rule ?? null } : null]))[0]!.id;
  for (const p of pays) await db.q('insert into invoice.payments (invoice_id, on_date, amount, rates) values ($1,$2,$3,$4)', [id, p[0], p[1], p[2] === undefined ? then : p[2]]);
  return number;
}
const get = (x: Partial<{ from: string; to: string; currency: Currency; show: Show }> = {}) => overview(db, { from: '', to: '', currency: 'USD', show: '', ...x });
const sum = (v: Overview) => v.bars.reduce((a, b) => a + b.amount, 0);

test('several currencies: a payment keeps the rate of its day, open amounts use the newest', async () => {
  await add({ cur: 'BDT', total: 100_000, issued: '2026-11-02', pays: [['2026-11-10', 100_000]] });
  await add({ cur: 'GBP', total: 8_000, issued: '2026-12-01' }); await add({ total: 5_000, issued: '2026-12-02', due: '2026-12-20' });
  const v = await get();
  expect(v.totals).toEqual({ paid: 1_000, unpaid: 10_000, overdue: 5_000 }); expect([v.converted, v.estimated, v.rateDay, v.missing]).toEqual([true, false, '2026-12-29', []]);
  expect((await get({ currency: 'BDT' })).totals).toEqual({ paid: 100_000, unpaid: 1_250_000, overdue: 625_000 });
});
test('a payment without a saved rate is an estimate, only when it is in another currency', async () => {
  await add({ cur: 'BDT', total: 125_000, issued: '2026-11-02', pays: [['2026-11-10', 125_000, null]] });
  expect(await get()).toMatchObject({ totals: { paid: 1_000 }, estimated: true, rateDay: '2026-12-29' });
  expect(await get({ currency: 'BDT' })).toMatchObject({ totals: { paid: 125_000 }, estimated: false, converted: false, rateDay: null });
});
test('without any rate the amount is left out and named', async () => {
  await db.q('delete from invoice.rates'); await add({ cur: 'GBP', total: 900, issued: '2026-12-01' }); await add({ total: 500, issued: '2026-12-01' });
  expect(await get()).toMatchObject({ totals: { unpaid: 500 }, missing: ['GBP'], converted: false });
});
test('part payments and refunds count on their own day; a month can be below zero', async () => {
  await add({ total: 10_000, issued: '2026-09-01', status: 'refunded', pays: [['2026-10-05', 10_000], ['2026-11-05', -10_000]] });
  await add({ total: 9_000, issued: '2026-09-02', pays: [['2026-10-06', 3_000]] });
  const v = await get({ from: '2026-08-01', to: '2026-12-31' });
  expect(v.unit).toBe('month'); expect(v.bars.map((b) => b.amount)).toEqual([0, 0, 13_000, -10_000, 0]); expect(v.totals).toEqual({ paid: 3_000, unpaid: 6_000, overdue: 0 });
  expect((await get({ from: '2026-11-01', to: '2026-11-30' })).totals.paid).toBe(-10_000);
});
test('the bars add up to the total for every range, also with amounts that do not divide', async () => {
  const cur: Currency[] = ['BDT', 'GBP', 'EUR', 'INR', 'USD'];
  for (let i = 0; i < 40; i++) { const day = new Date(Date.UTC(2026, 6, 1 + i * 4)).toISOString().slice(0, 10); await add({ cur: cur[i % 5], total: 1_001 + i * 37, issued: day, pays: i % 3 ? [[day, 777 + i, i % 2 ? then : null]] : [], due: i % 4 ? '2027-01-31' : '2026-08-01' }); }
  const all = await get({ currency: 'GBP' }); let byDay = 0;
  for (const show of ['paid', 'unpaid', 'overdue'] as const) for (const [from, to] of [['', ''], ['2026-07-03', '2026-10-20'], ['2026-08-01', '2026-08-31'], ['2025-01-01', '2026-12-31'], ['2010-05-05', '2026-12-31']] as const) { const v = await get({ currency: 'GBP', show, from, to }); expect(sum(v)).toBe(v.totals[show]); expect(v.totals[show]).toBeGreaterThan(0); }
  for (let m = 7; m <= 12; m++) byDay += (await get({ currency: 'GBP', from: `2026-${String(m).padStart(2, '0')}-01`, to: `2026-${String(m).padStart(2, '0')}-${m === 9 || m === 11 ? 30 : 31}` })).totals.paid;
  expect(byDay).toBe(all.totals.paid);
});
test('the first and last day of the period count, the days around it do not', async () => {
  for (const d of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) await add({ total: 100, issued: d, pays: [[d, 100]] });
  expect((await get({ from: '2026-12-01', to: '2026-12-31' })).totals.paid).toBe(200); expect((await get({ from: '2026-12-31', to: '2026-12-01' })).totals.paid).toBe(200);
  expect(await get()).toMatchObject({ first: '2026-11-30', from: '2026-11-30', to: '2027-01-01', totals: { paid: 400 } });
});
test("today and overdue follow the owner's clock in Dhaka, not UTC", async () => {
  await add({ total: 100, issued: '2026-12-01', due: '2026-12-29' });
  vi.setSystemTime(Date.parse('2026-12-29T17:59Z')); expect(await get()).toMatchObject({ today: '2026-12-29', to: '2026-12-29', totals: { unpaid: 100, overdue: 0 } });
  vi.setSystemTime(Date.parse('2026-12-29T18:00Z')); expect(todayIn('Asia/Dhaka')).toBe('2026-12-30'); expect(await get()).toMatchObject({ today: '2026-12-30', to: '2026-12-30', totals: { unpaid: 0, overdue: 100 } });
});
test('the list follows what is shown, newest first, six at most', async () => {
  for (let i = 1; i <= 8; i++) await add({ total: 100, issued: `2026-12-0${i}`, pays: i === 2 ? [['2026-12-28', 100]] : i === 3 ? [['2026-12-27', 40]] : [], shown: i === 5 });
  await add({ total: 100, issued: '2026-01-01', status: 'cancelled' }); await add({ total: 100 , status: 'draft' });
  const days = async (x: Parameters<typeof get>[0]) => { const v = await get(x); return [v.count, v.rows.map((r) => r.status).join()]; };
  expect((await get()).rows).toHaveLength(6); expect(await days({ show: 'paid' })).toEqual([2, 'paid,part']); expect(await days({ show: 'overdue' })).toEqual([1, 'overdue']); expect(await days({ show: 'unpaid' })).toEqual([6, 'unpaid,unpaid,unpaid,unpaid,part,unpaid']);
  expect(await days({ from: '2026-01-01', to: '2026-01-31' })).toEqual([0, 'cancelled']); expect((await get()).rows[0]).toMatchObject({ org: { name: 'Example Studio' }, total: 100, left: 100 });
});
test('going out next: the first five that are not paused, in the time zone of the owner', async () => {
  for (const [d, paused] of [['2027-01-05', false], ['2026-12-31', false], ['2026-12-30', true]] as const) await add({ total: 100, status: 'recurring', next: `${d}T20:30:00Z`, paused, rule: { kind: 'month', day: 31 } });
  const v = await get(); expect(v.next.map((x) => [x.day, x.time, x.rule])).toEqual([['2027-01-01', '02:30', { kind: 'month', day: 31 }], ['2027-01-06', '02:30', { kind: 'month', day: 31 }]]); expect(v.start).toEqual({ business: false, method: false, mail: false });
});
test('a wrong day is refused', async () => { await expect(get({ from: '2026-02-30' })).rejects.toThrow('Choose two days'); });

import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { convert, newestRates, readRates, saveRates } from '../../worker/rates';
import { testDb } from './db';

let db: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => { db = await testDb(); }); afterAll(() => db.close());
beforeEach(async () => { await db.q('delete from invoice.rates'); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const rates = { USD: 1, BDT: 125, GBP: 0.8, EUR: 0.9, INR: 90 }, good = { result: 'success', base_code: 'USD', rates: { ...rates, JPY: 150 } };
const at = (t: string) => Date.parse(`2026-12-${t}Z`), answer = (x: unknown, status = 200) => { const f = vi.fn(async () => Response.json(x, { status })); vi.stubGlobal('fetch', f); return f; };

test('saves our currencies once a day, and asks the internet only when today is missing', async () => {
  const f = answer(good); await saveRates(db, at('29T10:00')); expect(await newestRates(db)).toEqual({ day: '2026-12-29', usd: rates });
  await saveRates(db, at('29T23:30')); await saveRates(db, at('30T00:00')); expect(f).toHaveBeenCalledTimes(1);
  await saveRates(db, at('30T00:30')); expect(f).toHaveBeenCalledTimes(2); expect((await newestRates(db))?.day).toBe('2026-12-30');
});
test('a failure keeps the last good day and never throws', async () => {
  answer(good); await saveRates(db, at('28T10:00'));
  for (const bad of [() => answer({}, 500), () => answer({ result: 'error' }), () => vi.stubGlobal('fetch', async () => { throw new Error('offline'); }), () => vi.stubGlobal('fetch', async () => new Response('<html>'))]) { bad(); await saveRates(db, at('29T10:30')); }
  expect((await newestRates(db))?.day).toBe('2026-12-28'); expect(console.error).toHaveBeenCalledTimes(4);
});
test('strange numbers are refused', () => {
  const read = (r: object, last?: typeof rates) => readRates({ ...good, rates: { ...good.rates, ...r } }, last);
  expect(read({})).toEqual(rates); expect(read({ BDT: 126 }, rates)?.BDT).toBe(126);
  for (const r of [{ BDT: 0 }, { BDT: -1 }, { BDT: null }, { BDT: '125' }, { BDT: 1e9 }, { INR: undefined }, { USD: 1.1 }]) expect(read(r)).toBeNull();
  expect(read({ BDT: 1250 }, rates)).toBeNull(); expect(read({ GBP: 0.08 }, rates)).toBeNull(); expect(readRates({ ...good, base_code: 'EUR' })).toBeNull(); expect(readRates(null)).toBeNull();
});
test('after a month without rates a big change is believed', async () => {
  await db.q('insert into invoice.rates values ($1,$2)', ['2026-11-01', { ...rates, BDT: 20 }]); answer(good); await saveRates(db, at('29T10:30')); expect((await newestRates(db))?.usd.BDT).toBe(125);
});
test('converts whole amounts; a missing rate gives null', () => {
  expect([convert(100, 'USD', 'BDT', rates), convert(12_500, 'BDT', 'USD', rates), convert(333, 'GBP', 'EUR', rates), convert(-333, 'GBP', 'EUR', rates), convert(5, 'EUR', 'EUR', {}), convert(5, 'EUR', 'USD', { USD: 1 })]).toEqual([12_500, 100, 375, -375, 5, null]);
});

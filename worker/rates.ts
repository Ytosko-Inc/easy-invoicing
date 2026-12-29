import { currencies } from '../shared/money';
import type { Currency, Day } from '../shared/types';
import { one, type Db } from './db';

/** How much of each currency one US dollar buys. Save this object on a payment (`payments.rates`), so its value never changes later. */
export type Rates = Partial<Record<Currency, number>>;
export type DayRates = { day: Day; usd: Rates };

const names = Object.keys(currencies) as Currency[], DAY = 864e5;

export const newestRates = (db: Db) => one<DayRates>(db, 'select day, usd from invoice.rates order by day desc limit 1');

/** Null when a rate is missing. The Overview does the same in SQL. */
export function convert(minor: number, from: Currency, to: Currency, rates: Rates): number | null {
  if (from === to) return minor;
  const a = rates[from], b = rates[to];
  return a && b ? Math.sign(minor) * Math.round((Math.abs(minor) * b) / a) : null;
}

/** The rates we use, or null when the answer looks wrong: then the last good day stays. `last` is that day, if it is not too old to compare with. */
export function readRates(x: unknown, last?: Rates | null): Rates | null {
  const r = x as { result?: string; base_code?: string; rates?: Record<string, unknown> } | null;
  if (r?.result !== 'success' || r.base_code !== 'USD' || r.rates?.USD !== 1) return null;
  const out: Rates = {};
  for (const c of names) {
    const n = r.rates[c], was = last?.[c];
    if (typeof n !== 'number' || !(n > 0.01 && n < 10_000) || (was && (n > was * 2 || n < was / 2))) return null;
    out[c] = n;
  }
  return out;
}

/**
 * Saves the exchange rates once a day. Call it from every 5-minute run: it asks the internet only when today is missing, and then at most
 * once an hour (they are renewed soon after midnight UTC). The first time it doesn't wait. It never throws.
 */
export async function saveRates(db: Db, now = Date.now()): Promise<void> {
  try {
    const day = new Date(now).toISOString().slice(0, 10), last = await newestRates(db);
    if (last && (last.day >= day || Math.floor(new Date(now).getUTCMinutes() / 5) !== 6)) return;
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`The answer was ${r.status}`);
    const usd = readRates(await r.json(), last && now - Date.parse(last.day) < 30 * DAY ? last.usd : null);
    if (!usd) throw new Error('The numbers look wrong');
    await db.q('insert into invoice.rates (day, usd) values ($1, $2) on conflict (day) do update set usd = excluded.usd', [day, usd]);
  } catch (e) { console.error('Exchange rates were not saved', e); }
}

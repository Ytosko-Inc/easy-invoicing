import { addDays, daysBetween } from './dates';
import type { Currency, Day, InvoiceRow, Rule } from './types';

/** What the Overview can show: money received, not paid yet, and overdue. */
export const shows = ['paid', 'unpaid', 'overdue'] as const;
export type Show = (typeof shows)[number];
export type Unit = 'day' | 'week' | 'month' | 'year';
export type Bar = { from: Day; to: Day; amount: number };
export type OverviewRow = Pick<InvoiceRow, 'id' | 'number' | 'status' | 'currency' | 'total' | 'left' | 'due' | 'paused' | 'paidOn' | 'cancelledOn' | 'refundedOn' | 'bounced' | 'org'>;
/** `day` and `time` are in the owner's time zone. */
export type NextRow = Pick<InvoiceRow, 'id' | 'org' | 'currency' | 'total'> & { day: Day; time: string; rule: Rule | null };
export type Overview = {
  today: Day; /** The first payment or invoice ever. Null in a new installation. */ first: Day | null;
  from: Day; to: Day; currency: Currency; show: Show | '';
  /** In `currency`. Refunds are taken off, so `paid` can be below zero. */ totals: Record<Show, number>;
  /** The bars add up to the total of what is shown (income when nothing is chosen). */ unit: Unit; bars: Bar[];
  rows: OverviewRow[]; /** How many invoices belong to what is shown. */ count: number; next: NextRow[];
  /** Exchange rates were used, so the page names where they come from. */ converted: boolean;
  /** The day of the newest rates, when they stood in for unknown ones: money that has not come in yet, or an old payment without its own. */ rateDay: Day | null;
  /** A payment had no saved rate. */ estimated: boolean;
  /** Left out, because there is no exchange rate for them yet. */ missing: Currency[];
  /** Only before the first invoice: what is ready. */ start: { business: boolean; method: boolean; mail: boolean } | null;
};

const lastDay = (first: Day, unit: Unit): Day => {
  const y = +first.slice(0, 4), m = +first.slice(5, 7);
  return unit === 'day' ? first : unit === 'week' ? addDays(first, 6) : unit === 'month' ? new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) : `${first.slice(0, 4)}-12-31`;
};
/** One bar for each day up to 31 days, each week up to 120, each month up to 10 years, then each year. The first and the last can be shorter. */
export function buckets(from: Day, to: Day): { unit: Unit; bars: { from: Day; to: Day }[] } {
  const n = daysBetween(from, to) + 1, unit: Unit = n <= 31 ? 'day' : n <= 120 ? 'week' : n <= 3660 ? 'month' : 'year', bars = [];
  for (let a = from; a <= to; ) { const end = lastDay(a, unit), b = end < to ? end : to; bars.push({ from: a, to: b }); a = addDays(b, 1); }
  return { unit, bars };
}

/** Round numbers for the axis, about 4 steps, always with zero. Never smaller than one whole unit of money. */
export function ticks(low: number, high: number): number[] {
  const size = Math.max(high, 0) - Math.min(low, 0) || 1, ten = 10 ** Math.max(2, Math.floor(Math.log10(size / 4)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * ten).find((s) => s % 100 === 0 && s * 4 >= size) ?? 10 * ten, out = [];
  for (let i = Math.floor(Math.min(low, 0) / step); i <= Math.max(low < 0 ? 0 : 1, Math.ceil(high / step)); i++) out.push(i * step);
  return out;
}

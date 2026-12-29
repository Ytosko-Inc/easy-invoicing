import type { Content, Currency, Line } from './types';

export const currencies: Record<Currency, { symbol: string; name: string }> = {
  USD: { symbol: '$', name: 'US dollar' }, BDT: { symbol: '৳', name: 'Bangladeshi taka' }, GBP: { symbol: '£', name: 'British pound' },
  EUR: { symbol: '€', name: 'Euro' }, INR: { symbol: '₹', name: 'Indian rupee' },
};
export const isCurrency = (c: unknown): c is Currency => typeof c === 'string' && Object.hasOwn(currencies, c);

/** money(85000, 'GBP') -> £850.00. With decimals 0 it rounds, for charts and summaries. */
export function money(minor: number, currency: Currency, decimals = 2): string {
  const n = Math.abs(minor / 100).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${minor < 0 ? '-' : ''}${currencies[currency].symbol}${n}`;
}
/** Commas only between thousands (1,250 or 1,25,000). "12,50" and "1.250,50" are refused, never guessed. */
export const commas = (t: string) => !t.includes(',') || /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d*)?$/.test(t);
/** "1,250.5" -> 125050. Null when it isn't an amount. */
export function toMinor(text: string): number | null {
  const all = text.replace(/\s/g, ''), t = all.replace(/,/g, ''); if (!commas(all)) return null;
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null;
  const [whole = '0', part = ''] = t.split('.');
  const n = Number(whole || '0') * 100 + Number(part.slice(0, 2).padEnd(2, '0')) + (Number(part[2] ?? 0) >= 5 ? 1 : 0);
  return Number.isSafeInteger(n) ? n : null;
}
export const fromMinor = (minor: number) => (minor % 100 ? (minor / 100).toFixed(2) : String(minor / 100));

const round = (n: number) => Math.round(Number(n.toFixed(6)));
/** What one line costs. With `up` it goes up to a whole number: 6.50 becomes 7.00. */
export const lineTotal = (l: Pick<Line, 'qty' | 'price'>, up: boolean | undefined) => { const n = round(l.qty * l.price); return up ? Math.ceil(n / 100) * 100 : n; };
export function totals({ lines, discount, tax, roundUp }: { lines: Pick<Line, 'qty' | 'price'>[] } & Partial<Pick<Content, 'discount' | 'tax' | 'roundUp'>>) {
  const subtotal = lines.reduce((a, l) => a + lineTotal(l, roundUp), 0);
  const off = discount ? Math.min(subtotal, discount.kind === 'percent' ? round((subtotal * discount.value) / 100) : discount.value) : 0;
  const taxed = tax ? round(((subtotal - off) * tax.percent) / 100) : 0;
  return { subtotal, discount: off, tax: taxed, total: subtotal - off + taxed };
}

import { expect, test } from 'vitest';
import { at, dayAfter, firstDay, nice, todayIn, upcoming } from '../../shared/dates';
import { isCurrency, money, toMinor, totals } from '../../shared/money';
import { can, statusNote } from '../../shared/status';

test('money', () => {
  expect(money(8500000, 'BDT')).toBe('৳85,000.00'); expect(money(-1760, 'USD')).toBe('-$17.60'); expect(money(12745100, 'USD', 0)).toBe('$127,451');
  expect([toMinor('1,250.5'), toMinor('.5'), toMinor('1.005'), toMinor('abc'), toMinor('-5'), toMinor('')]).toEqual([125050, 50, 101, null, null, null]);
  // A comma that can be a decimal mark is refused, never guessed: 850,00 is not 85,000.
  expect([toMinor('1,25,000'), toMinor('850,00'), toMinor('12,5'), toMinor('1.250,50')]).toEqual([12500000, null, null, null]);
  expect([isCurrency('BDT'), isCurrency('constructor')]).toEqual([true, false]);
});
test('totals: lines round first, discount before tax, never below zero', () => {
  expect(totals({ lines: [{ qty: 2.5, price: 10000 }], discount: { kind: 'percent', value: 10 }, tax: { name: 'VAT', percent: 15 } })).toEqual({ subtotal: 25000, discount: 2500, tax: 3375, total: 25875 });
  expect(totals({ lines: [{ qty: 3, price: 333 }, { qty: 0.333, price: 100 }] }).total).toBe(1032);
  expect(totals({ lines: [{ qty: 1, price: 500 }], discount: { kind: 'amount', value: 900 } }).total).toBe(0);
  expect(totals({ lines: [{ qty: 1.1, price: 115 }] }).total).toBe(127);
});
test('totals with every amount rounded up: a whole amount stays, and the discount and tax are exact', () => {
  const up = (...lines: [number, number][]) => totals({ lines: lines.map(([qty, price]) => ({ qty, price })), roundUp: true }).total;
  expect([up([1, 650]), up([1, 700]), up([2, 650]), up([1, 1]), up([1, 0]), up([1, 45000], [1, 650], [1, 650], [1, 500])]).toEqual([700, 700, 1300, 100, 0, 46900]);
  expect(totals({ lines: [{ qty: 1, price: 650 }], roundUp: true, discount: { kind: 'percent', value: 10 }, tax: { name: 'VAT', percent: 15 } })).toEqual({ subtotal: 700, discount: 70, tax: 95, total: 725 });
});
test('day 31 uses the last day of short months and comes back', () => {
  expect(upcoming({ date: '2026-12-31', time: '10:00', zone: 'UTC', rule: { kind: 'month', day: 31 }, stop: { kind: 'never' } }, 4)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  expect(firstDay({ kind: 'month', day: 5 }, '2026-12-29')).toBe('2027-01-05'); expect(dayAfter({ kind: 'weeks', every: 2 }, '2026-12-29')).toBe('2027-01-12');
  expect(upcoming({ date: '2026-12-31', time: '10:00', zone: 'UTC', rule: { kind: 'month', day: 31 }, stop: { kind: 'count', count: 3 } }, 9, 1)).toHaveLength(2);
});
test('clock time survives daylight saving; today follows the zone', () => {
  expect(at('2027-01-15', '10:00', 'Europe/London')).toBe('2027-01-15T10:00:00Z'); expect(at('2027-07-15', '10:00', 'Europe/London')).toBe('2027-07-15T09:00:00Z');
  expect(todayIn('Asia/Dhaka', Date.parse('2026-12-29T19:00:00Z'))).toBe('2026-12-30'); expect(nice('2026-09-05')).toBe('5 Sep 2026');
});
test('what can be done with an invoice', () => {
  const v = { received: 0, noEmail: false, number: 'INV1', paused: false };
  expect(can({ ...v, status: 'paid', received: 5 }, 'again')).toBe(false); expect(can({ ...v, status: 'paid', received: 5, bounced: 'x@example.com' }, 'again')).toBe(true); expect(can({ ...v, status: 'part', received: 5 }, 'cancel')).toBe(false);
  expect(can({ ...v, status: 'unpaid' }, 'fix')).toBe(true); expect(can({ ...v, status: 'unpaid', noEmail: true }, 'remind')).toBe(false);
  expect(statusNote({ status: 'overdue', bounced: null, paused: false, left: 1, currency: 'USD', due: '2026-12-14', paidOn: null, refundedOn: null, cancelledOn: null }, '2026-12-29').text).toBe('15 days late');
});

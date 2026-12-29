import { expect, test } from 'vitest';
import { addDays } from '../../shared/dates';
import { buckets, ticks } from '../../shared/overview';

test('days up to 31, weeks up to 120, months up to 10 years, then years', () => {
  const n = (from: string, to: string) => { const b = buckets(from, to); return [b.unit, b.bars.length]; };
  expect(n('2026-12-29', '2026-12-29')).toEqual(['day', 1]); expect(n('2026-12-01', '2026-12-31')).toEqual(['day', 31]); expect(n('2026-11-30', '2026-12-31')).toEqual(['week', 5]);
  expect(n('2026-09-01', '2026-12-29')).toEqual(['week', 18]); expect(n('2026-09-01', '2026-12-30')).toEqual(['month', 4]); expect(n('2024-01-01', '2024-12-31')).toEqual(['month', 12]); expect(n('2001-05-01', '2026-12-31')).toEqual(['year', 26]);
});
test('the bars cover every day once, and the ends are cut to the period', () => {
  for (const [from, to] of [['2024-02-10', '2024-03-09'], ['2024-02-10', '2024-05-20'], ['2023-11-15', '2025-02-10'], ['2010-06-06', '2026-03-03']] as const) {
    const { bars } = buckets(from, to); expect(bars[0]!.from).toBe(from); expect(bars.at(-1)!.to).toBe(to);
    bars.slice(1).forEach((b, i) => expect(b.from).toBe(addDays(bars[i]!.to, 1)));
  }
  expect(buckets('2023-11-15', '2025-02-10').bars.slice(0, 5).at(-2)).toEqual({ from: '2024-02-01', to: '2024-02-29' });
});
test('the axis has round numbers, reaches past the highest bar and always has zero', () => {
  expect(ticks(0, 1_234_567)).toEqual([0, 500_000, 1_000_000, 1_500_000]); expect(ticks(0, 0)).toEqual([0, 100]); expect(ticks(0, 30)).toEqual([0, 100]);
  expect(ticks(-90_000, 160_000)).toEqual([-100_000, 0, 100_000, 200_000]); expect(ticks(-500, 0)).toEqual([-600, -400, -200, 0]);
  for (const high of [1, 99, 101, 777, 1_050, 99_999, 1_274_510_000, 9e14]) { const t = ticks(0, high); expect(t.at(-1)).toBeGreaterThanOrEqual(high); expect(t.length).toBeLessThanOrEqual(7); expect(t.every((x) => x % 100 === 0)).toBe(true); }
});

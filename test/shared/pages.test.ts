import { expect, test } from 'vitest';
import { splitPages, type Sizes } from '../../app/invoice/pages';

const s = (o: Partial<Sizes>): Sizes => ({ first: 470, next: 89, blank: 56, extra: 0, rows: [], end: 220, foot: 77, note: null, ...o }), rows = (n: number, h = 75) => Array<number>(n).fill(h);
/** Every item and every line of the note is on exactly one page, in order, and the totals are there once. */
function whole(x: Sizes) {
  const p = splitPages(x); let at = 0, line = 0;
  for (const q of p) { expect(q.from).toBe(at); at = q.to; if (q.note) { expect(q.note[0]).toBe(line); line = q.note[1]; } }
  expect(at).toBe(x.rows.length); expect(line).toBe(x.note?.lines ?? 0); expect(p.filter((q) => q.end)).toHaveLength(1); return p.map((q) => q.to - q.from);
}

test('a short invoice is one page', () => { expect(whole(s({ rows: rows(3) }))).toEqual([3]); expect(whole(s({}))).toEqual([0]); });
test('22 items make 3 pages, like the approved design', () => expect(whole(s({ rows: rows(22) }))).toEqual([7, 12, 3]));
test('when only the totals do not fit, the last item goes with them', () => { expect(whole(s({ rows: rows(5) }))).toEqual([4, 1]); expect(whole(s({ rows: [400] }))).toEqual([1, 0]); });
test('an item that is too tall for page 1 gets a page of its own', () => expect(whole(s({ rows: [700, 75] }))).toEqual([0, 1, 1]));
test('a note longer than a page continues, and every line is kept', () => {
  const x = s({ rows: rows(2), note: { head: 44, line: 21.6, lines: 120 } }), p = splitPages(x); whole(x);
  expect(p.length).toBeGreaterThan(3); expect(p.filter((q) => q.end)).toEqual([p[0]]); expect(p.at(-1)!.note![1]).toBe(120);
});
test('no page has only the bottom part', () => { for (let lines = 40; lines < 200; lines++) expect(splitPages(s({ rows: rows(3), note: { head: 44, line: 21.6, lines } })).every((q) => q.to > q.from || q.end || (q.note && q.note[1] > q.note[0]))).toBe(true); });
test('nothing is lost whatever the sizes are', () => { for (let i = 1; i < 400; i++) whole(s({ first: 380 + (i % 90) * 3, extra: i % 3 ? 0 : 24, rows: Array.from({ length: i % 63 }, (_, j) => 48 + ((i * 31 + j * 17) % 260)), end: 150 + (i % 11) * 14, note: i % 4 ? null : { head: 44, line: 21.6, lines: (i * 7) % 190 || 1 } })); });

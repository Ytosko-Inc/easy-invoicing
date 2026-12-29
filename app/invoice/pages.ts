/** Sizes in px, measured on the invoice drawn as one long page. */
export type Sizes = {
  /** Where the first item starts on page 1, on later pages, and the top of a page with no items. */ first: number; next: number; blank: number;
  /** Page 1 gets this much longer when the total is also written in Details. */ extra: number;
  rows: number[]; /** How to pay and the totals. */ end: number; foot: number;
  /** The note under the totals: its title with the space above, and its lines. */ note: { head: number; line: number; lines: number } | null;
};
/** Items `from` to `to` (not included), the totals, and lines of the note. */
export type Sheet = { from: number; to: number; end: boolean; note: [number, number] | null };

export const WIDTH = 794, HEIGHT = 1123, GAP = 18;
/** The lowest an item may reach when a page has a page number, and the free space above the bottom part. */
const LOW = 1050, AIR = 14;

/** Which items go on which page. An item is never cut, and How to pay stays together with the totals. */
export function splitPages(s: Sizes): Sheet[] {
  const n = s.rows.length, noteHeight = s.note ? s.note.head + s.note.line * s.note.lines : 0, whole: Sheet['note'] = s.note ? [0, s.note.lines] : null, tail = s.end + noteHeight;
  if (s.first + s.rows.reduce((a, r) => a + r, 0) + tail <= HEIGHT - 40 - s.foot - AIR) return [{ from: 0, to: n, end: true, note: whole }];

  const last = HEIGHT - 78 - s.foot - AIR, out: Sheet[] = []; let from = 0, y = s.first + s.extra;
  const close = (to: number, top: number) => { out.push({ from, to, end: false, note: null }); from = to; y = top; };
  s.rows.forEach((r, i) => {
    // A page takes at least one item, except page 1 when the item only fits on a page of its own.
    if (y + r > LOW && (i > from || (!out.length && s.next + r <= LOW))) close(i, s.next);
    y += r;
  });
  if (s.blank + tail <= last) {
    if (y + tail > last) { const r = s.rows[n - 1] ?? 0; if (n - from > 1 && s.next + r + tail <= last) { close(n - 1, s.next); y += r; } else close(n, s.blank); }
    return [...out, { from, to: n, end: true, note: whole }];
  }
  // The note alone is longer than a page: it continues on the next ones.
  const { head, line, lines } = s.note!; let at = 0;
  if (y + s.end + head + line * 2 > LOW - AIR) close(n, s.blank);
  out.push({ from, to: n, end: true, note: null }); y += s.end + head;
  for (;;) {
    const page = out[out.length - 1]!, rest = lines - at;
    if (y + rest * line <= last) { page.note = [at, lines]; return out; }
    // The last page keeps a few lines, so it is never only the bottom part.
    const fit = Math.max(1, Math.min(rest - 3, Math.floor((LOW - AIR - y) / line))); page.note = [at, at + fit]; at += fit;
    out.push({ from: n, to: n, end: false, note: null }); y = s.blank;
  }
}

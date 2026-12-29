import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { monthName, nice, short } from '../../../shared/dates';
import { currencies, money } from '../../../shared/money';
import { ticks, type Bar, type Overview, type Unit } from '../../../shared/overview';
import type { Currency } from '../../../shared/types';

/** Under the bars. An empty text means there is nothing to write there. */
function under(b: Bar, i: number, unit: Unit, n: number): string {
  if (unit === 'day') return n <= 14 ? `${new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(b.from))} ${+b.from.slice(8)}` : String(+b.from.slice(8));
  if (unit === 'week') return short(b.from);
  if (unit === 'month' && n <= 13) return monthName(b.from).slice(0, 3);
  return unit === 'year' || i === 0 || b.from.slice(5, 7) === '01' ? b.from.slice(0, 4) : '';
}
/** The whole name of a bar: "December 2026", or its days when it is not a full month. */
function full(b: Bar, unit: Unit): string {
  if (b.from === b.to) return nice(b.from);
  const whole = b.from.endsWith('-01') && new Date(Date.parse(b.to) + 864e5).getUTCDate() === 1;
  return unit === 'month' && whole ? `${monthName(b.from)} ${b.from.slice(0, 4)}` : unit === 'year' && b.from.endsWith('01-01') && b.to.endsWith('12-31') ? b.from.slice(0, 4) : `${short(b.from)} to ${nice(b.to)}`;
}
/** $20,000, and $250K once the axis gets that high. */
const axis = (v: number, top: number, c: Currency) => (top < 1e7 ? money(v, c, 0) : `${v < 0 ? '-' : ''}${currencies[c].symbol}${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Math.abs(v / 100))}`);

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [width, set] = useState(800);
  useEffect(() => { if (!('ResizeObserver' in window)) return; const o = new ResizeObserver(([e]) => set(e!.contentRect.width)); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return [ref, width] as const;
}

/** Point at it, tap it, or use the arrow keys to read a bar. A screen reader gets a table. */
export function Bars({ d, title, color }: { d: Overview; title: string; color: { bar: string; strong: string } }) {
  const [ref, width] = useWidth(), [at, setAt] = useState<number | null>(null), n = d.bars.length, values = d.bars.map((b) => b.amount), exact = (v: number) => money(v, d.currency);
  const lines = ticks(Math.min(...values), Math.max(...values)), low = lines[0]!, top = lines.at(-1)!, y = (v: number) => ((v - low) / (top - low)) * 100, zero = y(0);
  useEffect(() => setAt(null), [d.from, d.to, d.show]);
  // Only as many words as there is room for: every second one, every third... Years are written where they start.
  const all = d.bars.map((b, i) => under(b, i, d.unit, n)), size = Math.max(...all.map((t) => t.length)) * 7.8 + 8, step = Math.ceil((size * n) / width), byYear = d.unit === 'month' && n > 13; let last = -Infinity;
  const words = all.map((t, i) => { if (byYear ? !t || i - last < step : i % step) return ''; last = i; return t; });
  const pick = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)))); };
  const keys = (e: React.KeyboardEvent) => {
    const now = at ?? n - 1, to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: n - 1 }[e.key];
    if (e.key === 'Escape') setAt(null); else if (to !== undefined) { e.preventDefault(); setAt(Math.max(0, Math.min(n - 1, to))); }
  };
  const on = at === null ? null : d.bars[at], left = on ? ((at! + 0.5) / n) * 100 : 0, empty = values.every((v) => !v);
  return <>
    <div className="chart" ref={ref} role="group" tabIndex={empty ? undefined : 0} aria-label={`${title}, chart. Use the left and right arrow keys to read each bar.`} style={{ '--b': color.bar, '--bh': color.strong } as CSSProperties}
      onPointerMove={empty ? undefined : pick} onPointerDown={empty ? undefined : pick} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setAt(null); }} onFocus={(e) => { if (e.target.matches(':focus-visible')) setAt((x) => x ?? n - 1); }} onBlur={() => setAt(null)} onKeyDown={empty ? undefined : keys}>
      {empty && <div className="nil"><b className="sg">{d.show && d.show !== 'paid' ? 'Nothing here in this period' : 'No payments in this period'}</b><p className="mut">Try a longer range.</p></div>}
      {(empty ? [0] : lines).map((v) => <div key={v} className={`gl ${v === 0 ? 'zero' : ''}`} style={{ bottom: `${empty ? 0 : y(v)}%` }}><span>{axis(v, Math.max(top, -low), d.currency)}</span></div>)}
      <div className="bs" aria-hidden="true">{d.bars.map((b, i) => <div key={b.from} className={i === at ? 'on' : ''}>
        {b.amount !== 0 && <i className={b.amount < 0 ? 'neg' : ''} style={{ bottom: `${Math.min(zero, y(b.amount))}%`, height: `${Math.abs(y(b.amount) - zero)}%` }} />}<em>{words[i]}</em></div>)}</div>
      {on && <div className="tip" role="status" style={{ bottom: `${Math.max(zero, y(on.amount))}%`, left: `${left}%`, transform: `translateX(-${left}%)` }}><b>{exact(on.amount)}</b> {full(on, d.unit)}</div>}
    </div>
    <div className="vh"><table><caption>{title}</caption><thead><tr><th>Period</th><th>Amount</th></tr></thead><tbody>{d.bars.map((b) => <tr key={b.from}><td>{full(b, d.unit)}</td><td>{exact(b.amount)}</td></tr>)}</tbody></table></div>
  </>;
}

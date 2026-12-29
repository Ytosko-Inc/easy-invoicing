import { money } from '../../../shared/money';
import { shows, type Overview, type Show } from '../../../shared/overview';

/** Slices on the dark card, then the bars in calm and in strong. The three slice colors also differ in lightness, for people who can't tell red from green. */
export const looks: Record<Show, { name: string; slice: string; bar: string; strong: string }> = {
  paid: { name: 'Earned', slice: '#34D399', bar: '#8FD9BF', strong: '#047857' },
  unpaid: { name: 'Not paid yet', slice: '#FF5F5F', bar: '#F6A9A9', strong: '#E00000' },
  overdue: { name: 'Overdue', slice: '#BF2A22', bar: '#C98A8A', strong: '#8B0000' },
};
const percent = (x: number) => (x > 0 && x < 1 ? '<1%' : x > 99 && x < 100 ? '>99%' : `${Math.round(x)}%`);

/** The dark card: income, the pie and its rows. The rows are the buttons for the keyboard; the slices do the same for the mouse. */
export function Wheel({ d, label, show, onShow }: { d: Overview; label: string; show: string; onShow: (k: Show) => void }) {
  const parts = shows.map((k) => ({ k, v: d.totals[k], share: Math.max(0, d.totals[k]) })), all = parts.reduce((a, p) => a + p.share, 0), big = money(d.totals.paid, d.currency, 0);
  const longest = Math.max(...parts.map((p) => money(p.v, d.currency, 0).length));
  return <section className={`wheel ${show ? 'on' : ''}`} aria-label={label}>
    <div className="lab">{label}</div><div className="big" style={{ '--n': big.length } as React.CSSProperties}>{big}</div>
    <Pie parts={parts.filter((p) => p.share)} all={all} show={show} onShow={onShow} />
    <div className="lgd" style={{ '--n': longest } as React.CSSProperties}>{parts.map(({ k, v, share }) => <button type="button" key={k} aria-pressed={show === k} onClick={() => onShow(k)}>
      <i style={{ background: looks[k].slice }} /><span>{looks[k].name}</span><b>{money(v, d.currency, 0)}</b><em>{percent(all ? (share / all) * 100 : 0)}</em></button>)}</div>
  </section>;
}

const R = 118, C = 124, SMALLEST = 0.035;
function Pie({ parts, all, show, onShow }: { parts: { k: Show; share: number }[]; all: number; show: string; onShow: (k: Show) => void }) {
  // A very small part still gets a slice that can be clicked. The numbers beside it stay exact.
  const wide = parts.map((p) => Math.max(p.share / all, SMALLEST)), sum = wide.reduce((a, b) => a + b, 0); let from = -Math.PI / 2;
  return <svg className="w" viewBox="0 0 248 248" aria-hidden="true">
    {!parts.length && <circle cx={C} cy={C} r={R} fill="#1E293B" />}
    {parts.map(({ k }, i) => {
      const part = wide[i]! / sum, to = from + part * 2 * Math.PI, mid = (from + to) / 2, on = show === k, at = (a: number) => `${C + Math.cos(a) * R} ${C + Math.sin(a) * R}`, path = `M${C} ${C}L${at(from)}A${R} ${R} 0 ${part > 0.5 ? 1 : 0} 1 ${at(to)}Z`; from = to;
      return <g key={k} className={`sl ${on ? 's' : ''}`} onClick={() => onShow(k)} style={on && parts.length > 1 ? { transform: `translate(${Math.cos(mid) * 9}px,${Math.sin(mid) * 9}px)` } : undefined}>
        {parts.length === 1 ? <circle cx={C} cy={C} r={R} fill={looks[k].slice} /> : <path d={path} fill={looks[k].slice} stroke="#0F172A" strokeWidth="8" strokeLinejoin="round" />}</g>;
    })}
    <circle cx={C} cy={C} r="41" fill="#0F172A" pointerEvents="none" /><circle cx={C} cy={C} r="20" fill="#0284C7" pointerEvents="none" />
  </svg>;
}

import qrcode from 'qrcode-generator';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { brand } from '../../brand';
import { nice } from '../../shared/dates';
import { lineTotal, money } from '../../shared/money';
import type { PaperData } from '../../shared/types';
import { addressLines, facts } from './facts';
import './fonts.css';
import { WIDTH, splitPages, type Sheet } from './pages';
import css from './paper.css?inline';

export type InvoicePaperProps = {
  paper: PaperData;
  /** Called when the pages are final, with how many there are. */
  onPages?: (count: number) => void;
};
type Layout = { paper: PaperData; fonts: number; sheets: Sheet[]; /** Where each line of a very long note starts. */ lines: number[] };

/** The invoice as real A4 pages, 794 x 1123 px each. It draws in a shadow root, so its styles and the app's never mix. */
export function InvoicePaper({ paper, onPages }: InvoicePaperProps) {
  const host = useRef<HTMLDivElement>(null), all = useRef<HTMLDivElement>(null), [root, setRoot] = useState<ShadowRoot | null>(null), [layout, setLayout] = useState<Layout | null>(null);
  const fonts = useFonts(paper), ready = fonts > 0, now = layout?.paper === paper && layout.fonts === fonts ? layout : null;
  useLayoutEffect(() => setRoot(host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })), []);
  // Drawn first as one long page, measured, then drawn again as pages. The browser shows only the second one.
  useLayoutEffect(() => { if (ready && root && !now) { const l = measure(all.current!, facts(paper).total[1].length > LONG); if (l) setLayout({ paper, fonts, ...l }); } });
  const count = now?.sheets.length;
  useEffect(() => { if (count) onPages?.(count); }, [now, count, onPages]);
  return <div ref={host} role="document" aria-label={`Invoice ${paper.number}`}>{root && createPortal(<><style>{css}</style>
    <div className="all" ref={all} style={{ '--ink': brand.colors.ink, '--accent': brand.colors.accent, visibility: ready ? undefined : 'hidden' } as React.CSSProperties}><Pages paper={paper} layout={now} /></div></>, root)}</div>;
}

const family = 'SG,"SG more",Bangla';
/** Loads the letters this invoice needs. 0 until then, because sizes are wrong before that; it goes up when new letters arrive. */
function useFonts(paper: PaperData) {
  const text = useMemo(() => JSON.stringify(paper), [paper]), [loaded, setLoaded] = useState(document.fonts ? 0 : 1), font = `600 14px ${family}`;
  useEffect(() => {
    if (!document.fonts || (loaded && document.fonts.check(font, text))) return;
    let on = true; const go = () => { if (on) setLoaded((n) => n + 1); };
    document.fonts.load(font, text).then(go, go); return () => { on = false; };
  }, [text]);
  return loaded;
}

function measure(all: HTMLElement, long: boolean): Omit<Layout, 'paper' | 'fonts'> | null {
  const page = all.querySelector<HTMLElement>('.p')!, box = page.getBoundingClientRect(), k = box.width / WIDTH; if (!k) return null;
  const get = (s: string) => page.querySelector<HTMLElement>(s), h = (e: Element | null) => (e ? e.getBoundingClientRect().height / k : 0), low = (e: Element) => (e.getBoundingClientRect().bottom - box.top) / k;
  const head = h(get('thead')), band = !!get('.band'), dl = get('.det')!, text = get('.note p'), line = text ? parseFloat(getComputedStyle(text).lineHeight) : 0, height = h(text);
  const sizes = {
    first: low(get('thead')!), next: (band ? 84 : 56) + head, blank: band ? 70 : 56, extra: Math.max(0, h(dl) + (h(dl.querySelector('dt')) + 2) * (long ? 2 : 1) - h(get('.three'))),
    rows: [...page.querySelectorAll('tbody tr')].map(h), end: h(get('.end')), foot: h(get('footer')), note: text ? { head: h(get('.note')) - height, line, lines: Math.round(height / line) } : null,
  };
  const sheets = splitPages(sizes), cut = sheets.some((s) => s.note && s.note[1] - s.note[0] < sizes.note!.lines);
  return { sheets, lines: cut ? lineStarts(text!.firstChild as Text, line * k) : [] };
}
/** The position of the first letter of every line, as the browser wrapped it. */
function lineStarts(t: Text, line: number) {
  const r = document.createRange(), out: number[] = [], top = t.parentElement!.getBoundingClientRect().top;
  for (let i = 0; i < t.length; i++) {
    r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getBoundingClientRect(); if (!b.height) continue;
    for (const n = Math.floor(((b.top + b.bottom) / 2 - top) / line); out.length <= n;) out.push(i);
  }
  return out;
}

function Pages({ paper: p, layout }: { paper: PaperData; layout: Layout | null }) {
  const f = facts(p), band = p.style === 'band', sheets = layout?.sheets ?? [{ from: 0, to: p.lines.length, end: true, note: [0, Infinity] as [number, number] }], many = sheets.length > 1, cut = layout?.lines ?? [];
  const note = ([a, b]: [number, number]) => (cut.length ? p.note.slice(a ? cut[a] : 0, cut[b] ?? undefined).replace(/\n$/, '') : p.note);
  return sheets.map((s, i) => <div className={`p ${band ? 'top' : ''}`} key={i}>
    <img className="wm" src={brand.mark} alt="" decoding="sync" />
    {band && <div className="band" style={{ background: f.color }}><b>{f.name}</b><span className={f.band.length > 62 ? 'long' : ''}>{f.band}</span></div>}
    {i === 0 && <Top p={p} f={f} many={many} />}
    {(s.to > s.from || (!many && i === 0)) && <table><thead><tr><th>Description</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead><tbody>
      {p.lines.slice(s.from, s.to).map((l, j) => { const d = l.details.filter((x) => x.trim()); return <tr key={j}><td><b>{l.name || '\u00a0'}</b>{d.length > 0 && <ul>{d.map((x, n) => <li key={n}>{x}</li>)}</ul>}</td><td>{l.qty.toLocaleString('en-US', { maximumFractionDigits: 4 })}</td><td>{money(l.price, p.currency)}</td><td>{money(lineTotal(l), p.currency)}</td></tr>; })}
    </tbody></table>}
    {s.end && <div className="end">
      <section><h3>{f.payTitle}</h3>{f.payName && <div className="py">{f.payName}</div>}<dl>{f.pay.map(([k, v]) => <Row key={k} k={k} v={v} />)}{p.number && <Row k="Reference" v={p.number} strong />}</dl></section>
      <div className="sum">{f.sums.map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}<div className="t" style={{ fontSize: f.total[1].length > 16 ? 17 : f.total[1].length > 12 ? 19 : 22 }}><span>{f.total[0]}</span><span>{f.total[1]}</span></div></div>
    </div>}
    {s.note && p.note.trim() && <div className="note">{s.note[0] === 0 && <b>Note</b>}<p>{note(s.note)}</p></div>}
    {i === sheets.length - 1 && <footer className={many ? 'up' : ''}><Qr text={p.link} /><div><b>View or download this invoice online</b><br />Scan the code, or use the link in your email.</div><div className="ty"><b>{brand.thanks}</b><br />{brand.website.replace(/^https?:\/\/(www\.)?/, 'www.')}</div></footer>}
    {many && <div className="pgn"><span>{i < sheets.length - 1 ? `Continues on page ${i + 2}` : p.from.reply}</span><span>Page {i + 1} of {sheets.length}</span></div>}
  </div>);
}
const lines = (all: string[]) => all.filter(Boolean).map((x, i) => <div key={i}>{x}</div>);
/** An amount with more letters than this gets its own line in Details. */
const LONG = 13;
const Row = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => <><dt>{k}</dt><dd className={strong ? (v.length > LONG ? 'ref long' : 'ref') : ''}>{v}</dd></>;

/** Logos, number, status line, addresses and details: page 1 only. */
function Top({ p, f, many }: { p: PaperData; f: ReturnType<typeof facts>; many: boolean }) {
  const [bad, setBad] = useState(''), size = titleSize(p.number), dot = { background: f.color, borderColor: f.color }, b = p.from, terms = p.terms === null ? '' : p.terms === 0 ? 'Same day' : `${p.terms} day${p.terms === 1 ? '' : 's'}`;
  const details = [['Issued', nice(p.issued)], ['Due', nice(p.due)], ['Terms', terms], ['Your PO', p.po], ['Currency', p.currency]].filter((x) => x[1]) as [string, string][];
  return <>
    <header>
      <div className="pair"><img className="own" src={brand.logo} alt={brand.name} decoding="sync" />{(p.to.logo || p.to.name) && <svg className="x" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1 11 11M11 1 1 11" stroke="#64748B" strokeWidth="1.5" /></svg>}
        {p.to.logo && bad !== p.to.logo ? <img className="cli" src={p.to.logo} alt={p.to.name} decoding="sync" onError={() => setBad(p.to.logo!)} /> : p.to.name && <b className="nm">{p.to.name}</b>}</div>
      <div className="r"><b style={{ fontSize: size.title }}>Invoice</b><div className="n" style={{ fontSize: size.number }}>{p.number}</div></div>
    </header>
    {p.style === 'line' && <><div className="ln"><i style={{ width: `${f.filled}%`, background: f.color }} /><u style={{ left: 0, ...dot }} /><u style={{ left: '100%', ...(f.filled === 100 ? dot : {}) }} /></div>
      <div className="lb"><span>Sent {nice(p.issued)}</span><b style={{ color: f.color }}>{f.title}</b><span>{f.right}</span></div></>}
    <div className="three">
      <section><h3>From</h3><b>{b.business}</b>{lines([b.name, ...addressLines(b), b.reply, b.phone, b.tax && `Tax no. ${b.tax}`])}</section>
      <section><h3>Billed to</h3><b>{p.to.name}</b>{lines([p.to.person, ...addressLines(p.to.address)])}</section>
      <section className="det"><h3>Details</h3><dl>{details.map(([k, v]) => <Row key={k} k={k} v={v} />)}{many && <Row k={f.total[0]} v={f.total[1]} strong />}</dl></section>
    </div>
  </>;
}
/** The word "Invoice" and the number have exactly the same width, 138 px at most. */
function titleSize(number: string) {
  const c = document.fonts && number ? document.createElement('canvas').getContext('2d') : null; if (!c) return { title: 28, number: 17 };
  const width = (t: string, px: number) => { c.font = `600 ${px}px SG`; return c.measureText(t).width; };
  const n = Math.min(17, (17 * 138) / width(number, 17)); return { title: ((width(number, 100) * n) / width('Invoice', 100)), number: n };
}
function Qr({ text }: { text: string }) {
  const [n, d] = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) { const from = x; while (x < n && q.isDark(y, x)) x++; d += `M${from} ${y}h${x - from}v1H${from}z`; }
    return [n, d];
  }, [text]);
  return <svg className="qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label="QR code for the online invoice" shapeRendering="crispEdges"><path d={d} fill={brand.colors.ink} /></svg>;
}

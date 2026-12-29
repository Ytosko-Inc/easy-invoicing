import { useState } from 'react';
import { Link } from 'react-router';
import { addDays, isDay, monthName, nice, ruleText, short } from '../../../shared/dates';
import { currencies, isCurrency, money } from '../../../shared/money';
import { shows, type NextRow, type Overview as Data, type OverviewRow, type Show } from '../../../shared/overview';
import type { Day } from '../../../shared/types';
import { qs, useGet, useSettings } from '../../api';
import { useTitle } from '../../title';
import { OrgLogo, Seg, StatusLine, Wait, useAddress } from '../../ui/ui';
import { Bars } from './Bars';
import './overview.css';
import { Start } from './Start';
import { Wheel, looks } from './Wheel';

const ranges = { life: 'Lifetime', year: 'Year', month: 'Month', days: 'Days', custom: 'Custom' }, lengths = [7, 14, 30, 90];
type Range = keyof typeof ranges;
const monthText = (m: string) => `${monthName(`${m}-01`)} ${m.slice(0, 4)}`;

/** The chosen period from the address, with something sensible for a value that is missing or wrong. */
export function period(get: (k: string) => string, today: Day): { k: Range; year: string; month: string; days: number; from: Day; to: Day; label: string } {
  const k = (get('range') in ranges ? get('range') : 'life') as Range, year = /^20\d\d$/.test(get('year')) ? get('year') : today.slice(0, 4), month = isDay(`${get('month')}-01`) ? get('month') : today.slice(0, 7), days = lengths.includes(+get('days')) ? +get('days') : 30, day = (x: string) => (isDay(x) ? x : '');
  const [from, to, label] = k === 'year' ? [`${year}-01-01`, `${year}-12-31`, `Income in ${year}`] : k === 'month' ? [`${month}-01`, new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10), `Income in ${monthText(month)}`]
    : k === 'days' ? [addDays(today, 1 - days), today, `Income, last ${days} days`] : k === 'custom' ? [day(get('from')), day(get('to')), 'Income in this period'] : ['', '', 'Lifetime income'];
  return { k, year, month, days, from, to, label };
}
/** This month back to the first one, newest first, and the chosen one if it is outside. */
function months(first: Day, today: Day, chosen: string) {
  const out: string[] = []; for (let y = +today.slice(0, 4), m = +today.slice(5, 7); ; m === 1 ? (y--, m = 12) : m--) { const x = `${y}-${String(m).padStart(2, '0')}`; out.push(x); if (x <= first.slice(0, 7) || out.length > 600) break; }
  return [...new Set([...out, chosen])].sort().reverse();
}

export default function Overview() {
  useTitle('Overview');
  const a = useAddress(), today = useSettings()?.today, p = period(a.get, today ?? '2026-01-01'), picked = a.get('show'), show = shows.includes(picked as Show) ? (picked as Show) : '';
  const [kept] = useState(() => localStorage.getItem('overview-currency')), currency = [a.get('currency'), kept].find(isCurrency) ?? 'USD';
  const list = useGet<Data>(p.k === 'life' || p.k === 'custom' || today ? `/overview${qs({ from: p.from, to: p.to, currency, show })}` : null), d = list.data;
  const setRange = (k: Range) => a.set({ range: k === 'life' ? '' : k, year: k === 'year' ? p.year : '', month: k === 'month' ? p.month : '', days: k === 'days' ? p.days : '', from: k === 'custom' ? (d?.from ?? '') : '', to: k === 'custom' ? (d?.to ?? '') : '', show: '' });
  const setCurrency = (c: string) => { localStorage.setItem('overview-currency', c); a.set({ currency: c }); };
  const setShow = (k: Show) => a.set({ show: show === k ? '' : k });
  const first = d?.first ?? d?.today ?? '', now = d?.today ?? '', years = d ? [...new Set([p.year, ...Array.from({ length: +now.slice(0, 4) - +first.slice(0, 4) + 1 }, (_, i) => String(+now.slice(0, 4) - i))])].sort().reverse() : [p.year];
  return <div className="pad">
    <div className="top"><h1>Overview</h1>{d && !d.start && <div className="row ovp">
      <Seg label="Period" value={p.k} onChange={setRange} options={Object.entries(ranges) as [Range, string][]} />
      {p.k === 'year' && <select className="btn" aria-label="Year" value={p.year} onChange={(e) => a.set({ year: e.target.value })}>{years.map((y) => <option key={y}>{y}</option>)}</select>}
      {p.k === 'month' && <select className="btn" aria-label="Month" value={p.month} onChange={(e) => a.set({ month: e.target.value })}>{months(first, now, p.month).map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</select>}
      {p.k === 'days' && <select className="btn" aria-label="Days" value={p.days} onChange={(e) => a.set({ days: e.target.value })}>{lengths.map((n) => <option key={n} value={n}>Last {n} days</option>)}</select>}
      {p.k === 'custom' && <span className="row two-days"><DayInput label="From" value={p.from || d.from} onChange={(from) => a.set({ from, to: p.to || d.to })} /><span>to</span><DayInput label="To" value={p.to || d.to} onChange={(to) => a.set({ to, from: p.from || d.from })} /></span>}
      <select className="btn" aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>{Object.entries(currencies).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select></div>}</div>
    <Problems />
    <Wait of={list}>{d && <div className={list.isPlaceholderData ? 'load' : ''}>
      {d.start ? <Start ready={d.start} /> : <Charts d={d} label={p.label} show={show} onShow={setShow} />}
      <div className="low">{!d.start && <Invoices d={d} onClear={() => a.set({ show: '' })} />}{(!d.start || d.next.length > 0) && <Next rows={d.next} />}</div>
    </div>}</Wait>
  </div>;
}

/** Keeps what is being typed: while a year is half written the date is not a real choice yet. */
const DayInput = ({ label, value, onChange }: { label: string; value: Day; onChange: (d: Day) => void }) => <input className="btn" type="date" aria-label={label} defaultValue={value} min="2000-01-01" max="2099-12-31" required onChange={(e) => { if (e.target.validity.valid) onChange(e.target.value); }} />;

function Charts({ d, label, show, onShow }: { d: Data; label: string; show: string; onShow: (k: Show) => void }) {
  const title = `${d.show ? looks[d.show].name : 'Income'} by ${d.unit}`, color = d.show ? looks[d.show] : { bar: '#A5D3EC', strong: '#0284C7' };
  const notes = [d.rateDay && `${d.estimated ? 'Some amounts' : 'Amounts not paid yet'} are estimates with the exchange rates of ${nice(d.rateDay)}.`, d.missing.length > 0 && `Amounts in ${d.missing.join(', ')} are left out until their exchange rate is here.`].filter(Boolean).join(' ');
  return <><div className="ov"><Wheel d={d} label={label} show={show} onShow={onShow} />
    <section className="bar"><div className="hd2"><h2>{title}</h2><span className="mut">{d.from === d.to ? nice(d.from) : `${nice(d.from)} to ${nice(d.to)}`}</span></div><Bars d={d} title={title} color={color} /></section></div>
    {(notes || d.converted) && <p className="mut est">{notes} {d.converted && <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a>}</p>}</>;
}

function Invoices({ d, onClear }: { d: Data; onClear: () => void }) {
  return <section aria-labelledby="ovl"><div className="hd2"><h2 id="ovl">{d.show ? `${looks[d.show].name}: ${d.count.toLocaleString('en-US')} invoice${d.count === 1 ? '' : 's'}` : 'Latest invoices'}</h2>
    <div className="row">{d.show && <button type="button" className="lnk" onClick={onClear}>Clear</button>}<Link className="lnk" to={`/invoices${qs({ status: d.show === 'unpaid' ? 'unpaid,part' : d.show })}`}>See all in Invoices</Link></div></div>
    {d.rows.length ? <ul className="ovl">{d.rows.map((v) => <Row key={v.id} v={v} today={d.today} />)}</ul> : <p className="mut nothing">No invoices in this period.</p>}</section>;
}
const Row = ({ v, today }: { v: OverviewRow; today: Day }) => <li><Link to={`/invoices/${v.number}`}><span className="who"><OrgLogo org={v.org} /><span><b>{v.org?.name}</b><small>{v.number}</small></span></span><StatusLine v={v} today={today} /><span className="amt">{money(v.total, v.currency)}</span></Link></li>;

const Next = ({ rows }: { rows: NextRow[] }) => <section aria-labelledby="ovn"><h2 id="ovn">Going out next</h2>
  {rows.length ? <ul className="nx">{rows.map((v) => <li key={v.id}><Link to={`/invoices/${v.id}/edit`}><span className="day" aria-hidden="true"><span>{short(v.day).split(' ')[1]}</span><b>{+v.day.slice(8)}</b></span><span className="tx"><b>{v.org?.name}</b><span className="vh">, {nice(v.day)}</span><span className="mut">{v.rule ? ruleText(v.rule) : 'One time'}, {v.time}</span></span><span className="amt">{money(v.total, v.currency, 0)}</span></Link></li>)}</ul>
    : <p className="mut nothing">Nothing is planned. Schedule an invoice or make it repeat, and it shows here.</p>}</section>;

/** Invoices that need the owner: not delivered, failed, not sure if sent. */
function Problems() {
  const { data } = useGet<{ invoiceId: string; number: string | null; text: string }[]>('/alerts'), [all, setAll] = useState(false), list = Array.isArray(data) ? data : []; if (!list.length) return null;
  const more = list.length - 3; const rows = (all || more <= 0 ? list : list.slice(0, 3)).map((x, i) => <li key={`${x.invoiceId}${i}`}><Link to={`/invoices/${x.number ?? `${x.invoiceId}/edit`}`}>{x.number ?? 'Invoice'}</Link> <span>{x.text}</span></li>);
  return <section className="fix" aria-labelledby="fix"><h2 id="fix">{list.length === 1 ? '1 invoice needs you' : `${list.length} invoices need you`}</h2><ul>{rows}</ul>{more > 0 && <button type="button" className="lnk" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show ${more} more`}</button>}</section>;
}

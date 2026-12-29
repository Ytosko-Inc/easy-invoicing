import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { addDays, short, todayIn } from '../../../shared/dates';
import { currencies } from '../../../shared/money';
import type { Day, Method, Mode, PaperData, Rule, Schedule, Settings } from '../../../shared/types';
import { Picker } from '../../ui/Picker';
import { Hit, MethodLogo, Seg } from '../../ui/ui';
import { findZones, offset, zoneLabel, type Zone } from '../settings/zones';
import { Box } from './Box';
import type { Draft, State } from './draft';
import { labelOf, nextDays } from './paper';

/** A schedule that fits the choice, starting tomorrow at the usual time. */
export function planFor(mode: Mode, old: Schedule | null, { sending: x }: Settings): Schedule | null {
  if (mode !== 'later' && mode !== 'rec') return old;
  const zone = old?.zone ?? x.zone, tomorrow = addDays(todayIn(zone), 1), date = old && old.date >= tomorrow ? old.date : tomorrow, base = { date, time: old?.time ?? x.time, zone };
  return mode === 'later' ? { ...base, rule: null, stop: { kind: 'never' } } : { ...base, rule: old?.rule ?? { kind: 'month', day: Number(date.slice(8)) }, stop: old?.stop ?? { kind: 'never' } };
}
/** How it goes out, and whether it is paid. A recurring invoice can't be paid already. */
export const choose = (draft: Draft, settings: Settings, mode: Mode, paidOn: Day | null) => { const { edit } = draft.now(); draft.set({ mode, schedule: mode === edit.mode ? edit.schedule : planFor(mode, edit.schedule, settings), paidOn: mode === 'rec' ? null : paidOn, ...(mode === 'rec' && edit.content.issueDate ? { content: { ...edit.content, issueDate: null } } : {}) }); };

const whole = (max: number) => (t: string) => { const n = Number(t.trim()); return /^\d+$/.test(t.trim()) && n >= 1 && n <= max ? n : null; };
const isLocal = (t: string) => { const x = t.trim().toLowerCase(); return /^[a-z\d_+-]+(\.[a-z\d_+-]+)*$/.test(x) && x.length <= 64 ? x : null; };

export function Drawer({ draft, s, settings, methods, paper, onClose }: { draft: Draft; s: State; settings: Settings; methods: Method[] | undefined; paper: PaperData; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), { edit } = s, c = edit.content, x = edit.schedule, fix = draft.kind === 'fix', repeats = draft.v.status === 'recurring', pre = !!edit.paidOn;
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  const plan = (y: Partial<Schedule>) => x && draft.set({ schedule: { ...x, ...y } }), rule = (r: Rule) => plan({ rule: r }), today = todayIn(x?.zone ?? settings.sending.zone);
  const gone = methods && c.methodId && !methods.some((m) => m.id === c.methodId) && paper.method ? paper.method : null, terms = [...new Set([0, 7, 14, 15, 30, 45, 60, 90, c.terms])].sort((a, b) => a - b), days = x && edit.mode === 'rec' ? nextDays(draft, x) : [];
  const clock = x && <><label className="c2">Time<input type="time" required value={x.time} onChange={(e) => e.target.value && plan({ time: e.target.value })} /></label>
    <div className="c2 lab"><span>Time zone</span><Picker<Zone> word="time zones" placeholder="Search a city or country" value={zoneLabel(x.zone)} load={findZones} onPick={(z) => plan({ zone: z.id })} row={(z, q) => <><span className="tx"><b><Hit text={zoneLabel(z.id)} q={q} /></b><small>{z.name}</small></span><span className="st1">{offset(z.id)}</span></>} /></div></>;
  const day = (label: string, value: Day, set: (d: Day) => void, more: { min?: Day; max?: Day } = {}) => <label className="c2">{label}<input type="date" required value={value} {...more} onChange={(e) => e.target.value && set(e.target.value)} /></label>;
  return <dialog ref={ref} className="side" aria-label="Invoice settings" onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}><div className="in3">
    <div className="top" style={{ marginBottom: 18 }}><h1 style={{ fontSize: 24 }}>Invoice settings</h1><button type="button" className="btn" onClick={onClose}>Done</button></div>
    {!fix && <Part title="When does it go out?">
      {repeats ? <p className="mut" style={{ marginBottom: 12 }}>It repeats. To send one now or to end it, use the arrow beside Save changes.</p> : <Seg<Mode> label="When does it go out?" value={edit.mode} onChange={(m) => choose(draft, settings, m, edit.paidOn)} options={[['now', 'Now'], ['later', 'Schedule'], ['rec', 'Recurring'], ['none', 'No email']]} />}
      {edit.mode === 'later' && x ? <div className="f">{day('Date', x.date, (date) => plan({ date }), { min: today })}{clock}</div>
        : edit.mode === 'rec' && x?.rule ? <><div className="f">
          <label className="c4">Repeat<select value={x.rule.kind} onChange={(e) => rule(e.target.value === 'month' ? { kind: 'month', day: Number(x.date.slice(8)) } : { kind: e.target.value as 'days', every: e.target.value === 'days' ? 10 : 2 })}><option value="month">Every month on a day</option><option value="days">Every few days</option><option value="weeks">Every few weeks</option></select></label>
          {x.rule.kind === 'month' ? <label className="c2">Day<Box key="day" inputMode="numeric" value={x.rule.day} read={whole(31)} show={String} example="31" onChange={(d) => rule({ kind: 'month', day: d })} /></label> : <label className="c2">{x.rule.kind === 'days' ? 'Days' : 'Weeks'} between<Box key="every" inputMode="numeric" value={x.rule.every} read={whole(365)} show={String} example="2" onChange={(every) => rule({ kind: (x.rule as { kind: 'days' }).kind, every })} /></label>}
          {day('Start on or after', x.date, (date) => plan({ date }))}{clock}
          <label className="c2">Stop after<select value={x.stop.kind} onChange={(e) => plan({ stop: e.target.value === 'count' ? { kind: 'count', count: 12 } : e.target.value === 'date' ? { kind: 'date', date: addDays(x.date > today ? x.date : today, 365) } : { kind: 'never' } })}><option value="never">Never</option><option value="count">A number of times</option><option value="date">A date</option></select></label>
          {x.stop.kind === 'count' && <label className="c2">Times<Box inputMode="numeric" value={x.stop.count} read={whole(1000)} show={String} example="12" onChange={(count) => plan({ stop: { kind: 'count', count } })} /></label>}
          {x.stop.kind === 'date' && day('Last day', x.stop.date, (date) => plan({ stop: { kind: 'date', date } }), { min: today })}
        </div><p className="mut" role="status" style={{ marginTop: 12 }}>{days.length ? `Next: ${days.map(short).join(', ')}${days.length < 4 ? ', then it stops' : ''}.` : 'It never goes out with these dates.'}{x.rule.kind === 'month' && x.rule.day > 28 && ' Short months use their last day.'}</p></>
        : <p className="mut">{edit.mode === 'none' ? 'It gets its number and link, and you share it yourself.' : `It goes out as soon as you press ${labelOf(draft, s)}.`}</p>}
    </Part>}
    {!fix && edit.mode !== 'rec' && <Part title="Is it already paid?">
      <Seg label="Is it already paid?" value={pre ? 'yes' : 'no'} onChange={(k) => choose(draft, settings, edit.mode, k === 'yes' ? edit.paidOn ?? settings.today : null)} options={[['no', 'Not yet'], ['yes', 'Already paid']]} />
      {edit.paidOn && <><div className="f">{day('Date paid', edit.paidOn, (d) => d <= settings.today && draft.set({ paidOn: d }), { max: settings.today })}</div><p className="mut" style={{ marginTop: 10 }}>The PDF and the client's page say Paid, with no due date. It counts as income on this date.</p></>}
    </Part>}
    <Part title="How does it show the status?"><div className="pick">
      <button type="button" aria-pressed={c.style === 'line'} onClick={() => draft.content({ style: 'line' })}><svg viewBox="0 0 230 92" aria-hidden="true"><rect x="35" y="12" width="160" height="90" fill="#fff" /><rect x="49" y="25" width="42" height="7" rx="2" fill="#0F172A" /><path d="M52 47h126" stroke="#E2E8F0" strokeWidth="4" /><circle cx="52" cy="47" r="5" fill="#E00000" /><path d="M49 66h52M49 77h38" stroke="#CBD5E1" strokeWidth="4" /></svg>Payment line</button>
      <button type="button" aria-pressed={c.style === 'band'} onClick={() => draft.content({ style: 'band' })}><svg viewBox="0 0 230 92" aria-hidden="true"><rect x="35" y="12" width="160" height="90" fill="#fff" /><rect x="35" y="12" width="160" height="15" fill="#E00000" /><rect x="49" y="36" width="42" height="7" rx="2" fill="#0F172A" /><path d="M49 62h52M49 73h38" stroke="#CBD5E1" strokeWidth="4" /></svg>Top band</button>
    </div></Part>
    <Part title={pre ? 'How did they pay?' : 'Where do they pay?'}>
      {gone && <p className="need">You removed {gone.name}. Choose another one.</p>}
      {methods && !methods.length && <p className="mut">No payment method yet. Your client won't see how to pay.</p>}
      <ul className="pl">{methods?.map((m) => <li key={m.id}><MethodLogo method={m} size={44} /><div className="tx"><b>{m.name}</b><div className="mut">{m.number || (m.currency && currencies[m.currency].name)}</div></div><button type="button" className="chip" aria-pressed={c.methodId === m.id} onClick={() => draft.content({ methodId: m.id })}>{c.methodId === m.id ? 'Selected' : 'Use this'}<span className="vh"> {m.name}</span></button></li>)}</ul>
      <Link className="lnk" to="/payment-methods/add">Add a payment method</Link>
    </Part>
    <Part title="Details"><div className="f" style={{ marginTop: 0 }}>
      {!pre && <label className="c2">Pay within<select value={c.terms} onChange={(e) => draft.content({ terms: Number(e.target.value) })}>{terms.map((t) => <option key={t} value={t}>{t ? `${t} days` : 'The same day'}</option>)}</select></label>}
      {edit.mode !== 'rec' && day('Invoice date', c.issueDate ?? paper.issued, (d) => draft.content({ issueDate: d }))}
      <label className="c2">Client's PO<input value={c.po} maxLength={80} placeholder="Optional" autoComplete="off" onChange={(e) => draft.content({ po: e.target.value })} /></label>
      <label className="c6">Note on the invoice<textarea rows={3} value={c.note} maxLength={2000} placeholder="Optional, for example: thank you, or how to send the money" onChange={(e) => draft.content({ note: e.target.value })} /></label>
      <label>Sender name<input value={c.sender.name} maxLength={80} autoComplete="off" onChange={(e) => draft.content({ sender: { ...c.sender, name: e.target.value } })} /></label>
      <label className="c6">Send from<span className="row from"><Box className="fi" aria-label="Send from, the part before @" value={c.sender.local} read={isLocal} show={String} example="billing" autoCapitalize="none" spellCheck={false} onChange={(local) => draft.content({ sender: { ...c.sender, local } })} /><span>@{settings.sending.domain || 'your domain'}</span></span></label>
    </div></Part>
  </div></dialog>;
}
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h2>{title}</h2>{children}</section>;

import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { nameOf } from '../../../shared/defaults';
import { mailStop, payment, standing } from '../../../shared/act';
import { addDays, dayAfter, dayOf, isDay, moment, monthName, nice, short, todayIn } from '../../../shared/dates';
import { mailProblem, mailValues, sameMail } from '../../../shared/mail/values';
import { fromMinor, money, toMinor } from '../../../shared/money';
import { forClient } from '../../../shared/paper';
import { nextSend } from '../../../shared/ready';
import type { Action } from '../../../shared/status';
import type { Day, Invoice, InvoiceLite, InvoiceToEdit, Mail, MailKind, Method, PaperData, People, Person, Settings } from '../../../shared/types';
import { api, useGet, useSettings } from '../../api';
import { HelpMeWrite } from '../../mail/HelpMeWrite';
import { MailEditor } from '../../mail/MailEditor';
import { MailPreview } from '../../mail/MailPreview';
import { ic } from '../../ui/icons';
import { Dialog, Wait, toast, useBusy } from '../../ui/ui';
import { act, plural, type Answer, type Send } from './act';
import './invoices.css';

type Ctx = { v: Invoice; s: Settings; busy: boolean; go: (x: Partial<Send>, say: (a: Answer) => string) => void; setEdited: (on: boolean) => void };
const Here = createContext<Ctx>(null!), useHere = () => useContext(Here);

const titles: Partial<Record<Action, (name: string) => string>> = {
  paid: (n) => `Mark ${n} as paid`, undo: (n) => `Undo the last entry on ${n}?`, refund: (n) => `Record a refund on ${n}`, cancel: (n) => `Cancel ${n}?`, remind: (n) => `Remind about ${n}`, again: (n) => `Send ${n} by email again`,
  now: () => 'Send it now?', early: () => 'Send one now?', skip: () => 'Skip the next one?', stop: () => 'Stop this invoice?', delete: () => 'Delete this draft?',
};
const forms: Partial<Record<Action, () => ReactNode>> = { paid: Paid, undo: Undo, refund: Refund, cancel: Cancel, remind: Remind, again: Again, now: Now, early: Early, skip: Skip, stop: Stop, delete: Delete };

/** Asks for what is needed, then does it. `rows` are the invoices that can do this; `left` is how many of the chosen ones can't. */
export function ActDialog({ action, rows, left, onClose, onDone }: { action: Action; rows: InvoiceLite[]; left: number; onClose: () => void; onDone: () => void }) {
  const [click] = useState(() => crypto.randomUUID()), [run, busy] = useBusy(), [step, setStep] = useState(0), [edited, setEdited] = useState(false), [asked, setAsked] = useState(false), many = rows.length > 1, id = rows[0]!.id, s = useSettings();
  // Read again for each dialog, and then left alone, so the amounts don't change while the owner is typing.
  const one = useQuery({ queryKey: ['dialog', click], queryFn: () => api<Invoice>(`/invoices/${id}`), staleTime: Infinity, gcTime: 0, enabled: !many }), v = one.data;
  const close = () => { if (busy) return; if (edited && !asked) { setAsked(true); toast('The email you changed is not sent. Close once more to leave it.'); } else onClose(); };
  const go: Ctx['go'] = (x, say) => void run(async () => {
    const a = await act(action, rows.map((r) => r.id), { id: click, ...x }, many ? setStep : undefined); onDone();
    toast(`${say(a)}${a.skipped ? ` ${plural(a.skipped)} left alone${a.why ? `: ${a.why}` : '.'}` : ''}`);
  });
  const Form = forms[action]!, note = left > 0 && <p className="mut note">{left.toLocaleString('en-US')} of the {(left + rows.length).toLocaleString('en-US')} chosen can't do this and will be left alone.</p>;
  return <Dialog wide={!many && (action === 'paid' || action === 'cancel' || action === 'remind')} title={titles[action]!(many ? plural(rows.length) : rows[0]!.number ?? 'this invoice')} onClose={close}>
    {/* The box has its full width while it loads. */}
    <div className="ask">{many ? s && <>{note}<Many action={action} rows={rows} s={s} busy={busy} step={step} go={go} /></>
      : <Wait of={one}>{v && s && <Here value={{ v, s, busy, go, setEdited }}>{note}<Form /></Here>}</Wait>}</div>
  </Dialog>;
}

const Go = ({ children, red, second, off, onClick, busy, step }: { children: ReactNode; red?: boolean; second?: boolean; off?: string | null | false; onClick: () => void; busy: boolean; step?: string }) =>
  <><button type="button" className={`btn w go ${red ? 'd' : second ? '' : 'p'}`} disabled={busy || !!off} onClick={onClick}>{busy ? step ?? 'Working...' : children}</button>{off && !busy && <p className="mut why" role="status">{off}</p>}</>;
const DateField = ({ label, value, onChange, max }: { label: string; value: Day; onChange: (d: Day) => void; max: Day }) => <label className="c2">{label}<input type="date" value={value} max={max} min="2000-01-01" onChange={(e) => onChange(e.target.value)} /></label>;
const badDate = (d: Day, today: Day) => (!isDay(d) || d > today || d < '2000-01-01' ? 'Choose a date that is not in the future.' : null);
function MethodField({ value, onChange, v }: { value: string; onChange: (id: string) => void; v?: Invoice }) {
  const list = useGet<Method[]>('/methods').data ?? [], known = !value || list.some((m) => m.id === value);
  // A removed payment method still belongs to the invoice.
  return <label className="c2">Paid with<select value={value} onChange={(e) => onChange(e.target.value)}>{(!v || !v.content.methodId) && <option value="">{v ? 'Not chosen' : 'As on each invoice'}</option>}{!known && <option value={value}>{v?.paper.method?.name ?? 'Removed method'}</option>}{list.map((m) => <option key={m.id} value={m.id}>{m.name}{m.type === 'cash' ? `, ${m.currency}` : m.number && ` ${m.number.slice(-4).padStart(5, '…')}`}</option>)}</select></label>;
}

/* ---------- people and the email ---------- */
export const peopleOf = (v: Pick<Invoice, 'people' | 'chosen'>) => Object.fromEntries((['to', 'cc', 'bcc'] as const).map((k) => [k, v.people[k].flatMap((id) => v.chosen.find((p) => p.id === id) ?? [])])) as Record<keyof People, Person[]>;
function Recipients({ v }: { v: Invoice }) {
  const p = peopleOf(v);
  return <dl className="rcp">{([['To', p.to], ['Cc', p.cc], ['Bcc', p.bcc]] as const).map(([t, l]) => l.length > 0 && <div key={t}><dt>{t}</dt><dd>{l.length > 8 ? plural(l.length, 'person').replace('persons', 'people') : l.map((x) => `${x.name} (${x.email})`).join(', ')}</dd></div>)}</dl>;
}
/** The email in a dialog. It follows the kind of payment by itself, until the owner changes the text. */
function useMail(kind: MailKind, paper: PaperData, amount?: number) {
  const { v, s, setEdited } = useHere(), stop = mailStop(s) ?? (v.people.to.length ? null : 'This invoice has nobody in To, so it can not be emailed.');
  const [on, setOn] = useState(!stop && !v.noEmail && !v.bounced), [own, setOwn] = useState<{ mail: Mail; kind: MailKind } | null>(null), edited = !!own && !sameMail(own.mail, v.texts[own.kind]);
  const mail = own && (own.kind === kind || edited) ? own.mail : v.texts[kind], values = useMemo(() => mailValues({ paper, kind, amount, myName: nameOf(s) }), [paper, kind, amount, s]);
  const set = (m: Mail | null) => { setOwn(m && { mail: m, kind }); setEdited(!!m && !sameMail(m, v.texts[kind])); };
  return { kind, paper, values, stop, on: on && !stop, setOn, mail, set, edited, bad: !!mailProblem(mail, values) };
}
function MailPart({ m, always }: { m: ReturnType<typeof useMail>; always?: boolean }) {
  const { v, s } = useHere(), shown = (m.on || always) && !m.stop, note = m.stop ?? (m.on ? null : v.bounced ? `${v.bounced} did not accept the last email.` : v.noEmail ? 'This invoice was finished without email.' : null);
  return <div className="dm">
    <div className="row">{!always && <label className="ck"><input type="checkbox" checked={m.on} disabled={!!m.stop} onChange={(e) => m.setOn(e.target.checked)} />Email the client</label>}{note && <span className="mut">{note}</span>}{mailStop(s) && <Link className="lnk" to="/settings/sending">Open Settings</Link>}</div>
    {shown && <div className="dm2"><div><MailEditor value={m.mail} onChange={m.set} kind={m.kind} values={m.values} /><HelpMeWrite value={m.mail} onChange={m.set} kind={m.kind} />{m.edited && <button type="button" className="btn redo" onClick={() => m.set(null)}>{ic.undo}Undo my changes</button>}</div>
      <div className="dmp"><MailPreview mail={m.mail} kind={m.kind} paper={m.paper} values={m.values} signature={s.signature} from={{ name: v.content.sender.name || nameOf(s), email: s.sending.domain ? `${v.content.sender.local}@${s.sending.domain}` : '' }} people={peopleOf(v)} /></div></div>}
  </div>;
}
const notReady = 'The email is not ready. Look at the note under its text.';

/* ---------- one invoice ---------- */
function Paid() {
  const { v, s, busy, go } = useHere(), [date, setDate] = useState(s.today), [text, setText] = useState(fromMinor(v.left)), [method, setMethod] = useState(v.content.methodId ?? ''), [full, setFull] = useState(false);
  const m = (n: number) => money(n, v.currency), typed = toMinor(text), amount = typed ?? 0, missing = v.left - amount, isShort = amount > 0 && missing > 0, { paid, fee } = payment(v.left, amount, isShort && full), kind = paid || !amount ? 'paid' : 'part';
  // The invoice as it is after this payment, so the email says what the client will see.
  const paper = useMemo(() => {
    const now = standing(v.total, [...v.payments.map((p) => ({ on_date: p.date, amount: p.amount, fee: p.fee })), { on_date: isDay(date) ? date : s.today, amount: amount || v.left, fee }]);
    return { ...v.paper, status: now.status === 'part' && v.overdueShown ? 'overdue' as const : now.status, received: now.received, paidOn: now.paidOn };
  }, [v, date, amount, fee, s.today]);
  const mail = useMail(kind, paper, kind === 'part' ? amount : undefined);
  const off = badDate(date, s.today) ?? (typed === null || (!amount && v.left > 0) ? 'Write the amount you received, for example 1,250.50.' : mail.on && mail.bad ? notReady : null);
  return <>
    <div className="f"><DateField label="Date paid" value={date} max={s.today} onChange={setDate} />
      <label className="c2">Amount received, in {v.currency}<input inputMode="decimal" autoComplete="off" maxLength={18} value={text} onChange={(e) => { setText(e.target.value); setFull(false); }} /></label><MethodField v={v} value={method} onChange={setMethod} /></div>
    <div className="tell">{isShort ? <label className="ck"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />The missing {m(missing)} is bank fees, count it as fully paid</label>
      : <p className="mut">{missing < 0 ? `That is ${m(-missing)} more than what is left to pay. It is all counted as income.` : 'Got only a part of it? Change the amount.'}</p>}</div>
    <MailPart m={mail} />
    <Go busy={busy} off={off} onClick={() => go({ date, amount: amount || undefined, methodId: method || null, full: isShort && full, received: v.received, mail: mail.on ? mail.mail : null },
      (a) => (a.invoice?.status === 'paid' ? `Marked as paid. ${mail.on ? 'The paid invoice is on its way to your client.' : 'No email was sent.'}` : `Payment saved. ${m(a.invoice?.left ?? missing)} is still left.`))}>{kind === 'paid' ? 'Mark as paid' : 'Save part payment'}</Go>
  </>;
}
function Undo() {
  const { v, busy, go } = useHere(), last = v.payments.at(-1), before = standing(v.total, v.payments.slice(0, -1).map((p) => ({ on_date: p.date, amount: p.amount, fee: p.fee }))); if (!last) return <p>There is no payment on this invoice.</p>;
  const sum = money(Math.abs(last.amount), v.currency), back = { unpaid: 'unpaid', part: 'partly paid', paid: 'paid', refunded: 'refunded' }[before.status];
  return <><p>{last.amount > 0 ? `The payment of ${sum} from ${nice(last.date)} is taken out of your income, and the invoice is ${back} again.` : `The refund of ${sum} from ${nice(last.date)} is taken back. It counts as income again, and the invoice is ${back}.`}</p>
    <p className="mut tell">No email is sent. An email that went out already can't be taken back.</p><Go red busy={busy} onClick={() => go({ received: v.received }, () => (last.amount > 0 ? 'Payment undone.' : 'Refund undone.'))}>{last.amount > 0 ? 'Undo payment' : 'Undo refund'}</Go></>;
}
function Refund() {
  const { v, s, busy, go } = useHere(), extra = v.received - v.total, [date, setDate] = useState(s.today), [text, setText] = useState(fromMinor(extra > 0 ? extra : v.received)), amount = toMinor(text), m = (n: number) => money(n, v.currency);
  const off = badDate(date, s.today) ?? (!amount || amount > v.received ? `Write an amount up to ${m(v.received)}, for example 1,250.50.` : null);
  return <><div className="f"><DateField label="Date" value={date} max={s.today} onChange={setDate} /><label className="c4">Amount given back, in {v.currency}<input inputMode="decimal" autoComplete="off" maxLength={18} value={text} onChange={(e) => setText(e.target.value)} /></label></div>
    <p className="mut tell">{extra > 0 && `Your client paid ${m(extra)} too much. `}This only records it. You send the money back yourself. It is taken out of your income on this date{amount === v.received ? ', and the invoice is shown as Refunded' : ''}.</p>
    <Go busy={busy} off={off} onClick={() => go({ date, amount: amount!, received: v.received }, () => 'Refund recorded.')}>Record refund</Go></>;
}
function Cancel() {
  const { v, s, busy, go } = useHere(), paper = useMemo<PaperData>(() => ({ ...v.paper, status: 'cancelled', cancelledOn: s.today }), [v, s.today]), mail = useMail('cancelled', paper);
  return <><p>This can't be undone. The client's page will show Cancelled. The number is not used again.</p><MailPart m={mail} />
    <Go red busy={busy} off={mail.on && mail.bad && notReady} onClick={() => go({ mail: mail.on ? mail.mail : null }, () => `Cancelled. ${mail.on ? 'The email is on its way to your client.' : 'No email was sent.'}`)}>Cancel invoice</Go></>;
}
function Remind() {
  const { v, s, busy, go } = useHere(), late = !!v.due && v.due < s.today, paper = useMemo(() => forClient(v.paper, v.overdueShown || late), [v, late]), mail = useMail('remind', paper), last = useGet<{ reminded: string | null }>(`/invoices/${v.id}/events`).data;
  return <><p className="mut">Reminders go out only when you press the button. {last && (last.reminded ? `The last one went out ${moment(last.reminded, s.sending.zone)}.` : 'None was sent for this invoice yet.')}{late && !v.overdueShown && ' From now on your client sees Overdue on the invoice.'}</p><MailPart m={mail} always />
    <Go busy={busy} off={mail.stop ?? (v.bounced ? `${v.bounced} did not accept the last email. Correct the address first.` : mail.bad && notReady)} onClick={() => go({ mail: mail.mail }, () => 'The reminder is on its way.')}>Send reminder</Go></>;
}
function Again() {
  const { v, s, busy, go } = useHere(), wrong = v.bounced ? v.chosen.find((p) => p.email.toLowerCase() === v.bounced!.toLowerCase()) : undefined, [email, setEmail] = useState(v.bounced ?? ''), stop = mailStop(s) ?? (v.people.to.length ? null : 'This invoice has nobody in To. Use "Correct and send again" to add a person.');
  return <>{wrong ? <><p className="tell">{v.bounced} did not accept the email.</p><label>Correct email address for {wrong.name}<input inputMode="email" autoCapitalize="none" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value.trim())} /></label>
    <p className="mut tell">It is also corrected for {v.org?.name ?? 'the organization'}, so the next invoice goes to the right place.</p></> : <Recipients v={v} />}
    <p className="mut tell">It has the PDF and the text that was saved with this invoice.</p>
    <Go busy={busy} off={stop ?? (wrong && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && 'Write the full email address.')} onClick={() => go(wrong ? { email } : {}, () => 'The invoice is on its way.')}>{v.noEmail ? 'Send email' : 'Send again'}</Go></>;
}
function Now() {
  const { v, busy, go } = useHere(); return <><Recipients v={v} /><p className="tell">It goes out now{v.nextAt && `, not on ${nice(dayOf(v.nextAt, v.schedule!.zone))}`}.</p><Go busy={busy} onClick={() => go({}, (a) => `${a.invoice?.number ?? 'The invoice'} is on its way.`)}>Send now</Go></>;
}
/** Two answers, because "now" can mean the invoice of this month, or the next one early. The likely one comes first. */
function Early() {
  const { v, s, busy, go } = useHere(), p = v.schedule, day = v.nextAt && p ? dayOf(v.nextAt, p.zone) : null; if (!day || !p?.rule) return <p>Nothing more goes out for this invoice.</p>;
  const { runs, lastRun } = v as InvoiceToEdit, now = todayIn(p.zone), { subject, body } = v.texts.sent, after = (last: Day) => { const d = nextSend(p, { last, runs: runs + 1 }); return d ? `The next one goes out on ${nice(d)}` : 'It is the last one'; };
  const send = (extra: boolean) => go({ day, extra }, (a) => `The invoice is on its way. ${a.invoice?.nextAt ? `The next one goes out ${nice(dayOf(a.invoice.nextAt, p.zone))}.` : 'It was the last one.'}`);
  // Nothing went out this month and nothing is planned for it any more, so this month's invoice is the one that is missing.
  const month = p.rule.kind === 'month', missed = month && day.slice(0, 7) > now.slice(0, 7) && (!lastRun || lastRun.slice(0, 7) < now.slice(0, 7));
  const more = day > now && <div key="more"><Go second={!missed} busy={busy} off={mailStop(s)} onClick={() => send(true)}>{missed ? `Send ${monthName(now)}'s invoice now` : 'Send an extra invoice now'}</Go><p className="mut tell">Dated {nice(now)}. {after(addDays(day, -1))}, as planned.</p></div>;
  const early = <div key="early"><Go second={missed} busy={busy} off={mailStop(s)} onClick={() => send(false)}>{day <= now ? "Send today's invoice now" : month ? `Send ${monthName(day)}'s invoice early` : `Send the invoice of ${short(day)} early`}</Go><p className="mut tell">Dated {nice(now)}. {day > now && `Nothing goes out on ${nice(day)}. `}{after(day)}.{monthName(now) !== monthName(day) && `${subject}${body}`.includes('{{month}}') && ` Your email names the month: it will say ${monthName(now)}, not ${monthName(day)}.`}</p></div>;
  return <><Recipients v={v} />{missed ? [more, early] : [early, more]}</>;
}
function Skip() {
  const { v, busy, go } = useHere(), p = v.schedule, day = v.nextAt && p ? dayOf(v.nextAt, p.zone) : null; if (!day || !p?.rule) return <p>Nothing more goes out for this invoice.</p>;
  const next = dayAfter(p.rule, day), over = p.stop.kind === 'date' && next > p.stop.date;
  return <><p>The invoice of {nice(day)} does not go out. {over ? 'It is the last one, so nothing goes out after that.' : `The next one goes out on ${nice(next)}.`}</p><Go busy={busy} onClick={() => go({}, (a) => `${nice(day)} is skipped.${a.invoice?.nextAt ? ` The next one goes out ${nice(dayOf(a.invoice.nextAt, p.zone))}.` : ''}`)}>Skip it</Go></>;
}
function Stop() {
  const { v, busy, go } = useHere(), rec = v.status === 'recurring';
  return <><p>{rec ? 'No more invoices go out. The ones already sent stay as they are.' : 'It will not go out.'} It is kept as a draft, so you can use it again.</p><Go red busy={busy} onClick={() => go({}, () => 'Moved to drafts.')}>{rec ? 'Stop recurring' : 'Move to drafts'}</Go></>;
}
function Delete() { const { busy, go } = useHere(); return <><p>This can't be undone.</p><Go red busy={busy} onClick={() => go({}, () => 'Draft deleted.')}>Delete draft</Go></>; }

/* ---------- many invoices ---------- */
function Many({ action, rows, s, busy, step, go }: { action: Action; rows: InvoiceLite[]; s: Settings; busy: boolean; step: number; go: Ctx['go'] }) {
  const [date, setDate] = useState(s.today), [method, setMethod] = useState(''), stop = mailStop(s), quiet = rows.filter((v) => v.noEmail || v.bounced).length, [on, setOn] = useState(!stop && quiet < rows.length), n = plural(rows.length), mails = action === 'paid' || action === 'cancel', bounced = rows.filter((v) => v.bounced).length;
  const send = { paid: ['Mark as paid', 'marked as paid.'], cancel: [`Cancel ${n}`, 'cancelled.'], remind: ['Send reminders', 'reminded.'], again: ['Send again', 'on their way.'] }[action as string]!;
  return <>
    {action === 'paid' && <><div className="f"><DateField label="Date paid" value={date} max={s.today} onChange={setDate} /><MethodField value={method} onChange={setMethod} /></div><p className="mut tell">Each one is paid in full: all that is left on it is counted as received.</p></>}
    {action === 'cancel' && <p>This can't be undone. The clients' pages will show Cancelled.</p>}
    {action === 'remind' && <p>Each client gets the reminder saved with their invoice. After the due day, they see Overdue on it from now on.</p>}
    {action === 'again' && <p>Each invoice goes to the same people as before.</p>}
    {mails ? <div className="dm"><label className="ck"><input type="checkbox" checked={on} disabled={!!stop} onChange={(e) => setOn(e.target.checked)} />Email the clients</label><p className="mut tell">{stop ?? 'Each client gets the text saved with their own invoice.'}{on && quiet > 0 && ` ${plural(quiet)} without email or with a wrong address ${quiet === 1 ? 'gets' : 'get'} none.`}</p></div>
      : bounced > 0 && <p className="mut tell">{plural(bounced)} with a wrong address will be left alone. Correct the address on the invoice first.</p>}
    <Go red={action === 'cancel'} busy={busy} step={step ? `${step.toLocaleString('en-US')} of ${rows.length.toLocaleString('en-US')} done...` : undefined} off={(action === 'paid' && badDate(date, s.today)) || (!mails && stop)} onClick={() => go({ date: action === 'paid' ? date : undefined, methodId: method || null, mail: mails ? (on ? 'own' : null) : undefined }, (a) => `${plural(a.done)} ${send[1]}`)}>{send[0]}</Go>
  </>;
}

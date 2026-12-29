import { brand } from '../../../brand';
import { nameOf } from '../../../shared/defaults';
import { addDays, at, dayOf, moment, nice, ruleText } from '../../../shared/dates';
import { totals } from '../../../shared/money';
import { buildPaper } from '../../../shared/paper';
import { comingUp, missing, written, type Gap } from '../../../shared/ready';
import type { Currency, Day, MailKind, Method, PaperData, Person, Schedule, Settings } from '../../../shared/types';
import type { Draft, State } from './draft';

/** The next days it goes out. A recurring invoice that runs already keeps its next day until its rule is changed. */
export function nextDays(d: Draft, s: Schedule, n = 4): Day[] {
  const { v } = d, days = comingUp(s, n, { last: v.lastRun, runs: v.runs });
  if (v.status !== 'recurring' || !v.nextAt || s !== v.schedule) return days;
  const next = dayOf(v.nextAt, s.zone); return comingUp(s, n, { last: v.lastRun, runs: v.runs, now: Math.max(Date.now(), Date.parse(at(next, s.time, s.zone)) - 1) });
}
export const currencyOf = (d: Draft, s: State): Currency => (d.kind === 'fix' ? d.v.currency : s.org?.currency ?? d.v.currency);
export const totalOf = (s: State) => totals(written(s.edit.content.lines), s.edit.content.discount, s.edit.content.tax).total;
/** The invoice as the client will get it, for the preview and the emails. */
export function paperOf(d: Draft, s: State, settings: Settings, methods: Method[] | undefined): PaperData {
  const { v } = d, { edit } = s, o = s.org, content = { ...edit.content, lines: written(edit.content.lines) }, first: Person | undefined = s.known[edit.people.to[0] ?? ''];
  const method = methods?.find((m) => m.id === content.methodId) ?? (v.paper.method?.id === content.methodId ? v.paper.method : null);
  if (d.kind === 'fix') {
    const p = v.paper, issued = content.issueDate ?? v.issued ?? p.issued, due = v.due && issued === p.issued && content.terms === v.content.terms ? v.due : addDays(issued, content.terms);
    // Correcting takes the details of today, so the preview shows them too.
    return { ...p, from: settings.business, lines: content.lines, discount: content.discount, tax: content.tax, po: content.po, note: content.note, style: content.style, terms: content.terms, issued, due, method, to: { ...(o ? { name: o.name, companyNo: o.companyNo, address: o.address, logo: o.logo } : p.to), person: first?.name ?? p.to.person, email: first?.email ?? p.to.email, phone: first?.phone ?? p.to.phone } };
  }
  const day = edit.schedule && (edit.mode === 'later' ? edit.schedule.date : edit.mode === 'rec' ? nextDays(d, edit.schedule, 1)[0] : null), issued = content.issueDate ?? day ?? settings.today;
  // The count starts again every year, so an invoice that goes out next year shows that year's first number.
  const number = !o ? '' : issued.slice(0, 4) > settings.today.slice(0, 4) ? `${brand.numberPrefix}${o.unit}${issued.slice(0, 4)}001` : o.nextNumber;
  return buildPaper({ number, status: 'draft', content, org: o ?? { name: '', companyNo: '', address: v.paper.to.address, logo: null, currency: v.currency }, person: first ?? null, business: settings.business, method, issued, paidFirst: edit.paidOn, link: v.paper.link });
}
/** The invoice as it is when this email goes out. A part payment shows half of the total as an example. */
export function paperFor(kind: MailKind, p: PaperData, today: Day): PaperData {
  const total = totals(p.lines, p.discount, p.tax).total;
  return kind === 'paid' ? { ...p, status: 'paid', received: total, paidOn: p.paidOn ?? today } : kind === 'part' ? { ...p, status: 'part', received: Math.round(total / 2) } : kind === 'cancelled' ? { ...p, status: 'cancelled', cancelledOn: today } : p;
}

export function gapsOf(d: Draft, s: State, settings: Settings, paper: PaperData, methods: Method[] | undefined): (Gap & { to?: string })[] {
  const { edit } = s, mode = d.kind === 'fix' ? (d.v.noEmail ? 'none' : 'now') : edit.mode, same = edit.schedule === d.v.schedule && edit.mode === d.v.mode;
  // A running recurring invoice that is finished may still get a new text.
  const out: (Gap & { to?: string })[] = missing({ ...edit, mode: d.kind === 'waiting' && same ? 'now' : mode, paper, myName: nameOf(settings), last: d.v.lastRun, runs: d.v.runs });
  if (s.priced) out.push({ step: 'items', text: 'Check the prices' });
  if (methods && edit.content.methodId && !methods.some((m) => m.id === edit.content.methodId)) out.push({ step: 'settings', text: `You removed ${paper.method?.name ?? 'this payment method'}. Choose another one.` });
  if (mode !== 'none' && labelOf(d, s) !== 'Save changes' && (!settings.keys.server || !settings.sending.domain)) out.push({ step: 'settings', to: '/settings/sending', text: settings.keys.server ? 'Choose your sending domain' : 'Connect Postmark first' });
  if (mode !== 'none' && !settings.business.reply) out.push({ step: 'settings', to: '/settings/business', text: 'Add your email for replies' });
  return out;
}

/** The main button always says what will happen. */
export function labelOf(d: Draft, s: State): string {
  const { mode, paidOn } = s.edit;
  if (d.kind === 'fix') return d.v.noEmail ? 'Save corrected invoice' : 'Send corrected invoice';
  if (d.kind === 'waiting' && (mode === 'later' || mode === 'rec')) return 'Save changes';
  return mode === 'later' ? 'Schedule' : mode === 'rec' ? 'Start recurring' : mode === 'none' ? 'Finish without email' : paidOn ? 'Send as paid' : 'Send now';
}
export function whenOf(d: Draft, s: State): string {
  const { mode, schedule: x, paidOn } = s.edit, paid = paidOn ? `, paid on ${nice(paidOn)}` : '';
  if (d.kind !== 'fix' && x && mode === 'later') return `goes out ${moment(at(x.date, x.time, x.zone), x.zone)} (${x.zone.replace(/_/g, ' ')})${paid}`;
  if (d.kind !== 'fix' && x?.rule && mode === 'rec') { const [first] = nextDays(d, x, 1); return `${ruleText(x.rule).toLowerCase()} at ${x.time}, first on ${nice(first ?? null)}`; }
  return (d.kind === 'fix' ? !d.v.noEmail : mode !== 'none') ? `goes out now${paid}` : `you share the link or PDF yourself${paid}`;
}

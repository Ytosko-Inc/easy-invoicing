import { long, monthName } from '../dates';
import { money, totals } from '../money';
import type { Day, Line, Mail, MailKind, PaperData } from '../types';
import { esc, plain, tidy } from './clean';

/** The words that fill in by themselves, with the names the owner sees. In a text they are written {{person}}. */
export const fieldNames = { person: 'First name', organization: 'Organization', items: 'Items', number: 'Invoice number', amount: 'Total', due_date: 'Due date', paid_date: 'Date paid', amount_received: 'Amount received', amount_left: 'Amount left', month: 'Month', link: 'Invoice link', my_name: 'Your name' };
export type Field = keyof typeof fieldNames;
export type Values = Partial<Record<Field, string>>;
export const isField = (x: string): x is Field => Object.hasOwn(fieldNames, x);

const some = (...own: Field[]): Field[] => ['person', 'organization', 'items', 'number', 'amount', ...own, 'month', 'link', 'my_name'];
/** Which fields each email can use. */
export const kindFields: Record<MailKind, Field[]> = { sent: some('due_date'), pre: some('paid_date'), paid: some('paid_date'), part: some('due_date', 'amount_received', 'amount_left'), remind: some('due_date', 'amount_left'), cancelled: some() };

/** "A", "A and B", "A, B and C", then "A, B and 5 more items". */
export function itemsText(lines: Pick<Line, 'name'>[]): string {
  const n = lines.map((l) => l.name.trim()).filter(Boolean), last = n.length > 3 ? `${n.length - 2} more items` : n.pop();
  if (!last) return 'your order';
  return n.length ? `${n.slice(0, 2).join(', ')} and ${last}` : last;
}
function firstName(person: string) {
  const w = person.trim().split(/\s+/); while (w.length > 1 && /^(mr|mrs|ms|miss|dr|prof|md|mst|sir|engr)\.?$/i.test(w[0]!)) w.shift();
  return w[0] || 'there';
}
/**
 * What the fields say for one invoice. `paper` is the invoice as it is after the event. For a part payment that is still being typed:
 *   mailValues({ paper: { ...paper, status: 'part', received: paper.received + typed }, kind: 'part', amount: typed, myName })
 * `amount` is that one payment. A field that has no value here (no due date, for example) is left out, and `mailProblem` says so.
 */
export function mailValues({ paper: p, kind, myName, amount, paidOn }: { paper: PaperData; kind: MailKind; myName: string; amount?: number; paidOn?: Day }): Values {
  const total = totals(p.lines, p.discount, p.tax).total, day = paidOn ?? p.paidOn;
  const all: Values = {
    person: firstName(p.to.person), organization: p.to.name, items: itemsText(p.lines), number: p.number, amount: money(total, p.currency), due_date: p.due ? long(p.due) : undefined, paid_date: day ? long(day) : undefined,
    amount_received: money(amount ?? p.received, p.currency), amount_left: money(Math.max(0, total - p.received), p.currency), month: monthName(p.issued), link: p.link, my_name: myName,
  };
  return Object.fromEntries(kindFields[kind].filter((k) => all[k] !== undefined).map((k) => [k, all[k]]));
}

const field = /\{\{\s*(\w+)\s*\}\}/g;
/** Puts the values in. With `html` they are made safe, also inside links; without it the text is plain. Unknown fields stay visible. */
export function fill(text: string, values: Values, html = false): string {
  const get = (k: string) => (isField(k) ? values[k] : undefined);
  if (!html) return text.replace(field, (all, k) => get(k) ?? all);
  let inLink = false;
  return text.replace(/<[^>]*>|[^<]+/g, (x) => {
    if (x[0] === '<') { if (/^<\/?a[ >]/.test(x)) inLink = x[1] !== '/'; return x.replace(field, (all, k) => esc(get(k) ?? all)); }
    return x.replace(field, (all, k) => { const v = get(k); return v === undefined ? `<span style="color:#B80000">${all}</span>` : k === 'link' && !inLink ? `<a href="${esc(v)}" style="color:#0369A1">${esc(v)}</a>` : esc(v); });
  });
}
/** Field names in a mail that can't be filled in, such as a misspelled one. */
export function unknownFields(mail: Pick<Mail, 'subject' | 'body'>, values: Values): string[] {
  const t = `${mail.subject}\n${mail.body}`, bad = [...t.matchAll(/\{\{([^{}]*)\}\}/g)].map((x) => x[1]!.trim()).filter((k) => !isField(k) || values[k] === undefined);
  return [...new Set(bad)];
}
/** Why this mail can't be sent yet, as a sentence for the owner, or null. Checked in the app and again on the server. */
export function mailProblem(mail: Pick<Mail, 'subject' | 'body'>, values: Values): string | null {
  const missing = [!mail.subject.trim() && 'a subject', !plain(mail.body) && 'a message'].filter(Boolean), [bad] = unknownFields(mail, values);
  if (missing.length) return `This email needs ${missing.join(' and ')}.`;
  if (bad === 'due_date') return 'This email has no due date. Take out "Due date".';
  if (bad !== undefined) return `"${isField(bad) ? fieldNames[bad] : plain(bad).slice(0, 40)}" can't be filled in for this email. Take it out.`;
  if (/\{\{|\}\}/.test(`${mail.subject}\n${mail.body}`.replace(field, ''))) return 'A field is not written correctly. Look for {{ or }} and take it out.';
  if (mail.subject.length > 250) return 'The subject is too long. Make it shorter.';
  if (mail.body.length > 60_000) return 'This message is too long for an email. Make it shorter.';
  return null;
}
export const sameMail = (a: Mail, b: Mail) => a.subject === b.subject && tidy(a.body) === tidy(b.body) && a.show.frame === b.show.frame && a.show.items === b.show.items && a.show.signature === b.show.signature;

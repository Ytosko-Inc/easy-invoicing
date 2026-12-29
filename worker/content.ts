import { isDay, isZone } from '../shared/dates';
import { clean } from '../shared/mail/clean';
import { kindName } from '../shared/mail/texts';
import { totals } from '../shared/money';
import { everyone, most } from '../shared/ready';
import type { Content, Discount, Line, Mail, MailKind, People, Schedule, Tax, Texts } from '../shared/types';
import type { Db } from './db';
import { Oops, isId, str } from './http';

/** Checks for everything the owner writes on an invoice. "Correct and send again" uses the same ones. */
type Any = Record<string, unknown>;
const object = (x: unknown): Any => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Any) : {});
const whole = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
/** A number with only a few decimals, such as 1.125. */
const decimal = (x: unknown, places: number, max: number): x is number => typeof x === 'number' && x >= 0 && x <= max && Math.abs(x * 10 ** places - Math.round(x * 10 ** places)) < 1e-4;

function line(x: unknown, i: number): Line {
  const l = object(x), name = str(l.name), details = (Array.isArray(l.details) ? l.details : []).map((d) => str(d)), which = name ? `"${name.slice(0, 40)}"` : `Item ${i + 1}`;
  if (details.length > most.details) throw new Oops(`${which} can have at most ${most.details} detail lines`);
  if (!decimal(l.qty, 3, most.qty) || !l.qty) throw new Oops(`The quantity of ${which} is not right`);
  if (!whole(l.price, most.money)) throw new Oops(`The price of ${which} is not right`);
  return { name, details, qty: l.qty, price: l.price };
}
function discount(x: unknown): Discount | null {
  if (!x) return null; const d = object(x);
  if (d.kind === 'percent' ? !decimal(d.value, 3, 100) : d.kind !== 'amount' || !whole(d.value, most.money)) throw new Oops('The discount is not right');
  return { kind: d.kind as Discount['kind'], value: d.value as number };
}
function tax(x: unknown): Tax | null {
  if (!x) return null; const t = object(x);
  if (!decimal(t.percent, 3, 100)) throw new Oops('The tax is not right');
  return { name: str(t.name, 40) || 'Tax', percent: t.percent };
}
export async function checkContent(db: Db, x: unknown): Promise<Content> {
  const c = object(x), sender = object(c.sender), lines = Array.isArray(c.lines) ? c.lines : [], methodId = c.methodId ?? null, issueDate = c.issueDate ?? null, local = str(sender.local, 64).toLowerCase();
  if (!lines.length) throw new Oops('An invoice needs at least one item'); if (lines.length > most.lines) throw new Oops(`An invoice can have at most ${most.lines} items`);
  if (c.style !== 'line' && c.style !== 'band') throw new Oops('Choose how the invoice shows its status');
  if (!whole(c.terms, 365)) throw new Oops('Pay within must be 0 to 365 days');
  if (issueDate !== null && !isDay(issueDate)) throw new Oops('The invoice date is not right');
  if (!/^[a-z\d_+-]+(\.[a-z\d_+-]+)*$/.test(local)) throw new Oops('The part before @ can only have letters, numbers, dots and dashes');
  if (methodId !== null && !(typeof methodId === 'string' && isId(methodId) && (await db.q('select 1 from invoice.methods where id = $1', [methodId])).length)) throw new Oops('This payment method was not found');
  const note = typeof c.note === 'string' ? c.note.replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, 2000) : '';
  const out: Content = { lines: lines.map(line), discount: discount(c.discount), tax: tax(c.tax), ...(c.roundUp === true && { roundUp: true }), style: c.style, methodId: methodId as string | null, po: str(c.po, 80), note, terms: c.terms, issueDate, sender: { name: str(sender.name, 80), local } };
  if (totals(out).subtotal > most.money) throw new Oops('The total is too big');
  return out;
}
/** Everyone must belong to the organization and be in only one of To, Cc and Bcc. */
export async function checkPeople(db: Db, orgId: string | null, x: unknown): Promise<People> {
  const p = object(x), list = (k: string) => (Array.isArray(p[k]) ? (p[k] as unknown[]) : []).map((i) => { if (typeof i !== 'string' || !isId(i)) throw new Oops('The people were not understood'); return i.toLowerCase(); });
  const people = { to: list('to'), cc: list('cc'), bcc: list('bcc') }, all = everyone(people);
  if (all.length > most.people) throw new Oops(`One email can go to at most ${most.people} people`);
  if (new Set(all).size < all.length) throw new Oops('A person can be in only one of To, Cc and Bcc');
  if (all.length && (await db.q<{ n: number }>('select count(*)::int as n from invoice.people where org_id = $1 and id::text in (select jsonb_array_elements_text($2::jsonb))', [orgId, all]))[0]!.n < all.length) throw new Oops('Someone you chose is not in this organization');
  return people;
}
/** Only the emails that were sent along; their HTML is made safe. An empty text may be saved, but it can't go out. */
export function checkTexts(x: unknown): Partial<Texts> {
  const out: Partial<Texts> = {};
  for (const [k, v] of Object.entries(object(x))) {
    if (!Object.hasOwn(kindName, k)) throw new Oops('This email was not found');
    const m = object(v), show = object(m.show), body = typeof m.body === 'string' ? m.body.trim() : '', name = kindName[k as MailKind];
    if (body.length > 60_000) throw new Oops(`The email "${name}" is too long`);
    out[k as MailKind] = { subject: str(m.subject, 300), body: clean(body), show: { frame: show.frame !== false, items: show.items !== false, signature: show.signature !== false } } satisfies Mail;
  }
  return out;
}
export function checkSchedule(x: unknown): Schedule | null {
  if (!x) return null; const s = object(x), r = object(s.rule), stop = object(s.stop);
  if (!isDay(s.date)) throw new Oops('Choose a date');
  if (typeof s.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) throw new Oops('Choose a time');
  if (!isZone(s.zone)) throw new Oops('Choose a time zone from the list');
  let rule: Schedule['rule'] = null, end: Schedule['stop'] = { kind: 'never' };
  if (s.rule) {
    if (r.kind === 'month') { if (!whole(r.day, 31) || !r.day) throw new Oops('The day must be 1 to 31'); rule = { kind: 'month', day: r.day }; }
    else if (r.kind === 'days' || r.kind === 'weeks') { if (!whole(r.every, 365) || !r.every) throw new Oops('Repeat every 1 to 365 days or weeks'); rule = { kind: r.kind, every: r.every }; } else throw new Oops('Choose how it repeats');
    if (stop.kind === 'count') { if (!whole(stop.count, 1000) || !stop.count) throw new Oops('Stop after 1 to 1,000 times'); end = { kind: 'count', count: stop.count }; }
    else if (stop.kind === 'date') { if (!isDay(stop.date)) throw new Oops('Choose the last day'); end = { kind: 'date', date: stop.date }; }
  }
  return { date: s.date, time: s.time, zone: s.zone, rule, stop: end };
}
/** Everything one word in the search box should find. */
export const searchOf = (number: string | null, orgName: string, content: Pick<Content, 'po' | 'lines'>) => [number, orgName, content.po, ...content.lines.map((l) => l.name)].filter(Boolean).join(' ').toLowerCase().slice(0, 20_000);

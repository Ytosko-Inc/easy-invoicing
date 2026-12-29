import { addDays, at, dayAfter, daysBetween, firstDay, moment, todayIn } from './dates';
import { totals } from './money';
import { mailProblem, mailValues } from './mail/values';
import type { Content, Day, Line, MailKind, Mode, PaperData, People, Schedule, Texts } from './types';

/** Postmark takes at most 50 addresses for one email: To, Cc and Bcc together. */
export const most = { people: 50, lines: 200, details: 5, qty: 1_000_000, money: 1e13 };
export const everyone = (p: People) => [...p.to, ...p.cc, ...p.bcc];
/** A line nobody wrote anything on. It is left out when the invoice goes out. */
export const isBlank = (l: Line) => !l.name.trim() && !l.price && !l.details.some((d) => d.trim());
export const written = (lines: Line[]) => { const l = lines.filter((x) => !isBlank(x)); return l.length ? l : lines.slice(0, 1); };

/**
 * The next day it goes out: later than `last` (the day it went out last) and later than now. Null when it is finished.
 * `runs` is how many times it went out already.
 */
export function nextSend(s: Schedule, { now = Date.now(), last = null, runs = 0 }: { now?: number; last?: Day | null; runs?: number } = {}): Day | null {
  if (!s.rule) return Date.parse(at(s.date, s.time, s.zone)) > now ? s.date : null;
  if (s.stop.kind === 'count' && runs >= s.stop.count) return null;
  let from = todayIn(s.zone, now); if (Date.parse(at(from, s.time, s.zone)) <= now) from = addDays(from, 1);
  if (last && last >= from) from = addDays(last, 1);
  let day: Day;
  if (s.rule.kind === 'month') day = firstDay(s.rule, from > s.date ? from : s.date);
  else { const step = s.rule.every * (s.rule.kind === 'weeks' ? 7 : 1); day = from <= s.date ? s.date : addDays(s.date, Math.ceil(daysBetween(s.date, from) / step) * step); }
  return s.stop.kind === 'date' && day > s.stop.date ? null : day;
}
/** The next `count` days, for "Next: 31 Dec, 31 Jan, 28 Feb". */
export function comingUp(s: Schedule, count: number, x: Parameters<typeof nextSend>[1] = {}): Day[] {
  const out: Day[] = [], runs = x.runs ?? 0;
  for (let d = nextSend(s, x); d && out.length < count; d = s.rule && dayAfter(s.rule, d)) {
    if ((s.stop.kind === 'date' && d > s.stop.date) || (s.stop.kind === 'count' && s.rule && runs + out.length >= s.stop.count)) break;
    out.push(d);
  }
  return out;
}

export type Gap = { step: 'client' | 'items' | 'mail' | 'settings'; text: string };
/** The email that goes out with the invoice. */
export const firstMail = (paper: Pick<PaperData, 'paidFirst'>): MailKind => (paper.paidFirst ? 'pre' : 'sent');
/** What is still missing before this invoice can go out, as sentences for the owner. The app and the server ask the same. */
export function missing(v: { orgId: string | null; people: People; content: Content; texts: Texts; mode: Mode; schedule: Schedule | null; paper: PaperData; myName: string; last?: Day | null; runs?: number }, now = Date.now()): Gap[] {
  const out: Gap[] = [], add = (step: Gap['step'], text: string) => void out.push({ step, text }), email = v.mode !== 'none', lines = written(v.content.lines);
  if (!v.orgId) add('client', 'Choose an organization'); else if (email && !v.people.to.length) add('client', 'Add someone to To');
  if (lines.every(isBlank)) add('items', 'Add an item');
  else if (lines.some((l) => !l.name.trim())) add('items', 'An item has no name');
  else if (totals(lines, v.content.discount, v.content.tax).total <= 0) add('items', 'The total is zero');
  const kind = firstMail(v.paper), wrong = email && mailProblem(v.texts[kind], mailValues({ paper: v.paper, kind, myName: v.myName }));
  if (wrong) add('mail', wrong);
  if (v.mode === 'later' || v.mode === 'rec') {
    const s = v.schedule;
    if (!s || !!s.rule !== (v.mode === 'rec')) add('settings', 'Choose when it goes out');
    else if (!nextSend(s, { now, last: v.last, runs: v.runs })) add('settings', s.rule ? 'It never goes out with these dates. Change when it stops.' : `${moment(at(s.date, s.time, s.zone), s.zone)} has passed. Choose a later time.`);
  }
  return out;
}

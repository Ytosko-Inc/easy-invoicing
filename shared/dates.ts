import { Temporal } from 'temporal-polyfill';
import type { Day, Rule, Schedule } from './types';

export const todayIn = (zone: string, now = Date.now()): Day => Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate().toString();
export const addDays = (d: Day, n: number): Day => Temporal.PlainDate.from(d).add({ days: n }).toString();
export const daysBetween = (a: Day, b: Day) => Temporal.PlainDate.from(a).until(Temporal.PlainDate.from(b), { largestUnit: 'day' }).days;
export const isDay = (d: unknown): d is Day => { if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; try { return Temporal.PlainDate.from(d).toString() === d; } catch { return false; } };
export const isZone = (z: unknown): z is string => { try { return typeof z === 'string' && !!new Intl.DateTimeFormat('en', { timeZone: z }); } catch { return false; } };

const show = (d: Day, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')).replace('Sept', 'Sep');
/** 29 Dec 2026 */ export const nice = (d: Day | null) => (d ? show(d, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
/** 29 Dec */ export const short = (d: Day | null) => (d ? show(d, { day: 'numeric', month: 'short' }) : '');
/** 29 December 2026 */ export const long = (d: Day | null) => (d ? show(d, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
export const monthName = (d: Day) => show(d, { month: 'long' });
/** A moment as "29 Dec, 14:05" in the owner's zone. */
export function moment(iso: string, zone: string) { const z = Temporal.Instant.from(iso).toZonedDateTimeISO(zone); return `${short(z.toPlainDate().toString())}, ${z.toPlainTime().toString({ smallestUnit: 'minute' })}`; }
export const dayOf = (iso: string, zone: string): Day => Temporal.Instant.from(iso).toZonedDateTimeISO(zone).toPlainDate().toString();

/** Clock time stays the same through daylight-saving changes. */
export const at = (d: Day, time: string, zone: string): string => Temporal.PlainDate.from(d).toZonedDateTime({ timeZone: zone, plainTime: Temporal.PlainTime.from(time) }).toInstant().toString();

const inMonth = (p: Temporal.PlainDate, day: number) => p.with({ day: Math.min(day, p.daysInMonth) });
/** The first day on or after `from` that fits. A 31 rule uses the last day of short months and goes back to 31 after. */
export function firstDay(rule: Rule, from: Day): Day {
  if (rule.kind !== 'month') return from;
  const f = Temporal.PlainDate.from(from), d = inMonth(f, rule.day);
  return (Temporal.PlainDate.compare(d, f) >= 0 ? d : inMonth(f.with({ day: 1 }).add({ months: 1 }), rule.day)).toString();
}
export function dayAfter(rule: Rule, last: Day): Day {
  const p = Temporal.PlainDate.from(last);
  if (rule.kind === 'month') return inMonth(p.with({ day: 1 }).add({ months: 1 }), rule.day).toString();
  return p.add({ days: rule.every * (rule.kind === 'weeks' ? 7 : 1) }).toString();
}
/** The next `count` days, for "Next: 31 Dec, 31 Jan, 28 Feb". */
export function upcoming(s: Schedule, count: number, sent = 0): Day[] {
  if (!s.rule) return [s.date];
  const out: Day[] = [];
  for (let d = firstDay(s.rule, s.date); out.length < count; d = dayAfter(s.rule, d)) {
    if (s.stop.kind === 'date' && d > s.stop.date) break;
    if (s.stop.kind === 'count' && sent + out.length >= s.stop.count) break;
    out.push(d);
  }
  return out;
}
export const ruleText = (r: Rule) => r.kind === 'month' ? `Every month, day ${r.day}` : r.every === 1 ? `Every ${r.kind === 'days' ? 'day' : 'week'}` : `Every ${r.every} ${r.kind}`;

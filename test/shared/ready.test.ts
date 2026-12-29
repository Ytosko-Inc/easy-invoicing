import { expect, test } from 'vitest';
import { emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import { comingUp, missing, nextSend, written } from '../../shared/ready';
import type { Line, Schedule } from '../../shared/types';
import { paper } from '../app/paper';

const now = Date.parse('2026-12-29T12:00:00Z'), s = (x: Partial<Schedule>): Schedule => ({ date: '2026-12-29', time: '10:00', zone: 'UTC', rule: { kind: 'month', day: 31 }, stop: { kind: 'never' }, ...x });
const line = (x: Partial<Line> = {}): Line => ({ name: 'Design', details: [''], qty: 1, price: 500, ...x });

test('the next day it goes out is always later than now and later than the last one', () => {
  expect(comingUp(s({}), 3, { now })).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
  expect(nextSend(s({ rule: { kind: 'month', day: 29 } }), { now })).toBe('2027-01-29'); // 10:00 has passed today
  expect(nextSend(s({ rule: { kind: 'weeks', every: 2 }, date: '2026-12-01' }), { now })).toBe('2027-01-12');
  expect(nextSend(s({}), { now, last: '2026-12-31' })).toBe('2027-01-31');
  expect(comingUp(s({ stop: { kind: 'count', count: 3 } }), 9, { now, runs: 1 })).toHaveLength(2); expect(nextSend(s({ stop: { kind: 'date', date: '2026-12-30' } }), { now })).toBeNull();
  expect([nextSend(s({ rule: null }), { now }), nextSend(s({ rule: null, time: '13:00' }), { now })]).toEqual([null, '2026-12-29']);
});
test('what is missing, in the order of the steps', () => {
  const v = { orgId: null, people: { to: [], cc: [], bcc: [] }, content: emptyContent(), texts: { ...defaultTexts, sent: { ...defaultTexts.sent, subject: '' } }, mode: 'now' as const, schedule: null, paper: paper(), myName: 'R' };
  expect(missing(v).map((g) => g.step)).toEqual(['client', 'items', 'mail']);
  const ok = { ...v, orgId: 'o', people: { to: ['p'], cc: [], bcc: [] }, texts: defaultTexts, content: { ...v.content, lines: [line(), line({ name: '', price: 0 })] } };
  expect(missing(ok)).toEqual([]); expect(missing({ ...ok, content: { ...ok.content, lines: [line(), line({ name: '' })] } })[0]?.text).toBe('An item has no name');
  expect(missing({ ...ok, content: { ...ok.content, lines: [line({ price: 0 })] } })[0]?.text).toBe('The total is zero'); expect(missing({ ...ok, content: { ...ok.content, lines: [line(), line({ price: 0 })] } })).toEqual([]);
  expect(missing({ ...ok, mode: 'none', people: v.people, texts: v.texts })).toEqual([]);
  expect(missing({ ...ok, mode: 'later' })[0]?.step).toBe('settings'); expect(missing({ ...ok, mode: 'later', schedule: s({ rule: null }) }, now)[0]?.text).toBe('29 Dec, 10:00 has passed. Choose a later time.');
  expect(missing({ ...ok, paper: paper({ paidFirst: true, due: null, paidOn: '2026-12-29' }), texts: { ...defaultTexts, pre: { ...defaultTexts.pre, body: '<p>{{due_date}}</p>' } } })[0]?.text).toContain('no due date');
});
test('empty lines are left out, but one always stays', () => { expect(written([line(), line({ name: '', price: 0 })])).toHaveLength(1); expect(written([line({ name: '', price: 0 }), line({ name: '', price: 0 })])).toHaveLength(1); });

import { expect, test } from 'vitest';
import { examplePaper } from '../../../shared/mail/example';
import { defaultTexts } from '../../../shared/mail/texts';
import { fill, itemsText, kindFields, mailProblem, mailValues, sameMail, unknownFields } from '../../../shared/mail/values';
import type { Mail, MailKind } from '../../../shared/types';

const kinds = Object.keys(defaultTexts) as MailKind[], line = (name: string) => ({ name, details: [], qty: 1, price: 100 });
const mail = (subject: string, body: string): Mail => ({ subject, body, show: { frame: true, items: true, signature: true } });
const values = (kind: MailKind, x: object = {}) => mailValues({ paper: { ...examplePaper(kind), ...x }, kind, myName: 'Test Owner' });

test('every kind has exactly its own fields, and its ready text uses only those', () => {
  for (const k of kinds) { const v = values(k); expect(Object.keys(v).sort(), k).toEqual([...kindFields[k]].sort()); expect(mailProblem(defaultTexts[k], v), k).toBeNull(); }
  expect(kindFields.sent).toContain('due_date'); expect(kindFields.sent).not.toContain('paid_date');
  expect(kindFields.pre).toContain('paid_date'); expect(kindFields.pre).not.toContain('due_date');
  expect(kindFields.cancelled).not.toContain('due_date'); expect(kindFields.part).toContain('amount_received'); expect(kindFields.remind).not.toContain('amount_received');
});
test('amounts and dates come from the invoice, or from what is being typed', () => {
  const p = { ...examplePaper('part'), lines: [{ ...line('Site'), price: 90000 }], discount: null, tax: null, currency: 'GBP' as const, received: 50000 };
  expect(mailValues({ paper: p, kind: 'part', myName: 'A', amount: 20000 })).toMatchObject({ amount: '£900.00', amount_received: '£200.00', amount_left: '£400.00' });
  expect(mailValues({ paper: p, kind: 'part', myName: 'A' }).amount_received).toBe('£500.00');
  expect(mailValues({ paper: p, kind: 'remind', myName: 'A' }).amount_left).toBe('£400.00');
  expect(mailValues({ paper: { ...p, paidOn: null }, kind: 'paid', myName: 'A', paidOn: '2026-12-29' }).paid_date).toBe('29 December 2026');
});
test('the first name skips titles, and nobody gives a polite word', () => {
  const p = (person: string) => values('sent', { to: { ...examplePaper('sent').to, person } }).person;
  expect([p('Alex Morgan'), p('Md. Rahim Uddin'), p('Dr Aoife Byrne'), p('Dr.'), p('  '), p('রহিম উদ্দিন')]).toEqual(['Alex', 'Rahim', 'Aoife', 'Dr.', 'there', 'রহিম']);
});
test('items are named, but never a long list', () => {
  const t = (...n: string[]) => itemsText(n.map(line));
  expect([t(), t('', ' '), t('A'), t('A', 'B'), t('Oak shelf, 20 cm', 'B', 'C'), t('A', 'B', 'C', 'D'), t(...'ABCDEFG')]).toEqual(['your order', 'your order', 'A', 'A and B', 'Oak shelf, 20 cm, B and C', 'A, B and 2 more items', 'A, B and 5 more items']);
});
test('filling is safe in words, in links and in a subject', () => {
  const v = { person: '<b>"Al"</b>', link: 'https://example.com/i/1?a=1&b=2', number: 'INV1' };
  expect(fill('Hi {{person}} {{ number }} {{nope}}', v)).toBe('Hi <b>"Al"</b> INV1 {{nope}}');
  expect(fill('<p title="{{person}}">{{person}}</p><a href="{{link}}">Open {{number}}</a>', v, true)).toBe('<p title="&lt;b&gt;&quot;Al&quot;&lt;/b&gt;">&lt;b&gt;&quot;Al&quot;&lt;/b&gt;</p><a href="https://example.com/i/1?a=1&amp;b=2">Open INV1</a>');
  expect(fill('<p>{{link}}</p>', v, true)).toMatch(/<a href="https:\/\/example\.com\/i\/1\?a=1&amp;b=2"[^>]*>https:\/\/example\.com\/i\/1\?a=1&amp;b=2<\/a>/);
  expect(fill('a {{person}}', { person: '{{number}}', number: 'x' })).toBe('a {{number}}');
});
test('problems are named in words', () => {
  const v = values('sent'), p = (m: Mail) => mailProblem(m, v);
  expect(p(mail('', '<p><br></p>'))).toBe('This email needs a subject and a message.'); expect(p(mail('  ', '<p>a</p>'))).toBe('This email needs a subject.'); expect(p(mail('a', '<p>&nbsp;</p>'))).toBe('This email needs a message.');
  expect(p(mail('a', '<p>{{paid_date}}</p>'))).toMatch(/"Date paid" can't be filled in/); expect(p(mail('{{persn}}', '<p>a</p>'))).toMatch(/"persn"/); expect(p(mail('a', '<p>{{person}</p>'))).toMatch(/\{\{/);
  expect(mailProblem(mail('a', '<p>{{due_date}}</p>'), values('sent', { due: null }))).toMatch(/no due date/);
  expect(p(mail('a', `<p>${'x'.repeat(70_000)}</p>`))).toMatch(/too long/); expect(p(mail('x'.repeat(300), '<p>a</p>'))).toMatch(/subject is too long/);
  expect(unknownFields(mail('{{a b}} {{person}}', '{{a b}}'), v)).toEqual(['a b']);
});
test('the same mail is the same, whatever the spaces between blocks', () => {
  const a = mail('a', '<p>x</p><p>y</p>');
  expect(sameMail(a, mail('a', '<p>x</p>\n <p>y</p>\n'))).toBe(true); expect(sameMail(a, mail('a', '<p>x</p><p>z</p>'))).toBe(false); expect(sameMail(a, { ...a, show: { ...a.show, items: false } })).toBe(false);
});

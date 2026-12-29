// @ts-ignore jsdom has no types here
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';
import { brand } from '../../../brand';
import { defaultSignature } from '../../../shared/defaults';
import { examplePaper } from '../../../shared/mail/example';
import { mailHtml, mailSubject, mailText } from '../../../shared/mail/html';
import { defaultTexts } from '../../../shared/mail/texts';
import { mailValues } from '../../../shared/mail/values';
import type { Mail, MailKind, PaperData } from '../../../shared/types';

const kinds = Object.keys(defaultTexts) as MailKind[], appUrl = 'https://app.example.com', signature = { ...defaultSignature, name: 'Test Owner', email: 'owner@example.com' };
const make = (kind: MailKind, paper: Partial<PaperData> = {}, mail: Partial<Mail> = {}) => { const p = { ...examplePaper(kind), ...paper }; return { mail: { ...defaultTexts[kind], ...mail }, kind, paper: p, values: mailValues({ paper: p, kind, myName: 'Test Owner' }), signature, appUrl }; };
const read = (html: string) => { const d = new JSDOM(html).window.document; for (const e of d.querySelectorAll('style')) e.remove(); return { d, text: d.body.textContent!.replace(/\s+/g, ' ') }; };
const lines = (n: number, name = 'Item') => Array.from({ length: n }, (_, i) => ({ name: `${name} ${i + 1}`, details: [], qty: 1, price: 1000 }));

test('every email: whole document, balanced, its own status, nothing left to fill', () => {
  const want: Record<MailKind, [string, string]> = { sent: ['Unpaid', 'View invoice'], pre: ['Paid', 'View paid invoice'], paid: ['Paid', 'View paid invoice'], part: ['Partly paid', 'View invoice'], remind: ['Overdue', 'View invoice'], cancelled: ['Cancelled', 'View invoice'] };
  for (const k of kinds) {
    const x = make(k), h = mailHtml(x), { d, text } = read(h);
    expect(h.startsWith('<!DOCTYPE html>')).toBe(true); expect(d.documentElement.lang).toBe('en'); expect(d.title).toBe(mailSubject(x.mail, x.values));
    expect(text).toContain(want[k][0]); expect(text).toContain(want[k][1]); expect(text).toContain(x.paper.number); expect(h).not.toMatch(/\{\{|undefined|NaN|<script/); expect(mailText(x)).not.toMatch(/\{\{|undefined|NaN|<\w/);
    for (const t of ['table', 'tr', 'td', 'a', 'div', 'span', 'p']) expect((h.match(new RegExp(`<${t}[ >]`, 'g')) ?? []).length, `${k} ${t}`).toBe((h.match(new RegExp(`</${t}>`, 'g')) ?? []).length);
    for (const i of d.querySelectorAll('img')) { expect(i.src).toMatch(/^https:/); expect(i.hasAttribute('alt')).toBe(true); }
    for (const t of d.querySelectorAll('.card, .card table:not(.sig table)')) expect(t.getAttribute('role')).toBe('presentation');
    expect(d.querySelector('.logo')!.getAttribute('src')).toBe(appUrl + brand.logoPng);
  }
});
test('the three switches', () => {
  const show = (s: Partial<Mail['show']>) => read(mailHtml(make('sent', {}, { show: { frame: true, items: true, signature: true, ...s } })));
  expect(show({ frame: false }).d.querySelector('.logo')).toBeNull(); expect(show({ frame: false }).text).not.toContain('View invoice'); expect(show({ items: false }).d.querySelector('.items')).toBeNull();
  const plain = show({ signature: false }); expect(plain.d.querySelector('.sig')).toBeNull(); expect(plain.text).toContain('Test Owner');
  const all = mailText(make('sent', {}, { show: { frame: false, items: false, signature: false } })); expect(all).not.toContain('Website design  '); expect(all.endsWith('Test Owner')).toBe(true);
});
test('items: five are named, then a count; discount, tax and money received add up', () => {
  const t = (n: number) => read(mailHtml(make('sent', { lines: lines(n) }))).d.querySelector('.items')!.textContent!;
  expect(t(3)).not.toContain('more'); expect(t(12)).toContain('Item 5'); expect(t(12)).not.toContain('Item 6'); expect(t(12)).toContain('and 7 more');
  const p = { lines: lines(2, 'X'), discount: { kind: 'percent' as const, value: 10 }, tax: { name: 'VAT', percent: 20 }, currency: 'USD' as const, received: 1000, status: 'part' as const };
  const s = read(mailHtml(make('part', p))).d.querySelector('.items')!.textContent!.replace(/\s+/g, ' ');
  for (const w of ['Discount 10%', '-$2.00', 'VAT 20%', '$3.60', 'Received', '-$10.00', 'Left to pay', '$11.60']) expect(s).toContain(w);
  expect(mailText(make('part', p))).toContain('Left to pay: $11.60');
});
test('a partly paid invoice that is sent again or reminded shows what is left', () => {
  const x = make('remind', { lines: lines(1), currency: 'USD', discount: null, tax: null, received: 400, status: 'part' }), { text } = read(mailHtml(x));
  expect(text).toContain('Partly paid'); expect(text).toContain('Left to pay'); expect(text).toContain('$6.00');
});
test('bad HTML in a message can not break the card or run anything', () => {
  const h = mailHtml(make('sent', { lines: [{ name: '<img src=x onerror=alert(1)>', details: [], qty: 1, price: 1 }] }, { body: '</td></tr></table><script>alert(1)</script><p onclick="x">Hello<svg onload=alert(1)>' })), { d } = read(h);
  expect(d.querySelector('script, svg, [onclick], [onerror]')).toBeNull(); expect(d.querySelector('.words')!.closest('.card')).not.toBeNull(); expect(d.querySelector('.card .sig')).not.toBeNull();
});
test('the hidden first line says what matters, and Bangla mail says it is Bangla', () => {
  expect(read(mailHtml(make('sent'))).d.querySelector('.first')!.textContent).toMatch(/due on/);
  expect(read(mailHtml(make('sent', {}, { body: '<p>প্রিয় {{person}}, আপনার ইনভয়েস।</p>' }))).d.documentElement.lang).toBe('bn');
});
test('small enough for Gmail', () => {
  const big = make('sent', { lines: Array.from({ length: 12 }, () => ({ name: 'Long name '.repeat(20), details: ['x'], qty: 2.5, price: 99999999 })) }, { body: '<p>' + 'word '.repeat(2000) + '</p>' });
  expect(new TextEncoder().encode(mailHtml(make('sent'))).length).toBeLessThan(16_000); expect(new TextEncoder().encode(mailHtml(big)).length).toBeLessThan(100_000);
});
test('plain copy', () => expect(mailText(make('sent'))).toMatchInlineSnapshot(`
  "Ytosko, invoice INVEXS2026008
  Unpaid - Due 15 December 2026

  Hi Alex,

  Here is the invoice for Website design and Monthly support. The total is £1,090.00, due on 15 December 2026.

  The PDF is attached, and you can also open it with the button below. It shows how to pay.

  If you have any question, just reply to this email.

  Thank you,

  Website design: £850.00
  Monthly support x 2: £240.00
  Total: £1,090.00

  View invoice: https://example.com/i/example

  Test Owner
  YTOSKO
  owner@example.com
  https://ytosko.dev"
`));

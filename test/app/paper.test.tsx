import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { InvoicePaper } from '../../app/invoice/InvoicePaper';
import { InvoiceView } from '../../app/invoice/InvoiceView';
import type { PaperData } from '../../shared/types';
import { paper } from './paper';

function draw(o: Partial<PaperData> = {}) { const r = render(<InvoicePaper paper={paper(o)} />), root = r.container.querySelector('[role=document]')!.shadowRoot!; return { root, text: root.querySelector('.all')!.textContent! }; }

test.each<[Partial<PaperData>, string, string, string[], string[]]>([
  [{ status: 'unpaid' }, 'Unpaid', '£1,200.00 due by 12 January 2027', ['How to pay', '0000 1111', 'Total due', 'Terms'], ['Received', 'Routing']],
  [{ status: 'overdue' }, 'Overdue', '£1,200.00 was due on 12 January 2027', ['How to pay', 'Total due'], []],
  [{ status: 'part', received: 50000, tax: { name: 'VAT', percent: 10 } }, 'Partly paid', '£500.00 received, £820.00 due by 12 January 2027', ['VAT 10%', 'Total£1,320.00', 'Received-£500.00', 'Left to pay£820.00', '0000 1111'], ['Total due']],
  [{ status: 'overdue', received: 50000 }, 'Overdue', '£500.00 received, £700.00 was due on 12 January 2027', ['Left to pay£700.00'], []],
  [{ status: 'paid', paidOn: '2027-01-08', received: 120000 }, 'Paid', '£1,200.00 received on 8 January 2027', ['Paid with', 'Date8 Jan 2027', 'Example Bank'], ['0000 1111', 'How to pay', 'Left to pay']],
  [{ status: 'cancelled', cancelledOn: '2027-01-05' }, 'Cancelled', 'Nothing to pay', ['Nothing to pay'], ['0000 1111', 'How to pay', 'Total due']],
  [{ status: 'refunded', refundedOn: '2027-01-09' }, 'Refunded', 'Refunded on 9 January 2027', ['Paid with'], ['0000 1111', 'How to pay', 'Total due']],
])('%o', (o, name, band, has, not) => {
  const { root, text } = draw({ ...o, style: 'band' }); expect(root.querySelector('.band')!.textContent).toBe(name + band);
  for (const t of has) expect(text).toContain(t); for (const t of not) expect(text).not.toContain(t);
  const line = draw(o); expect(line.root.querySelector('.band')).toBeNull(); expect(line.root.querySelector('.lb b')!.textContent).toBe(name === 'Paid' ? 'Paid in full' : name);
});
test('sent as already paid: no due date and no terms', () => { const { text } = draw({ status: 'paid', paidFirst: true, due: null, terms: null, paidOn: '2026-12-29' }); expect(text).not.toMatch(/Due|Terms/); expect(text).toContain('Paid 29 Dec 2026'); });
test('empty fields leave no gaps, and no logo means the name', () => {
  const none = { street: '', street2: '', city: '', state: '', zip: '', country: '' }, { root, text } = draw({ po: '', method: null, to: { name: 'Example Studio', companyNo: '', person: '', email: '', phone: '', address: none, logo: null } });
  expect(text).not.toMatch(/PO|undefined|null|NaN/); expect(root.querySelector('.nm')!.textContent).toBe('Example Studio'); expect(root.querySelector('.cli')).toBeNull(); expect(root.querySelectorAll('li')).toHaveLength(1);
});
test('from and billed to: the person, the organization, the address, then how to reach them', () => {
  const p = paper(), { root } = draw({ from: { ...p.from, phone: '+1 555 0100', tax: 'T1' }, to: { ...p.to, companyNo: '01234567', phone: '+44 20 7946 0000' } }), says = (n: number) => [...root.querySelectorAll(`.three section:nth-child(${n}) > :not(h3)`)].map((x) => x.textContent), place = ['12 Sample Street', 'London, SE1 0AA', 'United Kingdom'];
  expect(says(1)).toEqual(['Robin Sample', 'Sample Business', ...place, 'hello@example.com', '+1 555 0100', 'Tax no. T1']); expect(says(2)).toEqual(['Alex Morgan', 'Example Studio', 'Company no. 01234567', ...place, 'alex@example.com', '+44 20 7946 0000']);
});
test('text from a client is never read as HTML', () => { const { root } = draw({ note: '<img src=x onerror=alert(1)>', lines: [{ name: '<script>x</script>', details: [], qty: 1, price: 1 }] }); expect(root.querySelector('.note img, td script')).toBeNull(); });
test('the view keeps the same invoice when it is drawn again', () => { const r = render(<InvoiceView paper={paper()} />), host = r.container.querySelector('[role=document]'); r.rerender(<InvoiceView paper={paper({ number: 'INVEXS2026009' })} />); expect(r.container.querySelector('[role=document]')).toBe(host); expect(host!.shadowRoot!.querySelector('.r .n')!.textContent).toBe('INVEXS2026009'); });
test('amounts that are rounded up say so, and only when it changed something', () => {
  const line = { name: 'SSL', details: [], qty: 1, price: 650 }, { root, text } = draw({ lines: [line, line], roundUp: true }); expect([...root.querySelectorAll('td:last-child')].map((x) => x.textContent)).toEqual(['£7.00', '£7.00']); expect(text).toContain('£6.50'); expect(text).toContain('Total due£14.00'); expect(text).toContain('Each amount is rounded up to a whole number.');
  expect(draw({ lines: [{ ...line, price: 700 }], roundUp: true }).text).not.toContain('rounded up'); expect(draw({ lines: [line] }).text).toContain('Total due£6.50');
});

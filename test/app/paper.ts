import type { PaperData } from '../../shared/types';

const address = { street: '12 Sample Street', street2: '', city: 'London', state: '', zip: 'SE1 0AA', country: 'United Kingdom' };
/** A made-up invoice of £1,200.00 for tests. */
export const paper = (o: Partial<PaperData> = {}): PaperData => ({
  number: 'INVEXS2026008', status: 'unpaid', style: 'line', currency: 'GBP', issued: '2026-12-29', due: '2027-01-12', terms: 14, po: 'PO-1042', note: '', paidFirst: false, paidOn: null, cancelledOn: null, refundedOn: null,
  from: { ...address, business: 'Sample Business', name: 'Robin Sample', reply: 'hello@example.com', phone: '', tax: '' }, to: { name: 'Example Studio', companyNo: '', person: 'Alex Morgan', email: 'alex@example.com', phone: '', address, logo: null },
  method: { id: '', type: 'bank', name: 'Example Bank', holder: 'Robin Sample', number: '0000 1111', branch: '', kind: '', swift: 'XXXXBDDH', routing: '', currency: null },
  lines: [{ name: 'Website design', details: ['Landing page', ''], qty: 1.5, price: 80000 }], discount: null, tax: null, received: 0, link: 'https://example.com/i/abc', ...o,
});

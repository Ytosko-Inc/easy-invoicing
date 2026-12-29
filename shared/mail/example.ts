import { defaultBusiness } from '../defaults';
import { totals } from '../money';
import type { Business, MailKind, PaperData } from '../types';

/** A made-up invoice, to show an email when there is no real invoice (Settings, Email texts). */
export function examplePaper(kind: MailKind, business: Business = defaultBusiness): PaperData {
  const lines = [{ name: 'Website design', details: ['Landing page', 'Five inner pages'], qty: 1, price: 85000 }, { name: 'Monthly support', details: ['Fixes and small changes'], qty: 2, price: 12000 }], paid = kind === 'pre' || kind === 'paid';
  return {
    number: 'INVEXS2026008', status: paid ? 'paid' : kind === 'part' ? 'part' : kind === 'remind' ? 'overdue' : kind === 'cancelled' ? 'cancelled' : 'unpaid', style: 'line', currency: 'GBP',
    issued: '2026-12-01', due: kind === 'pre' ? null : '2026-12-15', terms: kind === 'pre' ? null : 14, po: '', note: '', paidFirst: kind === 'pre', paidOn: paid ? '2026-12-08' : null, cancelledOn: kind === 'cancelled' ? '2026-12-03' : null, refundedOn: null,
    from: business, to: { name: 'Example Studio', companyNo: '', person: 'Alex Morgan', email: 'alex@example.com', phone: '', address: { street: '12 Sample Street', street2: '', city: 'London', state: '', zip: 'SE1 0AA', country: 'United Kingdom' }, logo: null },
    method: null, lines, discount: null, tax: null, received: paid ? totals({ lines }).total : kind === 'part' ? 40000 : 0, link: 'https://example.com/i/example',
  };
}

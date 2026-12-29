import { addDays } from './dates';
import type { Business, Content, Day, Method, Org, PaperData, Person, Status } from './types';

/** Puts one invoice together for the preview, the client's page, the PDF and the emails. */
export function buildPaper(x: {
  number: string; status: Status; content: Content; org: Pick<Org, 'name' | 'companyNo' | 'address' | 'logo' | 'currency'>; person: Person | null; business: Business; method: Method | null;
  issued: Day; due?: Day | null; paidFirst?: Day | null; paidOn?: Day | null; cancelledOn?: Day | null; refundedOn?: Day | null; received?: number; link: string;
}): PaperData {
  const waiting = x.status === 'draft' || x.status === 'scheduled' || x.status === 'recurring', pre = !!x.paidFirst, c = x.content;
  return {
    number: x.number, status: waiting ? (pre ? 'paid' : 'unpaid') : (x.status as PaperData['status']), style: c.style, currency: x.org.currency,
    issued: x.issued, due: pre ? null : x.due ?? addDays(x.issued, c.terms), terms: pre ? null : c.terms, po: c.po, note: c.note, paidFirst: pre,
    paidOn: x.paidOn ?? x.paidFirst ?? null, cancelledOn: x.cancelledOn ?? null, refundedOn: x.refundedOn ?? null,
    // Invoices from before 30 December 2026 were saved without a phone and a company number.
    from: x.business, to: { name: x.org.name, companyNo: x.org.companyNo ?? '', person: x.person?.name ?? '', email: x.person?.email ?? '', phone: x.person?.phone ?? '', address: x.org.address, logo: x.org.logo },
    method: x.method, lines: c.lines, discount: c.discount, tax: c.tax, roundUp: c.roundUp, received: x.received ?? 0, link: x.link,
  };
}
/** A client sees Overdue only after the owner chose to show it. */
export const forClient = (p: PaperData, overdueShown: boolean): PaperData => (p.status === 'overdue' && !overdueShown ? { ...p, status: p.received > 0 ? 'part' : 'unpaid' } : p);

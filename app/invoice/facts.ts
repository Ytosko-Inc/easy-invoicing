import { long, nice } from '../../shared/dates';
import { currencies, lineTotal, money, totals } from '../../shared/money';
import { statusName } from '../../shared/status';
import type { Address, PaperData } from '../../shared/types';

export const statusColor: Record<PaperData['status'], string> = { unpaid: '#E00000', part: '#B45309', overdue: '#8B0000', paid: '#047857', cancelled: '#660000', refunded: '#5B21B6' };

/** Who it is from and who gets it, line by line: the person, the organization, the address, then how to reach them. */
export const fromLines = ({ from: b }: PaperData) => [b.name, b.business, ...addressLines(b), b.reply, b.phone, b.tax && `Tax no. ${b.tax}`].filter(Boolean);
export const toLines = ({ to: x }: PaperData) => [x.person, x.name, x.companyNo && `Company no. ${x.companyNo}`, ...addressLines(x.address), x.email, x.phone].filter(Boolean);
export const addressLines = (a: Address) => [[a.street, a.street2].filter(Boolean).join(', '), [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), a.country].filter(Boolean);

/** The words and numbers an invoice shows for its status. The paper and the client's page both use this. */
export function facts(p: PaperData) {
  const s = totals(p), m = (n: number) => money(n, p.currency), st = p.status, paid = st === 'paid', closed = st === 'cancelled' || st === 'refunded';
  const part = p.received > 0 && !paid && !closed, left = Math.max(0, s.total - p.received), by = st === 'overdue' ? 'was due on' : 'due by', method = p.method;
  const pay: [string, string][] = !method ? [] : method.type === 'bank' ? [['Account name', method.holder], ['Account number', method.number], ['Branch', method.branch], ['SWIFT', method.swift], ['Routing', method.routing]]
    : method.type === 'wallet' ? [['Number', method.number], ['Account type', method.kind], ['Name', method.holder]] : [['Pay in', currencies[method.currency ?? p.currency].name]];
  const sums: [string, string][] = [['Subtotal', m(s.subtotal)]];
  if (s.discount) sums.push([`Discount${p.discount?.kind === 'percent' ? ` ${p.discount.value}%` : ''}`, m(-s.discount)]);
  if (p.tax) sums.push([`${p.tax.name || 'Tax'} ${p.tax.percent}%`, m(s.tax)]);
  if (part) { if (s.discount || p.tax) sums.push(['Total', m(s.total)]); sums.push(['Received', m(-p.received)]); }
  return {
    color: statusColor[st], name: statusName[st], title: paid ? 'Paid in full' : statusName[st],
    /** How much of the payment line is filled, in percent. */
    filled: paid ? 100 : part && s.total ? Math.min(100, (p.received / s.total) * 100) : 0,
    right: paid ? `Paid ${nice(p.paidOn)}` : st === 'refunded' ? `Refunded ${nice(p.refundedOn)}` : st === 'cancelled' ? `Cancelled ${nice(p.cancelledOn)}` : p.due ? `${st === 'overdue' ? 'Was due' : 'Due'} ${nice(p.due)}` : '',
    band: paid ? `${m(s.total)} received on ${long(p.paidOn)}` : st === 'refunded' ? `Refunded on ${long(p.refundedOn)}` : st === 'cancelled' ? 'Nothing to pay'
      : part ? `${m(p.received)} received, ${m(left)} ${p.due ? `${by} ${long(p.due)}` : 'left'}` : `${m(s.total)} ${p.due ? `${by} ${long(p.due)}` : 'due'}`,
    /** The rows above the big number, and the big number itself. */
    sums, rounded: !!p.roundUp && p.lines.some((l) => lineTotal(l, true) !== lineTotal(l, false)), total: [paid ? 'Paid' : part ? 'Left to pay' : closed ? 'Total' : 'Total due', m(part ? left : s.total)] as [string, string],
    // Nobody should pay a cancelled or refunded invoice, so its bank details are gone.
    payTitle: paid || st === 'refunded' ? 'Paid with' : st === 'cancelled' ? 'Nothing to pay' : 'How to pay', payName: st === 'cancelled' ? '' : method?.name ?? '',
    pay: (paid ? [['Date', nice(p.paidOn)]] : closed ? [] : pay).filter((x) => x[1]) as [string, string][], open: !paid && !closed,
  };
}

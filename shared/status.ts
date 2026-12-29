import { money } from './money';
import { daysBetween, short } from './dates';
import type { Day, InvoiceRow, Status } from './types';

export const statusName: Record<Status, string> = { draft: 'Draft', scheduled: 'Scheduled', recurring: 'Recurring', unpaid: 'Unpaid', part: 'Partly paid', overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled', refunded: 'Refunded' };
/** The one helpful fact beside the pill. `next` is the day it goes out. */
export function statusNote(v: Pick<InvoiceRow, 'status' | 'bounced' | 'paused' | 'left' | 'currency' | 'due' | 'paidOn' | 'refundedOn' | 'cancelledOn'>, today: Day, next?: Day | null): { text: string; bad?: boolean } {
  if (v.bounced) return { text: 'email not delivered', bad: true };
  if (v.paused) return { text: 'paused' };
  const n = v.due ? daysBetween(today, v.due) : 0;
  switch (v.status) {
    case 'paid': return { text: short(v.paidOn) };
    case 'part': return { text: `${money(v.left, v.currency)} left` };
    case 'overdue': return { text: n < 0 ? `${-n} day${n === -1 ? '' : 's'} late` : `due ${short(v.due)}` };
    case 'unpaid': return { text: n > 1 ? `due in ${n} days` : n === 1 ? 'due tomorrow' : 'due today' };
    case 'cancelled': return { text: short(v.cancelledOn) };
    case 'refunded': return { text: short(v.refundedOn) };
    case 'scheduled': return { text: short(next ?? null) };
    case 'recurring': return { text: next ? `next ${short(next)}` : 'finished' };
    default: return { text: '' };
  }
}
/** What can be done with an invoice. The API checks the same rules. */
export type Action = 'edit' | 'paid' | 'now' | 'pause' | 'early' | 'skip' | 'remind' | 'overdue' | 'fix' | 'again' | 'pdf' | 'client' | 'duplicate' | 'undo' | 'refund' | 'cancel' | 'stop' | 'delete';
export function can(v: Pick<InvoiceRow, 'status' | 'received' | 'noEmail' | 'number' | 'paused'> & { bounced?: string | null }, a: Action): boolean {
  const open = v.status === 'unpaid' || v.status === 'part' || v.status === 'overdue', money = v.received > 0, waiting = v.status === 'scheduled' || v.status === 'recurring';
  switch (a) {
    case 'edit': return v.status === 'draft' || waiting;
    case 'paid': case 'overdue': return open;
    case 'remind': return open && !v.noEmail;
    case 'fix': case 'cancel': return open && !money;
    case 'again': return open || (v.status === 'paid' && (v.noEmail || !!v.bounced));
    case 'pdf': case 'client': return !!v.number;
    case 'duplicate': return true;
    case 'undo': return money || v.status === 'refunded';
    case 'refund': return money;
    case 'now': return v.status === 'scheduled';
    case 'stop': return waiting;
    case 'pause': return v.status === 'recurring';
    case 'early': case 'skip': return v.status === 'recurring' && !v.paused;
    case 'delete': return v.status === 'draft';
  }
}

import type { Day, Settings } from './types';

/** Why no email can go out at all, or null. */
export const mailStop = (s: Pick<Settings, 'keys' | 'sending'>) => (!s.keys.server || !s.sending.domain ? 'Emails are not set up yet. Connect Postmark in Settings, Sending.' : null);

/** What a payment does: is the invoice paid after it, and how much of it is counted as bank fees. The dialog and the server use the same rule. */
export const payment = (left: number, amount: number, full = false) => ({ paid: full || amount >= left, fee: full ? Math.max(0, left - amount) : 0 });

/**
 * Where an invoice stands after its payments and refunds, oldest first. It is always worked out from all of them, so after
 * an undo the invoice is exactly as it was, and the money always adds up.
 */
export function standing(total: number, rows: { on_date: Day; amount: number; fee: number }[]) {
  let status: 'unpaid' | 'part' | 'paid' | 'refunded' = 'unpaid', received = 0, lastDay = '', refundedOn: Day | null = null;
  for (const p of rows) {
    received += p.amount;
    if (p.amount < 0) { if (received <= 0) { status = 'refunded'; refundedOn = p.on_date; } continue; }
    if (p.on_date > lastDay) lastDay = p.on_date;
    status = p.fee > 0 || received >= total ? 'paid' : 'part';
  }
  return { status, received, paidOn: status === 'paid' ? lastDay : null, refundedOn };
}

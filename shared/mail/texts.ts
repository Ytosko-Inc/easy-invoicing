import type { Mail, MailKind, Texts } from '../types.ts';

const p = (t: string) => t.split('\n\n').map((x) => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('');
const mail = (subject: string, text: string): Mail => ({ subject, body: p(text), show: { frame: true, items: true, signature: true } });
/** What a new installation starts with. The owner changes them in Settings. */
export const defaultTexts: Texts = {
  sent: mail('Invoice {{number}} from {{my_name}}', 'Hi {{person}},\n\nHere is the invoice for {{items}}. The total is {{amount}}, due on {{due_date}}.\n\nThe PDF is attached, and you can also open it with the button below. It shows how to pay.\n\nIf you have any question, just reply to this email.\n\nThank you,'),
  pre: mail('Paid invoice {{number}} from {{my_name}}', 'Hi {{person}},\n\nThank you for your payment of {{amount}} on {{paid_date}}. Here is the paid invoice for {{items}}, for your records.\n\nThe PDF is attached. There is nothing more to pay.\n\nThank you,'),
  paid: mail('Payment received for invoice {{number}}', 'Hi {{person}},\n\nThank you, I have received your payment of {{amount}} for {{items}}. Invoice {{number}} is now fully paid.\n\nThe paid invoice is attached for your records.\n\nThank you,'),
  part: mail('Part payment received for invoice {{number}}', 'Hi {{person}},\n\nThank you, I have received {{amount_received}} for {{items}}. {{amount_left}} is still left to pay on invoice {{number}}.\n\nThe updated invoice is attached.\n\nThank you,'),
  remind: mail('Reminder: invoice {{number}}', 'Hi {{person}},\n\nThis is a friendly reminder about invoice {{number}} for {{items}}. {{amount_left}} is still left to pay. The due date is {{due_date}}.\n\nIf you have already paid, please ignore this email.\n\nThank you,'),
  cancelled: mail('Invoice {{number}} is cancelled', 'Hi {{person}},\n\nInvoice {{number}} for {{items}} is cancelled, so there is nothing to pay.\n\nSorry for any confusion. If you have any question, just reply to this email.\n\nThank you,'),
};
export const kindName: Record<MailKind, string> = { sent: 'Invoice sent', pre: 'Sent as paid', paid: 'Payment received', part: 'Part payment', remind: 'Reminder', cancelled: 'Cancelled' };

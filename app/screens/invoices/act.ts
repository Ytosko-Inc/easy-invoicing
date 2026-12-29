import { can, type Action } from '../../../shared/status';
import type { Invoice, InvoiceLite, Mail } from '../../../shared/types';
import { api, queries, refresh } from '../../api';
import type { IconName } from '../../ui/icons';

const all: [Action, IconName, string][] = [
  ['paid', 'check', 'Mark as paid'], ['now', 'mail', 'Send it now'], ['early', 'mail', 'Send one now'], ['pause', 'pause', 'Pause'], ['skip', 'skip', 'Skip the next one'], ['remind', 'bell', 'Send reminder'], ['overdue', 'clock', 'Show as overdue'], ['fix', 'edit', 'Correct and send again'], ['again', 'mail', 'Send again'],
  ['pdf', 'down', 'Download PDF'], ['client', 'eye', "See client's page"], ['duplicate', 'copy', 'Duplicate as draft'], ['undo', 'undo', 'Undo payment'], ['refund', 'back', 'Record a refund'], ['cancel', 'x', 'Cancel invoice'], ['stop', 'x', 'Stop recurring'], ['delete', 'x', 'Delete draft'],
];
export const isRed = (a: Action) => a === 'cancel' || a === 'stop' || a === 'delete';
/** What the owner can do with this invoice now, with the words that fit. */
export function acts(v: InvoiceLite & { overdueShown: boolean; nextAt: string | null }): [Action, IconName, string][] {
  return all.filter(([a]) => can(v, a) && !(v.status === 'recurring' && !v.nextAt && (a === 'pause' || a === 'early' || a === 'skip'))).map(([a, icon, text]) =>
    a === 'overdue' && v.overdueShown ? [a, icon, 'Stop showing overdue'] : a === 'pause' && v.paused ? [a, 'play', 'Start again'] : a === 'again' && v.noEmail ? [a, icon, 'Send by email']
      : a === 'undo' && v.status === 'refunded' ? [a, icon, 'Undo refund'] : a === 'stop' && v.status === 'scheduled' ? [a, icon, "Don't send it"] : [a, icon, text]);
}

export type Answer = { done: number; skipped: number; why?: string; invoice?: Invoice };
export type Send = { id: string; received?: number; mail?: Mail | 'own' | null; date?: string; amount?: number; methodId?: string | null; full?: boolean; email?: string; on?: boolean; day?: string; extra?: boolean };
/**
 * Does one thing with these invoices, 20 at a time. Keep the same `id` when the same click is tried again, for example after
 * the connection was lost: what was done already is not done twice. Throws the reason when nothing could be done.
 */
export async function act(action: Action, ids: string[], x: Send, onStep?: (done: number) => void): Promise<Answer> {
  const sum: Answer = { done: 0, skipped: 0 };
  try {
    if (action === 'delete') { await api(`/invoices/${ids[0]}`, { method: 'DELETE' }); return { done: 1, skipped: 0 }; }
    for (let i = 0; i < ids.length; i += 20) {
      const a = await api<Answer>('/invoices/actions', { json: { ...x, action, ids: ids.slice(i, i + 20) } });
      sum.done += a.done; sum.skipped += a.skipped; sum.why ??= a.why; sum.invoice = a.invoice; onStep?.(Math.min(ids.length, i + 20));
    }
  } finally {
    const v = sum.invoice; if (v) for (const k of [v.id, v.number]) if (k && queries.getQueryData([`/invoices/${k}`])) queries.setQueryData([`/invoices/${k}`], v);
    void refresh('/invoices', '/orgs', '/overview', '/alerts');
  }
  if (!sum.done) throw new Error(sum.why ?? "This can't be done");
  return sum;
}
export const editPath = (v: { id: string }) => `/invoices/${v.id}/edit`;
export const pathOf = (v: { id: string; number: string | null }) => (v.number ? `/invoices/${v.number}` : editPath(v));
export const plural = (n: number, word = 'invoice') => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
export async function copyLink(link: string) { await navigator.clipboard.writeText(link).catch(() => { throw new Error('Could not copy. Open the client\'s page and copy its address.'); }); }

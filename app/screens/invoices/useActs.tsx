import { useState } from 'react';
import { useNavigate } from 'react-router';
import { dayOf, nice } from '../../../shared/dates';
import { can, type Action } from '../../../shared/status';
import type { Invoice, InvoiceLite, InvoiceRow } from '../../../shared/types';
import { api, refresh, useSettings } from '../../api';
import { toast, useBusy } from '../../ui/ui';
import { ActDialog } from './ActDialog';
import { act, editPath } from './act';
import { downloadPdf } from './pdf';

type Row = InvoiceLite & Partial<Pick<InvoiceRow, 'overdueShown'>>;
/** Runs an action on one or many invoices. Small ones happen at once, the others open a dialog: put `dialog` on the page. */
export function useActs(onDone?: (action: Action) => void) {
  const go = useNavigate(), zone = useSettings()?.sending.zone ?? 'UTC', [open, setOpen] = useState<{ action: Action; rows: InvoiceLite[]; left: number } | null>(null), [run, busy] = useBusy();
  const start = (action: Action, rows: Row[]) => {
    const able = rows.filter((v) => can(v, action)), v = able[0]; if (!v) return toast('None of these invoices can do that');
    const click = { id: crypto.randomUUID() };
    if (action === 'client') return void go(`/invoices/${v.number}/client-page`);
    if (action === 'edit') return void go(editPath(v));
    if (action === 'fix') return void go(`/invoices/${v.number}/edit/items`);
    if (action === 'pdf') return void run(async () => { toast('Getting the PDF. A new one takes a few seconds.'); await downloadPdf(v); toast(`${v.number}.pdf saved`); });
    if (action === 'duplicate') return void run(async () => { const d = await api<Invoice>('/invoices', { json: { from: v.id } }); void refresh('/invoices'); go(editPath(d)); toast('Duplicated as a draft'); });
    if (action === 'overdue') return void run(async () => { const on = !v.overdueShown; await act(action, [v.id], { ...click, on }); toast(on ? 'Your client now sees Overdue. No email was sent.' : 'Your client no longer sees Overdue.'); });
    if (action === 'pause') return void run(async () => { const { invoice } = await act(action, [v.id], { ...click, on: !v.paused }); toast(v.paused ? `Started again. The next one goes out ${nice(invoice?.nextAt ? dayOf(invoice.nextAt, zone) : null)}.` : 'Paused. Nothing goes out until you start it again.'); });
    setOpen({ action, rows: able, left: rows.length - able.length });
  };
  const dialog = open && <ActDialog {...open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); onDone?.(open.action); }} />;
  return { start, busy, dialog };
}

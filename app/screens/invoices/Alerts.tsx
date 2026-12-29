import type { Invoice } from '../../../shared/types';
import { api, refresh, useGet } from '../../api';
import { toast, useBusy } from '../../ui/ui';

type Alert = { key: string; kind: string; text: string; invoiceId: string; jobId: string | null };
/** What went wrong with this invoice's emails. An address that did not work has its own box on the page. */
export function Alerts({ invoice: v }: { invoice: Invoice }) {
  const list = useGet<Alert[]>('/alerts').data ?? [], [run, busy] = useBusy();
  const choose = (a: Alert, what: 'again' | 'arrived') => run(async () => { await api(`/jobs/${a.jobId}/${what}`, { method: 'POST' }); await refresh('/alerts', '/invoices', '/overview'); toast(what === 'again' ? 'The email is on its way.' : 'Marked as arrived.'); });
  return list.filter((a) => a.invoiceId === v.id && a.kind !== 'bounced').map((a) => <div className="need" key={a.key}>{a.text}
    {a.jobId && <div className="row"><button type="button" className="btn" disabled={busy} onClick={() => choose(a, 'again')}>Send again</button>{a.kind !== 'waiting' && <button type="button" className="btn" disabled={busy} onClick={() => choose(a, 'arrived')}>It arrived</button>}</div>}</div>);
}

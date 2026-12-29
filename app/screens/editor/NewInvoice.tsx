import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { InvoiceToEdit } from '../../../shared/types';
import { api, refresh } from '../../api';
import { useTitle } from '../../title';
import { Loading, oops, useAddress } from '../../ui/ui';
import { ChooseOrg } from './Client';
import { remember } from './draft';
import { Blank, Head } from './Head';
import './editor.css';

/** One draft for one visit, however often React asks. */
const making = new Map<string, Promise<InvoiceToEdit>>();

/** Nothing is saved until an organization is chosen. Then the address changes to the draft's own, so Back goes to where you came from. */
export default function NewInvoice() {
  useTitle('New invoice');
  const go = useNavigate(), asked = useAddress().get('org'), [failed, setFailed] = useState(false);
  // The second click of a double click gets the same draft.
  const made = useRef<Promise<InvoiceToEdit> | null>(null), once = (orgId: string) => (made.current ??= start(orgId).catch((e) => { made.current = null; throw e; }));
  const start = async (orgId: string) => { const v = await api<InvoiceToEdit>('/invoices', { json: { orgId } }); remember(v); return v; };
  const open = (v: InvoiceToEdit) => { void refresh('/invoices'); go(`/invoices/${v.id}/edit/client`, { replace: true, state: { fresh: true } }); };
  useEffect(() => {
    if (!asked) return; let here = true;
    const p = making.get(asked) ?? start(asked); making.set(asked, p); setTimeout(() => making.delete(asked), 1000);
    p.then((v) => { if (here) open(v); }, (e) => { if (here) { oops(e); setFailed(true); } }); return () => { here = false; };
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = { client: false, items: false, mail: false };
  return <><Head title="New invoice" back="/invoices" at="client" done={none}><span className="sign"><span>Choose an organization</span></span><button type="button" className="btn p" disabled title="Choose an organization">Send now</button></Head>
    <div className="sp2"><div className="work">{asked && !failed ? <Loading /> : <ChooseOrg onPick={async (id) => open(await once(id))} />}</div><div className="desk"><div className="stick"><Blank /></div></div></div></>;
}

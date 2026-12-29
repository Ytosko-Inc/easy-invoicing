import { Link, useParams } from 'react-router';
import type { Invoice } from '../../../shared/types';
import { useGet } from '../../api';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Wait, toast, useBusy } from '../../ui/ui';
import { copyLink } from './act';
import './invoices.css';

/** The client's own page in a small browser window. `preview=1` keeps the owner's look out of the history. */
export default function ClientView() {
  const { id = '' } = useParams(), get = useGet<Invoice>(`/invoices/${id}`), v = get.data, [run] = useBusy(), page = v && `/i/${v.code}?preview=1`; useTitle(v ? `${v.number}, what your client sees` : 'What your client sees');
  return <div className="pad cvw"><div className="top"><div className="row"><Link className="ic" to={`/invoices/${id}`} aria-label="Back to the invoice">{ic.back}</Link><h1>What your client sees</h1></div>
    {v && <div className="row"><button type="button" className="btn" onClick={() => void run(async () => { await copyLink(v.paper.link); toast('Link copied'); })}>{ic.link}Copy link</button><a className="btn" href={page} target="_blank" rel="noreferrer">Open in a new tab</a></div>}</div>
    <p className="mut sub">It opens from the link in the email or the QR code. No sign-in needed.</p>
    <Wait of={get}>{v && <div className="web"><div className="bar2"><i /><i /><i /><span>{v.paper.link.replace(/^https?:\/\//, '')}</span></div><iframe key={v.code} src={page} title="The client's page" /></div>}</Wait></div>;
}

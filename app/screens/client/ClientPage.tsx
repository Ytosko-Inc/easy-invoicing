import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { brand } from '../../../brand';
import { nice } from '../../../shared/dates';
import type { PaperData } from '../../../shared/types';
import { facts } from '../../invoice/facts';
import { InvoiceView } from '../../invoice/InvoiceView';
import { ic } from '../../ui/icons';
import { Dialog, Loading, Toast, toast, useBusy } from '../../ui/ui';
import './client.css';
import { Missing, getPaper } from './paper';

/** The client's private page. Anyone with the link sees this one invoice and nothing else. */
export default function ClientPage() {
  const { code = '' } = useParams(), [q] = useSearchParams(), preview = q.get('preview') ? '?preview=1' : '';
  const get = useQuery({ queryKey: ['client', code], queryFn: () => getPaper(code, preview), retry: (n, e) => n < 2 && !(e instanceof Missing) }), p = get.data;
  useEffect(() => { document.title = p ? `Invoice ${p.number} from ${p.from.business}` : 'Invoice'; }, [p]);
  if (get.isPending) return <Loading />;
  if (!p || get.error instanceof Missing) return <main className="cp-none"><img src={brand.logo} alt={brand.name} />{!get.error || get.error instanceof Missing
    ? <><h1>We could not find this invoice</h1><p>The link may be incomplete. Open it again from your email, or reply to that email and ask for a new link.</p></>
    : <><h1>{get.error.message}</h1><p><button type="button" className="btn p" onClick={() => void get.refetch()}>Try again</button></p></>}</main>;
  return <><Sheet p={p} code={code} preview={preview} /><Toast /></>;
}

function Sheet({ p, code, preview }: { p: PaperData; code: string; preview: string }) {
  const [large, setLarge] = useState(false), [run, busy] = useBusy(), f = facts(p), url = `/api/public/i/${encodeURIComponent(code)}/pdf`;
  const download = () => run(async () => { await pdfReady(`${url}${preview ? `${preview}&` : '?'}ready=1`); location.assign(url + preview); });
  return <main className="cp">
    <div className="cp-top"><h1>Invoice from {p.from.business}</h1><button type="button" className="btn p" disabled={busy} onClick={download}>{ic.down}{busy ? 'Preparing the PDF...' : 'Download PDF'}</button></div>
    <section className="cp-facts" aria-label="Summary">
      <p className="cp-st" style={{ background: f.color }}>{f.name}</p>
      <p className="cp-sum"><span>{f.total[0]}</span><b className={f.total[1].length > 15 ? 'long' : ''}>{f.total[1]}</b></p>
      <dl><dt>Invoice</dt><dd>{p.number}</dd><dt>Issued</dt><dd>{nice(p.issued)}</dd>{f.open && p.due && <><dt>{p.status === 'overdue' ? 'Was due' : 'Due'}</dt><dd>{nice(p.due)}</dd></>}{!f.open && <><dt>{f.name} on</dt><dd>{nice(p.paidOn && p.status === 'paid' ? p.paidOn : p.cancelledOn ?? p.refundedOn)}</dd></>}{p.received > 0 && f.open && f.sums.slice(-1).map(([k, v]) => <Pair key={k} k={k} v={v.replace('-', '')} />)}</dl>
      {f.open && <><h2>How to pay</h2><dl>{f.payName && <><dt>{p.method?.type === 'bank' ? 'Bank' : 'Pay with'}</dt><dd>{f.payName}</dd></>}{f.pay.map(([k, v]) => <Pair key={k} k={k} v={v} copy={/number|swift|routing/i.test(k)} />)}<Pair k="Reference" v={p.number} copy /></dl></>}
    </section>
    <div className="cp-paper"><InvoiceView paper={p} /><button type="button" className="btn cp-big" onClick={() => setLarge(true)}>{ic.search}Open it larger</button></div>
    {large && <Dialog title={p.number} wide onClose={() => setLarge(false)}><div className="cp-large" tabIndex={0} role="region" aria-label="Invoice in full size"><div><InvoiceView paper={p} /></div></div></Dialog>}
  </main>;
}

function Pair({ k, v, copy }: { k: string; v: string; copy?: boolean }) {
  const go = async () => { try { await navigator.clipboard.writeText(v); toast(`${k} copied`); } catch { toast('Could not copy. Press and hold the text instead.'); } };
  return <><dt>{k}</dt><dd>{v}{copy && <button type="button" className="ic" aria-label={`Copy ${k.toLowerCase()}`} onClick={go}>{ic.copy}</button>}</dd></>;
}

/** The first download after a change waits until the PDF is made, usually a few seconds. */
async function pdfReady(url: string) {
  for (let tries = 0; ; tries++) {
    let r: Response; try { r = await fetch(url); } catch { throw new Error('No connection. Check your internet and try again.'); }
    if (r.ok) return;
    const wait = Number(r.headers.get('retry-after')); if (r.status !== 503 || !wait || wait > 30 || tries > 2) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The PDF could not be made. Please try again.');
    await new Promise((ok) => setTimeout(ok, wait * 1000));
  }
}

import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import type { PaperData } from '../../../shared/types';
import { InvoicePaper } from '../../invoice/InvoicePaper';
import { getPaper } from './paper';

/** Only the invoice, for Browser Run (worker/pdf.ts). It prints when `<body data-ready>` is there. */
export default function PrintPage() {
  const { code = '' } = useParams(), [q] = useSearchParams(), k = q.get('k') ?? '', box = useRef<HTMLDivElement>(null), [paper, setPaper] = useState<PaperData | null>(null);
  useEffect(() => { document.body.style.background = '#fff'; getPaper(code, `?k=${encodeURIComponent(k)}`).then((p) => { document.title = p.number; setPaper(p); }, console.error); }, [code, k]);
  const drawn = async () => {
    const all = box.current?.querySelector('[role=document]')?.shadowRoot?.querySelectorAll('img') ?? [];
    await Promise.all([...all].map((i) => i.decode().catch(() => {}))); setTimeout(() => { document.body.dataset.ready = ''; }, 30);
  };
  return <div ref={box}>{paper && <InvoicePaper paper={paper} onPages={drawn} />}</div>;
}

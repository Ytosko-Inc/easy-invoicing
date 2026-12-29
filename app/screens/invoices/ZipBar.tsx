import { useEffect, useRef, useState } from 'react';
import type { InvoiceLite } from '../../../shared/types';
import { oops, toast } from '../../ui/ui';
import { plural } from './act';
import { getPdf, isDayOver, saveFile, zipOf } from './pdf';

/** Gets the PDFs one by one with a progress line, then saves them as one ZIP. What is ready is never lost: it can be saved after a stop or an error. */
export function ZipBar({ rows, onClose }: { rows: InvoiceLite[]; onClose: () => void }) {
  const files = useRef(new Map<string, { name: string; blob: Blob }>()), run = useRef(0), [, draw] = useState(0), [busy, setBusy] = useState(true), [why, setWhy] = useState('');
  const save = async () => { saveFile(await zipOf([...files.current.values()]), 'invoices.zip'); toast(`${plural(files.current.size, 'PDF')} saved as invoices.zip`); onClose(); };
  const start = async () => {
    const mine = ++run.current, stopped = () => mine !== run.current; setBusy(true); setWhy(''); let failed = 0;
    for (const v of rows) {
      if (files.current.has(v.id)) continue;
      try { const blob = await getPdf(v.id, stopped); if (stopped() || !blob) return; files.current.set(v.id, { name: `${v.number}.pdf`, blob }); draw((n) => n + 1); }
      catch (e) { if (stopped()) return; failed++; setWhy(e instanceof Error ? e.message : ''); if (isDayOver(e) || failed > 2) break; }
    }
    setBusy(false); if (files.current.size === rows.length) await save().catch(oops);
  };
  useEffect(() => { void start(); return () => { run.current++; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const n = files.current.size, stop = () => { run.current++; setBusy(false); setWhy('Stopped.'); };
  return <div className="zip" role="status">
    <div className="row"><b>{busy ? `Getting PDFs, ${n.toLocaleString('en-US')} of ${rows.length.toLocaleString('en-US')}` : `${n.toLocaleString('en-US')} of ${plural(rows.length, 'PDF')} ready`}</b><span className="sp" />
      {busy ? <button type="button" className="btn" onClick={stop}>Stop</button> : <>{n > 0 && <button type="button" className="btn p" onClick={() => void save().catch(oops)}>Save these {n.toLocaleString('en-US')}</button>}<button type="button" className="btn" onClick={() => void start()}>Get the rest</button><button type="button" className="btn" onClick={onClose}>Close</button></>}</div>
    <div className="half"><i style={{ width: `${(n / rows.length) * 100}%` }} /></div>
    <p className="mut">{busy ? 'A PDF that was never opened is made first, which takes about 10 seconds. Keep this page open.' : why}</p>
  </div>;
}

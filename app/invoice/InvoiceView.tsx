import { useDeferredValue, useLayoutEffect, useRef, useState } from 'react';
import type { PaperData } from '../../shared/types';
import { InvoicePaper } from './InvoicePaper';
import { GAP, HEIGHT, WIDTH } from './pages';
import './view.css';

export type InvoiceViewProps = {
  /** From `invoice.paper` or `buildPaper()`. It may change on every key press. */
  paper: PaperData;
  /** The widest it may get, in px. It is always as wide as its container, up to this. Real size is 794. */
  maxWidth?: number;
  /** How many pages there are, each time they are drawn. */
  onPages?: (count: number) => void;
};

/** The invoice with all its pages, scaled to the width it gets. */
export function InvoiceView({ paper, maxWidth = WIDTH, onPages }: InvoiceViewProps) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), [pages, setPages] = useState(1), shown = useDeferredValue(paper);
  useLayoutEffect(() => {
    const e = box.current!, read = () => setWidth(e.clientWidth); read();
    if (typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(read); o.observe(e); return () => o.disconnect();
  }, []);
  // The height stays until the new pages are ready, so nothing jumps while typing.
  const done = useRef(onPages); done.current = onPages; const [count] = useState(() => (n: number) => { setPages(n); done.current?.(n); });
  const scale = width / WIDTH;
  return <div ref={box} className={`inv-view ${pages > 1 ? 'many' : ''}`} style={{ maxWidth, height: (pages * HEIGHT + (pages - 1) * GAP) * scale || undefined }}>
    <div className="inv-real" style={{ transform: `scale(${scale || 1})` }}><InvoicePaper paper={shown} onPages={count} /></div>
  </div>;
}
export default InvoiceView;

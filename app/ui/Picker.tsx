import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Page } from '../../shared/types';
import { ic } from './icons';
import { oops } from './ui';

/**
 * A search box with a list under it, for lists that can have thousands of rows. Rows come from the server, 30 at a
 * time, and more load on scrolling. Arrow keys, Enter and Esc work.
 *  - `many`: stays open after a pick, so several can be picked.
 *  - `extra`: last row, for example `Add "abc" as a new item`.
 *  - `value`: what the closed box shows (for a filter).
 */
export function Picker<T extends { id: string }>({ load, row, onPick, word, placeholder, many, extra, value = '', icon, onBackspace, reload }: {
  load: (q: string, page: number) => Promise<Page<T>>; row: (x: T, q: string) => ReactNode; onPick: (x: T) => void; word: string; placeholder: string;
  many?: boolean; extra?: (q: string) => { label: string; run: () => void } | null; value?: string; icon?: boolean; onBackspace?: () => void;
  /** Change it to read the list again. */ reload?: string | number;
}) {
  const id = useId(), box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), ask = useRef(0);
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(-1), [up, setUp] = useState(false), [max, setMax] = useState(316);
  const [rows, setRows] = useState<T[]>([]), [info, setInfo] = useState({ total: 0, page: 0, recent: 0, q: '', busy: false });

  const read = async (text: string, page: number) => {
    const mine = ++ask.current; setInfo((i) => ({ ...i, busy: true }));
    try {
      const p = await load(text, page); if (mine !== ask.current) return;
      setRows((r) => (page === 1 ? p.rows : [...r, ...p.rows])); setInfo({ total: p.total, page: p.page, recent: text ? 0 : p.recent ?? 0, q: text, busy: false });
      if (page === 1) setAt(text ? 0 : -1);
    } catch (e) { if (mine === ask.current) { setInfo((i) => ({ ...i, busy: false })); oops(e); } }
  };
  const text = q.trim(), last = open && extra ? extra(text) : null, size = rows.length + (last ? 1 : 0), more = rows.length < info.total;
  useEffect(() => { if (!open) return; const t = setTimeout(() => read(text, 1), text ? 160 : 0); return () => clearTimeout(t); }, [open, text, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every time it is drawn: picking several can move the box down the page, and the list must stay on the screen.
  useLayoutEffect(() => { if (!open) return; const r = input.current!.getBoundingClientRect(), low = innerHeight - r.bottom, flip = low < 270 && r.top > low; setUp(flip); setMax(Math.max(130, Math.min(316, (flip ? r.top : low) - 125))); });
  useEffect(() => { if (!open) return; const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); }; document.addEventListener('pointerdown', out); return () => document.removeEventListener('pointerdown', out); }, [open]);
  useEffect(() => { document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at, id]);

  const close = () => { setOpen(false); setQ(''); setAt(-1); };
  const choose = (i: number) => {
    const r = rows[i]; if (r) { onPick(r); if (many) { setQ(''); input.current?.focus(); } else { close(); input.current?.blur(); } } else if (last && i === rows.length) { close(); last.run(); }
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !q) return onBackspace?.();
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (size) setAt((a) => (e.key === 'ArrowDown' ? (a + 1) % size : (a <= 0 ? size : a) - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (info.q === text && !info.busy) choose(at < 0 && !rows.length ? 0 : at); }
    else if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } else if (e.key === 'Tab') close();
  };
  const option = (i: number, child: ReactNode) => <div className="op" role="option" id={`${id}-${i}`} key={i} aria-selected={at === i} onClick={() => choose(i)}>{child}</div>;
  return <div className={`cb ${icon ? 'srch' : ''}`} ref={box}>
    {icon && ic.search}
    <input ref={input} type="search" name={`search-${word.replace(/\s/g, '-')}`} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined} aria-label={placeholder}
      placeholder={placeholder} value={open ? q : value} autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" data-bwignore
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(e) => { setOpen(true); setQ(e.target.value); }} onKeyDown={keys} />
    {open && <div className={`cbl ${up ? 'up' : ''}`} id={`${id}-list`} role="listbox" aria-label={word} onMouseDown={(e) => e.preventDefault()}>
      <div className="cbo" ref={list} style={{ maxHeight: max }} onScroll={(e) => { const b = e.currentTarget; if (more && !info.busy && b.scrollTop + b.clientHeight > b.scrollHeight - 120) read(text, info.page + 1); }}>
        {rows.map((r, i) => <div key={r.id}>{info.recent > 0 && i === 0 && <p>Used recently</p>}{info.recent > 0 && i === info.recent && <p>All {word}</p>}{option(i, row(r, info.q))}</div>)}
        {!rows.length && <p>{info.busy || !info.page ? 'Looking...' : text ? `No ${word} match "${text}"` : `No ${word} yet`}</p>}
      </div>
      {last && <div className="cbx">{option(rows.length, <>{ic.plus}<b>{last.label}</b></>)}</div>}
      <div className="cbn"><span>{more ? `Showing ${rows.length} of ${info.total.toLocaleString('en-US')}, scroll for more` : `${info.total.toLocaleString('en-US')} ${info.total === 1 ? word.replace(/people$/, 'person').replace(/s$/, '') : word}${text ? ' found' : ''}`}</span>{many && <span>Pick several, Esc to close</span>}</div>
    </div>}
  </div>;
}

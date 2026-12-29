import { memo, useEffect, useRef, useState, type PointerEvent as Pointer } from 'react';
import { currencies, lineTotal, money, totals } from '../../../shared/money';
import { most } from '../../../shared/ready';
import type { Currency, Item } from '../../../shared/types';
import { api, refresh } from '../../api';
import { ItemPicker } from '../../pickers/ItemPicker';
import { ic } from '../../ui/icons';
import { Arrows, oops, toast, useBusy } from '../../ui/ui';
import { Box } from './Box';
import { fine } from './Client';
import { newRow, type Draft, type Row, type State } from './draft';
import { readMoney, readPercent, readQty, showMoney, showNumber } from './numbers';

const plain = (t: string) => t.trim().toLowerCase(), empty = (l: Row) => !l.name.trim() && !l.price && !l.details.some((d) => d.trim());
const step = (q: number, by: number) => Math.min(most.qty, Math.max(1, Math.round((q + by) * 1000) / 1000));
const move = (l: Row[], from: number, to: number) => { const n = [...l], [x] = n.splice(from, 1); n.splice(to, 0, x!); return n; };
/** Goes to a box of one line, after it is on the screen. */
type Want = { key: string; box: 'name' | 'price' | 'move' | `d${number}` } | null;

const Line = memo(function Line({ l, i, last, up, currency, draft, orgId, want, search }: { l: Row; i: number; last: number; up: boolean; currency: Currency; draft: Draft; orgId: string; want: (w: Want) => void; search: () => void }) {
  const [go, busy] = useBusy(), [kept, setKept] = useState(false), set = (x: Partial<Row>) => draft.line(l.key, x), name = l.name.trim() || `item ${i + 1}`, amount = money(lineTotal(l, up), currency), box = useRef<HTMLDivElement>(null), [held, setHeld] = useState(false);
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); search(); } };
  const drag = (e: Pointer) => {
    if (e.button) return; e.preventDefault(); setHeld(true); const list = box.current!.parentElement!;
    const at = (m: PointerEvent) => {
      const rows = [...list.querySelectorAll<HTMLElement>('.it')], to = rows.filter((r) => { if (r === box.current) return false; const b = r.getBoundingClientRect(); return b.top + b.height / 2 < m.clientY; }).length;
      draft.lines((x) => { const from = x.findIndex((r) => r.key === l.key); return from === to ? x : move(x, from, to); });
      if (m.clientY < 90) scrollBy(0, -14); else if (m.clientY > innerHeight - 180) scrollBy(0, 14);
    };
    const end = () => { setHeld(false); removeEventListener('pointermove', at); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
    addEventListener('pointermove', at); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  const keep = () => go(async () => { await api(`/orgs/${orgId}/items`, { json: { name: l.name, details: l.details.filter((d) => d.trim()), price: l.price } }); setKept(true); void refresh(`/orgs`); toast(`${l.name.trim()} is saved for next time`); });
  return <div className={`it ${held ? 'held' : ''}`} ref={box} data-row={l.key}>
    <button type="button" className="ic grip" data-b="move" aria-label={`Move ${name}. Use the arrow keys.`} title="Drag to move" disabled={!last} onPointerDown={drag} onKeyDown={(e) => { const to = i + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0); if (to === i) return; e.preventDefault(); if (to >= 0 && to <= last) { draft.lines((x) => move(x, i, to)); want({ key: l.key, box: 'move' }); } }}><Dots /></button>
    <div className="g">
      <textarea className="fi nm" rows={1} data-b="name" aria-label="Item" placeholder="What did you do?" maxLength={200} value={l.name} onChange={(e) => { setKept(false); set({ name: e.target.value.replace(/\n/g, ' ') }); }} onKeyDown={enter} />
      <span className="qt"><Box className="fi" aria-label="Quantity" inputMode="decimal" value={l.qty} read={readQty} show={showNumber} example="1.5" onChange={(qty) => set({ qty })} onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set({ qty: step(l.qty, e.key === 'ArrowUp' ? 1 : -1) }); } else enter(e); }} /><Arrows low={l.qty <= 1} onStep={(by) => set({ qty: step(l.qty, by) })} /></span>
      <Box className="fi" data-b="price" aria-label="Price" inputMode="decimal" placeholder="0.00" value={l.price} read={readMoney} show={showMoney} example="1,250.50" onChange={(price) => set({ price })} onKeyDown={enter} />
      <span className={`amt r ${amount.length > 11 ? 'long' : ''}`}>{amount}</span>
      <button type="button" className="ic" aria-label={`Remove ${name}`} onClick={() => draft.lines((x) => x.filter((r) => r.key !== l.key))}>{ic.x}</button>
    </div>
    <ul>{l.details.map((d, k) => <li key={k}><input className="fi" data-b={`d${k}`} aria-label={`Detail line ${k + 1}`} placeholder="Add a detail" maxLength={200} value={d} onChange={(e) => set({ details: l.details.map((x, n) => (n === k ? e.target.value : x)) })}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (d.trim() && l.details.length < most.details) { set({ details: l.details.toSpliced(k + 1, 0, '') }); want({ key: l.key, box: `d${k + 1}` }); } } else if (e.key === 'Backspace' && !d && l.details.length > 1) { e.preventDefault(); set({ details: l.details.toSpliced(k, 1) }); want({ key: l.key, box: `d${Math.max(0, k - 1)}` }); } }} />
      <button type="button" className="ic" aria-label={`Remove detail line ${k + 1}`} onClick={() => set({ details: l.details.toSpliced(k, 1) })}>{ic.x}</button></li>)}</ul>
    <div className="more">{l.details.length < most.details ? <button type="button" className="lnk" onClick={() => { set({ details: [...l.details, ''] }); want({ key: l.key, box: `d${l.details.length}` }); }}>Add line</button> : <span className="mut">5 lines is the most for one item.</span>}
      {l.fresh && l.name.trim() && (kept ? <span className="mut">Saved for next time</span> : <button type="button" className="lnk" disabled={busy} onClick={keep}>Save for next time</button>)}
      {l.name.trim() && !l.price && <span className="free">The price is 0, so this one is free.</span>}</div>
  </div>;
});
const Dots = () => <svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none">{[6, 12, 18].flatMap((y) => [9, 15].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.7" />))}</g></svg>;

export function ItemsTab({ draft, s, currency, back, next }: { draft: Draft; s: State; currency: Currency; back: () => void; next: () => void }) {
  const { lines } = s.edit.content, up = !!s.edit.content.roundUp, orgId = s.org!.id, all = useRef<HTMLDivElement>(null), [goal, want] = useState<Want>(null), n = s.org!.itemsCount;
  useEffect(() => { if (!goal) return; const e = all.current?.querySelector<HTMLInputElement>(`[data-row="${goal.key}"] [data-b="${goal.box}"]`); e?.focus({ preventScroll: true }); if (goal.box === 'price') e?.select(); e?.scrollIntoView({ block: 'nearest' }); want(null); }, [goal]);
  const [search] = useState(() => () => all.current?.querySelector<HTMLInputElement>('.addbar .srch input')?.focus());
  useEffect(() => { if (lines.length === 1 && empty(lines[0]!) && fine()) search(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (r: Row) => { const now = draft.now().edit.content.lines; if (now.length === 1 && empty(now[0]!)) draft.lines(() => [r]); else if (now.length >= most.lines) return toast(`An invoice can have at most ${most.lines} items`); else draft.lines((l) => [...l, r]); return true; };
  const show = (key: string) => requestAnimationFrame(() => all.current?.querySelector(`[data-row="${key}"]`)?.scrollIntoView({ block: 'nearest' }));
  const same = (l: Row, t: Item) => plain(l.name) === plain(t.name);
  const pick = (t: Item) => { const l = draft.now().edit.content.lines.find((x) => same(x, t)); if (l) { draft.line(l.key, { qty: Math.min(most.qty, Math.round((l.qty + 1) * 1000) / 1000) }); show(l.key); return; } const r = newRow({ name: t.name, details: t.details.length ? [...t.details] : [''], price: t.price }, false); if (put(r)) show(r.key); };
  const onStep = (t: Item, by: 1 | -1) => { const l = draft.now().edit.content.lines.find((x) => same(x, t)); if (!l) return; const qty = Math.round((l.qty + by) * 1000) / 1000; if (qty <= 0) draft.lines((x) => x.filter((r) => r !== l)); else draft.line(l.key, { qty }); };
  return <div ref={all} className="items">
    {s.priced && <div className="need row"><span>These prices were in {currencies[s.priced].name}. Now they are in {currencies[currency].name}, and nothing was converted. Check them.</span><button type="button" className="btn sp" onClick={() => void draft.checked().catch(oops)}>They are right</button></div>}
    <div className="led"><div className="hd" aria-hidden="true"><span>Item</span><span>Qty</span><span>Price</span><span className="r">Amount</span></div>{lines.map((l, i) => <Line key={l.key} l={l} i={i} last={lines.length - 1} up={up} currency={currency} draft={draft} orgId={orgId} want={want} search={search} />)}</div>
    <div className="addbar">
      <ItemPicker orgId={orgId} currency={currency} placeholder={n ? `Add an item: search ${n.toLocaleString('en-US')} saved, or type a new one` : 'Add an item: type its name'} onPick={pick} onStep={onStep} onInvoice={(t) => lines.find((l) => same(l, t))?.qty ?? 0}
        onNew={(name) => { const r = newRow({ name: name.slice(0, 200) }); if (put(r)) want({ key: r.key, box: name ? 'price' : 'name' }); }} />
      <Sums draft={draft} s={s} currency={currency} />
    </div>
    <div className="row steps"><button type="button" className="btn" onClick={back}>Back</button>
      <label className="ck sp"><input type="checkbox" checked={up} onChange={(e) => draft.content({ roundUp: e.target.checked || undefined })} />Round each amount up, so {money(650, currency)} counts as {money(700, currency, 0)}</label><button type="button" className="btn p sp" onClick={next}>Next: mail</button></div>
  </div>;
}

function Sums({ draft, s, currency }: { draft: Draft; s: State; currency: Currency }) {
  const { discount: d, tax: t } = s.edit.content, x = totals(s.edit.content), m = (n: number) => money(n, currency), box = useRef<HTMLDivElement>(null);
  const focus = (name: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)?.focus());
  return <div className="sumx" ref={box}>
    {(d || t) && <div><span>Subtotal</span><b>{m(x.subtotal)}</b></div>}
    {d && <div><span className="row">Discount<Box className="fi" style={{ width: 96 }} aria-label="Discount" inputMode="decimal" key={d.kind} value={d.value} read={d.kind === 'percent' ? readPercent : readMoney} show={d.kind === 'percent' ? showNumber : showMoney} example={d.kind === 'percent' ? '12.5' : '1,250.50'} onChange={(value) => draft.content({ discount: { ...d, value } })} />
      <select className="fi" style={{ width: 86 }} aria-label="Discount type" value={d.kind} onChange={(e) => { draft.content({ discount: { kind: e.target.value as 'percent', value: 0 } }); focus('Discount'); }}><option value="percent">%</option><option value="amount">{currency}</option></select>
      <button type="button" className="ic" aria-label="Remove discount" onClick={() => draft.content({ discount: null })}>{ic.x}</button></span><b>{m(-x.discount)}</b></div>}
    {t && <div><span className="row"><input className="fi" style={{ width: 110 }} aria-label="Tax name" maxLength={40} value={t.name} onChange={(e) => draft.content({ tax: { ...t, name: e.target.value } })} /><Box className="fi" style={{ width: 70 }} aria-label="Tax percent" inputMode="decimal" value={t.percent} read={readPercent} show={showNumber} example="7.5" onChange={(percent) => draft.content({ tax: { ...t, percent } })} />%
      <button type="button" className="ic" aria-label="Remove tax" onClick={() => draft.content({ tax: null })}>{ic.x}</button></span><b>{m(x.tax)}</b></div>}
    <div className="t"><span className="row" style={{ gap: 16 }}>{!d && <button type="button" className="lnk" onClick={() => { draft.content({ discount: { kind: 'percent', value: 10 } }); focus('Discount'); }}>Add discount</button>}{!t && <button type="button" className="lnk" onClick={() => { draft.content({ tax: { name: 'VAT', percent: 15 } }); focus('Tax percent'); }}>Add tax</button>}</span><span className="row"><span className="mut">Total</span><b className="sg" aria-live="polite">{m(x.total)}</b></span></div>
  </div>;
}

import { money } from '../../shared/money';
import type { Currency, Item, Page } from '../../shared/types';
import { api, qs } from '../api';
import { Picker } from '../ui/Picker';
import { Arrows, Hit } from '../ui/ui';

/**
 * Add saved items to an invoice. Stays open, so several can be added; picking one again should add 1 to its quantity.
 *
 *   <ItemPicker orgId={org.id} currency={org.currency} onPick={addOrOneMore} onInvoice={(t) => lines.find((l) => l.name === t.name)?.qty ?? 0}
 *     onStep={(t, by) => changeQty(t.name, by)} onNew={(typed) => addLine({ name: typed, details: [''], qty: 1, price: 0 })} />
 */
export function ItemPicker({ orgId, currency, onPick, onInvoice, onStep, onNew, placeholder = 'Search saved items' }: {
  orgId: string; currency: Currency; onPick: (t: Item) => void;
  /** Quantity already on the invoice, 0 when it isn't there. */ onInvoice: (t: Item) => number;
  /** The small arrows, for items on the invoice. Going under 1 takes the item off. */ onStep: (t: Item, by: 1 | -1) => void;
  /** Last row: `Add "abc" as a new item`, or "Add an empty item" when nothing is typed. */ onNew: (typed: string) => void; placeholder?: string;
}) {
  return <Picker<Item> key={orgId} many icon word="saved items" placeholder={placeholder} onPick={onPick}
    load={(q, page) => api<Page<Item>>(`/orgs/${orgId}/items${qs({ q, page, size: 30 })}`)}
    extra={(q) => ({ label: q ? `Add "${q}" as a new item` : 'Add an empty item', run: () => onNew(q) })}
    row={(t, q) => { const n = onInvoice(t); return <><span className="tx"><b><Hit text={t.name} q={q} /></b><small><Hit text={t.details.join(', ')} q={q} /></small></span>
      {n > 0 && <><span className="st1 on">{n} on invoice</span><span onClick={(e) => e.stopPropagation()}><Arrows onStep={(by) => onStep(t, by)} /></span></>}<span className="amt">{money(t.price, currency)}</span></>; }} />;
}

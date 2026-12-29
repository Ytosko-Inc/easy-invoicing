import { useState } from 'react';
import { fromMinor } from '../../../shared/money';
import type { Currency, Item } from '../../../shared/types';
import { api, refresh } from '../../api';
import { useBusy } from '../../ui/ui';
import { priceOf } from './csv';

export default function ItemForm({ orgId, currency, item, onDone, onCancel }: { orgId: string; currency: Currency; item?: Item; onDone: (t: Item) => void; onCancel: () => void }) {
  const [name, setName] = useState(item?.name ?? ''), [price, setPrice] = useState(item ? fromMinor(item.price) : ''), [details, setDetails] = useState(item?.details.join('\n') ?? ''), [go, busy] = useBusy();
  const save = () => go(async () => {
    const p = priceOf(price); if (name.trim() && p === null) throw new Error('Write the price as a number, for example 120.50');
    const t = await api<Item>(item ? `/items/${item.id}` : `/orgs/${orgId}/items`, { method: item ? 'PUT' : 'POST', json: { name, price: p ?? 0, details: details.split('\n') } }); void refresh('/orgs'); onDone(t);
  });
  return <form className="abox" onSubmit={(e) => { e.preventDefault(); void save(); }} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
    <div className="f"><label className="c4">Item<input name="item" value={name} onChange={(e) => setName(e.target.value)} placeholder="What do you sell or do?" maxLength={200} autoComplete="off" autoFocus /></label>
      <label className="c2">Price in {currency}<input name="price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" autoComplete="off" /></label>
      <label className="c6">Details, one on each line<textarea name="details" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Up to 5 lines" /></label></div>
    <div className="row" style={{ marginTop: 14 }}><button type="submit" className="btn p" disabled={busy}>{busy ? 'Saving...' : item ? 'Save' : 'Add item'}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
  </form>;
}

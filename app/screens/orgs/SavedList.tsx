import { useState, type ReactNode } from 'react';
import { money } from '../../../shared/money';
import type { Item, Org, Page, Person } from '../../../shared/types';
import { api, qs, refresh, useGet } from '../../api';
import { NewPersonForm } from '../../pickers/NewPersonForm';
import { ic } from '../../ui/icons';
import { Avatar, Empty, Hit, Pager, SearchBox, Wait, toast, useAddress, useBusy } from '../../ui/ui';
import ImportDialog from './ImportDialog';
import ItemForm from './ItemForm';

type Props<T> = {
  org: Org; tabs: ReactNode; kind: 'people' | 'items'; one: string; many: string; search: string; none: [string, string]; head: ReactNode; columns: number;
  cells: (x: T, q: string) => ReactNode; form: (x: T | undefined, done: (x: T) => void, cancel: () => void) => ReactNode; gone: string;
};
/** People and Saved items work the same: search, pages, add, change in place, remove, add from a file. */
function SavedList<T extends { id: string; name: string }>({ org, tabs, kind, one, many, search, none, head, columns, cells, form, gone }: Props<T>) {
  const a = useAddress(), q = a.get('search'), list = useGet<Page<T>>(`/orgs/${org.id}/${kind}${qs({ q, page: a.page, size: 10 })}`), d = list.data;
  /** 'new', 'file', or the id of the row being changed. */
  const [open, setOpen] = useState(''), [act, busy] = useBusy(), close = () => setOpen('');
  const remove = (x: T) => act(async () => { await api(`/${kind}/${x.id}`, { method: 'DELETE' }); await refresh('/orgs', '/people'); toast(`${x.name} removed. ${gone}`); });
  return <>
    <div className="hd2 tabs">{tabs}<div className="row"><SearchBox placeholder={search} name={kind} /><button type="button" className="btn" onClick={() => setOpen('file')}>Add from a CSV file</button><button type="button" className="btn p" onClick={() => setOpen('new')}>{ic.plus}Add {one}</button></div></div>
    {open === 'new' && <div className="addnew">{form(undefined, (x) => { close(); a.set({ search: '', page: 1 }); toast(`${x.name} added`); }, close)}</div>}
    {open === 'file' && <ImportDialog org={org} kind={kind} onClose={close} />}
    <Wait of={list}>{d && (d.total ? <div className={list.isPlaceholderData ? 'load' : ''}>
      <table className="lst"><thead><tr>{head}<th className="acts"><span className="vh">Change or remove</span></th></tr></thead><tbody>{d.rows.map((x) => open === x.id
        ? <tr key={x.id}><td colSpan={columns + 1}>{form(x, () => { close(); toast('Saved'); }, close)}</td></tr>
        : <tr key={x.id}>{cells(x, q)}<td className="r acts"><button type="button" className="ic" aria-label={`Change ${x.name}`} onClick={() => setOpen(x.id)}>{ic.edit}</button><button type="button" className="ic" aria-label={`Remove ${x.name}`} disabled={busy} onClick={() => remove(x)}>{ic.x}</button></td></tr>)}</tbody></table>
      <Pager {...d} onPage={(page) => { close(); a.set({ page }, true); }} /></div>
      : q ? <Empty title={`No ${many} match "${q}"`}>Check the spelling, or search by another word.</Empty> : <Empty title={none[0]}>{none[1]}</Empty>)}</Wait>
  </>;
}

type Tab = { org: Org; tabs: ReactNode };
export const People = (p: Tab) => <SavedList<Person> {...p} kind="people" one="person" many="people" search="Search people" columns={2} gone="Old invoices keep this person."
  none={['No people yet', 'Add the people you send invoices to. You choose To, Cc or Bcc on each invoice.']} head={<><th>Name</th><th>Email and phone</th></>}
  cells={(x, q) => <><td><div className="who"><Avatar name={x.name} /><span><Hit text={x.name} q={q} /></span></div></td><td className="wide"><Hit text={x.email} q={q} />{x.phone && <span className="mut">, {x.phone}</span>}</td></>}
  form={(person, onDone, onCancel) => <NewPersonForm orgId={p.org.id} person={person} onDone={onDone} onCancel={onCancel} />} />;
export const Items = (p: Tab) => <SavedList<Item> {...p} kind="items" one="item" many="saved items" search="Search items, details or codes" columns={3} gone="Old invoices keep it."
  none={['No saved items yet', 'Save work you bill often, so you can find it in seconds on an invoice.']} head={<><th>Item</th><th>Details</th><th className="r">Price</th></>}
  cells={(x, q) => <><td style={{ height: 65 }}><b><Hit text={x.name} q={q} /></b></td><td className="mut wide"><Hit text={x.details.join(', ')} q={q} /></td><td className="r"><span className="amt">{money(x.price, p.org.currency)}</span></td></>}
  form={(item, onDone, onCancel) => <ItemForm orgId={p.org.id} currency={p.org.currency} item={item} onDone={onDone} onCancel={onCancel} />} />;

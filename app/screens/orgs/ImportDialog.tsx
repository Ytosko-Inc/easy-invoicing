import { useRef, useState } from 'react';
import { money } from '../../../shared/money';
import type { Org } from '../../../shared/types';
import { api, refresh } from '../../api';
import { Dialog, Seg, toast, useBusy } from '../../ui/ui';
import { examples, readItems, readPeople, textOf, type Found, type NewItem, type NewPerson } from './csv';

const n = (x: number) => x.toLocaleString('en-US'), SHOWN = 100, TOP = 5000;

/** Choose a file, look at what will be added and what is skipped, then add it. */
export default function ImportDialog({ org, kind, onClose }: { org: Org; kind: 'people' | 'items'; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null), [file, setFile] = useState(''), [found, setFound] = useState<Found<NewPerson | NewItem> | null>(null), [see, setSee] = useState<'good' | 'bad'>('good'), [go, busy] = useBusy();
  const people = kind === 'people', word = (x: number) => `${n(x)} ${people ? (x === 1 ? 'person' : 'people') : x === 1 ? 'item' : 'items'}`, key = (x: NewPerson | NewItem) => ('email' in x ? x.email : x.name);

  const read = (f: File) => go(async () => {
    setFound(null); setFile(f.name);
    if (f.size > 5_000_000) throw new Error('This file is too big. Split it into smaller files.');
    const text = textOf(await f.arrayBuffer()), x: Found<NewPerson | NewItem> = people ? readPeople(text) : readItems(text);
    if (x.good.length > TOP) throw new Error(`This file has ${n(x.good.length)} rows. Up to ${n(TOP)} can be added at one time, so split it into smaller files.`);
    const saved = new Set((await api<{ saved: string[] }>(`/orgs/${org.id}/${kind}/check`, { json: { keys: x.good.map(key) } })).saved);
    const bad = [...x.bad, ...x.good.filter((g) => saved.has(key(g))).map((g) => ({ line: g.line, text: 'email' in g ? `${g.name}, ${g.email}` : g.name, why: 'Saved already' }))].sort((a, b) => a.line - b.line), good = x.good.filter((g) => !saved.has(key(g)));
    setFound({ good, bad }); setSee(good.length ? 'good' : 'bad');
  });
  const add = () => go(async () => { const r = await api<{ added: number }>(`/orgs/${org.id}/${kind}/import`, { json: { rows: found!.good } }); await refresh('/orgs', '/people'); toast(`${word(r.added)} added`); onClose(); });
  const example = () => { const url = URL.createObjectURL(new Blob(['\uFEFF', examples[kind]], { type: 'text/csv' })), a = document.createElement('a'); a.href = url; a.download = `${kind}-example.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };

  const rows = found?.[see] ?? [];
  return <Dialog title={`Add ${people ? 'people' : 'saved items'} from a CSV file`} onClose={onClose}><div className="imp">
    <p className="mut">{people ? 'The file needs a column with the name and one with the email. A phone column is optional.' : 'The file needs a column with the item and one with the price. Details are optional, up to 5 lines.'} Nothing is added before you check the list. <button type="button" className="lnk" onClick={example}>Download an example file</button></p>
    <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" hidden aria-label="CSV file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
    <div className="row" style={{ marginTop: 16 }}><button type="button" className={`btn ${found ? '' : 'p'}`} disabled={busy} onClick={() => input.current!.click()}>{file ? 'Choose another file' : 'Choose a file'}</button>{file && <span className="mut" style={{ overflowWrap: 'anywhere' }}>{file}</span>}{busy && <span className="mut" role="status">Working...</span>}</div>
    {found && <>
      <div style={{ marginTop: 20 }}><Seg label="Rows in the file" value={see} onChange={setSee} options={[['good', `Will be added ${n(found.good.length)}`], ['bad', `Skipped ${n(found.bad.length)}`]]} /></div>
      <div className="scr" tabIndex={0} role="region" aria-label="Rows in the file"><table><thead><tr><th>Row</th>{see === 'bad' ? <><th>In the file</th><th>Why it is skipped</th></> : people ? <><th>Name</th><th>Email and phone</th></> : <><th>Item</th><th>Details</th><th className="r">Price</th></>}</tr></thead>
        <tbody>{rows.slice(0, SHOWN).map((x) => <tr key={x.line}><td className="mut">{x.line}</td>{'why' in x ? <><td>{x.text || 'Empty'}</td><td>{x.why}</td></> : 'email' in x ? <><td>{x.name}</td><td>{x.email}{x.phone && <span className="mut">, {x.phone}</span>}</td></> : <><td>{x.name}</td><td className="mut">{x.details.join(', ')}</td><td className="r">{money(x.price, org.currency)}</td></>}</tr>)}</tbody></table>
        {!rows.length && <p className="mut" style={{ padding: '18px 4px' }}>{see === 'good' ? 'Nothing new in this file.' : 'Nothing is skipped.'}</p>}{rows.length > SHOWN && <p className="mut" style={{ padding: '12px 4px' }}>and {n(rows.length - SHOWN)} more</p>}</div>
      <div className="row" style={{ marginTop: 18 }}><button type="button" className="btn p" disabled={busy || !found.good.length} onClick={add}>Add {word(found.good.length)}</button>{!found.good.length && <span className="mut">Nothing new to add</span>}</div>
    </>}
  </div></Dialog>;
}

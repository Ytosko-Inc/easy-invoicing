import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { currencies } from '../../../shared/money';
import type { Method } from '../../../shared/types';
import { useGet } from '../../api';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Empty, Menu, MethodLogo, Wait } from '../../ui/ui';
import { Remove, typeName, uses } from './Form';

export default function Methods() {
  useTitle('Payment methods');
  const q = useGet<Method[]>('/methods'), go = useNavigate(), [removing, setRemoving] = useState<Method | null>(null), add = <Link className="btn p" to="/payment-methods/add">{ic.plus}Add payment method</Link>;
  return <div className="pad"><div className="top"><h1>Payment methods</h1>{!!q.data?.length && add}</div>
    <Wait of={q}>{q.data?.length ? <table className="mlist"><thead><tr><th>Method</th><th>Type</th><th>Account name</th><th>Number</th><th>Used in</th><th style={{ width: 60 }}><span className="vh">More</span></th></tr></thead><tbody>{q.data.map((m) => <tr key={m.id}>
      <td><div className="who"><MethodLogo method={m} size={48} /><div><Link to={`/payment-methods/${m.id}`}>{m.name}</Link><small>{m.branch || m.kind || (m.type === 'cash' ? 'Paid by hand' : '')}</small></div></div></td>
      <td className="ty1">{typeName[m.type]}</td><td>{m.holder}</td><td className="no">{m.type === 'cash' ? currencies[m.currency!].name : m.number}</td><td>{uses(m.used)}</td>
      <td className="r"><Menu button={ic.dots} label={`More for ${m.name}`}>{(close) => <><button type="button" onClick={() => { close(); go(`/payment-methods/${m.id}`); }}>{ic.edit}Edit</button><button type="button" className="d" onClick={() => { close(); setRemoving(m); }}>{ic.x}Remove</button></>}</Menu></td>
    </tr>)}</tbody></table> : <Empty title="No payment methods yet">Add a bank account, a mobile wallet or cash, and choose it on your invoices.<br /><br />{add}</Empty>}</Wait>
    {removing && <Remove m={removing} onClose={() => setRemoving(null)} />}
  </div>;
}

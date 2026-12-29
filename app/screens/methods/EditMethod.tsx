import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { banks, wallets } from '../../../shared/banks';
import type { Method } from '../../../shared/types';
import { useGet } from '../../api';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Empty, Wait } from '../../ui/ui';
import { Form, Remove, uses } from './Form';

export default function EditMethod() {
  const { id } = useParams(), q = useGet<Method[]>('/methods'), m = q.data?.find((x) => x.id === id), go = useNavigate(), [removing, setRemoving] = useState(false), back = () => go('/payment-methods');
  useTitle(m?.name ?? 'Payment method');
  if (!m) return <div className="pad"><Wait of={q}><Empty title="This payment method was not found"><Link className="btn" to="/payment-methods">See all payment methods</Link></Empty></Wait></div>;
  const { used, id: _, ...start } = m;
  return <div className="pad"><div className="top"><div className="row"><Link className="ic" to="/payment-methods" aria-label="Back to payment methods">{ic.back}</Link><h1>{m.name}</h1></div></div>
    <p className="mut" style={{ marginBottom: 22 }}>{uses(used)}. Invoices you already sent keep the details they were sent with.</p>
    <Form key={m.id} start={start} id={m.id} named={[...banks, ...wallets].includes(m.name)} onDone={back} extra={<button type="button" className="btn d" onClick={() => setRemoving(true)}>Remove</button>} />
    {removing && <Remove m={m} onClose={() => setRemoving(false)} onDone={back} />}
  </div>;
}

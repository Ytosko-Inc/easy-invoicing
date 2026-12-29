import { Link } from 'react-router';
import type { Overview } from '../../../shared/overview';
import { ic } from '../../ui/icons';

/** The first visit: what to fill in before the first invoice can go out. It is gone after that invoice. */
export function Start({ ready }: { ready: NonNullable<Overview['start']> }) {
  const steps: [boolean, string, string, string, string][] = [
    [ready.business, 'Your business details', 'Your name, address and reply email, as clients see them on the invoice.', '/settings/business', 'Fill in'],
    [ready.method, 'A payment method', 'The bank account, mobile wallet or cash your clients can pay you with.', '/payment-methods/add', 'Add one'],
    [ready.mail, 'Postmark, for sending', 'The service that delivers your emails. Paste its keys and choose your domain.', '/settings/sending', 'Connect'],
  ], left = steps.filter((s) => !s[0]).length, now = steps.findIndex((s) => !s[0]);
  return <section className="start" aria-labelledby="start">
    <h2 id="start">{left ? 'Get ready for your first invoice' : 'Everything is ready'}</h2>
    <p className="mut">{left ? 'Three short steps, in any order. Your income shows here after the first invoice.' : 'Make your first invoice. Your income shows here after you send it.'}</p>
    <ol>{steps.map(([done, title, text, to, word], i) => <li key={to} className={done ? 'ok' : ''}>
      <i aria-hidden="true">{done ? ic.check : i + 1}</i><div><b>{title}</b><p className="mut">{text}</p></div>{done ? <span className="done">Done</span> : <Link className={`btn ${i === now ? 'p' : ''}`} to={to} aria-label={`${word}: ${title}`}>{word}</Link>}</li>)}</ol>
    <div className="row"><Link className={`btn ${left ? '' : 'p'}`} to="/invoices/new">{ic.plus}Make your first invoice</Link>{left > 0 && <span className="mut">You can write it now and send it when the steps are done.</span>}</div>
  </section>;
}

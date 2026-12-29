import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { brand } from '../../../brand';
import { ic } from '../../ui/icons';

export type Step = 'client' | 'items' | 'mail';
export const steps: [Step, string][] = [['client', 'Client'], ['items', 'Items'], ['mail', 'Mail']];
export function Head({ title, back, at, done, onStep, tight, children }: { title: string; /** Long names on the right: the other buttons show only their picture on smaller screens. */ tight?: boolean; back: string; at: Step; done: Record<Step, boolean>; onStep?: (s: Step) => void; children: ReactNode }) {
  return <div className="eh"><div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}><Link className="ic" to={back} aria-label="Back to invoices">{ic.back}</Link><h1>{title}</h1></div>
    <div className="stp" role="group" aria-label="Steps">{steps.map(([k, name], i) => <span key={k}>{i > 0 && <u />}<button type="button" aria-current={at === k ? 'step' : undefined} className={done[k] ? 'ok' : ''} disabled={!onStep && at !== k} onClick={() => onStep?.(k)}><i>{done[k] && ic.check}</i>{name}{done[k] && <span className="vh"> (done)</span>}</button></span>)}</div>
    <div className={`row acts2 ${tight ? 'tight' : ''}`}>{children}</div></div>;
}
export const Blank = () => <div className="fit blank"><div><img src={brand.logo} alt="" style={{ height: 36, marginBottom: 26 }} /><p className="mut">Your invoice appears here as you fill it in.</p></div></div>;

import type { Page, Person } from '../../shared/types';
import { api, qs } from '../api';
import { ic } from '../ui/icons';
import { Picker } from '../ui/Picker';
import { Avatar, Hit } from '../ui/ui';

/** `org` (the organization's name) is there only when people of all organizations are listed. */
export type FoundPerson = Person & { org?: string };

/**
 * Choose people of one organization, or of all when `orgId` is left out.
 *
 * To, Cc and Bcc on an invoice (stays open, the third row of the list says who is where):
 *   <PeoplePicker many orgId={org.id} placeholder="Search people" onPick={(p) => toggle('to', p)} onBackspace={removeLast}
 *     state={(p) => (to.includes(p.id) ? 'Added' : cc.includes(p.id) ? 'In Cc' : null)} onNew={(typed) => setAdding({ field: 'to', typed })} />
 *   {adding && <NewPersonForm orgId={org.id} typed={adding.typed} onDone={(p) => add(adding.field, p)} onCancel={() => setAdding(null)} />}
 *
 * A filter:
 *   <PeoplePicker orgId={org?.id} placeholder="Any person" value={person?.name} onPick={(p) => a.set({ person: p.id, page: 1 })} onAll={person ? () => a.set({ person: '' }) : undefined} />
 *   GET /api/people/:id gives the name for an id from the address, also for a removed person.
 */
export function PeoplePicker({ orgId, onPick, state, onNew, onAll, many, value, placeholder = 'Search people', onBackspace }: {
  orgId?: string | null; onPick: (p: FoundPerson) => void;
  /** Text on the right of a row. "Added" is green with a tick, anything else is grey. */ state?: (p: FoundPerson) => string | null | undefined;
  /** Adds the last row `Add "abc" as a new person`; gets the typed text, which can be empty. */ onNew?: (typed: string) => void;
  /** Adds the last row "All people", for a filter. */ onAll?: () => void;
  /** Stays open to pick several. */ many?: boolean; value?: string; placeholder?: string; /** Backspace in the empty box. */ onBackspace?: () => void;
}) {
  return <Picker<FoundPerson> key={orgId ?? ''} word="people" placeholder={placeholder} value={value} many={many} onPick={onPick} onBackspace={onBackspace}
    load={(q, page) => api<Page<FoundPerson>>(`${orgId ? `/orgs/${orgId}` : ''}/people${qs({ q, page, size: 30 })}`)}
    extra={onNew ? (q) => ({ label: q ? `Add "${q}" as a new person` : 'New person', run: () => onNew(q) }) : onAll ? () => ({ label: 'All people', run: onAll }) : undefined}
    row={(p, q) => { const s = state?.(p); return <><Avatar name={p.name} size={34} /><span className="tx"><b><Hit text={p.name} q={q} /></b><small><Hit text={p.email} q={q} />{p.org && `, ${p.org}`}</small></span>{s && <span className={`st1 ${s === 'Added' ? 'on' : ''}`}>{s === 'Added' && ic.check}{s}</span>}</>; }} />;
}

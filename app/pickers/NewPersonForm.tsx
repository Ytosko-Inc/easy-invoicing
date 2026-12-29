import { useState, type ReactNode } from 'react';
import type { Person } from '../../shared/types';
import { api, refresh } from '../api';
import { useBusy } from '../ui/ui';
import './pickers.css';

/**
 * Name, email and phone in a grey box. Saves the person for the organization, then calls `onDone` with them.
 * `typed` is what was typed in the search; it goes in the email box when it has an @. Give `person` to change someone.
 *
 *   <NewPersonForm orgId={org.id} typed="Mina" note={`Goes in To, and is saved for ${org.name}`} onDone={add} onCancel={close} />
 */
export function NewPersonForm({ orgId, typed = '', person, note, onDone, onCancel }: { orgId: string; typed?: string; person?: Person; note?: ReactNode; onDone: (p: Person) => void; onCancel: () => void }) {
  const at = typed.includes('@'), [name, setName] = useState(person?.name ?? (at ? '' : typed)), [email, setEmail] = useState(person?.email ?? (at ? typed : '')), [phone, setPhone] = useState(person?.phone ?? ''), [go, busy] = useBusy();
  const save = () => go(async () => { const p = await api<Person>(person ? `/people/${person.id}` : `/orgs/${orgId}/people`, { method: person ? 'PUT' : 'POST', json: { name, email, phone } }); void refresh('/orgs', '/people'); onDone(p); });
  // The words "name" and "email" stay out of the field names, so the browser doesn't cover them with its own suggestions.
  const off = { autoComplete: 'off', spellCheck: false, 'data-1p-ignore': true, 'data-lpignore': 'true' };
  return <form className="abox" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void save(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
    <div className="f"><label>Name<input name="client-person" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" maxLength={200} autoFocus={!typed || at} {...off} /></label>
      <label>Email<input name="client-address" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder="name@company.com" maxLength={254} autoFocus={!!typed && !at} {...off} /></label>
      <label>Phone<input name="client-line" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Optional, shown on the invoice" maxLength={40} {...off} /></label></div>
    <div className="row" style={{ marginTop: 14 }}><button type="submit" className="btn p" disabled={busy}>{busy ? 'Saving...' : person ? 'Save' : 'Add person'}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button>{note && <span className="mut">{note}</span>}</div>
  </form>;
}

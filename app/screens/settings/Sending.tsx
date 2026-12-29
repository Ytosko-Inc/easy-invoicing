import { useState } from 'react';
import { nameOf } from '../../../shared/defaults';
import type { KeyHints, Settings } from '../../../shared/types';
import { api, refresh, useGet } from '../../api';
import { art } from '../../ui/art';
import { Picker } from '../../ui/Picker';
import { Hit, SaveRow, useBusy } from '../../ui/ui';
import { usePart } from './draft';
import { Section } from './Section';
import { findZones, offset, zoneLabel, type Zone } from './zones';

export default function Sending({ s }: { s: Settings }) {
  const p = usePart('sending', s.sending), v = p.value, list = useGet<string[]>(s.keys.account ? '/domains' : null), domains = list.data ?? [];
  const why = !s.keys.account ? 'Save your Postmark account token above to choose a domain.' : list.error ? list.error.message : list.isPending ? 'Reading your domains...' : !domains.length ? 'No domain is verified in Postmark yet.' : '';
  return <>
    <Section title="Postmark" text="Sends your emails. Tokens are stored encrypted and never shown again." picture={art.post}><Keys hints={s.keys} names={{ server: 'Server token', account: 'Account token' }} /></Section>
    <Section title="Sending address" text="Your emails come from this address. Replies go to the email for replies in Business.">
      <label>Part before @<input value={v.local} onChange={(e) => p.set({ local: e.target.value })} maxLength={64} autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
      <label>Domain<select value={v.domain} disabled={!domains.length} onChange={(e) => p.set({ domain: e.target.value })}>{!v.domain && <option value="">Choose a domain</option>}{v.domain && !domains.includes(v.domain) && <option value={v.domain}>{v.domain}{list.data ? ' (not verified)' : ''}</option>}{domains.map((d) => <option key={d}>{d}</option>)}</select></label>
      <p className="mut c6">{why || (v.domain && !domains.includes(v.domain) ? `${v.domain} is not verified in Postmark, so no email can go out. Choose another domain.` : v.domain ? `Clients see ${nameOf(s)} (${v.local}@${v.domain}).` : 'Choose the domain your emails come from.')}</p>
      <SaveRow changed={p.changed('domain', 'local')} onSave={() => p.save('domain', 'local')} />
    </Section>
    <Section title="Sending time" text="The usual time for new scheduled and recurring invoices. You can change it on each invoice." picture={art.time}>
      <div><div className="lbl">Time zone</div><Picker<Zone> icon word="time zones" placeholder="Search a city or country time" value={`${zoneLabel(v.zone)} (${offset(v.zone)})`} load={findZones} onPick={(z) => p.set({ zone: z.id })} row={(z, q) => <><span className="tx"><b><Hit text={zoneLabel(z.id)} q={q} /></b><small>{z.name}</small></span><span className="st1">{offset(z.id)}</span></>} /></div>
      <label>Time<input type="time" required value={v.time} onChange={(e) => p.set({ time: e.target.value })} /></label>
      <SaveRow changed={p.changed('zone', 'time')} onSave={() => p.save('zone', 'time')} />
    </Section>
    <Section title="Writing help" text="Gemini 3.1 Flash-Lite helps you write emails. It never sends them." picture={art.ai}><Keys hints={s.keys} names={{ gemini: 'Gemini API key' }} /></Section>
  </>;
}

type Name = keyof KeyHints;
function Keys({ hints, names }: { hints: KeyHints; names: Partial<Record<Name, string>> }) {
  const k = usePart('keys', { server: '', account: '', gemini: '' }), [run, busy] = useBusy(), [answer, setAnswer] = useState<{ ok: boolean; message: string } | null>(null);
  const all = Object.keys(names) as Name[], typed = all.filter((n) => k.value[n].trim()), saved = all.filter((n) => hints[n]);
  // With nothing typed, the saved keys are tested again.
  const save = () => run(async () => { setAnswer(null); setAnswer(await api('/keys', { method: 'PUT', json: Object.fromEntries((typed.length ? typed : saved).map((n) => [n, k.value[n]])) })); k.undo(...typed); await refresh('/settings', '/domains'); });
  return <>
    {all.map((n) => <label key={n} className={all.length === 1 ? 'c6' : ''}>{names[n]}<input type="password" name={`${n}-key`} autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore value={k.value[n]} onChange={(e) => k.set({ [n]: e.target.value })} placeholder={hints[n] ? `Saved, ends in ${hints[n]}` : 'Paste it here'} /></label>)}
    <div className="row sv c6"><button type="button" className="btn p" disabled={busy || (!typed.length && !saved.length)} onClick={save}>{busy ? 'Testing...' : typed.length || !saved.length ? 'Save and test' : 'Test again'}</button>
      <span className="mut" role="status">{busy ? '' : typed.length ? 'Not saved yet' : saved.length ? '' : 'Paste it first'}</span></div>
    {answer && !busy && <p className={`c6 ${answer.ok ? 'good' : 'need'}`} role="status">{answer.message}</p>}
  </>;
}

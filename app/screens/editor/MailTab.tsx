import type { ReactNode } from 'react';
import { nameOf } from '../../../shared/defaults';
import { kindName } from '../../../shared/mail/texts';
import { mailValues, sameMail } from '../../../shared/mail/values';
import type { MailKind, PaperData, Settings } from '../../../shared/types';
import { HelpMeWrite } from '../../mail/HelpMeWrite';
import { MailEditor } from '../../mail/MailEditor';
import { MailPreview } from '../../mail/MailPreview';
import { ic } from '../../ui/icons';
import type { Draft, State } from './draft';
import { paperFor } from './paper';

const main: [MailKind, string][] = [['sent', 'When you send it'], ['paid', 'When it is paid'], ['cancelled', 'When you cancel it']], rare: MailKind[] = ['remind', 'part'];
/** The email in the address, or the one that goes out with the invoice. */
export function kindOf(asked: string, paid: boolean): MailKind { return paid ? (asked === 'cancelled' ? asked : 'pre') : asked in kindName && asked !== 'pre' ? (asked as MailKind) : 'sent'; }

export function MailTab({ draft, s, kind, paper, settings, none, onKind, back, onMail, end }: { draft: Draft; s: State; kind: MailKind; paper: PaperData; settings: Settings; none: boolean; onKind: (k: MailKind) => void; back: () => void; onMail: () => void; end: ReactNode }) {
  const foot = <div className="row steps"><button type="button" className="btn" onClick={back}>Back</button>{end}</div>;
  if (none) return <><h2 style={{ fontSize: 23 }}>No email for this one</h2><p style={{ margin: '8px 0 18px', maxWidth: 560 }}>When you finish, the invoice gets its number. You can then download the PDF or copy its link, and send it on WhatsApp or by hand. You can still email it later.</p>{draft.kind !== 'fix' && <button type="button" className="btn" onClick={onMail}>Send by email instead</button>}{foot}</>;
  const mail = s.edit.texts[kind], first = draft.v.firstTexts[kind], p = paperFor(kind, paper, settings.today), values = mailValues({ paper: p, kind, myName: nameOf(settings) }), change = (m: typeof mail) => draft.mail(kind, m), paid = !!s.edit.paidOn;
  return <>
    <div className="seg which" role="group" aria-label="Which email">{main.filter(([k]) => k !== 'paid' || !paid).map(([k, t]) => { const x = k === 'sent' && paid ? 'pre' : k; return <button type="button" key={k} aria-pressed={kind === x} onClick={() => onKind(k)}>{t}</button>; })}</div>
    {(rare.includes(kind) || kind === 'paid' || kind === 'cancelled') && <p className="mut" style={{ margin: '-8px 0 14px' }}>{kind === 'remind' ? 'Goes out only when you press Send reminder.' : kind === 'part' ? 'Goes out when you save a part payment. The amounts on the right are an example.' : 'You see this text again, and can still change it, before it goes out.'}</p>}
    <MailEditor key={kind} kind={kind} value={mail} values={values} onChange={change} />
    <HelpMeWrite kind={kind} value={mail} onChange={change} />
    <div className="row under">{!sameMail(mail, first) && <button type="button" className="btn" onClick={() => change(first)}>{ic.undo}Undo my changes</button>}
      {!paid && <span className="mut sp">Also saved with this invoice: {rare.map((k, i) => <span key={k}>{i > 0 && ', '}<button type="button" className="lnk" aria-pressed={kind === k} onClick={() => onKind(k)}>{kindName[k].toLowerCase()}</button></span>)}</span>}</div>
    {foot}
  </>;
}

/** The email on the right, and in the big preview. */
export function MailSide({ s, kind, paper, settings }: { s: State; kind: MailKind; paper: PaperData; settings: Settings }) {
  const p = paperFor(kind, paper, settings.today), who = (ids: string[]) => ids.flatMap((id) => s.known[id] ?? []), { to, cc, bcc } = s.edit.people, { sender } = s.edit.content;
  return <MailPreview kind={kind} mail={s.edit.texts[kind]} paper={p} values={mailValues({ paper: p, kind, myName: nameOf(settings) })} signature={settings.signature} from={{ name: sender.name || nameOf(settings), email: `${sender.local}@${settings.sending.domain || 'your domain'}` }} people={{ to: who(to), cc: who(cc), bcc: who(bcc) }} />;
}

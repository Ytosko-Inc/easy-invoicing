import { Navigate, useNavigate, useParams } from 'react-router';
import { defaultTexts, kindName } from '../../../shared/mail/texts';
import type { MailKind, Settings } from '../../../shared/types';
import { ic } from '../../ui/icons';
import { SaveRow } from '../../ui/ui';
import { same, usePart } from './draft';
import { MailEditor, MailPreview } from './standins';

const when: Record<MailKind, string> = { sent: 'Goes out with a new invoice.', pre: 'Goes out with an invoice you send as paid.', paid: 'Goes out when you mark an invoice as paid.', part: 'Goes out when you save a part payment.', remind: 'Goes out only when you press Send reminder.', cancelled: 'Goes out when you cancel an invoice.' };
export default function Texts({ s }: { s: Settings }) {
  const kind = (useParams().kind ?? 'sent') as MailKind, t = usePart('texts', s.texts), go = useNavigate(), first = defaultTexts[kind];
  if (!first) return <Navigate to="/settings/texts/sent" replace />;
  const mail = t.value[kind], changed = t.changed(kind);
  return <div className="tw"><div>
    <div className="chips2" role="group" aria-label="Emails">{(Object.keys(kindName) as MailKind[]).map((k) => <button type="button" key={k} className="chip" aria-pressed={k === kind} onClick={() => go(`/settings/texts/${k}`)}>{kindName[k]}{t.changed(k) && <> *<span className="vh"> (not saved yet)</span></>}</button>)}</div>
    <p className="mut" style={{ margin: '0 0 16px' }}>{when[kind]} New invoices start with this text. Invoices you already wrote keep theirs.</p>
    <MailEditor key={kind} kind={kind} value={mail} onChange={(m) => t.set({ [kind]: m })} />
    <div className="row" style={{ marginTop: 22 }}><SaveRow label="Save this text" changed={changed} onSave={() => t.save(kind)} extra={<>
      {changed && <button type="button" className="btn" onClick={() => t.undo(kind)}>{ic.undo}Undo my changes</button>}
      {!same(mail, first) && !same(s.texts[kind], first) && <button type="button" className="btn" onClick={() => t.set({ [kind]: first })}>Back to the first text</button>}
    </>} /></div>
  </div><div className="desk2"><MailPreview kind={kind} value={mail} settings={s} /></div></div>;
}

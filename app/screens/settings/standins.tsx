/** Small stand-ins until app/mail/* and shared/mail/* are joined. Replace them in Texts.tsx and Signature.tsx, then delete this file. */
import type { Mail, MailKind, Settings, Signature } from '../../../shared/types';

export function MailEditor({ value: m, onChange, kind }: { value: Mail; onChange: (m: Mail) => void; kind: MailKind }) {
  return <><div className="cmp" data-kind={kind}><label>Subject<input value={m.subject} onChange={(e) => onChange({ ...m, subject: e.target.value })} /></label><textarea aria-label="Message" value={m.body} onChange={(e) => onChange({ ...m, body: e.target.value })} /></div>
    <div className="row" style={{ marginTop: 14, gap: 22 }}>{([['frame', 'Design'], ['items', 'Items and total'], ['signature', 'Signature']] as const).map(([k, t]) => <label className="ck" key={k}><input type="checkbox" checked={m.show[k]} onChange={(e) => onChange({ ...m, show: { ...m.show, [k]: e.target.checked } })} />{t}</label>)}</div></>;
}
export function MailPreview({ value: m, settings: s }: { value: Mail; kind: MailKind; settings: Settings }) {
  return <div className="mail"><dl><dt>From</dt><dd>{s.profile.name} ({s.sending.local}@{s.sending.domain})</dd><dt>Subject</dt><dd><b>{m.subject}</b></dd></dl><iframe title="The email" className="mf" sandbox="" srcDoc={`<body style="font:15px/1.5 Arial;padding:12px 24px">${m.body}`} /></div>;
}
export function SignaturePreview({ value: g }: { value: Signature }) {
  const phones = g.phones.filter((p) => p.number), icons = g.icons.filter((i) => i.on && i.picture);
  return <div style={{ display: 'flex', gap: 18, font: '13px/1.6 Arial', flexWrap: 'wrap' }}>{g.picture && <img src={g.picture} width={88} height={88} alt="" />}
    <div><b style={{ fontSize: 18 }}>{g.name}</b><div className="mut">{g.line}</div>{g.email && <div>{g.email}</div>}{phones.map((p, i) => <div key={i}>{p.label} {p.number} {p.note}</div>)}<div>{[g.booking.url && g.booking.text, g.website.url && g.website.text].filter(Boolean).join(' | ')}</div>
      <div className="row">{icons.map((x, i) => <img key={i} src={x.picture} width={19} height={19} alt={x.name} />)}</div></div></div>;
}

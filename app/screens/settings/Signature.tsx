import type { Settings, Signature } from '../../../shared/types';
import { api } from '../../api';
import { ic } from '../../ui/icons';
import { SaveRow, choosePicture, useBusy } from '../../ui/ui';
import { usePart } from './draft';
import { signatureHtml } from '../../../shared/mail/signature';

const keys = ['name', 'line', 'email', 'picture', 'phones', 'booking', 'website', 'icons'] as const;
export default function SignatureTab({ s }: { s: Settings }) {
  const g = usePart('signature', s.signature), v = g.value, changed = g.changed(...keys), [run, busy] = useBusy();
  const text = (k: 'name' | 'line' | 'email', label: string, type = 'text') => <label className="c6">{label}<input type={type} value={v[k]} onChange={(e) => g.set({ [k]: e.target.value })} maxLength={120} autoComplete="off" /></label>;
  const cell = (label: string, value: string, onChange: (x: string) => void, placeholder = '') => <input className="fi" aria-label={label} placeholder={placeholder || label} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" />;
  // One row of a list: `phone(2, { note: 'calls only' })`. Without a change the row is taken out.
  const edit = <K extends 'phones' | 'icons'>(k: K) => (i: number, x?: Partial<Signature[K][number]>) => g.set({ [k]: x ? v[k].map((p, j) => (j === i ? { ...p, ...x } : p)) : v[k].filter((_, j) => j !== i) } as Partial<Signature>);
  const phone = edit('phones'), icon = edit('icons');
  const picture = () => run(async () => { const file = await choosePicture(264); if (file) g.set({ picture: (await api<{ url: string }>('/settings/picture', { file })).url }); });
  return <div className="tw sigform"><div>
    <div className="f">{text('name', 'Name')}{text('line', 'Line under the name')}{text('email', 'Email', 'email')}</div>
    <h2>Picture</h2><div className="row">{v.picture && <img src={v.picture} alt="" width={56} height={56} style={{ borderRadius: 8 }} />}<button type="button" className="btn" disabled={busy} onClick={picture}>{v.picture ? 'Change picture' : 'Upload a picture'}</button>{v.picture && <button type="button" className="btn d" onClick={() => g.set({ picture: '' })}>Remove</button>}</div>
    <h2>Phone numbers</h2>{v.phones.map((p, i) => <div className="ph" key={i}>{cell('Label', p.label, (label) => phone(i, { label }))}{cell('Number', p.number, (number) => phone(i, { number }), '+880')}{cell('Note', p.note, (note) => phone(i, { note }), 'Note (optional)')}<button type="button" className="ic" aria-label="Remove number" onClick={() => phone(i)}>{ic.x}</button></div>)}
    {v.phones.length < 6 && <button type="button" className="lnk" onClick={() => g.set({ phones: [...v.phones, { label: '', number: '', note: '' }] })}>Add number</button>}
    <h2>Links</h2>{([['booking', 'Booking', 'Book a call'], ['website', 'Website', 'www.example.com']] as const).map(([k, name, hint]) => <div className="ph two3" key={k}>{cell(`${name} text`, v[k].text, (t) => g.set({ [k]: { ...v[k], text: t } }), hint)}{cell(`${name} address`, v[k].url, (url) => g.set({ [k]: { ...v[k], url } }), 'https://')}</div>)}
    <h2>Icons</h2>{v.icons.map((x, i) => <div className="ph icons" key={i}><label className="ck"><input type="checkbox" checked={x.on} onChange={(e) => icon(i, { on: e.target.checked })} aria-label={`Show ${x.name || 'this icon'}`} />{x.picture ? <img src={x.picture} width={19} height={19} alt="" /> : <i />}</label>{cell('Name', x.name, (name) => icon(i, { name }))}{cell('Address', x.url, (url) => icon(i, { url }), 'Address, https://')}{cell('Picture address', x.picture, (p) => icon(i, { picture: p }), 'Picture address, https://')}<button type="button" className="ic" aria-label={`Remove ${x.name || 'this icon'}`} onClick={() => icon(i)}>{ic.x}</button></div>)}
    {v.icons.length < 12 && <button type="button" className="lnk" onClick={() => g.set({ icons: [...v.icons, { name: '', url: '', picture: '', on: true }] })}>Add icon</button>}
    <div className="row" style={{ marginTop: 28 }}><SaveRow label="Save signature" changed={changed} onSave={() => g.save(...keys)} extra={changed && <button type="button" className="btn" onClick={() => g.undo(...keys)}>{ic.undo}Undo my changes</button>} /></div>
  </div><div className="desk2"><div className="mail" style={{ padding: 28 }}><p style={{ marginBottom: 18 }}>Thank you,</p>{/* The builder escapes every value and checks every address. */}<div dangerouslySetInnerHTML={{ __html: signatureHtml(v, location.origin) }} className="sigbox" /></div>
    <p className="mut" style={{ marginTop: 16 }}>It goes at the end of every email from this app. The signature in your own email app stays as it is.</p></div></div>;
}

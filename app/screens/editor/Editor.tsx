import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { statusName, type Action } from '../../../shared/status';
import type { Method, PaperData, Settings } from '../../../shared/types';
import { useGet } from '../../api';
import { InvoiceView } from '../../invoice/InvoiceView';
import { fromLines, toLines } from '../../invoice/facts';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Dialog, Menu, Wait, oops, toast, useAddress, useBusy } from '../../ui/ui';
import { acts, isRed } from '../invoices/act';
import { useActs } from '../invoices/useActs';
import { ChooseOrg, ClientTab } from './Client';
import { Drawer, choose } from './Drawer';
import { Blank, Head, steps, type Step } from './Head';
import { ItemsTab } from './Items';
import { MailSide, MailTab, kindOf } from './MailTab';
import { Question, SendButton } from './Send';
import { editable, useDraft, type Draft } from './draft';
import { currencyOf, gapsOf, labelOf, paperOf } from './paper';
import './editor.css';

export default function Editor() {
  const { id = '' } = useParams(), { draft, error, retry } = useDraft(id), settings = useGet<Settings>('/settings'), methods = useGet<Method[]>('/methods').data;
  if (error) return <Wait of={{ isPending: false, error, refetch: retry }}>{null}</Wait>;
  if (!draft || !settings.data) return <Wait of={settings.error ? settings : { isPending: true, error: null, refetch: retry }}>{null}</Wait>;
  return editable(draft.v) ? <Page key={draft.v.id} draft={draft} settings={settings.data} methods={methods} /> : <Closed draft={draft} />;
}
function Closed({ draft: { v } }: { draft: Draft }) {
  useTitle(v.number); const paid = v.received > 0 && v.status !== 'paid';
  return <div className="none"><b className="sg">{v.number} can't be changed</b><p className="mut" style={{ margin: '6px 0 16px' }}>{paid ? 'There is money on it. Undo the payment first.' : `It is ${statusName[v.status].toLowerCase()}.`}</p><Link className="btn p" to={`/invoices/${v.number}`}>Open the invoice</Link></div>;
}

function Page({ draft, settings, methods }: { draft: Draft; settings: Settings; methods: Method[] | undefined }) {
  const s = draft.now(), { v, kind: way } = draft, a = useAddress(), go = useNavigate(), { state } = useLocation(), { id = '', tab } = useParams(), [asking, setAsking] = useState(false), [preview, setPreview] = useState(false), [pages, setPages] = useState(1), [act, busy] = useBusy(), does = useActs(() => go('/invoices')), work = useRef<HTMLDivElement>(null);
  const [fresh] = useState(!!(state as { fresh?: boolean } | null)?.fresh), title = way === 'fix' ? `Correct ${v.number}` : way === 'waiting' ? `Edit ${statusName[v.status].toLowerCase()}` : fresh ? 'New invoice' : 'Edit draft';
  useTitle(title);
  const paper = paperOf(draft, s, settings, methods), gaps = gapsOf(draft, s, settings, paper, methods), gap = gaps[0], changed = !!draft.changes(), currency = currencyOf(draft, s), kind = kindOf(a.get('email'), !!s.edit.paidOn), none = way === 'fix' ? v.noEmail : s.edit.mode === 'none';
  const done = Object.fromEntries(steps.map(([k]) => [k, !gaps.some((g) => g.step === k)])) as Record<Step, boolean>, at = steps.find(([k]) => k === tab)?.[0], choosing = !s.org || (at === 'client' && !!a.get('change') && way !== 'fix');
  const to = (t: Step) => go(`/invoices/${id}/edit/${t}`), seen = useRef(at);
  // After moving to another step the keyboard starts at its top.
  useEffect(() => { if (at && seen.current && seen.current !== at) { if (!work.current?.contains(document.activeElement)) work.current?.focus({ preventScroll: true }); scrollTo(0, 0); } seen.current = at; }, [at]);
  if (!at) return <Navigate to={`/invoices/${id}/edit/${steps.find(([k]) => !done[k])?.[0] ?? 'mail'}`} replace state={state} />;

  const plan = (open: boolean) => a.set({ settings: open ? 'open' : '' }, open), save = labelOf(draft, s) === 'Save changes';
  // New details of the client or of the owner's business are a reason to correct an invoice too.
  const shows = (p: PaperData) => [...fromLines(p), '', ...toLines(p), p.to.logo].join('\n'), news = way === 'fix' && shows(paper) !== shows(v.paper);
  const why = s.sign === 'clash' ? 'Choose which one to keep' : gap?.text ?? ((save || way === 'fix') && !changed && !news ? 'Nothing changed yet' : '');
  const press = () => { if (!save) return setAsking(true); void act(async () => { draft.tidy(); await draft.save(); toast('Changes saved'); }); };
  const start = (action: Action) => (changed ? toast('Save your changes first, then do this.') : does.start(action, [v])), mine = acts(v).filter(([k]) => k === 'early' || k === 'stop');
  const repeats = v.status === 'recurring' ? <Menu className="btn p" label="More for this recurring invoice" width={250} disabled={busy} button={ic.chev}>{(close) => mine.map(([k, icon, text]) => <button type="button" key={k} className={isRed(k) ? 'd' : ''} onClick={() => { close(); start(k); }}>{ic[icon]}{text}</button>)}</Menu> : undefined;
  const main = <SendButton draft={draft} s={s} settings={settings} why={why} busy={busy} onPress={press} onPlan={() => plan(true)} repeats={repeats} />;
  const fix = gap && (gap.to ? <Link className="lnk" to={gap.to}>{gap.text}</Link> : <button type="button" className="lnk" onClick={() => (gap.step === 'settings' ? plan(true) : to(gap.step))}>{gap.text}</button>);
  const side = at === 'mail' && !none && s.org ? <MailSide s={s} kind={kind} paper={paper} settings={settings} /> : s.org ? <><InvoiceView paper={paper} maxWidth={472} onPages={setPages} />{way === 'draft' && <p className="mut cap">The next number, given when it goes out</p>}</> : <Blank />;
  return <>
    <Head title={title} tight={way !== 'draft'} back={way === 'fix' ? `/invoices/${v.number}` : '/invoices'} at={at} done={done} onStep={to}>
      <span className="sign"><Sign draft={draft} changed={changed} />{fix && s.sign !== 'refused' ? <span title={gap?.text}>{fix}</span> : why && !gap && <span>{why}</span>}</span>
      <button type="button" className="btn" title="Invoice settings" disabled={!s.org} onClick={() => plan(true)}>{ic.cog}<span>Invoice settings</span></button><button type="button" className="btn" title="Preview" disabled={!s.org} onClick={() => setPreview(true)}>{ic.eye}<span>Preview</span></button>{main}</Head>
    {s.sign === 'clash' && <div className="need clash row" role="alert"><span>This invoice was changed in another tab or on another device. Which one do you want to keep?</span><span className="row sp"><button type="button" className="btn" onClick={() => void draft.settle(false).catch(oops)}>Use the other one</button><button type="button" className="btn p" onClick={() => void draft.settle(true).catch(oops)}>Keep this one</button></span></div>}
    <div className="sp2"><div className="work" ref={work} tabIndex={-1}>
      {choosing && at === 'client' ? <ChooseOrg onPick={async (org) => { if (org !== s.edit.orgId) await draft.changeOrg(org); a.set({ change: '', search: '', page: 1 }); }} onCancel={s.org ? () => a.set({ change: '', search: '', page: 1 }) : undefined} />
        : !s.org ? <div className="none"><b className="sg">Choose an organization first</b><p style={{ marginTop: 14 }}><button type="button" className="btn p" onClick={() => to('client')}>Choose an organization</button></p></div>
        : at === 'client' ? <ClientTab key={s.org.id} draft={draft} s={s} why={done.client ? '' : `${gaps.find((g) => g.step === 'client')!.text} first`} next={() => to('items')} onChange={() => a.set({ change: 'yes' }, true)} />
        : at === 'items' ? <ItemsTab draft={draft} s={s} currency={currency} back={() => to('client')} next={() => to('mail')} />
        : <MailTab draft={draft} s={s} kind={kind} paper={paper} settings={settings} none={none} onKind={(k) => a.set({ email: k === 'sent' || k === 'pre' ? '' : k })} back={() => to('items')} onMail={() => choose(draft, settings, way === 'waiting' ? v.mode : 'now', s.edit.paidOn)} end={<span className="row sp"><span className="mut">{fix ?? why}</span>{main}</span>} />}
    </div><div className="desk"><div className={`stick ${pages > 1 || at === 'mail' ? 'many' : ''}`}>{side}</div></div></div>
    {a.get('settings') && s.org && <Drawer draft={draft} s={s} settings={settings} methods={methods} paper={paper} onClose={() => plan(false)} />}
    {does.dialog}
    {asking && <Question draft={draft} s={s} settings={settings} currency={currency} onClose={() => setAsking(false)} />}
    {preview && <Dialog wide title="Preview with real data" onClose={() => setPreview(false)}><div className={`pv ${none ? 'one' : ''}`}>{!none && <MailSide s={s} kind={s.edit.paidOn ? 'pre' : 'sent'} paper={paper} settings={settings} />}<InvoiceView paper={paper} maxWidth={none ? 700 : 540} /></div></Dialog>}
    {s.sign === 'gone' && s.problem && <Dialog title="This invoice can't be saved here" onClose={() => go('/invoices')}><p style={{ maxWidth: 460, marginBottom: 20 }}>{s.problem}. Reload to see how it looks now.</p><button type="button" className="btn p" onClick={() => location.reload()}>Reload</button></Dialog>}
  </>;
}

/** A quiet line that says whether everything is saved. */
function Sign({ draft, changed }: { draft: Draft; changed: boolean }) {
  const { sign, problem } = draft.now(), auto = draft.kind === 'draft';
  if (sign === 'offline') return <b className="bad" role="status" title={problem}>{auto ? 'Not saved, trying again' : 'Not saved'}</b>;
  if (sign === 'clash') return <b className="bad" role="status">Not saved</b>;
  if (sign === 'refused') return <b className="bad" role="alert">{problem}</b>;
  if (!auto && changed) return <span role="status">{draft.kind === 'fix' ? 'Not sent yet.' : 'Not saved yet.'} <button type="button" className="lnk" onClick={() => draft.reset()}>Undo all</button></span>;
  if (!auto) return null;
  return <span role="status" className={sign === 'saved' ? 'ok' : ''}>{sign === 'saved' ? <>{ic.check}Saved</> : 'Saving...'}</span>;
}

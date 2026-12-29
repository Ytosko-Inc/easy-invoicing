import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { mailHtml, mailSubject, type MailData } from '../../shared/mail/html';
import type { Person } from '../../shared/types';
import { ic } from '../ui/icons';
import { Dialog } from '../ui/ui';
import './mail.css';

/** Shows an email exactly as it is sent. The sandbox allows no scripts; links open in a new tab. */
function Frame({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const fit = useCallback(() => { const f = ref.current, h = f?.contentDocument?.documentElement?.offsetHeight; if (h) f!.style.height = `${h}px`; }, []);
  // Writing into the frame, not `srcdoc`, so it doesn't blink with every letter.
  const draw = useCallback(() => { const d = ref.current?.contentDocument; if (!d) return; d.open(); d.write(html.replace('<head>', '<head><base target="_blank"><style>html{overflow-y:hidden}</style>')); d.close(); fit(); }, [html, fit]);
  useEffect(draw, [draw]);
  useEffect(() => { if (typeof ResizeObserver === 'undefined') return; let width = 0; const o = new ResizeObserver(([e]) => { if (e && e.contentRect.width !== width) { width = e.contentRect.width; fit(); } }); o.observe(ref.current!); return () => o.disconnect(); }, [fit]);
  return <iframe ref={ref} title={title} className="mf" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" onLoad={() => { if (ref.current?.contentDocument?.body?.firstElementChild) fit(); else draw(); }} />;
}
const names = (p: Person[]) => { const n = p.map((x) => (x.name ? `${x.name} (${x.email})` : x.email)); return n.length > 4 ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more` : n.join(', '); };

/**
 * What the client gets: who it is from and to, the subject, the real email and the attached PDF.
 *
 *   <MailPreview mail={mail} kind="sent" paper={forClient(invoice.paper, invoice.overdueShown)} values={values} signature={settings.signature}
 *     from={{ name: content.sender.name, email: `${content.sender.local}@${settings.sending.domain}` }} people={{ to, cc, bcc }} />
 *
 * `paper` and `values` are the same ones as for `mailValues`. Leave `people` out where there is no client, as in Settings.
 */
export function MailPreview({ from, people, ...data }: Omit<MailData, 'appUrl'> & { from: { name: string; email: string }; people?: { to: Person[]; cc: Person[]; bcc: Person[] } }) {
  const [big, setBig] = useState(false), { mail, kind, paper, values, signature } = data;
  const made = useMemo(() => mailHtml({ mail, kind, paper, values, signature, appUrl: location.origin }), [mail, kind, paper, values, signature]), html = useDeferredValue(made);
  return <div className="mail">
    <dl><dt>From</dt><dd>{from.email ? `${from.name} (${from.email})` : from.name}</dd>
      {people && ([['To', people.to], ['Cc', people.cc], ['Bcc', people.bcc]] as const).map(([t, p]) => p.length > 0 && <div key={t} style={{ display: 'contents' }}><dt>{t}</dt><dd title={p.length > 4 ? p.map((x) => x.email).join(', ') : undefined}>{names(p)}</dd></div>)}
      <dt>Subject</dt><dd><b>{mailSubject(mail, values) || <span className="mut">No subject yet</span>}</b></dd></dl>
    <Frame html={html} title="The email" />
    <div className="mfoot"><span className="att">{ic.clip}{paper.number || 'Invoice'}.pdf</span><button type="button" className="lnk" onClick={() => setBig(true)}>See it full size</button></div>
    {big && <Dialog wide title="What your client gets" onClose={() => setBig(false)}><div className="fz"><div><b>On a computer</b><div className="fzw"><Frame html={html} title="Email on a computer" /></div></div><div><b>On a phone</b><Frame html={html} title="Email on a phone" /></div></div></Dialog>}
  </div>;
}

import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type Ref } from 'react';
import { brand } from '../../brand';
import { clean, esc, plain, pretty, safeLink, tidy } from '../../shared/mail/clean';
import { fieldNames, isField, kindFields, mailProblem, type Field, type Values } from '../../shared/mail/values';
import type { Mail, MailKind, MailShow } from '../../shared/types';
import { Seg } from '../ui/ui';
import { ic } from '../ui/icons';
import './mail.css';

/** An invisible letter beside a label, because browsers can't put the caret between a locked piece and the edge of a line. `read` takes it out. */
const gap = '\u200b', label = (k: Field) => `${gap}<span class="vr" data-v="${k}">${fieldNames[k]}</span>${gap}`;
/** {{person}} becomes a label that is one piece: it can be removed, but not misspelled. Links keep their {{link}}. */
const show = (html: string) => html.replace(/<[^>]*>|[^<]+/g, (x) => (x[0] === '<' ? x : x.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => (isField(k) ? label(k) : all))));
/** Labels are locked after they are in place: Chrome breaks the paragraph when it inserts something that is already locked. */
const lock = (el: HTMLElement) => { for (const v of el.querySelectorAll<HTMLElement>('[data-v]:not([contenteditable])')) v.setAttribute('contenteditable', 'false'); };
/** Backspace and Delete beside a label remove the label with its invisible letters in one press. */
function eat(e: KeyboardEvent<HTMLElement>) {
  const s = getSelection(), n = s?.anchorNode, at = s?.anchorOffset ?? 0, before = e.key === 'Backspace';
  if ((!before && e.key !== 'Delete') || !s?.isCollapsed || !(n instanceof Text) || (before ? n.data.slice(0, at) : n.data.slice(at)).replace(/\u200b/g, '')) return;
  const v = before ? n.previousSibling : n.nextSibling; if (!(v instanceof HTMLElement) || !v.dataset.v) return;
  const r = document.createRange(), far = before ? v.previousSibling : v.nextSibling, near = far instanceof Text && far.data[before ? far.length - 1 : 0] === gap;
  if (before) { if (near) r.setStart(far, far.length - 1); else r.setStartBefore(v); r.setEnd(n, at); } else { r.setStart(n, at); if (near) r.setEnd(far, 1); else r.setEndAfter(v); }
  s.removeAllRanges(); s.addRange(r); e.preventDefault(); run('delete');
}
function read(el: HTMLElement, line: boolean) {
  const c = el.cloneNode(true) as HTMLElement;
  for (const v of c.querySelectorAll<HTMLElement>('[data-v]')) v.replaceWith(`{{${v.dataset.v}}}`);
  if (line) return c.textContent!.replace(/\u200b/g, '').replace(/\s+/g, ' ');
  // With `white-space: break-spaces` Chrome writes a line break as a newline; the last one of a block is only there to hold the caret.
  const h = tidy(clean(c.innerHTML.replace(/\u200b/g, '').replace(/\n(?=<\/(?:p|div|li|h[1-4]|blockquote|td)>|$)/g, '').replace(/\n/g, '<br>'))).replace(/<p><\/p>/g, '');
  return plain(h) || h.includes('<img') ? h : '';
}
const run = (command: string, value?: string) => document.execCommand(command, false, value);
/** Is the caret right after a word? Then a label needs a space first. */
function tight() {
  const r = getSelection()!.getRangeAt(0).cloneRange(), n = r.startContainer, box = (n instanceof Element ? n : n.parentElement!).closest('p,li,h1,h2,h3,h4,td,div')!;
  r.collapse(true); r.setStart(box, 0); return /[\p{L}\p{M}\p{N}.,;:!?)]\u200b?$/u.test(r.toString());
}
const inside = (el: HTMLElement | null) => { const s = getSelection(); return !!el && !!s?.rangeCount && el.contains(s.getRangeAt(0).commonAncestorContainer); };

/**
 * A place to write in. React sets its content only when the text changes from outside, never while typing, so the caret stays,
 * Ctrl+Z works, and keyboards that build letters (Bangla and others) are not disturbed.
 */
function Words({ value, onChange, line = false, ref, ...a }: { value: string; onChange: (v: string) => void; line?: boolean; ref: Ref<HTMLDivElement>; 'aria-label': string; className?: string }) {
  const box = useRef<HTMLDivElement>(null), last = useRef<string | null>(null), pasting = useRef(false);
  useLayoutEffect(() => { if (value !== last.current) { last.current = value; box.current!.innerHTML = show(line ? esc(value) : tidy(clean(value))); lock(box.current!); } }, [value, line]);
  const changed = () => { if (pasting.current) return; lock(box.current!); const v = read(box.current!, line); if (v !== last.current) { last.current = v; onChange(v); } };
  /** Only the words are pasted. Line by line, the way typing does it, so the paragraph stays whole and Ctrl+Z takes it back. */
  const paste = (e: ClipboardEvent) => {
    e.preventDefault(); const t = e.clipboardData.getData('text/plain').slice(0, 60_000).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, ''); pasting.current = true;
    for (const x of (line ? t.replace(/\s+/g, ' ') : t).split(/(\n\s*\n|\n|\{\{\s*\w+\s*\}\})/)) {
      const k = /^\{\{\s*(\w+)/.exec(x)?.[1];
      if (x[0] === '\n') run(x === '\n' ? 'insertLineBreak' : 'insertParagraph'); else if (k && isField(k)) run('insertHTML', label(k)); else if (x) run('insertText', x);
    }
    pasting.current = false; changed();
  };
  const start = () => { run('defaultParagraphSeparator', 'p'); run('styleWithCSS', 'false'); if (!line && !box.current!.firstChild) run('formatBlock', 'p'); };
  return <div {...a} ref={(el) => { box.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el; }} contentEditable suppressContentEditableWarning role="textbox" aria-multiline={!line} spellCheck
    onInput={changed} onFocus={start} onPaste={paste} onDrop={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (line && e.key === 'Enter') e.preventDefault(); else if (!e.ctrlKey && !e.metaKey && !e.altKey) eat(e); }} />;
}

/** The message as HTML. What is saved is always clean; the box shows what was typed until you leave it. */
function Code({ value, onChange, ref }: { value: string; onChange: (v: string) => void; ref: Ref<HTMLTextAreaElement> }) {
  const [text, setText] = useState(() => pretty(clean(value))), [cut, setCut] = useState(false), last = useRef(value);
  useEffect(() => { if (value !== last.current) { last.current = value; setText(pretty(clean(value))); } }, [value]);
  const type = (t: string) => { setText(t); setCut(false); const v = tidy(clean(t)); if (v !== last.current) { last.current = v; onChange(v); } };
  return <>
    <textarea ref={ref} className="code" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Message HTML" value={text} onChange={(e) => type(e.target.value)} onBlur={() => { const v = clean(text); if (tidy(v) !== tidy(text)) { setText(pretty(v)); setCut(true); } }} />
    {cut && <p className="mut cut" role="status">The code was tidied up. Anything that isn't safe in an email was taken out.</p>}
  </>;
}

const switches: [keyof MailShow, string][] = [['frame', `${brand.name} design`], ['items', 'Items and total'], ['signature', 'Signature']];
/**
 * Writes one email: subject, message and three switches. It keeps nothing itself, so the parent has the text:
 *
 *   const [mail, setMail] = useState(invoice.texts.sent);
 *   const values = mailValues({ paper: invoice.paper, kind: 'sent', myName: settings.profile.name });
 *   <MailEditor value={mail} onChange={setMail} kind="sent" values={values} />
 *   <HelpMeWrite value={mail} onChange={setMail} kind="sent" />
 *
 * `mail.body` is always clean HTML. Under the text it says what stops this email from being sent (`mailProblem`). To show another
 * email in the same place, pass another `value` and `kind`; give it a `key` as well when Ctrl+Z must not reach the email before.
 */
export function MailEditor({ value, onChange, kind, values }: { value: Mail; onChange: (m: Mail) => void; kind: MailKind; values: Values }) {
  const [html, setHtml] = useState(false), [link, setLink] = useState<{ url: string; old: HTMLAnchorElement | null; bad?: boolean } | null>(null), [on, setOn] = useState('');
  const subject = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), code = useRef<HTMLTextAreaElement>(null), caret = useRef<{ el: HTMLElement; range: Range } | null>(null), now = useRef(value);
  now.current = value;
  const change = (x: Partial<Mail>) => { now.current = { ...now.current, ...x }; onChange(now.current); };
  const problem = mailProblem(value, values);

  useEffect(() => {
    const moved = () => {
      const el = [subject.current, body.current].find(inside); if (!el) return;
      caret.current = { el, range: getSelection()!.getRangeAt(0).cloneRange() };
      setOn(el === body.current ? ['bold', 'italic', 'insertUnorderedList'].filter((c) => document.queryCommandState(c)).join(' ') : '');
    };
    document.addEventListener('selectionchange', moved); return () => document.removeEventListener('selectionchange', moved);
  }, []);
  /** Goes back to where the caret was, or to the end of the message. */
  const back = (only?: HTMLElement | null) => {
    const c = caret.current, ok = c && c.el.isConnected && c.el.contains(c.range.commonAncestorContainer) && (!only || c.el === only), el = ok ? c.el : body.current!, r = ok ? c.range.cloneRange() : document.createRange();
    if (!ok) { r.selectNodeContents(el.lastElementChild ?? el); r.collapse(false); }
    if (document.activeElement !== el || !inside(el)) { el.focus(); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); }
  };
  const format = (command: string) => { back(body.current); run(command); };
  const insert = (k: Field) => { if (html) { code.current!.focus(); run('insertText', `{{${k}}}`); } else { back(); if (tight()) run('insertText', ' '); run('insertHTML', label(k)); } };
  const openLink = () => { back(body.current); const at = getSelection()!.anchorNode, old = (at instanceof Element ? at : at?.parentElement)?.closest('a') ?? null; setLink({ url: old?.getAttribute('href') ?? '', old }); };
  const setAddress = (typed: string) => {
    const t = typed.trim(), url = safeLink(/^([a-z][a-z\d+.-]*:|\{\{)/i.test(t) ? t : t.includes('@') ? `mailto:${t}` : `https://${t}`);
    if (!url || !/[.@:{]/.test(t)) return setLink((l) => l && { ...l, url: typed, bad: true });
    const old = link?.old; back(body.current); if (old?.isConnected) getSelection()!.selectAllChildren(old);
    if (getSelection()!.isCollapsed) run('insertHTML', `<a href="${esc(url)}">${url === '{{link}}' ? 'Open the invoice' : esc(url.replace(/^(https:\/\/|mailto:|tel:)/i, ''))}</a>`); else run('createLink', url);
    setLink(null);
  };
  const unlink = () => { const old = link?.old; back(body.current); if (old?.isConnected) getSelection()!.selectAllChildren(old); run('unlink'); setLink(null); };
  const tool = (command: string, name: string, icon: React.ReactNode) => <button type="button" className="ic" aria-label={name} title={name} aria-pressed={on.split(' ').includes(command)} onClick={() => format(command)}>{icon}</button>;

  return <div className="med">
    {/* Buttons must not take the focus: the caret stays where it is. */}
    <div className="cmp" onMouseDown={(e) => { if ((e.target as Element).closest('.tb button, .ft button')) e.preventDefault(); }} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && !html && inside(body.current)) { e.preventDefault(); openLink(); } }}>
      <div className="sbj"><span aria-hidden="true">Subject</span><Words ref={subject} line aria-label="Subject" value={value.subject} onChange={(v) => change({ subject: v })} /></div>
      <div className="tb">
        {html ? <span className="mut">Edit the HTML of the message</span> : <>{tool('bold', 'Bold', <b>B</b>)}{tool('italic', 'Italic', <i>I</i>)}{tool('insertUnorderedList', 'List', ic.list)}<button type="button" className="ic" aria-label="Add a link" title="Add a link" aria-expanded={!!link} onClick={() => (link ? setLink(null) : openLink())}>{ic.link}</button></>}
        <span className="sp"><Seg label="How to write" value={html ? 'html' : 'normal'} onChange={(v) => { setHtml(v === 'html'); setLink(null); caret.current = null; }} options={[['normal', 'Normal'], ['html', 'HTML']]} /></span>
      </div>
      {link && <div className="lk" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLink(null); back(body.current); } if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); setAddress(link.url); } }}>
        <input className="fi" autoFocus aria-label="Link address" aria-invalid={link.bad} placeholder="https://example.com" autoComplete="off" spellCheck={false} value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value, bad: false })} />
        <button type="button" className="btn p" disabled={!link.url.trim()} onClick={() => setAddress(link.url)}>{link.old ? 'Change link' : 'Add link'}</button>
        {link.old ? <button type="button" className="btn" onClick={unlink}>Remove link</button> : <button type="button" className="btn" onClick={() => setAddress('{{link}}')}>Link to the invoice</button>}
        {link.bad && <p className="mut" role="alert">Write a web address, an email address, or tel: and a number.</p>}
      </div>}
      {html ? <Code ref={code} value={value.body} onChange={(v) => change({ body: v })} /> : <Words ref={body} aria-label="Message" className="edb" value={value.body} onChange={(v) => change({ body: v })} />}
      <div className="ft"><span className="mut">Fills in by itself:</span>{kindFields[kind].filter((k) => values[k] !== undefined).map((k) => <button type="button" className="chip" key={k} title={values[k]} onClick={() => insert(k)}>{html ? `{{${k}}}` : fieldNames[k]}</button>)}</div>
    </div>
    <div role="status">{problem && <div className="need">{problem}</div>}</div>
    <div className="row sw">{switches.map(([k, t]) => <label className="ck" key={k}><input type="checkbox" checked={value.show[k]} onChange={(e) => change({ show: { ...now.current.show, [k]: e.target.checked } })} />{t}</label>)}</div>
  </div>;
}

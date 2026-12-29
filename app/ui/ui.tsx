import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import { ownFirst, sites } from '../../shared/banks';
import { statusName, statusNote } from '../../shared/status';
import type { InvoiceRow, Method, Org, Status } from '../../shared/types';
import { config } from '../session';
import { ic } from './icons';

/* ---------- small message at the bottom ---------- */
let message = '', shown = false, timer = 0;
const listeners = new Set<() => void>(), tell = () => listeners.forEach((f) => f());
export function toast(text: string) { message = text; shown = true; tell(); clearTimeout(timer); timer = window.setTimeout(() => { shown = false; tell(); }, Math.max(2800, text.length * 60)); }
/** For catch: shows the error's own sentence. */
export const oops = (e: unknown) => toast(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
/** Shown in the browser's top layer, so it stays above an open dialog and stays when that dialog closes. */
export function Toast() {
  const s = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => `${shown ? 1 : 0}${message}`), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = ref.current!; if (s[0] === '1') { t.hidePopover?.(); t.showPopover?.(); } }, [s]);
  return <div id="toast" ref={ref} popover="manual" role="status" className={s[0] === '1' ? 'on' : ''}>{s.slice(1)}</div>;
}

/* ---------- dialog and menu ---------- */
export function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return createPortal(<dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby={id} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="dh"><h2 id={id}>{title}</h2><button type="button" className="btn" onClick={onClose}>Close</button></div><div className="db">{children}</div>
  </dialog>, document.body);
}
/** A button with a small menu. Children get `close`. Arrow keys move, Esc closes. */
export function Menu({ button, label, className = 'ic', width, disabled, children }: { button: ReactNode; label: string; className?: string; width?: number; disabled?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false), [up, setUp] = useState(false), ref = useRef<HTMLSpanElement>(null), close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const box = ref.current!.querySelector<HTMLElement>('.menu')!; setUp(box.getBoundingClientRect().bottom > innerHeight - 8 && ref.current!.getBoundingClientRect().top > box.offsetHeight); box.querySelector<HTMLElement>('button,a')?.focus({ preventScroll: true });
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener('pointerdown', out); return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); ref.current?.querySelector('button')?.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const all = [...ref.current!.querySelectorAll<HTMLElement>('.menu button:not([disabled]),.menu a')], i = all.indexOf(document.activeElement as HTMLElement); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); }
  };
  return <span className="pop" ref={ref} onKeyDown={open ? keys : undefined} onClick={(e) => e.stopPropagation()}>
    <button type="button" className={className} aria-label={label} aria-haspopup="true" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{button}</button>
    {open && <div className="menu" style={{ width, ...(up ? { top: 'auto', bottom: 40 } : {}) }}>{children(close)}</div>}
  </span>;
}

/* ---------- choices ---------- */
export function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, ReactNode][]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([k, t]) => <button type="button" key={k} aria-pressed={k === value} onClick={() => onChange(k)}>{t}</button>)}</div>;
}
export function Arrows({ onStep, low }: { onStep: (by: 1 | -1) => void; low?: boolean }) {
  return <span className="ar"><button type="button" tabIndex={-1} aria-label="One more" onClick={() => onStep(1)}>{ic.up}</button><button type="button" tabIndex={-1} aria-label="One less" disabled={low} onClick={() => onStep(-1)}>{ic.chev}</button></span>;
}

/* ---------- search and pages, kept in the address ---------- */
/** Reads and writes values in the address. Setting a value to '' removes it. A new page number can be undone with Back; typing can't. */
export function useAddress() {
  const [params, setParams] = useSearchParams();
  return {
    get: (k: string) => params.get(k) ?? '', page: Math.max(1, parseInt(params.get('page') ?? '') || 1),
    set: (o: Record<string, string | number | null>, push = false) => setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(o)) if (v === '' || v === null || (k === 'page' && v === 1)) n.delete(k); else n.set(k, String(v)); return n; }, { replace: !push, preventScrollReset: true }),
  };
}
/** Search box tied to ?search=. Searching starts at page 1; clearing it goes back to the page you were on. */
export function SearchBox({ placeholder, name = 'search' }: { placeholder: string; name?: string }) {
  const a = useAddress(), now = a.get('search'), [text, setText] = useState(now), before = useRef(1), wait = useRef(0), typed = useRef(now);
  useEffect(() => { if (now !== typed.current) { typed.current = now; setText(now); } }, [now]);
  const change = (v: string) => { setText(v); clearTimeout(wait.current); wait.current = window.setTimeout(() => { const q = v.trim(); if (!typed.current && q) before.current = a.page; typed.current = q; a.set({ search: q, page: q ? 1 : before.current }); }, 180); };
  return <label className="srch">{ic.search}<input type="search" name={`search-${name}`} value={text} onChange={(e) => change(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" /></label>;
}
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  if (total <= size) return null;
  return <nav className="pgn2" aria-label="Pages"><span className="mut">{(page - 1) * size + 1} to {Math.min(total, page * size)} of {total.toLocaleString('en-US')}</span><div className="row"><button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><button type="button" className="btn" disabled={page * size >= total} onClick={() => onPage(page + 1)}>Next</button></div></nav>;
}
/** Marks the words that were searched for. */
export function Hit({ text, q }: { text: string; q: string }) {
  const w = q.trim().split(/\s+/).filter(Boolean); if (!w.length) return text;
  return text.split(new RegExp(`(${w.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x));
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="none"><b className="sg">{title}</b>{children && <p className="mut">{children}</p>}</div>;
export const Loading = () => <div className="spin" role="status" aria-label="Loading" />;
/** What to show while a page loads or when it can't. */
export function Wait({ of: q, children }: { of: { isPending: boolean; error: Error | null; data?: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (q.isPending) return <Loading />;
  // A failed refresh in the background keeps the page, and what is being typed in it.
  if (q.error && !q.data) return <div className="none"><b className="sg">{q.error.message}</b><p><button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => q.refetch()}>Try again</button></p></div>;
  return children;
}

/* ---------- people, logos, status ---------- */
const colors = ['#0F766E', '#7C3AED', '#B45309', '#1D4ED8', '#BE185D', '#15803D'], pick = (n: string) => colors[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % colors.length]!;
const initials = (n: string, max: number) => n.split(/[ -]+/).filter(Boolean).map((w) => w[0]).slice(0, max).join('').toUpperCase();
export function Avatar({ name, picture, size = 38 }: { name: string; picture?: string | null; size?: number }) {
  if (picture) return <img className="av" src={picture} alt="" width={size} height={size} style={{ objectFit: 'cover' }} />;
  return <span className="av" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.max(11, size * 0.36), background: pick(name || '?') }}>{initials(name || '?', 2)}</span>;
}
/** The organization's logo in a square. A very wide logo can't be read that small, so then its first letters show. */
export function OrgLogo({ org, size = 40 }: { org: Pick<Org, 'name' | 'logo'> | null; size?: number }) {
  const [wide, setWide] = useState<string | null>(null), logo = org?.logo;
  if (logo && wide !== logo) return <img className="tl1" src={logo} alt="" width={size} height={size} style={{ objectFit: 'contain', padding: size * 0.1 }} onError={() => setWide(logo)} onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth > i.naturalHeight * 2) setWide(logo); }} />;
  return <span className="tl1" aria-hidden="true" style={{ width: size, height: size, border: 0, color: '#fff', background: pick(org?.name || '?'), font: `600 ${size * 0.36}px SG` }}>{initials(org?.name || '?', 2)}</span>;
}
export const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Where a bank or wallet logo can come from, best first: Brandfetch's own link (their rules: never copied or stored) and our square picture. */
export function logoSources(name: string, size: number) {
  const site = Object.hasOwn(sites, name) && sites[name], px = size * 3, own = `/banks/${slug(name)}.webp?v=2`; // raise ?v= after changing a picture: browsers keep it for a week
  if (!config.brandfetchId || !site) return [own];
  const theirs = `https://cdn.brandfetch.io/domain/${site}/w/${px}/h/${px}/fallback/404/icon?c=${encodeURIComponent(config.brandfetchId)}`;
  return ownFirst.includes(name) ? [own, theirs] : [theirs, own];
}
/** When no source has a logo, the first letters show. */
export function MethodLogo({ method, size = 44 }: { method: Pick<Method, 'name' | 'type'>; size?: number }) {
  const [failed, setFailed] = useState({ name: '', count: 0 }), cash = method.type === 'cash', n = failed.name === method.name ? failed.count : 0, src = cash ? undefined : logoSources(method.name, size)[n];
  // Brandfetch answers only when it can see which site is asking; the app itself sends that to nobody else.
  if (src) return <img key={src} className="tl1" src={src} alt="" width={size} height={size} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" onError={() => setFailed({ name: method.name, count: n + 1 })} />;
  return <span className="tl1" aria-hidden="true" style={{ width: size, height: size, border: 0, color: '#fff', background: cash ? '#0284C7' : '#0F172A', font: `600 ${size * (cash ? 0.5 : 0.32)}px SG` }}>{cash ? '৳' : initials(method.name.replace(/ Bank.*/, ''), 3)}</span>;
}
export const Tag = ({ status }: { status: Status }) => <span className={`tag t-${status}`}>{statusName[status]}</span>;
export function StatusLine({ v, today, next }: { v: Parameters<typeof statusNote>[0] & Pick<InvoiceRow, 'status'>; today: string; next?: string | null }) {
  const n = statusNote(v, today, next); return <span className="stt"><Tag status={v.status} />{n.text && <span className="mut" style={n.bad ? { color: '#B80000', fontWeight: 600 } : undefined}>{n.text}</span>}</span>;
}

/* ---------- saving a section ---------- */
/** Save button for one section: off until something changes. */
export function SaveRow({ changed, onSave, label = 'Save', extra }: { changed: boolean; onSave: () => Promise<unknown>; label?: string; extra?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await onSave(); toast('Saved'); } catch (e) { oops(e); } setBusy(false); };
  return <div className="row sv c6"><button type="button" className="btn p" disabled={!changed || busy} onClick={save}>{busy ? 'Saving...' : label}</button>{extra}<span className="mut" role="status">{changed && !busy ? 'Not saved yet' : ''}</span></div>;
}
/** Runs something once at a time and shows its error. `const [go, busy] = useBusy()` */
export function useBusy() {
  const [busy, setBusy] = useState(false), on = useRef(false);
  return [async (f: () => Promise<unknown>) => { if (on.current) return; on.current = true; setBusy(true); try { await f(); } catch (e) { oops(e); } on.current = false; setBusy(false); }, busy] as const;
}
/** Opens the file picker and returns a picture, at most 2 MB. With `square` it is cut and made small. */
export async function choosePicture(square?: number): Promise<Blob | null> {
  const file = await new Promise<File | null>((done) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/webp,image/svg+xml'; i.onchange = () => done(i.files?.[0] ?? null); i.oncancel = () => done(null); i.click(); });
  if (!file) return null;
  if (!square && file.type === 'image/svg+xml') return file;
  const img = new Image(), url = URL.createObjectURL(file);
  try {
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('This file is not a picture')); img.src = url; });
    const w = img.naturalWidth || 300, h = img.naturalHeight || 300, c = document.createElement('canvas'), x = c.getContext('2d')!;
    if (square) { const s = Math.min(w, h); c.width = c.height = square; x.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, square, square); }
    else { const k = Math.min(1, 800 / w, 400 / h); c.width = Math.round(w * k); c.height = Math.round(h * k); x.drawImage(img, 0, 0, c.width, c.height); }
    return await new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('This file is not a picture'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

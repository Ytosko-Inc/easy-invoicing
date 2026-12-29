import { useEffect, useState, useSyncExternalStore } from 'react';
import { emptyContent } from '../../../shared/defaults';
import { totals } from '../../../shared/money';
import { most, written } from '../../../shared/ready';
import { can } from '../../../shared/status';
import type { Content, Currency, Day, InvoiceToEdit, Line, MailKind, Mode, Org, Page, People, Person, Schedule, Texts } from '../../../shared/types';
import { ApiError, api, refresh } from '../../api';
import { same } from '../settings/draft';

/** A line with a name of its own, so typing and moving never mix up two rows. `fresh`: typed by hand, not from the saved items. */
export type Row = Line & { key: string; fresh?: boolean };
export type Edit = { orgId: string | null; people: People; content: Omit<Content, 'lines'> & { lines: Row[] }; texts: Texts; mode: Mode; schedule: Schedule | null; paidOn: Day | null };
/** draft: saves by itself. waiting: scheduled or recurring, saves with "Save changes". fix: "Correct and send again", saved only by sending. */
export type Kind = 'draft' | 'waiting' | 'fix';
export type Sign = 'saved' | 'typing' | 'saving' | 'offline' | 'refused' | 'clash' | 'gone';
export type State = { edit: Edit; org: Org | null; known: Record<string, Person>; sign: Sign; problem: string; /** Prices were typed in this currency, but the organization has another one. */ priced: Currency | null };
type Changes = Partial<Omit<Edit, 'texts'> & { texts: Partial<Texts> }>;
type Copy = { base: string; edit: Changes; org: Org | null; known: Record<string, Person> };

let count = 0;
export const newRow = (x: Partial<Line> = {}, fresh = true): Row => ({ ...emptyContent().lines[0]!, ...x, key: `${Date.now()}-${count++}`, fresh });
const editOf = (v: InvoiceToEdit): Edit => ({ orgId: v.org?.id ?? null, people: v.people, content: { ...v.content, lines: v.content.lines.map((l) => newRow({ ...l, details: l.details.length ? l.details : [''] }, false)) }, texts: v.texts, mode: v.mode, schedule: v.schedule, paidOn: v.paidFirst });
const parts = ['orgId', 'people', 'content', 'texts', 'mode', 'schedule', 'paidOn'] as const;
/** The way the server keeps it: without row keys and spaces around words. */
const bare = (x: unknown): unknown => (typeof x === 'string' ? x.trim() : Array.isArray(x) ? x.map(bare) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'key' && k !== 'fresh').map(([k, v]) => [k, bare(v)])) : x);

export class Draft {
  state: State; kind: Kind;
  private base: Edit; private at: string; private tried: Changes | null = null; private other: InvoiceToEdit | null = null;
  private busy: Promise<unknown> | null = null; private timer = 0; private wait = 5000; private watchers = new Set<() => void>();

  constructor(public v: InvoiceToEdit) {
    this.kind = v.status === 'draft' ? 'draft' : v.status === 'scheduled' || v.status === 'recurring' ? 'waiting' : 'fix';
    this.at = v.updatedAt; this.base = editOf(v);
    this.state = { edit: this.base, org: v.org, known: Object.fromEntries(v.chosen.map((p) => [p.id, p])), sign: 'saved', problem: '', priced: this.otherCurrency(v.org) };
    const c = this.copy(); if (!c) return;
    this.at = c.base; const { texts, ...rest } = c.edit;
    this.state = { ...this.state, edit: { ...this.base, ...rest, texts: { ...this.base.texts, ...texts } }, org: c.org, known: { ...this.state.known, ...c.known }, sign: 'typing', priced: this.otherCurrency(c.org) };
    if (this.kind === 'draft') this.later(0); else if (c.base !== v.updatedAt) { this.other = v; this.tell({ sign: 'clash' }); }
  }

  /** The currency the prices were typed in, when it is not the organization's. */
  private otherCurrency = (org: Org | null) => (this.kind !== 'fix' && org && this.v.total > 0 && this.v.currency !== org.currency ? this.v.currency : null);
  get savedAt() { return this.at; }
  watch = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };
  now = () => this.state;
  private tell(x: Partial<State>) { this.state = { ...this.state, ...x }; this.watchers.forEach((f) => f()); }

  /** What is not saved yet, or null. */
  changes(): Changes | null {
    const { edit } = this.state, out: Record<string, unknown> = {};
    for (const p of parts) if (edit[p] !== this.base[p]) out[p] = p === 'texts' ? Object.fromEntries(Object.entries(edit.texts).filter(([k, m]) => m !== this.base.texts[k as MailKind])) : edit[p];
    return Object.keys(out).length ? out as Changes : null;
  }
  set(x: Partial<Edit>, more: Partial<State> = {}) {
    if (this.state.sign === 'gone') return;
    const edit = { ...this.state.edit, ...x };
    for (const p of parts) if (edit[p] !== this.base[p] && same(edit[p], this.base[p])) (edit as Record<string, unknown>)[p] = this.base[p]; // typed back
    this.state = { ...this.state, ...more, edit }; const changed = !!this.changes(); this.keep();
    const { sign } = this.state; this.tell({ sign: sign === 'clash' || sign === 'saving' || sign === 'offline' ? sign : changed ? 'typing' : 'saved' });
    if (this.kind === 'draft' && changed && sign !== 'clash') this.later();
  }
  content = (x: Partial<Edit['content']>) => this.set({ content: { ...this.state.edit.content, ...x } });
  lines = (f: (l: Row[]) => Row[]) => { const l = f(this.state.edit.content.lines); this.content({ lines: l.length ? l.slice(0, most.lines) : [newRow()] }); };
  line = (key: string, x: Partial<Row>) => this.lines((l) => l.map((r) => (r.key === key ? { ...r, ...x } : r)));
  mail = (k: MailKind, m: Texts[MailKind]) => this.set({ texts: { ...this.state.edit.texts, [k]: m } });
  people = (people: People, ...met: Person[]) => this.set({ people }, met.length ? { known: { ...this.state.known, ...Object.fromEntries(met.map((p) => [p.id, p])) } } : {});
  async changeOrg(id: string) {
    const [org, found] = await Promise.all([api<Org>(`/orgs/${id}`), api<Page<Person>>(`/orgs/${id}/people?size=1`)]), { edit, org: old, priced } = this.state, only = found.total === 1 ? found.rows : [], c = edit.content;
    const from = priced ?? old?.currency ?? null, prices = totals(c.lines).subtotal > 0;
    this.set({ orgId: id, people: { to: only.map((p) => p.id), cc: [], bcc: [] }, content: { ...c, terms: !old || c.terms === old.terms ? org.terms : c.terms } }, { org, known: Object.fromEntries(only.map((p) => [p.id, p])), priced: prices && from && from !== org.currency ? from : null });
  }
  /** The prices were looked at and are right in the organization's currency. */
  async checked() {
    const { priced } = this.state; this.tell({ priced: null }); if (this.changes()) return void (this.kind === 'draft' && this.later(0)); // goes along with the rest
    try { this.at = (await api<{ updatedAt: string }>(`/invoices/${this.v.id}`, { method: 'PUT', json: { currency: this.state.org?.currency, updatedAt: this.at } })).updatedAt; } catch (e) { this.tell({ priced }); throw e; }
  }

  /* ---------- the copy in this browser: only what is not saved yet ---------- */
  private get store() { return this.kind === 'draft' ? localStorage : sessionStorage; }
  private get name() { return `invoice:${this.v.id}`; }
  private copy(): Copy | null { try { return JSON.parse(this.store.getItem(this.name) ?? 'null') as Copy | null; } catch { return null; } }
  private keep() { const edit = this.changes(), { org, known } = this.state; try { if (edit) this.store.setItem(this.name, JSON.stringify({ base: this.at, edit, org, known } satisfies Copy)); else this.store.removeItem(this.name); } catch { /* full, or not allowed: saving still works */ } }

  /* ---------- saving ---------- */
  private later(ms = 900) { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.save().catch(() => {}), ms); }
  /** Saves what changed, one save at a time. Throws when it could not. */
  async save(leaving = false): Promise<void> {
    while (this.busy) await this.busy.catch(() => {});
    clearTimeout(this.timer);
    const x = this.changes(); if (!x || this.kind === 'fix') return;
    if (this.state.sign === 'clash' || this.state.sign === 'gone') throw new Error(this.state.problem);
    if (this.kind === 'waiting' && (x.mode === 'now' || x.mode === 'none')) { delete x.mode; if (!Object.keys(x).length) return; } // sending does this part
    const edit = this.state.edit, json = { ...x, currency: this.state.priced ? undefined : this.state.org?.currency, updatedAt: this.at }; this.tell({ sign: 'saving' });
    try {
      const a = await (this.busy = api<{ updatedAt: string }>(`/invoices/${this.v.id}`, { method: 'PUT', json, keepalive: leaving && JSON.stringify(json).length < 60_000 }));
      this.at = a.updatedAt; this.base = { ...edit, mode: 'mode' in x ? edit.mode : this.base.mode }; this.tried = null; this.wait = 5000; this.busy = null; this.keep();
      const more = !!this.changes(); this.tell({ sign: more ? 'typing' : 'saved', problem: '' }); if (more && this.kind === 'draft') this.later();
    } catch (e) { this.busy = null; await this.failed(e, x); }
  }
  private async failed(e: unknown, x: Changes) {
    const status = e instanceof ApiError ? e.status : 0, problem = e instanceof Error ? e.message : 'Something went wrong. Please try again.', before = this.tried; this.tried = x;
    if (status === 409) {
      const other = await api<InvoiceToEdit>(`/invoices/${this.v.id}`).catch(() => null);
      if (!other) { this.tell({ sign: 'offline', problem }); this.later(this.wait); throw e; }
      // An earlier save of ours arrived, but its answer got lost. Then nobody else changed anything.
      if (before && before !== x && same(bare(before), bare(this.pick(editOf(other), before)))) { this.at = other.updatedAt; this.tried = null; return this.save(); }
      this.other = other; this.tell({ sign: 'clash', problem }); throw e;
    }
    if (status === 422 || status === 404) this.tell({ sign: 'gone', problem });
    else if (status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) this.tell({ sign: 'refused', problem });
    else { this.tell({ sign: 'offline', problem }); if (this.kind === 'draft') { this.later(this.wait); this.wait = Math.min(30_000, this.wait * 1.5); } }
    throw e;
  }
  private pick(e: Edit, like: Changes): Changes { return Object.fromEntries(Object.keys(like).map((k) => [k, k === 'texts' ? Object.fromEntries(Object.keys(like.texts!).map((m) => [m, e.texts[m as MailKind]])) : e[k as keyof Edit]])) as Changes; }
  /** Two versions: keep what is on this screen, or take the other one. */
  async settle(mine: boolean) {
    const other = this.other; if (!other) return; this.other = null;
    if (!mine) { this.store.removeItem(this.name); this.take(other); return; }
    this.at = other.updatedAt; this.v = other; const { edit } = this.state; this.base = editOf(other); this.tell({ sign: 'typing', problem: '' }); this.set(edit);
    if (this.kind === 'draft') await this.save();
  }
  private take(v: InvoiceToEdit) { const n = new Draft(v); this.v = v; this.at = n.at; this.base = n.base; this.tried = null; this.tell(n.state); }
  /** Forgets what is not saved. */
  reset() { this.set(this.base, { org: this.v.org }); }
  /** Another tab may have saved something: with nothing open here, just show it. */
  async look() {
    if (this.changes() || this.busy || this.state.sign !== 'saved') return;
    const v = await api<InvoiceToEdit>(`/invoices/${this.v.id}`).catch(() => null);
    if (v && v.updatedAt !== this.at && !this.changes() && !this.busy) this.take(v);
  }
  /** Lines nobody wrote on don't go out. */
  tidy() { const l = this.state.edit.content.lines, w = written(l) as Row[]; if (w.length < l.length) this.content({ lines: w }); }
  /** It went out: nothing here may be saved any more. */
  done() { clearTimeout(this.timer); try { this.store.removeItem(this.name); } catch { /* nothing there */ } this.base = this.state.edit; this.tell({ sign: 'gone' }); drafts.delete(this.v.id); }
}

/** They stay here while the app is open, so a save that fails goes on also after leaving the page. */
const drafts = new Map<string, Draft>(), asking = new Map<string, Promise<Draft>>();
export function remember(v: InvoiceToEdit) { const d = new Draft(v); drafts.set(v.id, d); return d; }
function open(id: string): Promise<Draft> {
  const had = [...drafts.values()].find((d) => d.v.id === id || d.v.number === id); if (had?.changes()) return Promise.resolve(had);
  const now = asking.get(id) ?? api<InvoiceToEdit>(`/invoices/${encodeURIComponent(id)}`).then(remember, (e: ApiError) => { if (had && e.status === 0) return had; throw e; }).finally(() => asking.delete(id));
  asking.set(id, now); return now;
}
export const editable = (v: InvoiceToEdit) => can(v, 'edit') || can(v, 'fix');

export function useDraft(id: string): { draft: Draft | null; error: Error | null; retry: () => void } {
  const [x, set] = useState<{ draft: Draft | null; error: Error | null }>({ draft: null, error: null }), [again, retry] = useState(0), { draft } = x;
  useEffect(() => { let here = true; set({ draft: null, error: null }); open(id).then((d) => here && set({ draft: d, error: null }), (error: Error) => here && set({ draft: null, error })); return () => { here = false; }; }, [id, again]);
  useSyncExternalStore(draft?.watch ?? never, () => draft?.state);
  useEffect(() => {
    if (!draft) return;
    const auto = draft.kind === 'draft', save = (leaving: boolean) => { if (auto && draft.changes()) void draft.save(leaving).catch(() => {}); };
    const seen = () => { if (document.hidden) save(true); else void draft.look(); }, online = () => save(false), left = () => save(true), ask = (e: BeforeUnloadEvent) => { if (!auto && draft.changes()) e.preventDefault(); };
    save(false); // left over from an earlier visit
    document.addEventListener('visibilitychange', seen); addEventListener('pagehide', left); addEventListener('online', online); addEventListener('beforeunload', ask);
    return () => {
      document.removeEventListener('visibilitychange', seen); removeEventListener('pagehide', left); removeEventListener('online', online); removeEventListener('beforeunload', ask);
      void (auto && draft.changes() ? draft.save().catch(() => {}) : Promise.resolve()).then(() => refresh('/invoices', '/overview'));
    };
  }, [draft]);
  return { ...x, retry: () => retry((n) => n + 1) };
}
const never = () => () => {};

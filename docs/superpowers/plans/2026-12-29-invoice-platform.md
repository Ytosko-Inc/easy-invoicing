# Ytosko Invoice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A private app at inv.ytosko.dev that creates, sends, schedules and repeats branded invoices, and shows income by month.

**Architecture:** One Cloudflare Worker serves a React app and a JSON API. The API is the only thing that touches the
database: Hyperdrive to the shared Supabase Postgres as a user limited to the `invoice` schema. One React component,
`InvoicePaper`, draws the invoice for preview, client page and PDF; Browser Run prints that page to PDF. A 5-minute cron
sends what is due.

**Tech Stack:** TypeScript, React 19, Vite 8, Tailwind 4, Hono 5, `postgres` 4, `temporal-polyfill`, `qrcode-generator`,
Vitest 5, PGlite (database tests), Wrangler 4, Supabase Auth, R2, Browser Run, Postmark API.

**Spec:** `docs/superpowers/specs/2026-12-29-invoice-platform-design.md`. Look: `docs/mockup.html` (app screens),
`docs/invoice-designs.html` (invoice; copy its CSS values exactly).

## Global Constraints
- Free plans only: 10 ms CPU per run, 50 subrequests per run, 1 PDF request per 10 s, 10 browser minutes per day.
- Public repo: no tokens, project ids, addresses, client data or bank details in code, tests, commits or CI logs.
- Never touch ytosko.dev's tables, Worker, email DNS records or the `*.ytosko.dev` wildcard.
- Money is a whole number in the smallest unit. Line totals round half up first, then sum.
- Colours: Unpaid `#E00000`, Overdue `#8B0000`, Paid `#047857`, Cancelled `#475569`. Font: Space Grotesk; Inter for app text.
- Number format `INV-YYYY-NNN`, given at send time, never reused. Default time zone `Asia/Dhaka`, default time `10:00`.
- Plain hyphens in all text, no em dashes. "spacebly" is always lowercase.
- No sign-up. Every `/api/*` route except `/api/config`, `/api/public/*` and `/api/postmark/*` needs the owner's session.

## Review Focus
1. Double-clicking Send, or cron overlapping a manual send: exactly one email. (Task 6)
2. Organization or item edited after sending: the sent invoice and its PDF stay identical. (Task 6)
3. Very long item text or a 13-digit taka amount: nothing overlaps or is cut off. (Task 4)
4. Session expires while filling in a long invoice: the draft is kept and restored after signing in. (Task 7)
5. An uploaded SVG logo containing a script: it never runs. (Task 3)

## Files
```
shared/   types.ts money.ts schedule.ts template.ts paginate.ts status.ts     pure, no I/O
db/       001_init.sql
worker/   index.ts env.ts db.ts auth.ts crypto.ts routes/*.ts postmark.ts pdf.ts send.ts cron.ts rates.ts
app/      main.tsx api.ts shell/ screens/ invoice/InvoicePaper.tsx invoice/paper.css
test/     mirrors the folders above
```

---

### Task 1: Project, money and dates
**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `wrangler.jsonc`, `shared/types.ts`, `shared/money.ts`, `shared/schedule.ts`; Test `test/shared/money.test.ts`, `test/shared/schedule.test.ts`

**Interfaces (produces):**
```ts
type Line = { name: string; description: string; unit: 'item'|'hour'|'day'|'month'; qty: number; priceMinor: number }
type Discount = { kind: 'amount'; minor: number } | { kind: 'percent'; percent: number }
type Tax = { label: string; percent: number }
type Content = { orgId: string; to: string[]; cc: string[]; lines: Line[]; discount?: Discount; tax?: Tax; currency: string;
  termsDays: number; po: string; note: string; paymentMethodId: string; statusStyle: 'line'|'band'; showOrgLogo: boolean;
  email: { fromName: string; fromLocal: string; subject: string; body: string } }          // to/cc are person ids
type Rule = { kind: 'interval'; every: number; unit: 'day'|'week' } | { kind: 'monthly'; day: number }
totals(lines: Line[], discount?: Discount, tax?: Tax): { lines: number[]; subtotal: number; discount: number; tax: number; total: number }
formatMoney(minor: number, currency: string): string       // '£1,200.00', '৳85,000.00', decimals from Intl
parseMoney(text: string, currency: string): number | null
occurrence(rule: Rule, start: string, index: number): string           // 'YYYY-MM-DD'; index 0 = first date >= start
toInstant(date: string, time: string, zone: string): Date              // same clock time across daylight saving
```
- [ ] Scaffold with Vite, `@cloudflare/vite-plugin`, Tailwind and Vitest; scripts `dev`, `test`, `typecheck`, `build`, `deploy`.
- [ ] Write failing tests:
```ts
expect(totals([{...l, qty:1, priceMinor:85000},{...l, qty:7, priceMinor:5000},{...l, qty:1, priceMinor:12000}], {kind:'amount',minor:12000}).total).toBe(120000)
expect(totals([{...l, qty:1.5, priceMinor:333}]).lines).toEqual([500])                      // 499.5 rounds up
expect(totals([{...l, qty:1, priceMinor:1000}], {kind:'amount',minor:5000}).total).toBe(0)  // discount capped
expect(totals([{...l, qty:1, priceMinor:10000}], {kind:'percent',percent:10}, {label:'VAT',percent:15})).toMatchObject({discount:1000,tax:1350,total:10350})
expect(formatMoney(120000,'GBP')).toBe('£1,200.00'); expect(formatMoney(500,'JPY')).toBe('¥500')
const m31 = [0,1,2,3].map(i => occurrence({kind:'monthly',day:31},'2027-01-15',i))
expect(m31).toEqual(['2027-01-31','2027-02-28','2027-03-31','2027-04-30'])
expect(occurrence({kind:'monthly',day:30},'2028-02-01',0)).toBe('2028-02-29')
expect(occurrence({kind:'monthly',day:5},'2027-01-15',0)).toBe('2027-02-05')
expect(occurrence({kind:'interval',every:14,unit:'day'},'2027-01-05',2)).toBe('2027-02-02')
expect(toInstant('2027-01-31','10:00','Asia/Dhaka').toISOString()).toBe('2027-01-31T04:00:00.000Z')
expect(toInstant('2027-07-01','10:00','Europe/London').toISOString()).toBe('2027-07-01T09:00:00.000Z')
```
- [ ] Run `npm test`: fails, modules missing. Implement (Temporal for all date work). Run again: passes.
- [ ] Commit `feat: project setup, money and schedule rules`.

### Task 2: Database
**Files:** Create `db/001_init.sql`, `worker/db.ts`; Test `test/db/init.test.ts`

**Interfaces (produces):** `interface Db { q<T>(text: string, params?: unknown[]): Promise<T[]>; tx<T>(fn: (db: Db) => Promise<T>): Promise<T> }`, `hyperdriveDb(env): Db`, `pgliteDb(): Promise<Db>` (tests only).

Tables in schema `invoice` (uuid keys, `created_at`): `settings` (one row, jsonb), `secrets` (name, ciphertext, last4),
`payment_methods` (kind `wallet|bank`, details jsonb, archived), `organizations` (name, address jsonb, tax_id, currency,
terms_days, logo_key, show_logo, notes, archived), `people` (org_id, name, email, role, send_as `to|cc`), `items` (org_id, name,
description, unit, price_minor), `invoices` (code unique, number unique null, status
`draft|scheduled|sending|sent|paid|cancelled|failed|check_needed`, org_id, plan_id null, content jsonb, snapshot jsonb,
currency, total_minor, issued_on, due_on, paid_on, received_minor, paid_rates jsonb, pdf_key), `plans` (content jsonb,
rule jsonb, zone, time, start_on, end_on null, max_count null, next_index, active), `sends` (key text unique, invoice_id
null, plan_id null, due_at, state `waiting|claimed|sent|failed|check_needed|missed`, attempts, next_try_at, recipients jsonb,
postmark_id, error), `events` (invoice_id, kind, at, data), `rates` (day, base `USD`, rates jsonb), `counters` (year, last).

- [ ] Write failing tests on PGlite: the migration runs twice without error; role `invoice_app` can read and write `invoice.*`; `invoice_app` reading a `public` table fails with permission denied; roles `anon` and `authenticated` reading `invoice.invoices` fail; two `sends` with the same `key` fail.
- [ ] Write the migration: create role `invoice_app` (login, password set outside the repo), `revoke all on schema invoice from public, anon, authenticated`, row security on with one policy for `invoice_app`, indexes on `sends(state, next_try_at)` and `invoices(status, due_on)`.
- [ ] Tests pass. Commit `feat: invoice database schema`.

### Task 3: API: owner check, settings, organizations
**Files:** Create `worker/index.ts`, `worker/env.ts`, `worker/auth.ts`, `worker/crypto.ts`, `worker/routes/{config,settings,methods,orgs,people,items,logos}.ts`, `worker/postmark.ts`; Test `test/worker/{auth,crypto,settings,orgs,logos}.test.ts`

**Interfaces (produces):**
```ts
createApp(deps: { db: Db; env: Env; fetch: typeof fetch; now: () => Date }): Hono
encrypt(plain: string, keyB64: string): Promise<string>; decrypt(cipher: string, keyB64: string): Promise<string>   // AES-GCM, random IV
postmark(tokens, fetch): { domains(): Promise<{ id: number; name: string; verified: boolean }[]>; server(): Promise<{ name: string }>; send(mail: Mail): Promise<SendResult> }
type Mail = { from: string; replyTo: string; to: string[]; cc: string[]; subject: string; html: string; text: string; stream: string; attachments: { name: string; base64: string; type: string }[]; metadata: Record<string,string> }
type SendResult = { ok: true; id: string } | { ok: false; kind: 'rejected'|'unknown'; message: string }   // unknown = no clear answer
```
- [ ] Failing tests: no token gives 401; a valid session of another user gives 403; the owner gives 200; the session check result is cached for 60 s.
- [ ] Failing tests: saving a Postmark token stores ciphertext only and `GET /api/settings` returns `{ saved: true, last4 }`, never the token; `domains()` sends `X-Postmark-Account-Token` and marks `DKIMVerified` as `verified`; a network error in `send` returns `unknown`, HTTP 422 returns `rejected`.
- [ ] Failing tests: create, edit, archive an organization with people and items; a wallet needs provider `bkash|rocket|nagad` and number; a bank needs bank name, account name and number; an organization with invoices is archived, never deleted.
- [ ] Failing test (Review Focus 5): uploading an SVG with `<script>` is served with `Content-Type: image/svg+xml` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`; files over 2 MB or not PNG/JPG/WebP/SVG by content give 400.
- [ ] Implement. `auth.ts` calls `{SUPABASE_URL}/auth/v1/user` and compares the id with `OWNER_USER_ID`. Tests pass. Commit `feat: settings and organizations API`.

### Task 4: The invoice itself
**Files:** Create `shared/paginate.ts`, `shared/status.ts`, `app/invoice/InvoicePaper.tsx`, `app/invoice/paper.css`; Test `test/shared/{paginate,status}.test.ts`, `test/app/InvoicePaper.test.tsx`

**Interfaces (produces):**
```ts
type Snapshot = { number: string; url: string; from: {...}; org: {...}; person: string; lines: Line[]; totals: Totals; currency: string; issuedOn: string; dueOn: string; termsDays: number; po: string; note: string; payment: PaymentDetails; statusStyle: 'line'|'band'; discountLabel?: string; taxLabel?: string }
type Shown = { state: 'unpaid'|'overdue'|'paid'|'cancelled'; on?: string; receivedMinor?: number }
shownStatus(inv: { status: string; dueOn: string; paidOn?: string; cancelledOn?: string; overdueShown?: boolean }, today: string, viewer: 'owner'|'client'): Shown
paginate(rows: number[], h: { first: number; other: number; ending: number }): number[][]   // row indexes per page
<InvoicePaper snapshot shown />
```
- [ ] Failing tests:
```ts
expect(paginate(Array(3).fill(73), {first:560,other:900,ending:330})).toEqual([[0,1,2]])         // all on one page
expect(paginate(Array(4).fill(73), {first:560,other:900,ending:330})).toEqual([[0,1,2,3],[]])    // ending moves whole to page 2
expect(paginate(Array(22).fill(73), {first:560,other:900,ending:330}).map(p=>p.length)).toEqual([7,12,3])
expect(paginate([1200], {first:560,other:900,ending:330}).flat()).toEqual([0])                   // oversized row still placed once
expect(shownStatus({status:'sent',dueOn:'2027-01-12'},'2027-01-12','owner').state).toBe('unpaid')
expect(shownStatus({status:'sent',dueOn:'2027-01-12'},'2027-01-13','owner').state).toBe('overdue')
expect(shownStatus({status:'sent',dueOn:'2027-01-12'},'2027-01-13','client').state).toBe('unpaid')          // forgot to mark paid
expect(shownStatus({status:'sent',dueOn:'2027-01-12',overdueShown:true},'2027-01-15','client').state).toBe('overdue')
```
- [ ] Failing component tests: logos, number and addresses appear once, on page 1; style `band` has the band on every page, style `line` only on page 1; empty PO, tax ID, note and routing number are not shown; with several pages page 1 shows Total due in Details; no logo writes the organization's name.
- [ ] Implement: measure rows in the browser, then `paginate`; A4 page 794 x 1123 px with `break-after: page`; item text wraps with `overflow-wrap: anywhere`; the money columns grow with the longest amount. Below 700 px the client page uses a single-column version.
- [ ] Compare against `docs/invoice-designs.html` with screenshots of 1, 3 and 22 items in both styles, plus one with a 300-character item name and `৳9,999,999,999.99` (Review Focus 3).
- [ ] Tests pass. Commit `feat: invoice layout with two status styles`.

### Task 5: App shell, Settings and Organizations screens
**Files:** Create `app/main.tsx`, `app/api.ts`, `app/shell/{Shell,SignIn}.tsx`, `app/screens/{Settings,Organizations,Organization}.tsx`; Test `test/app/{signin,settings,organization}.test.tsx`

**Interfaces:** Consumes the Task 3 routes. Produces `api<T>(path, init?): Promise<T>` (adds the session; on 401 shows sign-in over the current screen without unmounting it).
- [ ] Failing tests: sign-in has no sign-up link and shows "Wrong email or password" on failure; token fields are empty with "Saved, ends in 1234"; unverified domains are listed but cannot be picked; the bank name field suggests Bangladesh's banks and accepts other text; a logo upload previews on white.
- [ ] Implement following `docs/mockup.html`: full-width, left sidebar, bottom bar under 760 px. "Test connection" reports the server name and domain count, or Postmark's own error.
- [ ] Tests pass; check at 1440, 768 and 375 px. Commit `feat: settings and organizations screens`.

### Task 6: Sending one invoice
**Files:** Create `shared/template.ts`, `worker/pdf.ts`, `worker/send.ts`, `worker/routes/{invoices,public,print,webhook}.ts`; Test `test/shared/template.test.ts`, `test/worker/{send,invoices,public,webhook}.test.ts`

**Interfaces (produces):**
```ts
fill(template: string, values: Record<string,string>): string        // {{number}}; unknown names are left as typed
makePdf(env, url: string): Promise<Uint8Array>                        // env.BROWSER.quickAction('pdf', {url, waitForSelector:'[data-ready]', pdfOptions:{format:'a4',printBackground:true,preferCSSPageSize:true}})
sendInvoice(deps, sendId: string): Promise<'sent'|'retry'|'failed'|'check_needed'|'not_mine'>
```
Order inside `sendInvoice`: claim the `sends` row (`waiting` to `claimed`, else `not_mine`); in one transaction give the
number, freeze `snapshot`, set dates; make the PDF and store it in R2; send; record the result. A retry reuses the number,
snapshot and stored PDF.
- [ ] Failing tests with fake Postmark and PDF:
  - two `sendInvoice` calls at once send one email (Review Focus 1);
  - changing the organization afterwards leaves `snapshot` unchanged (Review Focus 2);
  - numbers run `INV-2027-001`, `-002`, and restart next year; the configured starting number is respected;
  - a PDF error sends no email and returns `retry`; `rejected` retries at 5, 20 and 60 minutes, then `failed` and emails the owner; `unknown` becomes `check_needed` and is never retried.
- [ ] Failing tests: editing a sent invoice gives 409; cancel, duplicate, resend to a corrected address, mark paid (date, received amount, that day's rates saved) and mark unpaid work; paid and cancelled make a new PDF; marking paid emails the Paid invoice unless unticked, once per payment; cancelling emails a notice only if ticked; a reminder goes out only from its button, is refused for paid and cancelled invoices, and records its time; "Show as overdue" and a reminder past the due date set `overdueShown`, only the reminder sends an email; "Send me a test" uses no number and goes only to the owner.
- [ ] Failing tests: `/i/<code>` data has only that invoice, `X-Robots-Tag: noindex`, and 404 for drafts and wrong codes; codes are 22+ random characters; the print link is signed and expires after 5 minutes; a webhook without the right secret gives 401, a repeated webhook adds one event, and a bounce shows on the invoice.
- [ ] Implement. Body text is escaped before it becomes HTML. Tests pass. Commit `feat: send invoices with PDF`.

### Task 7: New invoice, list and invoice screens
**Files:** Create `app/screens/{NewInvoice,Invoices,Invoice,ClientPage}.tsx`; Test `test/app/{newInvoice,invoices,clientPage}.test.tsx`

- [ ] Failing tests: choosing an organization fills currency, people, terms, last payment method and last status style; adding a saved item copies it; "save to this organization" stores a new one; changing currency clears prices with a notice; the button reads Send now, Schedule or Start recurring; recurring shows the next four dates; Send stays disabled with the missing parts named.
- [ ] Failing test (Review Focus 4): unsaved input survives a 401 and a page reload.
- [ ] Implement with live preview, both status styles as a visual choice, email preview, and a confirmation naming recipients and amount before sending.
- [ ] Tests pass; walk through once in the browser at 1440 and 375 px. Commit `feat: create and manage invoices`.

### Task 8: Scheduled and recurring sends
**Files:** Create `worker/cron.ts`, `worker/routes/plans.ts`; Modify `worker/index.ts`; Test `test/worker/cron.test.ts`

**Interfaces (produces):** `runDue(deps, limit = 4): Promise<void>`; plan send key `plan:<planId>:<date>`, one-time key `invoice:<invoiceId>`.
- [ ] Failing tests with a fixed clock: a one-time invoice goes out once at its time, not before; a day-31 plan makes invoices on 31 Jan, 28 Feb, 31 Mar, each with its own number and code; running the same minute twice sends once; `end_on` and `max_count` stop the plan; after a 3-month outage only the latest is sent and two are `missed`; pausing sends nothing; an unpaid invoice 60 days past due causes no email at all; a `claimed` row older than 15 minutes becomes `check_needed`; at most 4 sends per run, 11 s apart.
- [ ] Implement; Recurring tab lists plans with next date, pause, edit and stop. Missed, failed and check-needed sends show on Overview with "Send now" and "Skip".
- [ ] Tests pass. Commit `feat: scheduled and recurring invoices`.

### Task 9: Overview
**Files:** Create `worker/rates.ts`, `worker/routes/overview.ts`, `app/screens/Overview.tsx`; Test `test/worker/overview.test.ts`

**Interfaces (produces):** `saveRates(deps)` (daily, from open.er-api.com, keeps the last good day on failure), `convert(minor, from, to, rates): number`.
- [ ] Failing tests: income uses the received amount, paid month in the set zone and the saved rates; changing today's rates does not change past months; unpaid uses today's rates; JPY and BDT convert with the right decimals; twelve months are returned, empty ones as 0.
- [ ] Implement following the mockup; the chart has a text table for screen readers. Tests pass. Commit `feat: overview with income by month`.

### Task 10: Writing help
**Files:** Create `worker/gemini.ts`, `worker/routes/write.ts`; Modify `app/screens/{Settings,NewInvoice,Invoice}.tsx`; Test `test/worker/gemini.test.ts`

**Interfaces (produces):** `draft(deps, { instruction: string; subject: string; body: string; kind: 'invoice'|'reminder' }): Promise<{ subject: string; body: string }>`
- [ ] Look up the current Gemini model name and request format in Google's docs first.
- [ ] Failing tests with a fake Gemini: the request holds the instruction, current text and placeholder names only, and no organization, person or amount from the database; an unknown placeholder in the answer is rejected with a clear message; no key hides the button; an error leaves the current text unchanged; no route sends email.
- [ ] Implement with "Undo" after each suggestion. Tests pass. Commit `feat: optional writing help`.

### Task 11: Go live
**Files:** Create `.github/workflows/deploy.yml`, `docs/setup.md`; Modify `wrangler.jsonc`, `README.md`

- [ ] Look at existing records and resources first, then create: R2 bucket `ytosko-invoice` (private), the database schema and `invoice_app` user, Hyperdrive config (direct connection), Worker `ytosko-invoice` with custom domain `inv.ytosko.dev`, cron `*/5 * * * *`. Confirm the wildcard and all other DNS records are unchanged.
- [ ] Set secrets with `wrangler secret put`: `ENCRYPTION_KEY`, `LINK_KEY`, `WEBHOOK_SECRET`, `OWNER_USER_ID`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Copies of generated keys go to the owner's secured folder, never to the repo.
- [ ] CI: on pull requests typecheck, test and build; on `main` also deploy. Pull requests from forks get no secrets.
- [ ] Check live: signed out sees only sign-in; `/api/orgs` gives 401; Supabase's public API cannot read `invoice`; CPU time stays under 10 ms in the Worker's metrics.
- [ ] The owner enters Postmark tokens, address and payment methods. Send a real test invoice to the owner, open the PDF, schedule one for 10 minutes later, and watch one recurring send. Set the Postmark webhook.
- [ ] Commit `chore: deploy setup`.

# Easy Invoicing: build plan

**Goal:** a private app at inv.ytosko.dev that creates, sends, schedules and repeats branded invoices, and shows income.

**Read first, in this order**
1. `docs/mockup.js` + `docs/mockup.css`: the finished, approved mockup. It is the look **and** the behaviour. Port it, don't redesign it.
   Open it at http://localhost:4310 (or `python docs/build_mockup.py` in the main checkout).
2. `docs/superpowers/specs/2026-12-29-invoice-platform-design.md`: **bottom to top**. "Round 6" beats round 5, and so on. Older text loses.
3. `shared/types.ts`, `db/001_init.sql`, `worker/load.ts`, `app/ui/*`: the shared base. Use it.

## Rules for everyone
- **Production-grade product, simple code.** The owner's words: "Simple means the code will be simple", and it must be "a production grade invoicing
  software". So: port the mockup, then think like the person using it every day and handle the real cases it missed (empty, loading, failed, offline,
  very long names, huge amounts, two tabs, double clicks, wrong input). Decide yourself; don't stop to ask. But no abstraction for one use, short files,
  few comments, and no feature nobody would miss.
- **Public repo.** Never commit tokens, project ids, real addresses, phone numbers, bank details or client data. Example data is made up.
  Brand things come from `brand.ts`, so other people can use this repo for their own business.
- **Money** is a whole number in the smallest unit (cents, paisa). Quantity may have decimals. Use `shared/money.ts`.
- **Days** are `YYYY-MM-DD` strings; "today" is the owner's time zone. Use `shared/dates.ts`.
- **Text:** simple words, plain hyphens, no em dashes, sentence case.
- **Search** runs in Postgres (`searchSql` in `worker/search.ts`), 30 rows (pickers) or 10 (pages) at a time. Never load a whole list.
- **Every page, tab, filter, search and page number is in the address**, so refresh, Back and bookmarks work.
- **Disabled buttons** never react to hover, and the reason is shown.
- **Phones:** every screen works at 390 px wide (one column, no sideways scroll, targets at least 40 px). Also check 1024, 1366 and 1920.
- **Accessible:** labels on every input, visible focus, keyboard works, contrast at least 4.5:1.
- **Safety:** every `/api/*` route needs the owner, except `/api/config`, `/api/public/*` and `/api/postmark/*`. Check input on the server.
  A public page shows one invoice and nothing else.
- **Free plan:** 10 ms CPU and 50 subrequests for each run, one Quick Action PDF every 10 seconds.
- **Files:** each session changes only the files it owns (below) plus its own new files and tests. If the base needs a fix, make the
  smallest one and name it in your report. Database changes go in a new file `db/1NN_*.sql`, never in `001`.
- **Never** deploy, push, touch live Supabase or Cloudflare, send a real email, or reset the shared local database.
- **Tests:** Vitest. PGlite for database code. Test the rules and the risky parts, not the markup.
- **Done means:** `npm run check` is green, you opened your screens in Chrome with the extension at desktop and phone size and used them,
  and your work is committed on your branch with the attribution lines the app gives you.

## Local set-up
Docker is running a local Supabase (database 54322, auth 54321), already filled with example data (`npm run db:seed`), including Harbour Goods with
2,402 items and 1,353 people. All sessions share it: add your own rows, clean up after yourself, never reset it. `npm install`, then
`cp "J:/Personal_Projects/YtoskoDev/Invoice/.dev.vars" .dev.vars` and set its `APP_URL` to your port, then `npm run dev -- --port <your port>`.
Test login: `owner@example.com` / `easy-invoicing` (local only). You may type it on localhost. Settings for Cloudflare are in `cloudflare.config.ts`
(the new `cf` tool: `npx cf docs search "..."` and `npx cf cli search "..."`; keep such searches anonymous), not in a wrangler file.

## Who builds what
| # | Session | Port | Owns |
|---|---|---|---|
| 0 | Base (main session) | 5170 | project, `db/001`, `shared/{types,money,dates,paper,status,defaults,banks}.ts`, `worker/{index,env,db,auth,http,search,load,queue,files}.ts`, `app/{main,api,session}.tsx`, `app/ui/*`, `app/styles/base.css` |
| 1 | Organizations | 5171 | `worker/routes/orgs.ts`, `app/screens/orgs/*`, `app/pickers/*` |
| 2 | The invoice | 5172 | `app/invoice/*`, `worker/{pdf}.ts`, `worker/routes/public.ts`, `app/screens/client/*` |
| 3 | Emails | 5173 | `shared/mail/*`, `app/mail/*`, `worker/routes/write.ts`, `worker/gemini.ts` |
| 4 | Settings | 5174 | `worker/routes/{settings,methods}.ts`, `worker/{secrets,postmark}.ts`, `app/screens/{settings,methods,signin}/*` |
| 5 | New invoice | 5175 | `worker/routes/invoices.ts`, `app/screens/editor/*` |
| 6 | Sending | 5176 | `worker/{send,cron}.ts`, `worker/routes/{send,webhook}.ts` |
| 7 | Invoices | 5177 | `worker/routes/{list,actions}.ts`, `app/screens/invoices/*` |
| 8 | Overview | 5178 | `worker/rates.ts`, `worker/routes/overview.ts`, `app/screens/overview/*` |
| 9 | Public face | 5179 | `index.html`, `public/*` (not `banks`), `README.md`, `LICENSE`, `docs/setup.md`, `CONTRIBUTING.md`, `.github/*` |
| 10 | Review | 5180 | nothing: reads, runs and reports |

1, 2, 3, 4 and 9 run together after the base; 5 to 8 run together after those are joined; then 10.

## API (JSON; errors are `{ error: "A sentence the owner can read" }` with a 4xx)
**Settings (4):** `GET /api/settings` -> `Settings`. `PUT /api/settings/:part` (`profile|business|signature|texts|sending`) body = that part.
`PUT /api/keys` `{ server?, account?, gemini? }` saves encrypted and tests, -> `{ ok, message }`. `GET /api/domains` -> `string[]` (verified in Postmark).
`GET|POST /api/methods`, `PUT|DELETE /api/methods/:id` (delete hides it; old invoices keep it).
**Organizations (1):** `GET /api/orgs?q&page&sort=recent|name|owes&size` -> `Page<OrgRow>`; `POST /api/orgs`; `GET|PUT /api/orgs/:id` (id or unit code);
`GET|POST /api/orgs/:id/people?q&page&size`, `PUT|DELETE /api/people/:id`, `POST /api/orgs/:id/people/import`; the same for `items`;
`GET /api/people?q&page` (all organizations, for the filter). First pages without `q` put recently used first and return `recent` = how many.
**Invoices (5):** `POST /api/invoices` `{ orgId?, from? }` creates a draft and copies the six texts (`from` duplicates); `GET /api/invoices/:id` (id or number) -> `Invoice`;
`PUT /api/invoices/:id` `Partial<{ orgId, people, content, texts, mode, schedule, paidOn }>` (drafts, scheduled, recurring); `DELETE` (drafts only).
**Sending (6):** `POST /api/invoices/:id/send` does what `mode` says, -> `Invoice`; also "Correct and send again" with `{ correction }`.
**List and actions (7):** `GET /api/invoices?status&org&person&q&page` -> `Page<InvoiceRow> & { counts }`; `POST /api/invoices/actions` `{ ids, action, ... }`
(`paid, undo, refund, remind, again, overdue, cancel, stop, pause, skip, now`); `GET /api/invoices/:id/events?page`.
**Overview (8):** `GET /api/overview?from&to&currency&show`.
**Public (2):** `GET /api/public/i/:code` -> `PaperData`; `GET /api/public/i/:code/pdf`; `GET /api/invoices/:id/pdf`.
**Webhook (6):** `POST /api/postmark/:secret`.
**Writing help (3):** `POST /api/write` `{ kind, wish }` -> `Mail`.

## Round 2: what is there now, and who calls what
- Pickers and `NewPersonForm` in `app/pickers`, `InvoiceView` in `app/invoice`, `MailEditor`, `MailPreview` and `HelpMeWrite` in `app/mail`, `mailValues`, `mailProblem`,
  `mailHtml`, `mailText`, `clean` in `shared/mail`, `makePdf` and `PdfBusy` in `worker/pdf.ts`, `send` in `worker/postmark.ts`, `readSecret` in `worker/secrets.ts`. Each has its use in a comment.
- `worker/send.ts` has the agreed signatures of `sendInvoice` and `kick`; session 6 fills them in, sessions 5 and 7 call them.
- **Session 5** creates, saves, reads, duplicates and deletes invoices, and keeps `total`, `currency` and `search` right on every save (`search` = lowercased number, organization name, PO and item names).
- **Session 7**, `POST /api/invoices/actions`: `paid { date, amount?, methodId?, full?, mail: Mail | null }` (no amount = all that is left; `full` = the missing part is bank fees), `undo`,
  `refund { date, amount }`, `remind { mail }`, `again { mail?, email? }` (`email` corrects a bounced address), `overdue`, `cancel { mail: Mail | null }`, `stop`, `pause`, `skip`, `now`. Answer: `{ done: n, skipped: n, invoice? }`.
- **Emails are always queued** with `queueMail` in the same transaction as the change, then `kick(c)`. Keys: `sent:<invoice>:<revision>`, `paid:<payment>`, `part:<payment>`, `remind:<invoice>:<minute>`, `again:<invoice>:<minute>`, `cancelled:<invoice>`.
- **Raise `revision`** with every change a client can see, so the PDF is made again.
- **Locally** use Postmark's own test key `POSTMARK_API_TEST` as the server key: Postmark accepts everything and sends nothing.

## Things that must never happen
1. Two emails, or two numbers, for one send (double click, retry, overlapping cron).
2. A sent invoice changing because an organization, item, method, business detail or email text changed later.
3. Client data readable without the owner's login, except one invoice by its own private code.
4. An uploaded SVG or pasted email HTML running a script.
5. A draft lost by a refresh, a new sign-in or leaving the page.

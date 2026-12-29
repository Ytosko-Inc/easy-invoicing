# Ytosko Invoice: design

Date: 2026-12-29. Address: inv.ytosko.dev. Owner and only user: Saiki Sarkar.

## Intent and why
A simple, personal tool to bill clients under the Ytosko brand: set up a client once, then create, send,
schedule or repeat invoices, mark them paid, and see how much came in each month. "Very simple, no clunky things."

## Goals
1. A new invoice for an existing organization takes under a minute.
2. Scheduled and recurring invoices go out by themselves, once each, at the set time and time zone.
3. The client gets a branded email with a PDF and a private link.
4. Overview shows income per month in taka, dollars or any chosen currency.

## Non-goals (for now)
Card payments, sign-up or more users, client logins, automatic reminders, tax reports, partial payments, an invoice
template editor (the invoice design is final; only its content changes).

## Anti-goals (failure even if it works)
- An invoice sent twice, or silently not sent.
- Any client data readable without the owner's login, except one invoice through its own private link.
- A sent invoice whose content changes later.
- Changing anything about ytosko.dev, its email records or its database tables.

## Constraints
- Separate repo in the owner's GitHub organization (Ytosko-Inc, public), separate app from the public site.
- Same Supabase project and the same email/password as the ytosko.dev dashboard. No sign-up.
- Stays on free plans: Cloudflare Workers Free (10 ms CPU per run, 5 cron triggers per account, 50 subrequests),
  Browser Run (10 min/day), R2, Supabase. Postmark is the owner's existing paid account.
- Postmark tokens are entered in the platform's Settings, not in env files.

## Approaches
| Way | Trade-off |
|---|---|
| **A. Own app, shared Supabase project and login (picked)** | Separate deploys, same sign-in, free |
| B. Inside the ytosko.dev dashboard | Quicker, but each change redeploys the public site |
| C. Own app and own database | Most separate, but a second login and more upkeep |

The owner confirmed A: own repo, own app, shared database, same sign-in.

## Screens
Full width with a left sidebar (a bottom bar on phones): Overview, Invoices, Organizations, Settings.

**Overview.** Currency picker (remembers the last choice). Paid this month, unpaid, overdue, next sends. Bar chart of
income per month for the last 12 months. Recent invoices.

**Organizations.** List with logo, name, default currency, unpaid amount. An organization has: logo upload, name,
address (street, city, region, postcode, country), tax/registration number (optional), default currency, default payment
terms in days, notes. Tabs: People, Items, Invoices.
- People: name, email, role (optional), receives as To or Cc by default.
- Items: name, description, unit (item, hour, day, month), price in the organization's currency.

**New invoice**, step by step on one page with a live preview beside it:
1. Organization, then people (To and Cc, prefilled from defaults).
2. Items: pick saved ones or type new (with "save to this organization"). Quantity, price, line total. Optional discount
   (amount or %) and tax (label and %). Reference/PO, note to client.
3. Payment method: attach one of the saved methods; the last one used for that organization is prefilled.
4. Type:
   - One time: send now, or schedule a date and time.
   - Recurring: every N days/weeks, or a day of the month (1-31); start date; optional end date or number of sends.
5. Email: sender name, the part before @, domain (from Settings), subject, body. Prefilled from the default template.
   Placeholders: {{person}}, {{organization}}, {{number}}, {{amount}}, {{due_date}}, {{link}}, {{month}}.
6. Review: exact email and PDF preview, "Send me a test", then Send / Schedule / Start.

**Invoices.** List with filters (Draft, Scheduled, Sent, Overdue, Paid, Cancelled) and a Recurring tab. An invoice page
shows the invoice, its timeline (created, sent, delivered, opened, bounced, paid) and actions: Mark paid, Resend,
Duplicate, Cancel, Download PDF, Copy link.

**Settings.** Business details (name, address, logo, email, tax number); Postmark (server token, account token, message
stream, "Test connection", domain picker showing only DKIM-verified domains); default sender and email template; payment
methods (mobile wallets and bank accounts); time zone and default send time; invoice number format; currencies.

**Client page** /i/<random code>: the invoice, payment details, Download PDF. Not indexed, no login, no other data.

## Rules
- **Numbers:** INV-YYYY-NNN, one running count per year, given at send time, never reused.
- **Copying:** items, organization, sender, payment method and people are copied into an invoice when it is sent. Later
  edits never change it. Drafts and future recurring sends use current details, except line prices, which stay as set on
  the recurring plan.
- **Sent invoices are locked.** To fix one: cancel, duplicate, send the new one.
- **Money** is stored in the smallest unit (cents, paisa) as whole numbers. Line totals round first, then sum.
- **Due date** = send date + payment terms. **Overdue** is worked out from the due date in the set time zone.
- **Day of month:** if the month is shorter, use its last day (31 becomes 30; 29, 30, 31 become 28 or 29 in February).
  The chosen day is kept, so a 31 plan returns to 31 in the next long month.
- **Time zone and time** come from Settings (default Asia/Dhaka, 10:00) and can be changed per invoice. Daylight-saving
  changes keep the same clock time.
- **Late runs:** if a send was missed (outage), it goes out at the next check. If several sends of one recurring plan were
  missed, only the latest goes out and the others are listed for the owner to decide.
- **Sending once:** each planned send has one row with a unique key (plan + date). A run claims the row before sending.
  If Postmark's answer is lost, the row becomes "Check needed" and is not retried by itself.
- **Failed sends:** a clear rejection is retried 3 times over an hour, then marked Failed, shown on Overview, and
  emailed to the owner.
- **Paid:** date (default today), amount received note, and the exchange rates of that day are saved with the invoice.
  "Mark unpaid" undoes it.
- **Income by month** uses the paid date and the saved rate. Unpaid totals use today's rate and are labelled estimates.
- **Currencies:** USD, GBP, EUR, INR, BDT up front; any other ISO currency can be turned on.

## How it is built (builder's call unless noted)
- One Cloudflare Worker serves the app and its API at inv.ytosko.dev (own DNS record; the wildcard stays).
- Interface: React + TypeScript + Tailwind, Ytosko brand (Space Grotesk, navy). Heavy work stays out of the 10 ms budget.
- Database: a separate `invoice` schema in the shared Supabase project, not reachable through Supabase's public data
  API at all. Only the Worker connects (Cloudflare Hyperdrive, own database user limited to this schema), and it checks
  on every request that the signed-in user is the owner. The client page reads through the Worker by code.
- Postmark tokens: encrypted in the database with one key held as a Worker secret; never sent back to the browser
  (Settings shows only "saved" and the last 4 characters).
- Sending uses Postmark's email API with the server token (same token as SMTP), so attachments and tracking work.
- PDF: the same invoice page printed by Cloudflare Browser Run, stored in a private R2 bucket. If it fails, the send waits
  and retries; no email goes out without its PDF.
- One cron trigger every 5 minutes checks for due sends, a few per run.
- Delivery, open and bounce events come from Postmark webhooks protected by a secret in the URL.
- Exchange rates: open.er-api.com, saved daily (has BDT and INR; checked 2026-12-29).
- Logos: stored in R2, PNG/JPG/WebP/SVG up to 2 MB, SVG served safely as an image only.

## Calls made after review (owner can correct any)
- **Look:** `docs/mockup.html` is the design to follow for the app screens. The invoice itself follows
  `docs/invoice-designs.html` (Letterhead, picked by the owner 2026-12-29). Example data is made up.
- **Invoice top:** Ytosko logo, an x sign, then the organization's logo (max 190 x 42 px, never stretched). No logo: the
  organization's name is written. A per-organization switch shows only the Ytosko logo. Upload shows a preview on white,
  so a white logo is caught before it is used.
- **Status display (owner's decision):** two styles, chosen when creating an invoice; the last choice is prefilled.
  Style 1 "Payment line": the line under the logos runs from Sent to Due and fills when paid. Style 2 "Top band": a
  full-width strip with status, amount and date, on every page, 24 px above the logos. Colours: Unpaid true red #E00000, Overdue dark red #8B0000, Paid green
  #047857, Cancelled grey #475569. It follows the current status on the online page and in PDFs downloaded later. The PDF
  attached to the first email says Unpaid and cannot change. Marking paid makes a new PDF with the Paid status.
- **Emails to clients (owner's decision):** only two are ever sent without a click on that invoice's own send button: the
  invoice itself, and the same invoice marked Paid when the owner marks it paid (a ticked box in "Mark paid" that can be
  unticked). No automatic reminders, ever. "Send reminder" is a button on an unpaid invoice: it shows the text first, has
  its own editable template, shows when the last one was sent, and is not available once paid or cancelled.
- **Overdue is private until the owner says so:** the owner sees Overdue from the day after the due date. The client's
  online copy and PDF keep saying Unpaid with the due date, and change to Overdue only when the owner clicks
  "Show as overdue" (no email is sent, can be undone) or sends a reminder past the due date. So a payment the owner forgot to mark never shows the client a red Overdue.
- **Writing help (owner's idea):** an optional Gemini API key in Settings, stored encrypted like the Postmark tokens. A
  "Help me write" button on the email step and the reminder fills in subject and message from a short instruction. The
  owner edits and sends; it never sends by itself. Only the instruction, the current text and placeholder names go to
  Google, never client names, amounts or addresses. Without a key, or if Gemini fails, everything else works the same.
- **Long invoices:** logos, invoice number and addresses are on page 1 only (owner's decision). Later pages start with the
  top band (style 2) or straight with the items (style 1). Table headings repeat, an item never splits across pages, and totals stay together with How to pay on the last page. Every
  page shows "Page X of Y". With more than one page, the total also appears in Details on page 1.
- **Payment methods (owner's decision):** saved once in Settings, and each invoice attaches one. Clients pay directly.
  - Mobile wallet: bKash, Rocket or Nagad; number; account type (personal, agent, merchant); account name.
  - Bank account: bank name (pick from a list of Bangladesh's public and private banks, or type it), branch name, account
    name, account number, SWIFT code, routing number.
  - Only filled-in fields show on the invoice. Details are copied into the invoice when it is sent.
- **Replies** go to the business email in Settings, because the part before the @ may not be a real mailbox.
- **Domain:** only domains already verified in Postmark can be picked. If ytosko.dev is not verified yet, Postmark's own
  records are added next to the existing ones; Google Workspace mail records are not touched.
- **Starting number** can be set in Settings. Old invoices are not imported.
- **Income** is the amount received, prefilled with the invoice total and editable when marking paid (bank fees).
- **Client link after changes:** the same invoice with a clear "Paid" or "Cancelled" label. Cancelling offers to email the
  client, off by default.
- **Currency** starts as the organization's and can be changed per invoice; prices are then typed again, not converted.
- **Resend** can go to a corrected address. Each delivery keeps its own recipient record; the invoice stays locked.
- **Database access without the owner logged in** (scheduled sends, webhooks, client page) uses a restricted role that can
  reach only the `invoice` schema, never a key that opens the website's tables.
- **Repo:** Ytosko-Inc/invoice, public (owner's decision, 2026-12-29). No tokens, client data, addresses or bank details in
  the code or its history.
- **What the invoice shows:** From (business name, person, address, email, optional tax ID), Billed to (organization, person,
  address), Details (issued, due, terms, client PO, currency), items, How to pay with the invoice number as
  reference, subtotal, discount, tax, total due, and a QR code to the private online invoice. Empty fields are hidden.

## Checks before it is called done
Day-of-month dates across leap years and time zones, money rounding, double-run sending, locked invoices, and that another
signed-in user or an anonymous visitor can read nothing are covered by automated tests. A real test invoice is sent to
the owner, the PDF opened, and one recurring send observed.

## Left to the builder
Component choices, exact table layout, wording of empty states, chart library (or none).

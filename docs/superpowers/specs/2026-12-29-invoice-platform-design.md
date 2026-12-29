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
5. Email: sender name, the part before @, domain (from Settings), subject, body. Subject and body start empty.
   Placeholders: {{person}}, {{organization}}, {{number}}, {{amount}}, {{due_date}}, {{link}}, {{month}}.
6. Review: exact email and PDF preview, "Send me a test", then Send / Schedule / Start.

**Invoices.** List with filters (Draft, Scheduled, Sent, Overdue, Paid, Cancelled) and a Recurring tab. An invoice page
shows the invoice, its timeline (created, sent, delivered, opened, bounced, paid) and actions: Mark paid, Resend,
Duplicate, Cancel, Download PDF, Copy link.

**Settings.** Business details (name, address, logo, email, tax number); Postmark (server token, account token, message
stream, "Test connection", domain picker showing only DKIM-verified domains); default sender; payment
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
- **Email text belongs to each invoice (owner's decision):** every invoice has its own subject and body, written and saved
  with it. A recurring invoice keeps its own text and uses it for each send. Changing one never changes another.
- **No subject or no body, no send (owner's decision):** both start empty on every new invoice and are written by hand or
  with Gemini. Send now, Schedule and Start recurring stay blocked, naming what is missing, until both have real text
  (spaces do not count) and every {{placeholder}} is one the app knows. The server checks this too. A draft can be saved
  without them. The Paid email and the reminder follow the same rule; marking paid works without sending an email.
- **Preview with real data (owner's decision):** a Preview button on every invoice shows the exact email (from, to, cc,
  subject, body with all variables filled from this invoice's organization and people) and the PDF. Filled variables are
  highlighted in the preview only. For scheduled and recurring invoices it uses the next send's date and month. The
  number shown is the next expected one, marked as such. Preview sends nothing and uses up no number.
- **{{person}}** is the first person in To. All To and Cc people get the same single email.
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

## Owner's feedback round 2 (2026-12-29). Where this differs from anything above, this wins
- **Overview:** lifetime income by default; filter by year, month, days (7/14/30/90) or a custom range. The chart follows the
  range: daily bars up to 31 days, weekly up to 120, monthly beyond. A donut shows earned, not paid yet and overdue for
  the same range. Currency picker as before.
- **New invoice** has three tabs: Client (organization, then people; a new person or organization can be made right there),
  Items, Mail. A draft opens on the first unfinished tab and earlier tabs stay clickable. Timing, status style, payment
  method, payment terms, PO and sender live in "Invoice settings" behind an icon; their current values show as chips.
- **Items** have a name, quantity, price and up to 5 detail lines.
- **Mail** holds three emails per invoice: when sent, when paid, when cancelled. The first is required to send. The other two
  can be written later, in the Mark as paid and Cancel windows. Cancelling now also emails the client (box ticked).
- **People** get invoices as To, Cc, Bcc or not at all; default per organization, changeable per invoice.
- **Invoice number:** INV + organization's unit code + year + running number, no dashes: INVABC2026001. The code is 2 to 5
  letters, unique, suggested from the name. Each organization has its own count per year. Changing a code affects only
  new invoices. In the invoice header the word "Invoice" and the number have exactly the same width.
- **Invoices list:** filter by status, organization and person; download button and a three-dot menu per row (mark as paid,
  send reminder, show as overdue, download PDF, client's page, send again, cancel); tick several for the same actions and
  one ZIP. Actions that do not fit an invoice's status are skipped and reported.
- **Editing:** drafts, scheduled and recurring invoices can be edited. Sent ones are locked: copy or cancel.
- **History** on an invoice is paged, newest first.
- **Addresses** everywhere: street, street line 2 (optional), city, state/province/division, ZIP or postal code, country.
- **Payment methods** have their own page: a table, and "Add payment method": type first (bank account, mobile wallet,
  cash). Bank: pick from all scheduled banks in Bangladesh with logos, then branch, account name, account number, SWIFT,
  routing. Wallet: bKash, Rocket or Nagad, then number, type, name. Cash: currency only.
- **Sending time:** default in Settings, own time and time zone per invoice.
- **Writing help** always uses the model `gemini-3.1-flash-lite`.
- **Look:** the emblem's radiating lines, client logos, bank logos and small illustrations carry the design. `docs/mockup.html`
  is the reference. Bank and wallet logos belong to their owners and only identify a payment method.
- **Very long values** are tested: 5-letter code with a 3-digit count, 9-digit taka amounts, two-line item names.

## Checks before it is called done
Day-of-month dates across leap years and time zones, money rounding, double-run sending, locked invoices, and that another
signed-in user or an anonymous visitor can read nothing are covered by automated tests. A real test invoice is sent to
the owner, the PDF opened, and one recurring send observed.

## Left to the builder
Component choices, exact table layout, wording of empty states, chart library (or none).

## Owner's feedback round 3 (2026-12-29). Where this differs from anything above, this wins

- **People on an organization** have a name and email only. To, Cc and Bcc are chosen on each invoice, in its Client tab. Each takes several people; To needs at least one. A new person added there is saved to the organization. "Use the same people" copies the choice from that organization's last invoice.
- **Overview:** income summary with the pie beside the bar chart. Clicking a slice or its legend row changes the bar chart and lists those invoices; "See all in Invoices" opens the list with that filter.
- **Paid invoices** have no Send again, reminder or Mark as paid.
- **Duplicate as draft** is on every invoice, including drafts, scheduled, recurring and cancelled, in the 3-dot menu and on the invoice page. The copy has no number, dates or payment.
- **Invoice PDF** shows the bank or wallet name only, never its logo.
- **Payment method logos** are square and all the same size, cash included. Wide logos show only their symbol.
- **Items tab** has no line of setting pills. Those settings live only in Invoice settings, which stays as it was.
- **Status pills:** draft grey, scheduled blue, recurring yellow (#FFE27A), unpaid light red, overdue dark red (#8B0000), paid green, cancelled blood red (#660000). A cancelled PDF uses the same blood red.
- **Bank picker** starts with popular banks, then all Bangladeshi banks, then foreign banks with branches in Bangladesh.
- **Session:** the owner stays signed in on a device until they press Log out (account menu, bottom left). No timeout; the refresh token is stored and renewed.

## Owner's feedback round 4 (2026-12-29). Where this differs from anything above, this wins

### Works with thousands of products, people and organizations
- **Every long list has a search:** choosing an organization, To/Cc/Bcc, saved items on an invoice, invoice list and its organization and people filters, organizations page, an organization's People and Saved items. No list of pills for anything that can grow.
- **Pickers** show recently used first, then the rest; load 30 at a time; work with arrow keys, Enter and Esc; stay open to pick several; and offer to add what was typed when it isn't found. Picking the same item again adds to its quantity. A person can be in only one of To, Cc and Bcc.
- **Search rule:** words in any order; the start of a word counts first, the middle of a word only when nothing else matches. Done in Postgres (pg_trgm index) with a short typing delay, never by loading the whole list.
- **An organization's page** has three tabs: Details, People, Saved items. People and items can be added from a CSV file, with a check before saving. The same email or unit code twice is refused.
- Bulk: "Select all N" covers every match, not only the page.

### Real-life cases
- **Send as paid:** the arrow beside Send, or Invoice settings. Date paid and method are chosen; PDF and client page say Paid, no due date; own email text with {{paid_date}}; counts as income on that date.
- **Finish without email:** gets a number, PDF and link to share by hand; can be emailed later.
- **Part payment:** the amount in Mark as paid can be smaller. Status Partly paid, with the amount left on the PDF. A small missing amount can be counted as bank fees and closed as paid. Income counts money received, on the day it was received.
- **Undo payment** and **Record a refund** (full or part; taken out of income on the refund date). No invoice with money on it can be cancelled or corrected before that.
- **Correct and send again:** an unpaid invoice is changed under the same number; history keeps a note.
- **Email not delivered:** Postmark's bounce webhook marks the invoice, and the address is corrected from there.
- **Recurring:** pause, start again, skip the next one, stop (kept as a draft). **Scheduled:** send now, or don't send (kept as a draft).
- **Discount** (percent or amount) and **tax** (name and percent, after the discount), invoice date, note on the invoice, next number for each organization.
- Leaving a new invoice keeps it as a draft.
- Sending twice by a double click or a retry must never send two emails or use two numbers.

### Where it runs and how PDFs are made
- Cloudflare Workers, as planned. Not Coolify.
- **PDF queue:** every send adds a job to Cloudflare Queues (free plan: 10,000 operations a day, messages kept 24 hours). One consumer takes the jobs in batches, opens one browser session and makes the PDFs one after another in it, saves each to R2, then sends its email. Jobs are also rows in Postgres, so nothing is lost if a message expires; the cron puts unfinished ones back.
- **Limits checked 2026-12-29** (developers.cloudflare.com/browser-run/limits): free plan has 10 browser minutes a day, 3 browsers at once, one new browser every 20 seconds, Quick Actions one request every 10 seconds. A shared session avoids the 10-second limit. Measure the real time for one PDF before trusting any daily number.
- When the day's browser minutes run out, the rest wait and go on the next day, and the owner is told. Urgent sends go before bulk ones.
- A PDF is made once and kept. It is made again only when the invoice changes (paid, corrected, cancelled). Downloads and ZIPs use the saved files; the ZIP is put together in the owner's browser, because a free Worker has 10 ms of CPU for each request.

## Owner's feedback round 5 (2026-12-29). Where this differs from anything above, this wins

- **Volume:** the owner expects 1 or 2 invoices a day at first. The free plan is enough; keep the PDF queue small and simple.
- **Every page and tab has its own address**, and a refresh, a bookmark, a new tab, Back and Forward open exactly that place. Real paths in the app (the mockup uses `#/`): `/overview`, `/invoices`, `/invoices/<number>`, `/invoices/<number>/client-page`, `/invoices/new/client|items|mail`, `/invoices/<number or draft id>/edit/...`, `/organizations`, `/organizations/<unit>/details|people|items`, `/payment-methods`, `/payment-methods/add/...`, `/settings`. Filters, search text, date range and page number are in the address too. People appear there by id, never by email address.
- An invoice being written is saved as it is typed, so a refresh keeps it. Signing out and in again returns to the same page. An unknown address opens Overview.
- Menu items, invoice numbers and organizations are real links (Ctrl+click opens a new tab). The browser tab's title names the page.
- **Search always looks through the whole list, not the page on screen.** Results start on page 1. Clearing the search returns to the page the owner was on. Exact names come first. Two people with the same name both show, told apart by email.
- **Picker lists:** 5 used recently, then the rest, 30 at a time, more on scrolling, with "Showing 30 of 1,353".
- An organization with only one person has that person chosen in To automatically.
- **Browser autofill** must not cover the lists: search fields use type=search, autocomplete=off and never the words email or name in the label, placeholder or field name.

## Owner's feedback round 6 (2026-12-29). Where this differs from anything above, this wins

- **Emails are never empty.** Six ready-made texts: invoice sent, sent as paid, payment received, part payment, reminder, cancelled. Each invoice starts with them, and the owner can change them by hand or with Gemini. (Replaces "email starts empty".) The rule that an email needs a subject and a message before sending stays.
- **Fields that fill in by themselves** are shown as small labels in the text (First name, Items, Total, Due date...), so they can't be misspelled; in HTML they are `{{person}}`, `{{items}}`... `{{items}}` names up to 3 items, otherwise "A, B and 5 more items".
- **Emails are HTML**, built with tables and inline styles, with a plain-text copy sent beside it. Design: logo and number, status line in the invoice's colour, message, items and total, View invoice button, signature. Three switches on each email: Ytosko design, Items and total, Signature.
- **Normal / HTML switch** on every email (invoice Mail tab, Settings, Mark as paid, Cancel, Reminder). The HTML is cleaned on the server too: no scripts, forms, frames, event attributes, or links other than https, mailto and tel.
- **Signature** (Settings): the owner's existing one from `Ytosko-Logo/07-email-signature`, output byte for byte the same. Name, line, email, phones, links and icons can be changed. It is stored in the database, never in the public repo.
- **Settings pages**, each with its own address: Your profile, Business, Email texts, Signature, Sending.
- **Every section has its own Save button**, off until something changes, with "Not saved yet" beside it and a dot on the tab. Postmark and Gemini have **Save and test**. An organization's Details has its Save at the end of the form.
- **Your profile:** name, picture (cut to a 256 px square, kept in R2), sign-in email (read only), change password, log out of other devices. The name is used as the email sender's name.
- **Buttons that can't be used yet** never react to hover, and the reason is shown beside Next.
- **Quantity** has up and down arrows (also the arrow keys; never under 1), on each line and in the item search for items already on the invoice. There, going under 1 takes the item off.
- `docs/mockup.html` now contains the real signature (phone numbers): do not commit it to the public repo.
- **Email layout:** a white card, 600 px at most, in the middle of a light background in every client (Outlook gets its own fixed table). On phones it fills the screen and the signature goes into one column. "See it full size" shows the computer and phone versions side by side. Before going live, send all six emails to real Gmail (web and phone) and Outlook and look at them.
- **Whose text is it:** Settings > Email texts is the starting text. An invoice copies it when it is created, and from then on the two are separate: a change on an invoice stays on that invoice (a recurring invoice uses its own text every time), and a change in Settings only reaches invoices created later.
- **What Gemini writes:** only the subject and the words of the message, never the layout. The prompt gives it the kind of email, the owner's instruction and the list of allowed fields, and asks for a fixed JSON answer: `subject` (plain text) and `body` using only `<p>`, `<br>`, `<b>`, `<i>`, `<ul>`, `<ol>`, `<li>`, with no styles, images, links, signature, greeting to a made-up name, or amounts and dates typed out instead of fields. The server checks it: other tags are removed, an unknown field or a missing needed field (for example due date on a new invoice) means one retry, then the ready-made text is kept and the owner is told. The app puts the words into its own tested 600 px centered template, so the layout never depends on the AI.
- **Names in the real app (the mockup is finished and stays as it is):** "normal text" confused the owner. Use "default text": the link on an invoice is "Edit the default text for new invoices", the button is "Use the default text". The invoice being written is saved before the link opens Settings.
- **The Gemini prompt must carry the HTML rules above in full** (allowed tags, one `<p>` for each paragraph, fields written as `{{name}}`, no layout, styles, images or signature), with one good example for each of the six kinds of email.
- **Owner's rule for email texts (final):** creating an invoice, drafts included, copies all six current email texts from Settings and saves them with that invoice. A later change in Settings never touches an existing invoice, whether or not its text was edited. This also covers emails sent later from an old invoice (paid, part payment, reminder, cancelled). A recurring invoice keeps its own copy for every issue. A duplicate is a new invoice: it takes the current texts, except a text the owner had edited on the original, which is carried over.
- **No link to the default texts on an invoice.** "Change the normal text" is removed (this replaces the renamed link above). Only "Undo my changes" stays, and it brings back the copy saved with that invoice, not the newest text in Settings.
- Tests to write: change a text in Settings after creating an invoice, then mark that invoice paid, remind and cancel it; each email must use the old text.

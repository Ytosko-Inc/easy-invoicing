# Easy Invoicing

**Open-source invoicing that you host yourself, for one person or a small business.** It makes branded PDF invoices, emails them, repeats them on time and shows what came in. It runs on the free plans of Cloudflare and Supabase.

[![Check](https://github.com/Ytosko-Inc/easy-invoicing/actions/workflows/check.yml/badge.svg)](https://github.com/Ytosko-Inc/easy-invoicing/actions/workflows/check.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-0F172A)](LICENSE)

![Writing an invoice: the items on the left, the finished invoice on the right](docs/images/editor.webp)

[Front page](https://inv.ytosko.dev) · [Try it on your computer](#try-it-on-your-computer) · [Put your own online](#put-your-own-online) · [Make it yours](#make-it-yours)

## What it does

- **Invoices with your brand.** Your logo and the client's, a line or band that shows the status, bank details, and a QR code to the online invoice. PDF included.
- **Now, on a date, or again and again.** Every month on a day, every few weeks or every few days. Send one early or one more, pause, skip one, or stop after a number of times.
- **HTML emails** for a new invoice, a reminder, a part payment, a full payment and a cancellation. Write them as text or HTML, or let Gemini write a first version (optional).
- **Real payments.** Part payments, bank fees, refunds, undo, and "correct and send again" under the same number.
- **Long lists.** Clients with thousands of saved items and people. Search in any word order, import from CSV.
- **Income** by day, week or month, in dollars, euros, pounds, taka and rupees, using the exchange rate of the day the money came ([Rates By Exchange Rate API](https://www.exchangerate-api.com)).
- **A private page for each invoice.** Your client opens it from the email, without an account.

What it does not do: take card payments, work for a team (there is one sign-in, yours), or keep your full accounts.

## Pictures

| Income | Invoices |
|---|---|
| ![Overview with income by month](docs/images/overview.webp) | ![Invoice list with filters and statuses](docs/images/invoices.webp) |
| **Saved items of a big client** | **What the client gets** |
| ![Searching 2,402 saved items](docs/images/items.webp) | ![A partly paid invoice](docs/images/invoice-part.webp) |

Every name, amount and bank detail in the pictures is made up.

## How it works

```mermaid
flowchart LR
  you([You]) --> app[React app]
  client([Your client]) --> page[Private invoice page]
  app --> worker[Cloudflare Worker]
  page --> worker
  cron[[Every 5 minutes]] --> worker
  worker -->|Hyperdrive| db[(Supabase Postgres)]
  worker --> r2[(R2: PDFs and logos)]
  worker --> browser[Browser Run: makes the PDF]
  worker --> postmark[Postmark: sends the email]
```

One Worker serves the app and its API. The database does the searching and keeps the list of emails to send, so a double click or a retry can't send an email twice. A sent invoice keeps its own copy of the client, bank and business details, so it never changes later.

Built with TypeScript, React, Hono and Vite.

## Try it on your computer

You need [Node.js](https://nodejs.org) 22.18 or newer, [Docker](https://docs.docker.com/get-started/get-docker/) (running) and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

```sh
git clone https://github.com/Ytosko-Inc/easy-invoicing.git
cd easy-invoicing
npm install
npm run db:setup
npm run db:seed
npm run dev
```

Open <http://localhost:5170/overview> and sign in with `owner@example.com` and the password `easy-invoicing`.

`db:setup` starts a local Supabase and makes the tables. The first time it downloads its parts, which can take a few minutes. `db:seed` adds made-up clients and invoices. Without a Postmark token nothing can be emailed. `supabase stop` stops the database.

## Put your own online

The [setup guide](docs/setup.md) has every step. In short:

1. **Supabase:** make a project, add yourself as the only user, turn off sign-ups.
2. **Tables:** run the files in [`db/`](db) in the SQL editor, then make a restricted database user for the app.
3. **Cloudflare:** make a Hyperdrive connection to that user, and an R2 bucket.
4. **`deploy.json`:** copy `deploy.example.json` and fill it in. Git ignores it.
5. **`npm run deploy`**, then connect your own domain.
6. **Postmark:** verify your domain and paste two tokens in Settings. A Gemini key is optional.

## Make it yours

| What | Where |
|---|---|
| Name, website, colours, invoice number prefix, thank-you line | [`brand.ts`](brand.ts) |
| Logo and mark | `public/brand/` (keep the PNG too: many email apps don't show SVG) |
| Browser and phone icons | `public/favicon.*`, `public/icon-*.png`, `public/apple-touch-icon.png` |
| Your address | `appUrl` in `deploy.json`. The canonical link, sitemap, robots.txt and social tags follow it. |
| The public front page and its picture | `index.html` and `public/social.png`. It describes this project, so write your own words, or remove everything except a link to `/overview`. |
| Banks and wallets | [`shared/banks.ts`](shared/banks.ts) and `public/banks/`. The list has banks and wallets used in Bangladesh; replace it with yours. |
| Currencies | `Currency` in [`shared/types.ts`](shared/types.ts) and the list in [`shared/money.ts`](shared/money.ts). Amounts have two decimals, so a currency without cents needs more work. |

## Free plans

Checked in December 2026. These companies can change them.

| Service | Free each month or day | What it means here |
|---|---|---|
| [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 requests a day, 10 ms of CPU each | Plenty for one owner |
| [Browser Run](https://developers.cloudflare.com/browser-run/limits/) | 10 minutes a day | Makes the PDFs. More than that waits for the next day. |
| [R2](https://developers.cloudflare.com/r2/pricing/) | 10 GB | Keeps PDFs and logos. Cloudflare asks for a payment method. |
| [Supabase](https://supabase.com/pricing) | 500 MB database, 2 projects | Pauses after a week without activity |
| [Postmark](https://postmarkapp.com/pricing) | 100 emails a month | More needs a paid plan |

You also need a domain name, because email is sent from it.

## Security

- Only one account can use the app. The server checks it on every request.
- The database user can reach the `invoice` schema and nothing else in your Supabase project.
- Postmark and Gemini keys are encrypted in the database. They never go back to the browser.
- An invoice's page has a long random address and shows only that invoice.
- Email HTML is cleaned on the server, uploaded SVG files can't run scripts, and every page has a Content-Security-Policy.

Found a problem? See [SECURITY.md](SECURITY.md).

## Project structure

```text
app/       the React app: screens, pickers, shared parts
worker/    the API, sending, PDFs and the timer
shared/    rules used by both: money, dates, statuses, the invoice, emails
db/        the tables, in order
site/      robots.txt, sitemap, manifest and llms.txt; your address is filled in when it builds
public/    logos, icons, fonts, bank pictures and header rules
index.html the public front page
test/      tests; they run without Docker
```

`npm run check` runs the types, the tests and the build.

## Contributing

Bug reports and small, focused changes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Made by [Ytosko](https://ytosko.dev).

The licence covers the code. The Ytosko name and logo belong to Ytosko: use your own in your copy. Bank and wallet names and logos belong to their owners and are here only to show where to pay. Space Grotesk and Inter are under the [SIL Open Font License](https://openfontlicense.org).

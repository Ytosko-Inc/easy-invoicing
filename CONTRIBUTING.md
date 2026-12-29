# Contributing

Thank you for helping. This is a small app for one owner, and it should stay easy to read.

## Before you start

- **A bug:** open an issue with the steps, or send the fix with a test that fails without it.
- **A new feature:** open an issue first. Things most owners would not miss usually stay out: team accounts, card payments, full accounting.
- **A security problem:** don't open an issue. See [SECURITY.md](SECURITY.md).

## Run it

Follow [Try it on your computer](README.md#try-it-on-your-computer). Before a pull request, run:

```sh
npm run check
```

It runs the types, the tests and the build. The tests use a Postgres in memory, so they don't need Docker.

## Rules of the code

- Simple words, short files, few comments. No abstraction for a single use.
- **Money** is a whole number in the smallest unit (cents, paisa). Use `shared/money.ts`.
- **Days** are `YYYY-MM-DD` text in the owner's time zone. Use `shared/dates.ts`.
- **Search** runs in the database, a page at a time. Never load a whole list.
- **Every page, tab, filter and page number** is in the address, so refresh and Back work.
- **Every `/api/` route** needs the owner, except the public ones in `worker/auth.ts`. Check input on the server.
- **Database changes** go in a new file in `db/` that is safe to run twice.
- Screens work at 390 px wide, with a keyboard, and with a contrast of at least 4.5:1.
- Never commit keys, real addresses, phone numbers, bank details or client data. Examples are made up.

## If you change `index.html`

The small script at the top is allowed by its code in `public/_headers`. If you change it, `npm test` fails and shows the new code.

By sending a change you agree that it is under the [MIT licence](LICENSE).

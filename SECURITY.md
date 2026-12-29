# Security

## Report a problem

Please don't open a public issue. Use [Report a vulnerability](https://github.com/Ytosko-Inc/easy-invoicing/security/advisories/new) on GitHub. Only the maintainers can read it.

Tell us what you did, what happened, and which version (commit) you used. Please test on your own copy, never on someone else's: other addresses hold real invoices of real people.

Fixes go to the `main` branch. There are no older versions with support.

## What must always be true

1. Client data needs the owner's sign-in. The only exception is one invoice, opened by its own private address.
2. Uploaded pictures and email HTML never run a script.
3. Postmark and Gemini keys are encrypted, and never sent back to the browser.
4. The app's database user can't read anything outside the `invoice` schema.
5. One send makes one email and one number, also after a double click or a retry.

If you can break one of these, we want to know.

## If you run your own copy

- Keep `ENCRYPTION_KEY` in a password manager. Without it the saved keys can't be read.
- Turn off sign-ups in Supabase and use a long password.
- Never commit `deploy.json`, `.dev.vars` or `.env.secrets`. Git ignores all three.
- Update now and then: `git pull`, `npm install`, run any new file in `db/`, `npm run deploy`.

# Put your own copy online

You need about an hour, a computer with [Node.js](https://nodejs.org) 22.18 or newer, and a domain name. First try the app [on your computer](../README.md#try-it-on-your-computer), so you know what you are setting up.

You will open three accounts: [Supabase](https://supabase.com) (database and sign-in), [Cloudflare](https://dash.cloudflare.com/sign-up) (the app itself) and [Postmark](https://postmarkapp.com) (email). All three have a free plan. Cloudflare asks for a payment method before it gives you file storage, and does not charge while you stay inside the free limits.

The commands work the same in PowerShell, macOS and Linux. Run them in the project folder, after `npm install`.

## 1. Supabase

1. Make a new project. Choose a region near you and keep the database password somewhere safe.
2. Open **Authentication > Users**, press **Add user > Create new user**, and enter your email and a long password. This is your sign-in for the app.
3. Open that user and copy its **User UID**.
4. In the sign-in settings of **Authentication**, turn off **Allow new users to sign up**. The app only lets you in anyway; this keeps strangers out of your project too.
5. Open **Project settings > API keys** and copy the **publishable key**. It is safe to show in a browser. You don't need the secret key.

## 2. The tables

1. Open the **SQL editor**. Run every file in [`db/`](../db), in the order of their numbers, starting with [`001_init.sql`](../db/001_init.sql). They are safe to run twice.
2. Make a database user that can only reach the invoices. Change the password first: use letters and numbers, at least 24 of them.

```sql
create role invoice_app login password 'CHANGE-THIS-PASSWORD';
grant usage on schema invoice to invoice_app;
grant select, insert, update, delete on all tables in schema invoice to invoice_app;
grant usage, select on all sequences in schema invoice to invoice_app;
grant execute on all functions in schema invoice to invoice_app;
alter default privileges in schema invoice grant select, insert, update, delete on tables to invoice_app;
alter default privileges in schema invoice grant usage, select on sequences to invoice_app;
```

The last two lines cover tables that a later update adds.

## 3. Cloudflare

Sign in. A browser window opens.

```sh
npx cf auth login
```

**The connection to your database.** In Supabase press **Connect** and look at **Direct connection**: you need its host, which looks like `db.abcdefgh.supabase.co`. Use the direct one, not a pooler; Hyperdrive does the pooling itself.

```sh
npx cf hyperdrive create --name easy-invoicing --origin-scheme postgres --origin-host db.abcdefgh.supabase.co --origin-port 5432 --origin-database postgres --origin-user invoice_app --origin-password CHANGE-THIS-PASSWORD
```

Copy the `id` from the answer. Then turn off its cache. Without this you would see old amounts for up to a minute after a change.

```sh
npx cf hyperdrive edit YOUR-HYPERDRIVE-ID --caching-disabled
```

**The place for files.** If you have never used R2, open **R2** in the Cloudflare dashboard once and accept its free plan.

```sh
npx cf r2 buckets create --name easy-invoicing
```

## 4. Your settings

Copy `deploy.example.json` to `deploy.json` and fill it in:

| Name | What to put there |
|---|---|
| `name` | The name of the Worker, for example `easy-invoicing` |
| `supabaseUrl` | `https://abcdefgh.supabase.co`, without a slash at the end |
| `supabaseKey` | The publishable key |
| `ownerEmail` | The email you sign in with |
| `ownerId` | The User UID. When it is there, only this exact user can come in. |
| `appUrl` | The address your copy will have, for example `https://invoices.example.com` |
| `hyperdriveId` | The id from step 3 |
| `bucket` | The name of the R2 bucket |
| `brandfetchId` | Optional. A free client ID from [Brandfetch](https://brandfetch.com/developers), for sharper bank and wallet logos. Without it the pictures in `public/banks` are used. Your browser then asks Brandfetch for the logos of the banks you look at. |

Then make two secrets. This writes them to `.env.secrets`, and stops if that file is there already.

```sh
node -e "const {randomBytes:r}=require('crypto');require('fs').writeFileSync('.env.secrets','ENCRYPTION_KEY='+r(32).toString('base64')+'\nWEBHOOK_SECRET='+r(24).toString('hex')+'\n',{flag:'wx'})"
```

**Save `ENCRYPTION_KEY` in a password manager.** It locks your Postmark and Gemini keys in the database. If you lose it, you have to enter them again.

Git ignores `deploy.json` and `.env.secrets`. Never commit them.

## 5. Make it yours

Change `brand.ts` and the logos before you go online. The list is in the [README](../README.md#make-it-yours). See it with `npm run dev`.

## 6. Go online

The first time, send the secrets too:

```sh
npm run deploy -- --secrets-file .env.secrets
```

Later, this is enough:

```sh
npm run deploy
```

**Your own address.** The domain must use Cloudflare for its DNS. In the dashboard open **Workers & Pages**, your Worker, then **Settings > Domains & Routes > Add > Custom domain**, and enter the address you wrote in `appUrl`. The certificate is made for you; it can take a few minutes. After it works, turn off the `workers.dev` address on the same page, so there is only one door.

Open your address, press **Sign in** and use the account from step 1.

## 7. Email

1. In Postmark make a **Server**. New accounts can only send to your own domain until Postmark approves them, so ask for approval early.
2. Under **Sender Signatures** add your domain and put the DKIM and Return-Path records it shows into your DNS. Wait until both are verified.
3. In the app open **Settings > Sending**. Paste the **Server API token** (from the server's page) and the **Account API token** (from your account's page), then press **Save and test**.
4. Choose your domain and the name before the @.

The app tells Postmark where to report emails that don't arrive, so there is no webhook to set up by hand.

Now send an invoice to yourself before you send one to a client.

**Optional: help with writing.** Make a key in [Google AI Studio](https://aistudio.google.com/apikey) and paste it in **Settings > Sending**. The app gives Gemini your instruction and the names of the fields, not the client's name or the amounts.

## Update

```sh
git pull
npm install
```

Run any new file in `db/` in the SQL editor, then `npm run deploy`. If you changed `brand.ts` or the logos, keep those changes in your own fork.

## Back up

The free Supabase plan has no backups to download. Once in a while save your own. You need the direct connection string from **Connect**, with your database password:

```sh
npx supabase db dump --db-url "YOUR-CONNECTION-STRING" --schema invoice --data-only -f backup.sql
```

The PDFs can be made again from the database. Uploaded logos are only in R2.

## If something is wrong

| What you see | What to check |
|---|---|
| "This account can not use this app" | `ownerEmail` and `ownerId` in `deploy.json` belong to the user you sign in with. Deploy again after a change. |
| Sign-in never finishes | `supabaseUrl` has no slash at the end, and the key is the publishable one. |
| "Something went wrong" on every page | The database: does `invoice_app` have the password you gave to Hyperdrive, and did you run all files in `db/`? |
| "permission denied for schema invoice" in the logs | Run the `grant` lines of step 2 again. |
| Changes show up a minute later | The Hyperdrive cache is on. See step 3. |
| No email arrives | Is the domain verified, and is your Postmark account approved? The invoice's history shows the reason. |
| The PDF can not be made, and emails wait | Does **Security > Bots** in Cloudflare block bots on your domain? The PDF is made by Cloudflare's own browser, which opens `/print/...` on your address and counts as a bot. Turn Bot Fight Mode off for this domain. |
| Sending waits until tomorrow | The 10 free browser minutes of the day are used up. |
| Supabase says the project is paused | Open it in the Supabase dashboard and press **Restore**. |

The Worker's logs are in the Cloudflare dashboard, under your Worker, **Observability**.

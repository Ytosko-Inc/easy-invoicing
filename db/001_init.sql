-- Easy Invoicing. Everything lives in its own schema and is not reachable through Supabase's public API.
-- Safe to run more than once.
create schema if not exists invoice;
create extension if not exists pg_trgm with schema public;
revoke all on schema invoice from public;

create table if not exists invoice.settings (
  part text primary key check (part in ('profile','business','signature','texts','sending')),
  value jsonb not null, updated_at timestamptz not null default now());

-- Encrypted with ENCRYPTION_KEY, which only the Worker has. `hint` is the last 4 characters.
create table if not exists invoice.secrets (
  name text primary key check (name in ('server','account','gemini')), value text not null, hint text not null, updated_at timestamptz not null default now());

create table if not exists invoice.methods (
  id uuid primary key default gen_random_uuid(), type text not null check (type in ('bank','wallet','cash')), name text not null,
  holder text not null default '', number text not null default '', branch text not null default '', kind text not null default '',
  swift text not null default '', routing text not null default '', currency text, hidden boolean not null default false, created_at timestamptz not null default now());

create table if not exists invoice.orgs (
  id uuid primary key default gen_random_uuid(), name text not null check (name <> ''), unit text not null unique check (unit ~ '^[A-Z]{2,5}$'),
  currency text not null, terms int not null default 14 check (terms between 0 and 365), address jsonb not null default '{}', logo text,
  last_people jsonb not null default '{"to":[],"cc":[],"bcc":[]}', last_used timestamptz, created_at timestamptz not null default now(),
  search text generated always as (lower(name || ' ' || unit)) stored);

create table if not exists invoice.people (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references invoice.orgs on delete cascade, name text not null check (name <> ''), email text not null,
  hidden boolean not null default false, last_used timestamptz, created_at timestamptz not null default now(),
  search text generated always as (lower(name || ' ' || email)) stored);
create unique index if not exists people_email on invoice.people (org_id, lower(email)) where not hidden;

create table if not exists invoice.items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references invoice.orgs on delete cascade, name text not null check (name <> ''),
  details jsonb not null default '[]', price bigint not null default 0 check (price >= 0), hidden boolean not null default false,
  last_used timestamptz, created_at timestamptz not null default now(),
  search text generated always as (lower(name || ' ' || details::text)) stored);
create unique index if not exists items_name on invoice.items (org_id, lower(name)) where not hidden;

create index if not exists orgs_search on invoice.orgs using gin (search gin_trgm_ops);
create index if not exists people_search on invoice.people using gin (search gin_trgm_ops);
create index if not exists items_search on invoice.items using gin (search gin_trgm_ops);
create index if not exists people_org on invoice.people (org_id, last_used desc nulls last);
create index if not exists items_org on invoice.items (org_id, last_used desc nulls last);

-- One running count for each organization and year. A number is taken only when an invoice is really sent, and never reused.
create table if not exists invoice.counters (org_id uuid not null references invoice.orgs on delete cascade, year int not null, next int not null default 1 check (next > 0), primary key (org_id, year));

create table if not exists invoice.invoices (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                       -- the client's private address
  org_id uuid references invoice.orgs,
  number text unique,
  -- overdue is worked out from due_on; it is not stored
  status text not null default 'draft' check (status in ('draft','scheduled','recurring','unpaid','part','paid','cancelled','refunded')),
  people jsonb not null default '{"to":[],"cc":[],"bcc":[]}', content jsonb not null, texts jsonb not null,
  mode text not null default 'now' check (mode in ('now','later','rec','none')), schedule jsonb,
  currency text not null default 'USD', total bigint not null default 0, received bigint not null default 0,
  paid_first date, issued_on date, due_on date, paid_on date, cancelled_on date, refunded_on date,
  sent_at timestamptz, next_at timestamptz, paused boolean not null default false, runs int not null default 0,
  overdue_shown boolean not null default false, no_email boolean not null default false, bounced text,
  -- organization, person, business and method exactly as they were when it was sent
  snapshot jsonb,
  plan_id uuid references invoice.invoices on delete set null,      -- the recurring invoice that made this one
  plan_day date, revision int not null default 1, pdf_key text, pdf_revision int,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  search text not null default '',
  unique (plan_id, plan_day));
create index if not exists invoices_list on invoice.invoices (issued_on desc nulls first, created_at desc);
create index if not exists invoices_org on invoice.invoices (org_id, created_at desc);
create index if not exists invoices_due on invoice.invoices (next_at) where next_at is not null and not paused;
create index if not exists invoices_search on invoice.invoices using gin (search gin_trgm_ops);

create table if not exists invoice.payments (
  id uuid primary key default gen_random_uuid(), invoice_id uuid not null references invoice.invoices on delete cascade,
  on_date date not null, amount bigint not null check (amount <> 0),      -- below zero is a refund
  fee bigint not null default 0, method_id uuid references invoice.methods, rates jsonb, created_at timestamptz not null default now());
create index if not exists payments_day on invoice.payments (on_date);
create index if not exists payments_invoice on invoice.payments (invoice_id);

-- The queue: one row for each email. `key` makes a second click or a second run do nothing.
create table if not exists invoice.jobs (
  id uuid primary key default gen_random_uuid(), invoice_id uuid not null references invoice.invoices on delete cascade, key text not null unique,
  kind text not null check (kind in ('sent','pre','paid','part','remind','cancelled')), mail jsonb not null, people jsonb not null, facts jsonb not null default '{}',
  -- check: Postmark's answer was lost, so it is never sent again by itself
  state text not null default 'waiting' check (state in ('waiting','working','sent','failed','check')),
  attempts int not null default 0, run_after timestamptz not null default now(), claimed_at timestamptz, message_id text, error text, created_at timestamptz not null default now());
create index if not exists jobs_waiting on invoice.jobs (run_after) where state in ('waiting','working');
create index if not exists jobs_message on invoice.jobs (message_id);

create table if not exists invoice.events (
  id bigint generated always as identity primary key, invoice_id uuid not null references invoice.invoices on delete cascade,
  at timestamptz not null default now(), text text not null, key text unique);
create index if not exists events_invoice on invoice.events (invoice_id, at desc, id desc);

create table if not exists invoice.rates (day date primary key, usd jsonb not null);

create or replace function invoice.take_number(org uuid, y int) returns int language sql as $$
  insert into invoice.counters as c (org_id, year, next) values (org, y, 2)
  on conflict (org_id, year) do update set next = c.next + 1 returning next - 1 $$;

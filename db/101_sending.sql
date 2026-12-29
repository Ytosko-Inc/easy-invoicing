-- Sending: what the queue has to remember so that no email goes out twice and none is lost. Safe to run more than once.

-- `claim` is new each time a run takes the job, so a run that woke up late can't touch it any more.
-- `handed_at` is saved just before Postmark is called: after that, only the owner may send it again.
-- `stuck_since` is when it first had to wait for its PDF. `seq` is the order in which the emails were asked for.
alter table invoice.jobs add column if not exists seq bigint generated always as identity;
alter table invoice.jobs add column if not exists claim uuid;
alter table invoice.jobs add column if not exists handed_at timestamptz;
alter table invoice.jobs add column if not exists stuck_since timestamptz;
create index if not exists jobs_invoice on invoice.jobs (invoice_id, seq);
create index if not exists jobs_trouble on invoice.jobs (state) where state in ('failed','check');

-- Why a planned invoice could not go out. It counts only while `problem_for` is still `updated_at`: any change by the owner makes it try again.
alter table invoice.invoices add column if not exists problem text;
alter table invoice.invoices add column if not exists problem_at timestamptz;
alter table invoice.invoices add column if not exists problem_for timestamptz;

-- The same line as in 105: a recurring invoice passes these texts on to the invoices it makes.
alter table invoice.invoices add column if not exists first_texts jsonb;

-- What the owner got an email about, so there is never a second one for the same thing.
create table if not exists invoice.told (key text primary key, at timestamptz not null default now());
create index if not exists events_missed on invoice.events (at) where key like 'missed:%';

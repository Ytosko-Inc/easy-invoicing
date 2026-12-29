-- The same line is in 101_sending.sql. It is here so that undoing a payment can stop an email that is still being made.
alter table invoice.jobs add column if not exists handed_at timestamptz;

-- What an invoice says about the client, next to the name and the address. Both are optional.
alter table invoice.orgs add column if not exists company_no text not null default '';
alter table invoice.people add column if not exists phone text not null default '';

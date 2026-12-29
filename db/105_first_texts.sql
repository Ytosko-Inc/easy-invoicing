-- The six email texts exactly as they were copied when the invoice was made, for "Undo my changes" and for duplicates.
alter table invoice.invoices add column if not exists first_texts jsonb;

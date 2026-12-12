alter table public.shift_exchange_monthly_memos
  add column if not exists order_document_number text,
  add column if not exists order_document_date date;

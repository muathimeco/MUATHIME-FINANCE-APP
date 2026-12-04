alter table public.customer_displays
  add column if not exists paired_at timestamptz;

update public.customer_displays
set paired_at = created_at
where pair_code is null and paired_at is null and status = 'ACTIVE';

comment on column public.customer_displays.paired_at is
  'Timestamp when the one-time pairing code was successfully consumed.';

-- Muathime public-schema lockdown.
-- Run ONLY after the replacement Edge Function is deployed and verified.
-- The browser must call the Edge Function; its server-side secret key bypasses RLS.
-- This migration is intentionally limited to application tables known to the legacy backend.
-- It does not reset, drop, or rewrite business records. Safe to re-run.
begin;

do $$
declare
  table_name text;
  app_tables text[] := array[
    'organisations', 'members', 'access_codes', 'sessions', 'products',
    'inventory_movements', 'transactions', 'expenses', 'credits',
    'credit_sale_details', 'repayments', 'shifts', 'audit_logs',
    'product_batches', 'suppliers', 'purchase_orders', 'purchase_order_items',
    'login_attempts'
  ];
begin
  foreach table_name in array app_tables loop
    if to_regclass(format('public.%I', table_name)) is not null then
      execute format('alter table public.%I enable row level security', table_name);
      execute format('revoke all on table public.%I from public, anon, authenticated', table_name);
    end if;
  end loop;
end $$;

do $$
begin
  if to_regclass('public.login_attempts_id_seq') is not null then
    execute 'revoke all on sequence public.login_attempts_id_seq from public, anon, authenticated';
  end if;
end $$;

commit;

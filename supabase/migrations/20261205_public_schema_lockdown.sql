-- Muathime public-schema lockdown
-- Browser access is through the Edge Function, which uses service_role.
-- This blocks direct anon/authenticated access to public application tables.
begin;
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname='public'
  loop
    execute format('alter table %I.%I enable row level security', r.schemaname, r.tablename);
    execute format('revoke all on table %I.%I from public, anon, authenticated', r.schemaname, r.tablename);
  end loop;
end $$;
commit;

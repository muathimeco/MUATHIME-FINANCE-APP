-- Muathime public-schema lockdown
-- The browser talks only to the Edge Function. The Edge Function uses service_role.
-- This blocks direct anon/authenticated access to application tables while preserving
-- server-side service_role access. Safe to re-run.
begin;
do $$
declare r record;
begin
  for r in
    select schemaname, tablename
    from pg_tables
    where schemaname='public'
  loop
    execute format('alter table %I.%I enable row level security', r.schemaname, r.tablename);
    execute format('revoke all on table %I.%I from public, anon, authenticated', r.schemaname, r.tablename);
  end loop;
end $$;
revoke all on sequence public.login_attempts_id_seq from public, anon, authenticated;
commit;

-- Muathime complete schema inspection (READ ONLY)
-- This query only reads PostgreSQL metadata. It does not modify application data.
select jsonb_pretty(jsonb_build_object(
  'tables', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', c.table_schema || '.' || c.table_name,
      'columns', (
        select jsonb_agg(jsonb_build_object(
          'name', a.column_name, 'type', a.data_type, 'udt', a.udt_name,
          'nullable', a.is_nullable, 'default', a.column_default
        ) order by a.ordinal_position)
        from information_schema.columns a
        where a.table_schema=c.table_schema and a.table_name=c.table_name
      )
    ) order by c.table_name)
    from information_schema.tables c
    where c.table_schema='public' and c.table_type='BASE TABLE'
  ), '[]'::jsonb),
  'constraints', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', tc.table_name, 'name', tc.constraint_name,
      'type', tc.constraint_type, 'definition', pg_get_constraintdef(pc.oid)
    ) order by tc.table_name, tc.constraint_name)
    from information_schema.table_constraints tc
    join pg_constraint pc on pc.conname=tc.constraint_name
    join pg_namespace pn on pn.oid=pc.connamespace and pn.nspname=tc.constraint_schema
    where tc.constraint_schema='public'
  ), '[]'::jsonb),
  'rls', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', schemaname || '.' || tablename, 'rls_enabled', rowsecurity
    ) order by tablename)
    from pg_tables where schemaname='public'
  ), '[]'::jsonb),
  'policies', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', tablename, 'name', policyname, 'command', cmd,
      'roles', roles, 'using', qual, 'check', with_check
    ) order by tablename, policyname)
    from pg_policies where schemaname='public'
  ), '[]'::jsonb),
  'functions', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', p.proname,
      'arguments', pg_get_function_identity_arguments(p.oid),
      'returns', pg_get_function_result(p.oid),
      'definition', pg_get_functiondef(p.oid)
    ) order by p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prokind='f'
  ), '[]'::jsonb)
)) as muathime_complete_schema_audit;

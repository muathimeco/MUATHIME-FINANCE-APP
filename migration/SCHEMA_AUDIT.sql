-- Muathime schema audit (READ ONLY)
-- Run in Supabase Dashboard > SQL Editor. This does not modify business data.
-- Copy the JSON result and share it here. Do not include secret keys.

select jsonb_pretty(jsonb_build_object(
  'tables', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', c.table_schema || '.' || c.table_name,
      'columns', (
        select jsonb_agg(jsonb_build_object(
          'name', a.column_name,
          'type', a.data_type,
          'udt', a.udt_name,
          'nullable', a.is_nullable,
          'default', a.column_default
        ) order by a.ordinal_position)
        from information_schema.columns a
        where a.table_schema=c.table_schema and a.table_name=c.table_name
      )
    ) order by c.table_name)
    from information_schema.tables c
    where c.table_schema='public' and c.table_type='BASE TABLE'
      and c.table_name in (
        'organisations','members','access_codes','sessions','products',
        'inventory_movements','transactions','expenses','credits',
        'credit_sale_details','repayments','shifts','audit_logs',
        'product_batches','suppliers','purchase_orders','purchase_order_items'
      )
  ), '[]'::jsonb),
  'constraints', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', tc.table_name,
      'name', tc.constraint_name,
      'type', tc.constraint_type,
      'definition', pg_get_constraintdef(pc.oid)
    ) order by tc.table_name, tc.constraint_name)
    from information_schema.table_constraints tc
    join pg_constraint pc on pc.conname=tc.constraint_name
    join pg_namespace pn on pn.oid=pc.connamespace and pn.nspname=tc.constraint_schema
    where tc.constraint_schema='public'
      and tc.table_name in (
        'organisations','members','access_codes','sessions','products',
        'inventory_movements','transactions','expenses','credits',
        'credit_sale_details','repayments','shifts','audit_logs',
        'product_batches','suppliers','purchase_orders','purchase_order_items'
      )
  ), '[]'::jsonb),
  'rls', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', schemaname || '.' || tablename,
      'rls_enabled', rowsecurity
    ) order by tablename)
    from pg_tables
    where schemaname='public'
      and tablename in (
        'organisations','members','access_codes','sessions','products',
        'inventory_movements','transactions','expenses','credits',
        'credit_sale_details','repayments','shifts','audit_logs',
        'product_batches','suppliers','purchase_orders','purchase_order_items'
      )
  ), '[]'::jsonb),
  'policies', coalesce((
    select jsonb_agg(jsonb_build_object(
      'table', tablename,
      'name', policyname,
      'command', cmd,
      'roles', roles,
      'using', qual,
      'check', with_check
    ) order by tablename, policyname)
    from pg_policies
    where schemaname='public'
      and tablename in (
        'organisations','members','access_codes','sessions','products',
        'inventory_movements','transactions','expenses','credits',
        'credit_sale_details','repayments','shifts','audit_logs',
        'product_batches','suppliers','purchase_orders','purchase_order_items'
      )
  ), '[]'::jsonb),
  'rpc_functions', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', p.proname,
      'arguments', pg_get_function_identity_arguments(p.oid),
      'returns', pg_get_function_result(p.oid),
      'definition', pg_get_functiondef(p.oid)
    ) order by p.proname)
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('mf_record_sale','mf_daily_summary')
  ), '[]'::jsonb)
)) as muathime_schema_audit;

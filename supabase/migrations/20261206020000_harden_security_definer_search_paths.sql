-- Keep pg_temp last in every SECURITY DEFINER application RPC search path.
-- Public/anon/authenticated cannot create in public, and temp objects must not shadow
-- trusted objects if a future code path ever invokes these functions from a shared session.
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.prosecdef
      AND p.proname LIKE 'mf_%'
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', f.signature);
  END LOOP;
END $$;

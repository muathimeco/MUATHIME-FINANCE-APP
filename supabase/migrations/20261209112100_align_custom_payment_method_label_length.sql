-- The API normalizes configured payment labels to 30 characters before posting a sale.
-- Match that exact normalization in the database validator.
DO $migration$
DECLARE
  v_definition text;
  v_old text := 'nullif(btrim(method_row->>''title''),'''')=v_method';
  v_new text := 'nullif(left(btrim(method_row->>''title''),30),'''')=v_method';
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='mf_record_sale'
    AND pg_get_function_identity_arguments(p.oid) LIKE 'p_organisation_id uuid, p_member_id uuid, p_member_name text, p_items jsonb, p_payments jsonb%';
  IF v_definition IS NULL OR position(v_old in v_definition)=0 THEN
    RAISE EXCEPTION 'Configured payment method validation was not found; no change applied.';
  END IF;
  EXECUTE replace(v_definition,v_old,v_new);
END
$migration$;

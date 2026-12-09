DO $migration$
DECLARE
  v_definition text;
  v_old text := 'if v_method not in (''Cash'',''M-Pesa'',''Airtel Money'',''Card'',''Credit'') then raise exception ''Unsupported payment method''; end if;';
  v_new text := $replacement$
if coalesce(v_method,'') not in ('Cash','M-Pesa','Airtel Money','Card','Credit','Bank Transfer','PesaLink')
   and not exists (
     select 1
     from public.organisation_payment_settings ps
     cross join lateral jsonb_array_elements(
       case when jsonb_typeof(coalesce(ps.receive_methods,'[]'::jsonb))='array'
            then coalesce(ps.receive_methods,'[]'::jsonb)
            else '[]'::jsonb end
     ) method_row
     where ps.organisation_id=p_organisation_id
       and nullif(btrim(method_row->>'title'),'')=v_method
   )
then
  raise exception 'Unsupported payment method';
end if;
$replacement$;
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public'
    AND p.proname='mf_record_sale'
    AND pg_get_function_identity_arguments(p.oid) LIKE 'p_organisation_id uuid, p_member_id uuid, p_member_name text, p_items jsonb, p_payments jsonb%';
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'Expected checkout function signature was not found; no change applied.';
  END IF;
  IF position(v_old in v_definition)=0 THEN
    RAISE EXCEPTION 'Expected payment validation block was not found; no change applied.';
  END IF;
  EXECUTE replace(v_definition,v_old,v_new);
END
$migration$;

REVOKE ALL PRIVILEGES ON TABLE public.accounting_posting_exceptions FROM PUBLIC, anon, authenticated;

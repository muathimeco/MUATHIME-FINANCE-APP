-- Muathime 3.5.0: unify business workspaces and make email OTP attempts atomic.
-- Existing organisation IDs, members, sales, stock, suppliers and all other records are preserved.
UPDATE public.organisations
SET category='business', updated_at=now()
WHERE lower(coalesce(category,''))='company';

CREATE OR REPLACE FUNCTION public.mf_register_organisation(
  p_organisation_id uuid,
  p_ceo_id uuid,
  p_name text,
  p_ceo_name text,
  p_category text,
  p_currency text,
  p_owner_email text,
  p_organisation_code text,
  p_organisation_code_hash text,
  p_ceo_code_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
begin
  if nullif(trim(p_name),'') is null or nullif(trim(p_ceo_name),'') is null then
    raise exception 'Business name and owner name are required';
  end if;
  if lower(coalesce(p_category,'')) <> 'business' then
    raise exception 'Muathime uses one unified Business workspace';
  end if;
  if p_currency !~ '^[A-Z]{3,8}$' then raise exception 'Enter a valid currency code'; end if;
  if coalesce(p_organisation_code,'')='' or coalesce(p_organisation_code_hash,'')='' or coalesce(p_ceo_code_hash,'')='' then
    raise exception 'Access-code generation failed. Please try again';
  end if;

  insert into public.organisations(
    id,organisation_name,organisation_code,category,status,currency,owner_email
  ) values (
    p_organisation_id,left(trim(p_name),100),p_organisation_code,'business',
    'ACTIVE',p_currency,nullif(left(trim(coalesce(p_owner_email,'')),150),'')
  );

  insert into public.members(
    id,organisation_id,full_name,member_code,password_hash,role,status
  ) values (
    p_ceo_id,p_organisation_id,left(trim(p_ceo_name),100),
    p_ceo_code_hash,p_ceo_code_hash,'ceo','ACTIVE'
  );

  insert into public.access_codes(code_hash,organisation_id,member_id,code_kind,status)
  values(p_organisation_code_hash,p_organisation_id,null,'ORGANISATION','ACTIVE');

  insert into public.access_codes(code_hash,organisation_id,member_id,code_kind,status)
  values(p_ceo_code_hash,p_organisation_id,p_ceo_id,'MEMBER','ACTIVE');

  insert into public.audit_logs(organisation_id,member_id,action,details)
  values(p_organisation_id,p_ceo_id,'ORGANISATION_CREATED',
    jsonb_build_object('name',left(trim(p_name),100),'category','business'));

  return jsonb_build_object('success',true,'organisationId',p_organisation_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mf_attempt_email_otp(
  p_otp_id uuid,
  p_candidate_hash text,
  p_purpose text
) RETURNS boolean
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_matched boolean;
BEGIN
  IF p_purpose NOT IN ('VERIFY_EMAIL','RECOVER_CODE') THEN
    RAISE EXCEPTION 'Invalid verification purpose';
  END IF;

  UPDATE public.member_email_otps
  SET attempts = attempts + 1,
      consumed_at = CASE WHEN otp_hash = p_candidate_hash THEN now() ELSE consumed_at END
  WHERE id = p_otp_id
    AND purpose = p_purpose
    AND consumed_at IS NULL
    AND expires_at > now()
    AND attempts < 5
  RETURNING (otp_hash = p_candidate_hash) INTO v_matched;

  RETURN COALESCE(v_matched,false);
END;
$function$;

REVOKE ALL ON FUNCTION public.mf_attempt_email_otp(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mf_attempt_email_otp(uuid,text,text) TO service_role;

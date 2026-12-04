-- Atomic public endpoint throttling and atomic organisation signup.
create or replace function public.mf_consume_rate_limit(
  p_key text,
  p_max_attempts integer,
  p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_attempts integer;
begin
  if coalesce(p_key,'')='' or p_max_attempts<1 or p_window_seconds<1 then
    raise exception 'Invalid rate-limit configuration';
  end if;
  insert into public.security_rate_limits(key,attempts,expires_at,updated_at)
  values(p_key,1,now()+make_interval(secs=>p_window_seconds),now())
  on conflict(key) do update
    set attempts=case when public.security_rate_limits.expires_at<=now() then 1 else public.security_rate_limits.attempts+1 end,
        expires_at=case when public.security_rate_limits.expires_at<=now() then now()+make_interval(secs=>p_window_seconds) else public.security_rate_limits.expires_at end,
        updated_at=now()
  returning attempts into v_attempts;
  return v_attempts<=p_max_attempts;
end;
$$;

create or replace function public.mf_register_organisation(
  p_organisation_id uuid,p_ceo_id uuid,p_name text,p_ceo_name text,
  p_category text,p_currency text,p_owner_email text,p_organisation_code text,
  p_organisation_code_hash text,p_ceo_code_hash text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(p_name),'') is null or nullif(trim(p_ceo_name),'') is null then
    raise exception 'Organisation name and CEO name are required';
  end if;
  if p_category not in ('business','company') then raise exception 'Choose Business or Company'; end if;
  if p_currency !~ '^[A-Z]{3,8}$' then raise exception 'Enter a valid currency code'; end if;
  if coalesce(p_organisation_code,'')='' or coalesce(p_organisation_code_hash,'')='' or coalesce(p_ceo_code_hash,'')='' then
    raise exception 'Access-code generation failed. Please try again';
  end if;

  insert into public.organisations(id,organisation_name,organisation_code,category,status,currency,owner_email)
  values(p_organisation_id,left(trim(p_name),100),p_organisation_code,p_category,'ACTIVE',p_currency,nullif(left(trim(coalesce(p_owner_email,'')),150),''));

  insert into public.members(id,organisation_id,full_name,member_code,password_hash,role,status)
  values(p_ceo_id,p_organisation_id,left(trim(p_ceo_name),100),p_ceo_code_hash,p_ceo_code_hash,'ceo','ACTIVE');

  insert into public.access_codes(code_hash,organisation_id,member_id,code_kind,status)
  values(p_organisation_code_hash,p_organisation_id,null,'ORGANISATION','ACTIVE');
  insert into public.access_codes(code_hash,organisation_id,member_id,code_kind,status)
  values(p_ceo_code_hash,p_organisation_id,p_ceo_id,'MEMBER','ACTIVE');

  insert into public.audit_logs(organisation_id,member_id,action,details)
  values(p_organisation_id,p_ceo_id,'ORGANISATION_CREATED',jsonb_build_object('name',left(trim(p_name),100),'category',p_category));

  return jsonb_build_object('success',true,'organisationId',p_organisation_id);
end;
$$;

revoke all on function public.mf_consume_rate_limit(text,integer,integer) from public, anon, authenticated;
revoke all on function public.mf_register_organisation(uuid,uuid,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.mf_consume_rate_limit(text,integer,integer) to service_role;
grant execute on function public.mf_register_organisation(uuid,uuid,text,text,text,text,text,text,text,text) to service_role;

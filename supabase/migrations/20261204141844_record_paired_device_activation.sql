create or replace function public.mf_consume_paired_device_code(
  p_pair_code text,
  p_token_hash text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  d public.customer_displays%rowtype;
begin
  select * into d
  from public.customer_displays
  where pair_code = p_pair_code
    and status = 'ACTIVE'
    and pair_code_expires_at > now()
  for update;

  if not found then
    raise exception 'Pairing code invalid or expired. Ask the dashboard for a new code.';
  end if;

  if not exists (
    select 1 from public.organisations
    where id = d.organisation_id and status = 'ACTIVE'
  ) or not exists (
    select 1 from public.members
    where id = d.member_id
      and organisation_id = d.organisation_id
      and status = 'ACTIVE'
  ) then
    raise exception 'The account connected to this code is no longer active.';
  end if;

  update public.customer_displays
  set display_token_hash = p_token_hash,
      pair_code = null,
      paired_at = now(),
      updated_at = now()
  where id = d.id;

  if d.access_mode = 'dashboard' then
    insert into public.sessions (
      token_hash, organisation_id, member_id, status, expires_at
    ) values (
      p_token_hash, d.organisation_id, d.member_id, 'ACTIVE', d.expires_at
    );
  end if;

  return jsonb_build_object(
    'device_id', d.id,
    'access_mode', d.access_mode,
    'expires_at', d.expires_at
  );
end;
$$;

revoke all on function public.mf_consume_paired_device_code(text,text) from public, anon, authenticated;
grant execute on function public.mf_consume_paired_device_code(text,text) to service_role;

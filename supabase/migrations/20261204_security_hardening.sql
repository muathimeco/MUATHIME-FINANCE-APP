-- Muathime security hardening
-- Apply once in Supabase SQL Editor. Additive only; preserves existing organisations and codes.

begin;

create table if not exists public.login_attempts (
  code_hash text primary key,
  attempt_count integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz
);
alter table public.login_attempts enable row level security;

create or replace function public.mf_allow_login_attempt(p_code_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v public.login_attempts%rowtype;
begin
  insert into public.login_attempts as current_attempt(code_hash, attempt_count, window_started_at, locked_until)
  values (p_code_hash, 1, now(), null)
  on conflict (code_hash) do update set
    attempt_count = case
      when current_attempt.window_started_at < now() - interval '15 minutes' then 1
      else current_attempt.attempt_count + 1
    end,
    window_started_at = case
      when current_attempt.window_started_at < now() - interval '15 minutes' then now()
      else current_attempt.window_started_at
    end,
    locked_until = case
      when current_attempt.window_started_at < now() - interval '15 minutes' then null
      when current_attempt.attempt_count + 1 >= 8 then now() + interval '15 minutes'
      else current_attempt.locked_until
    end
  returning * into v;

  return v.attempt_count < 8
    and (v.locked_until is null or v.locked_until <= now());
end;
$$;

create or replace function public.mf_reset_login_attempt(p_code_hash text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.login_attempts where code_hash = p_code_hash;
$$;

create or replace function public.mf_create_member(
  p_org_id uuid,
  p_member_id uuid,
  p_member_name text,
  p_member_role text,
  p_code_hash text,
  p_created_by uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_member_role not in ('assistant_ceo', 'manager', 'cashier', 'stock') then
    raise exception 'Invalid employee role';
  end if;
  if length(trim(coalesce(p_member_name, ''))) = 0 then
    raise exception 'Employee name is required';
  end if;
  if not exists (
    select 1 from public.members
    where id = p_created_by and organisation_id = p_org_id
      and status ilike 'active' and role in ('ceo', 'assistant_ceo')
  ) then
    raise exception 'Only an organisation executive may add team members';
  end if;

  insert into public.members(
    id, organisation_id, full_name, member_code, password_hash,
    role, status, created_by
  ) values (
    p_member_id, p_org_id, trim(p_member_name), p_code_hash, p_code_hash,
    p_member_role, 'ACTIVE', p_created_by
  );

  insert into public.access_codes(
    code_hash, organisation_id, member_id, code_kind, status
  ) values (
    p_code_hash, p_org_id, p_member_id, 'MEMBER', 'ACTIVE'
  );

  insert into public.audit_logs(organisation_id, member_id, action, details)
  values (
    p_org_id, p_created_by, 'MEMBER_CREATED',
    jsonb_build_object('memberId', p_member_id, 'name', trim(p_member_name), 'role', upper(p_member_role))
  );
end;
$$;

create or replace function public.mf_rotate_member_code(
  p_org_id uuid,
  p_member_id uuid,
  p_code_hash text,
  p_action text,
  p_actor_id uuid,
  p_revoke_sessions boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_role text; v_name text;
begin
  select role, full_name into v_role, v_name
  from public.members
  where id = p_member_id and organisation_id = p_org_id
    and status ilike 'active'
  for update;

  if not found then raise exception 'Active member not found'; end if;

  insert into public.access_codes(
    code_hash, organisation_id, member_id, code_kind, status
  ) values (
    p_code_hash, p_org_id, p_member_id, 'MEMBER', 'ACTIVE'
  );

  update public.members
  set member_code = p_code_hash, password_hash = p_code_hash
  where id = p_member_id and organisation_id = p_org_id;

  update public.access_codes
  set status = 'REVOKED'
  where organisation_id = p_org_id and member_id = p_member_id
    and code_kind = 'MEMBER' and status ilike 'active'
    and code_hash <> p_code_hash;

  if p_revoke_sessions then
    update public.sessions
    set status = 'REVOKED', ended_at = now()
    where organisation_id = p_org_id and member_id = p_member_id
      and status ilike 'active';
  end if;

  insert into public.audit_logs(organisation_id, member_id, action, details)
  values (
    p_org_id, p_actor_id, left(coalesce(p_action, 'ACCESS_CODE_ROTATED'), 80),
    jsonb_build_object('memberId', p_member_id, 'memberName', v_name, 'role', upper(v_role))
  );
end;
$$;

create or replace function public.mf_revoke_member(
  p_org_id uuid,
  p_member_id uuid,
  p_revoked_by uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_name text; v_role text;
begin
  select full_name, role into v_name, v_role
  from public.members
  where id = p_member_id and organisation_id = p_org_id
    and status ilike 'active'
  for update;

  if not found or v_role = 'ceo' then
    raise exception 'Member not found or protected CEO account';
  end if;
  if p_member_id = p_revoked_by then
    raise exception 'You cannot revoke your own access';
  end if;
  if not exists (
    select 1 from public.members
    where id = p_revoked_by and organisation_id = p_org_id
      and status ilike 'active' and role in ('ceo', 'assistant_ceo')
  ) then
    raise exception 'Only an organisation executive may revoke team access';
  end if;

  update public.members
  set status = 'REVOKED', revoked_at = now()
  where id = p_member_id and organisation_id = p_org_id;

  update public.access_codes
  set status = 'REVOKED'
  where organisation_id = p_org_id and member_id = p_member_id;

  update public.sessions
  set status = 'REVOKED', ended_at = now()
  where organisation_id = p_org_id and member_id = p_member_id
    and status ilike 'active';

  insert into public.audit_logs(organisation_id, member_id, action, details)
  values (
    p_org_id, p_revoked_by, 'MEMBER_REVOKED',
    jsonb_build_object('memberId', p_member_id, 'name', v_name, 'role', upper(v_role))
  );
end;
$$;

revoke all on table public.login_attempts from public, anon, authenticated;
revoke all on function public.mf_allow_login_attempt(text) from public, anon, authenticated;
revoke all on function public.mf_reset_login_attempt(text) from public, anon, authenticated;
revoke all on function public.mf_create_member(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.mf_rotate_member_code(uuid, uuid, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.mf_revoke_member(uuid, uuid, uuid) from public, anon, authenticated;

grant execute on function public.mf_allow_login_attempt(text) to service_role;
grant execute on function public.mf_reset_login_attempt(text) to service_role;
grant execute on function public.mf_create_member(uuid, uuid, text, text, text, uuid) to service_role;
grant execute on function public.mf_rotate_member_code(uuid, uuid, text, text, uuid, boolean) to service_role;
grant execute on function public.mf_revoke_member(uuid, uuid, uuid) to service_role;

commit;

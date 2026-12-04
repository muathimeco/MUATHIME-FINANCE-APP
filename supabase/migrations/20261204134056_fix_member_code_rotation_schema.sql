-- members has no updated_at column; keep code rotation compatible with the live schema.
create or replace function public.mf_replace_member_code(
 p_organisation_id uuid,p_member_id uuid,p_actor_member_id uuid,p_new_code_hash text,
 p_action text,p_revoke_sessions boolean
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_member public.members%rowtype; v_actor public.members%rowtype; v_now timestamptz:=now();
begin
 if coalesce(p_new_code_hash,'')='' then raise exception 'New access code is required'; end if;
 if p_action not in ('CEO_ACCESS_CODE_RECOVERED','PERSONAL_ACCESS_CODE_ROTATED','MEMBER_CODE_REISSUED') then raise exception 'Invalid access-code operation'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text||':'||p_member_id::text||':member-code',0));
 select * into v_actor from public.members where id=p_actor_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Actor is not active in this organisation'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE' for update;
 if not found then raise exception 'Member is not active in this organisation'; end if;
 insert into public.access_codes(code_hash,organisation_id,member_id,code_kind,status) values(p_new_code_hash,p_organisation_id,p_member_id,'MEMBER','ACTIVE');
 update public.members set member_code=p_new_code_hash,password_hash=p_new_code_hash where id=p_member_id and organisation_id=p_organisation_id;
 update public.access_codes set status='REVOKED' where organisation_id=p_organisation_id and member_id=p_member_id and code_kind='MEMBER' and status='ACTIVE' and code_hash<>p_new_code_hash;
 if coalesce(p_revoke_sessions,false) then update public.sessions set status='REVOKED',ended_at=v_now where organisation_id=p_organisation_id and member_id=p_member_id and status='ACTIVE'; end if;
 insert into public.audit_logs(organisation_id,member_id,action,details) values(p_organisation_id,p_actor_member_id,p_action,jsonb_build_object('targetMemberId',p_member_id,'at',v_now));
 return jsonb_build_object('success',true,'memberId',p_member_id);
end; $$;
revoke all on function public.mf_replace_member_code(uuid,uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.mf_replace_member_code(uuid,uuid,uuid,text,text,boolean) to service_role;

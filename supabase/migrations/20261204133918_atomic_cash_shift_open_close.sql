-- Keep shift records and audit events in the same transaction.
create or replace function public.mf_open_shift(p_organisation_id uuid,p_member_id uuid,p_opening_cash numeric)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_member public.members%rowtype; v_shift public.shifts%rowtype;
begin
 if p_opening_cash is null or p_opening_cash<0 then raise exception 'Opening cash must be zero or greater'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Member is not active in this organisation'; end if;
 insert into public.shifts(organisation_id,member_id,opening_cash,cash_sales,cash_expenses,expected_cash,status)
 values(p_organisation_id,p_member_id,round(p_opening_cash,2),0,0,round(p_opening_cash,2),'OPEN') returning * into v_shift;
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'SHIFT_OPENED',jsonb_build_object('shiftId',v_shift.id,'openingCash',round(p_opening_cash,2)));
 return jsonb_build_object('success',true,'shift',to_jsonb(v_shift));
end; $$;

create or replace function public.mf_close_shift(p_organisation_id uuid,p_member_id uuid,p_counted_cash numeric)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_member public.members%rowtype; v_shift public.shifts%rowtype; v_updated public.shifts%rowtype; v_variance numeric;
begin
 if p_counted_cash is null or p_counted_cash<0 then raise exception 'Counted cash must be zero or greater'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Member is not active in this organisation'; end if;
 select * into v_shift from public.shifts where organisation_id=p_organisation_id and member_id=p_member_id and status='OPEN' order by opened_at desc limit 1 for update;
 if not found then raise exception 'You do not have an open shift'; end if;
 v_variance:=round(p_counted_cash-coalesce(v_shift.expected_cash,0),2);
 update public.shifts set counted_cash=round(p_counted_cash,2),variance=v_variance,status='CLOSED',closed_at=now()
 where id=v_shift.id and organisation_id=p_organisation_id and status='OPEN' returning * into v_updated;
 if not found then raise exception 'This shift has already been closed'; end if;
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'SHIFT_CLOSED',jsonb_build_object('shiftId',v_shift.id,'variance',v_variance));
 return jsonb_build_object('success',true,'shift',to_jsonb(v_updated));
end; $$;

revoke all on function public.mf_open_shift(uuid,uuid,numeric) from public,anon,authenticated;
revoke all on function public.mf_close_shift(uuid,uuid,numeric) from public,anon,authenticated;
grant execute on function public.mf_open_shift(uuid,uuid,numeric) to service_role;
grant execute on function public.mf_close_shift(uuid,uuid,numeric) to service_role;

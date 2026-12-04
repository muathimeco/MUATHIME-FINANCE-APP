-- Cash repayments must be reflected in the active cashier shift's expected cash.
create or replace function public.mf_repay_credit(
  p_organisation_id uuid,p_member_id uuid,p_member_name text,p_credit_id uuid,
  p_amount numeric,p_method text,p_client_tx_id text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_member public.members%rowtype; v_credit public.credits%rowtype; v_existing public.repayments%rowtype;
 v_balance numeric; v_client_tx_id text:=nullif(left(coalesce(p_client_tx_id,''),100),'');
begin
 if p_amount is null or p_amount<=0 then raise exception 'Repayment must be greater than zero'; end if;
 if p_method not in ('Cash','M-Pesa','Airtel Money','Card') then raise exception 'Unsupported repayment method'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Member is not active in this organisation'; end if;
 if v_client_tx_id is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text||':repayment:'||v_client_tx_id,0));
  select * into v_existing from public.repayments where organisation_id=p_organisation_id and client_tx_id=v_client_tx_id;
  if found then return jsonb_build_object('success',true,'duplicate',true,'repaymentId',v_existing.id,'creditId',v_existing.credit_id); end if;
 end if;
 select * into v_credit from public.credits where id=p_credit_id and organisation_id=p_organisation_id and status='ACTIVE' for update;
 if not found then raise exception 'Credit account not found'; end if;
 v_balance:=round(v_credit.balance-p_amount,2);
 if v_balance<-.001 then raise exception 'Repayment cannot exceed the outstanding balance'; end if;
 update public.credits set balance=greatest(0,v_balance),updated_at=now() where id=v_credit.id and organisation_id=p_organisation_id;
 insert into public.repayments(organisation_id,credit_id,amount,payment_method,member_id,client_tx_id)
 values(p_organisation_id,v_credit.id,round(p_amount,2),p_method,p_member_id,v_client_tx_id) returning * into v_existing;
 insert into public.transactions(organisation_id,transaction_type,amount,payment_method,actor_id,actor_name,reference_id)
 values(p_organisation_id,'CREDIT_REPAYMENT',round(p_amount,2),p_method,p_member_id,left(coalesce(p_member_name,''),100),v_credit.id::text);
 if p_method='Cash' then
  update public.shifts set cash_sales=cash_sales+round(p_amount,2),expected_cash=expected_cash+round(p_amount,2)
   where organisation_id=p_organisation_id and member_id=p_member_id and status='OPEN';
 end if;
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'CREDIT_REPAYMENT',jsonb_build_object('creditId',v_credit.id,'amount',round(p_amount,2),'balanceAfter',greatest(0,v_balance)));
 return jsonb_build_object('success',true,'duplicate',false,'repaymentId',v_existing.id,'creditId',v_credit.id,'balance',greatest(0,v_balance));
end; $$;

revoke all on function public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text,text) from public,anon,authenticated;
grant execute on function public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text,text) to service_role;

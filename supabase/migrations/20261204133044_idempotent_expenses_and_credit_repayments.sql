-- Protect expenses and repayments from accidental duplicate submissions.
alter table public.expenses add column if not exists client_tx_id text;
alter table public.repayments add column if not exists client_tx_id text;
create unique index if not exists expenses_org_client_tx_unique on public.expenses(organisation_id,client_tx_id) where client_tx_id is not null;
create unique index if not exists repayments_org_client_tx_unique on public.repayments(organisation_id,client_tx_id) where client_tx_id is not null;

drop function if exists public.mf_record_expense(uuid,uuid,text,numeric,text,text,text,jsonb,date);
drop function if exists public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text);

create function public.mf_record_expense(
  p_organisation_id uuid,p_member_id uuid,p_member_name text,p_amount numeric,
  p_category text,p_memo text,p_method text,p_payments jsonb,p_local_date date,p_client_tx_id text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_member public.members%rowtype; v_expense public.expenses%rowtype;
  v_cash numeric:=0; v_payment_total numeric:=0; v_payment jsonb;
  v_client_tx_id text:=nullif(left(coalesce(p_client_tx_id,''),100),'');
begin
  if p_amount is null or p_amount<=0 then raise exception 'Expense amount must be greater than zero'; end if;
  if jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)=0 then raise exception 'Payment details are required'; end if;
  select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;
  if v_client_tx_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text||':expense:'||v_client_tx_id,0));
    select * into v_expense from public.expenses where organisation_id=p_organisation_id and client_tx_id=v_client_tx_id;
    if found then return jsonb_build_object('success',true,'duplicate',true,'expense',to_jsonb(v_expense)); end if;
  end if;
  for v_payment in select value from jsonb_array_elements(p_payments) loop
    if v_payment->>'method' not in ('Cash','M-Pesa','Airtel Money','Card') then raise exception 'Unsupported expense payment method'; end if;
    if (v_payment->>'amount') is null or (v_payment->>'amount')::numeric<0 then raise exception 'Expense payment cannot be negative'; end if;
    v_payment_total:=v_payment_total+(v_payment->>'amount')::numeric;
    if v_payment->>'method'='Cash' then v_cash:=v_cash+(v_payment->>'amount')::numeric; end if;
  end loop;
  if abs(round(v_payment_total,2)-round(p_amount,2))>0.01 then raise exception 'Expense payment amounts must equal the expense amount'; end if;
  insert into public.expenses(organisation_id,recorded_by,actor_name,expense_name,category,amount,payment_method,payments,memo,notes,expense_date,created_at,client_tx_id)
  values(p_organisation_id,p_member_id,left(coalesce(p_member_name,''),100),coalesce(nullif(left(coalesce(p_memo,''),250),''),'Expense'),left(coalesce(p_category,'General'),60),round(p_amount,2),left(coalesce(p_method,''),100),p_payments,left(coalesce(p_memo,''),250),left(coalesce(p_memo,''),250),coalesce(p_local_date,current_date),now(),v_client_tx_id)
  returning * into v_expense;
  insert into public.transactions(organisation_id,transaction_type,amount,payment_method,actor_id,actor_name,reference_id)
  values(p_organisation_id,'EXPENSE',round(p_amount,2),left(coalesce(p_method,''),100),p_member_id,left(coalesce(p_member_name,''),100),v_expense.id::text);
  update public.shifts set cash_expenses=cash_expenses+v_cash,expected_cash=expected_cash-v_cash where organisation_id=p_organisation_id and member_id=p_member_id and status='OPEN';
  insert into public.audit_logs(organisation_id,member_id,action,details)
  values(p_organisation_id,p_member_id,'EXPENSE_RECORDED',jsonb_build_object('expenseId',v_expense.id,'amount',round(p_amount,2)));
  return jsonb_build_object('success',true,'duplicate',false,'expense',to_jsonb(v_expense));
end;
$$;

create function public.mf_repay_credit(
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
  insert into public.audit_logs(organisation_id,member_id,action,details)
  values(p_organisation_id,p_member_id,'CREDIT_REPAYMENT',jsonb_build_object('creditId',v_credit.id,'amount',round(p_amount,2),'balanceAfter',greatest(0,v_balance)));
  return jsonb_build_object('success',true,'duplicate',false,'repaymentId',v_existing.id,'creditId',v_credit.id,'balance',greatest(0,v_balance));
end;
$$;

revoke all on function public.mf_record_expense(uuid,uuid,text,numeric,text,text,text,jsonb,date,text) from public,anon,authenticated;
revoke all on function public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text,text) from public,anon,authenticated;
grant execute on function public.mf_record_expense(uuid,uuid,text,numeric,text,text,text,jsonb,date,text) to service_role;
grant execute on function public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text,text) to service_role;

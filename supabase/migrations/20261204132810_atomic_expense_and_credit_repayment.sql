-- Record each expense and credit repayment as one all-or-nothing transaction.
create or replace function public.mf_record_expense(
  p_organisation_id uuid,
  p_member_id uuid,
  p_member_name text,
  p_amount numeric,
  p_category text,
  p_memo text,
  p_method text,
  p_payments jsonb,
  p_local_date date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_expense public.expenses%rowtype;
  v_cash numeric := 0;
  v_payment_total numeric := 0;
  v_payment jsonb;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Expense amount must be greater than zero'; end if;
  if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Payment details are required';
  end if;
  select * into v_member from public.members
   where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;

  for v_payment in select value from jsonb_array_elements(p_payments) loop
    if v_payment->>'method' not in ('Cash','M-Pesa','Airtel Money','Card') then
      raise exception 'Unsupported expense payment method';
    end if;
    if (v_payment->>'amount') is null or (v_payment->>'amount')::numeric < 0 then
      raise exception 'Expense payment cannot be negative';
    end if;
    v_payment_total := v_payment_total + (v_payment->>'amount')::numeric;
    if v_payment->>'method'='Cash' then v_cash := v_cash + (v_payment->>'amount')::numeric; end if;
  end loop;
  if abs(round(v_payment_total,2)-round(p_amount,2)) > 0.01 then
    raise exception 'Expense payment amounts must equal the expense amount';
  end if;

  insert into public.expenses(
    organisation_id, recorded_by, actor_name, expense_name, category,
    amount, payment_method, payments, memo, notes, expense_date, created_at
  ) values (
    p_organisation_id, p_member_id, left(coalesce(p_member_name,''),100),
    coalesce(nullif(left(coalesce(p_memo,''),250),''),'Expense'),
    left(coalesce(p_category,'General'),60), round(p_amount,2),
    left(coalesce(p_method,''),100), p_payments,
    left(coalesce(p_memo,''),250), left(coalesce(p_memo,''),250),
    coalesce(p_local_date,current_date), now()
  ) returning * into v_expense;

  insert into public.transactions(
    organisation_id, transaction_type, amount, payment_method,
    actor_id, actor_name, reference_id
  ) values (
    p_organisation_id, 'EXPENSE', round(p_amount,2),
    left(coalesce(p_method,''),100), p_member_id,
    left(coalesce(p_member_name,''),100), v_expense.id::text
  );

  update public.shifts
     set cash_expenses=cash_expenses+v_cash,
         expected_cash=expected_cash-v_cash
   where organisation_id=p_organisation_id and member_id=p_member_id and status='OPEN';

  insert into public.audit_logs(organisation_id,member_id,action,details)
  values(p_organisation_id,p_member_id,'EXPENSE_RECORDED',
    jsonb_build_object('expenseId',v_expense.id,'amount',round(p_amount,2)));

  return jsonb_build_object('success',true,'expense',to_jsonb(v_expense));
end;
$$;

create or replace function public.mf_repay_credit(
  p_organisation_id uuid,
  p_member_id uuid,
  p_member_name text,
  p_credit_id uuid,
  p_amount numeric,
  p_method text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.members%rowtype;
  v_credit public.credits%rowtype;
  v_balance numeric;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Repayment must be greater than zero'; end if;
  if p_method not in ('Cash','M-Pesa','Airtel Money','Card') then raise exception 'Unsupported repayment method'; end if;

  select * into v_member from public.members
   where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;

  select * into v_credit from public.credits
   where id=p_credit_id and organisation_id=p_organisation_id and status='ACTIVE'
   for update;
  if not found then raise exception 'Credit account not found'; end if;

  v_balance := round(v_credit.balance-p_amount,2);
  if v_balance < -0.001 then raise exception 'Repayment cannot exceed the outstanding balance'; end if;

  update public.credits set balance=greatest(0,v_balance),updated_at=now()
   where id=v_credit.id and organisation_id=p_organisation_id;

  insert into public.repayments(organisation_id,credit_id,amount,payment_method,member_id)
  values(p_organisation_id,v_credit.id,round(p_amount,2),p_method,p_member_id);

  insert into public.transactions(
    organisation_id,transaction_type,amount,payment_method,actor_id,actor_name,reference_id
  ) values (
    p_organisation_id,'CREDIT_REPAYMENT',round(p_amount,2),p_method,
    p_member_id,left(coalesce(p_member_name,''),100),v_credit.id::text
  );

  insert into public.audit_logs(organisation_id,member_id,action,details)
  values(p_organisation_id,p_member_id,'CREDIT_REPAYMENT',
    jsonb_build_object('creditId',v_credit.id,'amount',round(p_amount,2),'balanceAfter',greatest(0,v_balance)));

  return jsonb_build_object('success',true,'creditId',v_credit.id,'balance',greatest(0,v_balance));
end;
$$;

revoke all on function public.mf_record_expense(uuid,uuid,text,numeric,text,text,text,jsonb,date) from public, anon, authenticated;
revoke all on function public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text) from public, anon, authenticated;
grant execute on function public.mf_record_expense(uuid,uuid,text,numeric,text,text,text,jsonb,date) to service_role;
grant execute on function public.mf_repay_credit(uuid,uuid,text,uuid,numeric,text) to service_role;

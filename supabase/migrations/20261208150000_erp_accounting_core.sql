-- Kenya-first ERP accounting core: safe posting and ledger-derived reports.
-- This migration does not rewrite historical POS transactions or invent opening balances.
-- The Edge Function authenticates the Muathime session before calling these service-role-only RPCs.

create or replace function public.mf_post_manual_journal(
  p_organisation_id uuid,
  p_member_id uuid,
  p_entry_date date,
  p_description text,
  p_lines jsonb,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_entry_id uuid;
  v_entry_number bigint;
  v_line jsonb;
  v_account_id uuid;
  v_debit numeric(18,2);
  v_credit numeric(18,2);
  v_total_debit numeric(18,2) := 0;
  v_total_credit numeric(18,2) := 0;
  v_line_number integer := 0;
  v_existing public.journal_entries%rowtype;
  v_period_count integer;
begin
  if p_organisation_id is null or p_member_id is null then
    raise exception 'A valid business and user are required';
  end if;
  if p_entry_date is null or p_entry_date > current_date + 1 then
    raise exception 'Enter a valid journal date';
  end if;
  if nullif(btrim(coalesce(p_description,'')), '') is null then
    raise exception 'A journal description is required';
  end if;
  if length(p_description) > 240 then
    raise exception 'Journal description is too long';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 or jsonb_array_length(p_lines) > 100 then
    raise exception 'A journal must contain between 2 and 100 lines';
  end if;
  if nullif(btrim(coalesce(p_idempotency_key,'')), '') is null then
    raise exception 'A unique transaction reference is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text || ':manual-journal:' || p_idempotency_key, 0));
  select * into v_existing
    from public.journal_entries
   where organisation_id = p_organisation_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('success', true, 'duplicate', true, 'entry_id', v_existing.id, 'entry_number', v_existing.entry_number, 'status', v_existing.status);
  end if;

  if not exists (
    select 1 from public.members
     where id = p_member_id and organisation_id = p_organisation_id and status = 'ACTIVE'
  ) then
    raise exception 'The user is not active in this business';
  end if;

  select count(*) into v_period_count
    from public.accounting_periods
   where organisation_id = p_organisation_id
     and p_entry_date between starts_on and ends_on
     and status = 'OPEN';
  if v_period_count <> 1 then
    raise exception 'The journal date must fall inside exactly one open accounting period';
  end if;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    begin
      v_account_id := (v_line->>'account_id')::uuid;
      v_debit := round(coalesce(nullif(v_line->>'debit','')::numeric, 0), 2);
      v_credit := round(coalesce(nullif(v_line->>'credit','')::numeric, 0), 2);
    exception when others then
      raise exception 'Each journal line needs a valid account and amount';
    end;
    if v_debit < 0 or v_credit < 0 or ((v_debit > 0)::integer + (v_credit > 0)::integer) <> 1 then
      raise exception 'Each journal line must have either a positive debit or a positive credit, not both';
    end if;
    if not exists (
      select 1 from public.accounting_accounts
       where id = v_account_id and organisation_id = p_organisation_id and is_active
    ) then
      raise exception 'A journal line refers to an inactive or unavailable account';
    end if;
    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  end loop;

  if v_total_debit <= 0 or v_total_debit <> v_total_credit then
    raise exception 'Debits and credits must balance exactly';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text || ':journal-number', 0));
  select coalesce(max(entry_number),0) + 1 into v_entry_number
    from public.journal_entries where organisation_id = p_organisation_id;

  insert into public.journal_entries(
    organisation_id, entry_number, entry_date, description, source_type,
    idempotency_key, status, created_by, metadata
  ) values (
    p_organisation_id, v_entry_number, p_entry_date, left(btrim(p_description),240),
    'MANUAL', p_idempotency_key, 'DRAFT', p_member_id, jsonb_build_object('origin','muathime_erp')
  ) returning id into v_entry_id;

  v_line_number := 0;
  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    v_line_number := v_line_number + 1;
    insert into public.journal_lines(
      organisation_id, journal_entry_id, account_id, line_number, description, debit, credit
    ) values (
      p_organisation_id, v_entry_id, (v_line->>'account_id')::uuid, v_line_number,
      nullif(left(btrim(coalesce(v_line->>'description','')),200),''),
      round(coalesce(nullif(v_line->>'debit','')::numeric,0),2),
      round(coalesce(nullif(v_line->>'credit','')::numeric,0),2)
    );
  end loop;

  update public.journal_entries set status = 'POSTED' where id = v_entry_id and organisation_id = p_organisation_id;
  return jsonb_build_object('success', true, 'duplicate', false, 'entry_id', v_entry_id, 'entry_number', v_entry_number, 'status', 'POSTED');
end;
$$;

create or replace function public.mf_accounting_report(
  p_organisation_id uuid,
  p_report text default 'overview',
  p_from date default null,
  p_to date default null,
  p_account_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_accounts jsonb;
  v_entries jsonb;
  v_totals jsonb;
  v_from date := case when p_report in ('trial_balance','balance_sheet') then coalesce(p_from, date '1900-01-01') else coalesce(p_from, date_trunc('year', current_date)::date) end;
  v_to date := coalesce(p_to, current_date);
begin
  if p_organisation_id is null then raise exception 'Business is required'; end if;
  if p_report not in ('overview','trial_balance','profit_loss','balance_sheet','general_ledger') then
    raise exception 'Unknown accounting report';
  end if;
  if v_to < v_from then raise exception 'The report end date cannot be before its start date'; end if;

  with balances as (
    select a.id, a.account_code, a.account_name, a.account_type, a.normal_balance,
           coalesce(sum(case when e.id is not null then l.debit else 0 end),0)::numeric(18,2) as debits,
           coalesce(sum(case when e.id is not null then l.credit else 0 end),0)::numeric(18,2) as credits
      from public.accounting_accounts a
      left join public.journal_lines l
        on l.account_id = a.id and l.organisation_id = a.organisation_id
      left join public.journal_entries e
        on e.id = l.journal_entry_id and e.organisation_id = l.organisation_id
       and e.status = 'POSTED'
       and e.entry_date between v_from and v_to
     where a.organisation_id = p_organisation_id and a.is_active
     group by a.id, a.account_code, a.account_name, a.account_type, a.normal_balance
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'code',account_code,'name',account_name,'type',account_type,'normalBalance',normal_balance,
    'debits',debits,'credits',credits,
    'debitBalance',greatest(debits-credits,0),'creditBalance',greatest(credits-debits,0),
    'balance',case when normal_balance='DEBIT' then debits-credits else credits-debits end
  ) order by account_code),'[]'::jsonb)
  into v_accounts from balances;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'number',e.entry_number,'date',e.entry_date,'description',e.description,
    'sourceType',e.source_type,'status',e.status,'lines',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'accountId',l.account_id,'accountCode',a.account_code,'accountName',a.account_name,
        'description',l.description,'debit',l.debit,'credit',l.credit
      ) order by l.line_number),'[]'::jsonb)
      from public.journal_lines l
      join public.accounting_accounts a on a.id=l.account_id and a.organisation_id=l.organisation_id
      where l.journal_entry_id=e.id and l.organisation_id=e.organisation_id
    )
  ) order by e.entry_date desc,e.entry_number desc),'[]'::jsonb)
  into v_entries
  from (
    select e0.* from public.journal_entries e0
    where e0.organisation_id=p_organisation_id and e0.status='POSTED'
      and e0.entry_date between v_from and v_to
      and (p_report <> 'general_ledger' or p_account_id is null or exists (
        select 1 from public.journal_lines l0 where l0.journal_entry_id=e0.id and l0.account_id=p_account_id
      ))
    order by e0.entry_date desc,e0.entry_number desc limit 500
  ) e;

  select jsonb_build_object(
    'income',coalesce(sum(case when account_type='INCOME' then credits-debits else 0 end),0),
    'costOfSales',coalesce(sum(case when account_type='COST_OF_SALES' then debits-credits else 0 end),0),
    'expenses',coalesce(sum(case when account_type='EXPENSE' then debits-credits else 0 end),0),
    'assets',coalesce(sum(case when account_type='ASSET' then debits-credits else 0 end),0),
    'liabilities',coalesce(sum(case when account_type='LIABILITY' then credits-debits else 0 end),0),
    'equity',coalesce(sum(case when account_type='EQUITY' then credits-debits else 0 end),0)
  ) into v_totals
  from (
    select a.account_type,
      coalesce(sum(case when e.id is not null then l.debit else 0 end),0) as debits,
      coalesce(sum(case when e.id is not null then l.credit else 0 end),0) as credits
    from public.accounting_accounts a
    left join public.journal_lines l on l.account_id=a.id and l.organisation_id=a.organisation_id
    left join public.journal_entries e on e.id=l.journal_entry_id and e.organisation_id=l.organisation_id
      and e.status='POSTED' and e.entry_date between v_from and v_to
    where a.organisation_id=p_organisation_id and a.is_active
    group by a.id,a.account_type
  ) q;

  return jsonb_build_object(
    'success',true,'report',p_report,'from',v_from,'to',v_to,
    'accounts',v_accounts,'entries',v_entries,'totals',v_totals,
    'netProfit',coalesce((v_totals->>'income')::numeric,0)
      -coalesce((v_totals->>'costOfSales')::numeric,0)
      -coalesce((v_totals->>'expenses')::numeric,0)
  );
end;
$$;

revoke all on function public.mf_post_manual_journal(uuid,uuid,date,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.mf_post_manual_journal(uuid,uuid,date,text,jsonb,text) to service_role;
revoke all on function public.mf_accounting_report(uuid,text,date,date,uuid) from public, anon, authenticated;
grant execute on function public.mf_accounting_report(uuid,text,date,date,uuid) to service_role;

-- Existing operational SECURITY DEFINER RPCs are called only by the authenticated
-- Muathime Edge Function using the server-side service role. Remove direct API execution.
revoke all on function public.mf_close_shift(uuid,uuid,numeric) from public, anon, authenticated;
grant execute on function public.mf_close_shift(uuid,uuid,numeric) to service_role;
revoke all on function public.mf_close_shift(uuid,uuid,numeric,text) from public, anon, authenticated;
grant execute on function public.mf_close_shift(uuid,uuid,numeric,text) to service_role;
revoke all on function public.mf_open_shift(uuid,uuid,numeric) from public, anon, authenticated;
grant execute on function public.mf_open_shift(uuid,uuid,numeric) to service_role;
revoke all on function public.mf_open_shift(uuid,uuid,numeric,text) from public, anon, authenticated;
grant execute on function public.mf_open_shift(uuid,uuid,numeric,text) to service_role;
revoke all on function public.mf_stocktake_adjust(uuid,uuid,uuid,numeric,text,text,text) from public, anon, authenticated;
grant execute on function public.mf_stocktake_adjust(uuid,uuid,uuid,numeric,text,text,text) to service_role;
revoke all on function public.mf_stocktake_adjust(uuid,uuid,uuid,numeric,text,text,text,numeric) from public, anon, authenticated;
grant execute on function public.mf_stocktake_adjust(uuid,uuid,uuid,numeric,text,text,text,numeric) to service_role;

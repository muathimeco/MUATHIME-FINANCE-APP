-- Make customer credit account creation safe to retry after network failures.
alter table public.credits add column if not exists client_tx_id text;
create unique index if not exists credits_org_client_tx_unique
on public.credits(organisation_id,client_tx_id) where client_tx_id is not null;

create or replace function public.mf_create_credit_account(
 p_organisation_id uuid,p_member_id uuid,p_customer_name text,p_ledger_type text,
 p_phone text,p_credit_limit numeric,p_opening_balance numeric,p_client_tx_id text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_member public.members%rowtype; v_credit public.credits%rowtype;
 v_client_tx_id text:=nullif(left(coalesce(p_client_tx_id,''),100),'');
begin
 if nullif(btrim(coalesce(p_customer_name,'')),'') is null then raise exception 'Customer name is required'; end if;
 if p_ledger_type not in ('CUSTOMER_DENI','SUPPLIER_DUE') then raise exception 'Choose a valid credit account type'; end if;
 if p_credit_limit is null or p_credit_limit<0 or p_opening_balance is null or p_opening_balance<0 then raise exception 'Credit limit and opening balance must be zero or greater'; end if;
 if p_credit_limit>0 and p_opening_balance>p_credit_limit then raise exception 'Opening balance cannot exceed the credit limit'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Member is not active in this organisation'; end if;
 if v_client_tx_id is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text||':credit-account:'||v_client_tx_id,0));
  select * into v_credit from public.credits where organisation_id=p_organisation_id and client_tx_id=v_client_tx_id;
  if found then return jsonb_build_object('success',true,'duplicate',true,'credit',to_jsonb(v_credit)); end if;
 end if;
 insert into public.credits(organisation_id,customer_name,ledger_type,phone,credit_limit,balance,status,client_tx_id)
 values(p_organisation_id,left(btrim(p_customer_name),100),p_ledger_type,nullif(left(btrim(coalesce(p_phone,'')),30),''),round(p_credit_limit,2),round(p_opening_balance,2),'ACTIVE',v_client_tx_id)
 returning * into v_credit;
 if p_opening_balance>0 then
  insert into public.transactions(organisation_id,transaction_type,amount,payment_method,actor_id,actor_name,reference_id)
  values(p_organisation_id,'CREDIT_OPENING_BALANCE',round(p_opening_balance,2),'Opening balance',p_member_id,left(v_member.full_name,100),v_credit.id::text);
 end if;
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'CREDIT_ACCOUNT_CREATED',jsonb_build_object('creditId',v_credit.id,'name',v_credit.customer_name,'openingBalance',round(p_opening_balance,2)));
 return jsonb_build_object('success',true,'duplicate',false,'credit',to_jsonb(v_credit));
end; $$;

revoke all on function public.mf_create_credit_account(uuid,uuid,text,text,text,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.mf_create_credit_account(uuid,uuid,text,text,text,numeric,numeric,text) to service_role;

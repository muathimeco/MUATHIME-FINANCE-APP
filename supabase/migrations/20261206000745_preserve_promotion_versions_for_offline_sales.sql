create table if not exists public.organisation_promotion_versions (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  version integer not null check (version > 0),
  enabled boolean not null,
  discount_type text not null check (discount_type in ('PERCENT','FIXED')),
  discount_value numeric(14,2) not null check (discount_value >= 0),
  created_at timestamptz not null default now(),
  primary key (organisation_id,version)
);
alter table public.organisation_promotion_versions enable row level security;
revoke all on table public.organisation_promotion_versions from public, anon, authenticated;
grant all on table public.organisation_promotion_versions to service_role;

insert into public.organisation_promotion_versions(organisation_id,version,enabled,discount_type,discount_value,created_at)
select organisation_id,version,enabled,discount_type,discount_value,updated_at
from public.organisation_promotions
where version>0
on conflict (organisation_id,version) do nothing;

CREATE OR REPLACE FUNCTION public.mf_save_organisation_promotion(p_organisation_id uuid, p_member_id uuid, p_enabled boolean, p_discount_type text, p_discount_value numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_member public.members%rowtype;
  v_row public.organisation_promotions%rowtype;
begin
  select * into v_member
  from public.members
  where id=p_member_id
    and organisation_id=p_organisation_id
    and status='ACTIVE'
  for update;
  if not found or v_member.role <> 'CEO' then
    raise exception 'Only the organisation owner can change promotion settings';
  end if;
  if upper(coalesce(p_discount_type,'')) not in ('PERCENT','FIXED') then
    raise exception 'Choose percentage or fixed-amount promotion';
  end if;
  if p_discount_value is null or p_discount_value < 0 then
    raise exception 'Promotion discount must be a non-negative amount';
  end if;
  if upper(p_discount_type)='PERCENT' and p_discount_value > 100 then
    raise exception 'Percentage discount cannot exceed 100 percent';
  end if;
  if coalesce(p_enabled,false) and p_discount_value <= 0 then
    raise exception 'Enter a discount greater than zero, or turn the promotion off';
  end if;

  insert into public.organisation_promotions(
    organisation_id,enabled,discount_type,discount_value,version,updated_at
  ) values (
    p_organisation_id,coalesce(p_enabled,false),upper(p_discount_type),round(p_discount_value,2),1,now()
  )
  on conflict (organisation_id) do update
    set enabled=excluded.enabled,
        discount_type=excluded.discount_type,
        discount_value=excluded.discount_value,
        version=public.organisation_promotions.version+1,
        updated_at=now()
  returning * into v_row;

  insert into public.organisation_promotion_versions(organisation_id,version,enabled,discount_type,discount_value,created_at)
  values(v_row.organisation_id,v_row.version,v_row.enabled,v_row.discount_type,v_row.discount_value,v_row.updated_at)
  on conflict (organisation_id,version) do nothing;

  return jsonb_build_object(
    'enabled',v_row.enabled,
    'discount_type',v_row.discount_type,
    'discount_value',v_row.discount_value,
    'version',v_row.version
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mf_record_sale(p_organisation_id uuid, p_member_id uuid, p_member_name text, p_items jsonb, p_payments jsonb, p_cash_tendered numeric DEFAULT 0, p_memo text DEFAULT ''::text, p_price_tier text DEFAULT 'retail'::text, p_client_tx_id text DEFAULT NULL::text, p_credit_customer_id uuid DEFAULT NULL::uuid, p_mpesa_code text DEFAULT NULL::text, p_local_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_member public.members%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty numeric;
  v_price numeric;
  v_original_price numeric;
  v_discount_per_unit numeric;
  v_original_line numeric;
  v_discount_total numeric := 0;
  v_total numeric := 0;
  v_promotion public.organisation_promotions%rowtype;
  v_promotion_version integer := 0;
  v_expected_promotion_version integer;
  v_line numeric;
  v_subtotal numeric := 0;
  v_cash numeric := 0;
  v_credit numeric := 0;
  v_payment_total numeric := 0;
  v_credit_account public.credits%rowtype;
  v_method text;
  v_receipt text;
  v_sale public.sales%rowtype;
  v_existing public.sales%rowtype;
  v_payment jsonb;
begin
  select * into v_member from public.members
   where id = p_member_id and organisation_id = p_organisation_id and status = 'ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item to the sale'; end if;
  if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then raise exception 'Payment details are required'; end if;

  if coalesce(p_client_tx_id,'') <> '' then
    perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text || p_client_tx_id,0));
    select * into v_existing from public.sales where organisation_id=p_organisation_id and client_tx_id=p_client_tx_id limit 1;
    if found then return jsonb_build_object('sale',to_jsonb(v_existing),'duplicate',true); end if;
  end if;

  select * into v_promotion from public.organisation_promotions where organisation_id=p_organisation_id for share;
  if found then
    v_promotion_version := coalesce(v_promotion.version,0);
  else
    v_promotion.enabled := false;
    v_promotion.discount_type := 'PERCENT';
    v_promotion.discount_value := 0;
    v_promotion.version := 0;
  end if;
  v_expected_promotion_version := nullif(p_items->0->>'promotionVersion','')::integer;
  if v_expected_promotion_version is not null and v_expected_promotion_version <> v_promotion_version then
    if v_expected_promotion_version=0 then
      v_promotion.enabled := false;
      v_promotion.discount_type := 'PERCENT';
      v_promotion.discount_value := 0;
      v_promotion.version := 0;
    else
      select * into v_promotion from public.organisation_promotion_versions
       where organisation_id=p_organisation_id and version=v_expected_promotion_version;
      if not found then
        raise exception 'The promotion version for this offline sale is unavailable. Keep the sale queued and contact the business owner.';
      end if;
    end if;
    v_promotion_version := v_expected_promotion_version;
  end if;

  for v_item in select jsonb_build_object('id',x->>'id','qty',sum((x->>'qty')::numeric)) from jsonb_array_elements(p_items) as e(x) group by x->>'id' loop
    v_qty := (v_item->>'qty')::numeric;
    if v_qty <= 0 or v_qty > 1000000 or v_qty <> round(v_qty,3) then raise exception 'Sale quantity must be positive with at most 3 decimal places'; end if;
    select * into v_product from public.products
      where id=(v_item->>'id')::uuid and organisation_id=p_organisation_id and status='ACTIVE'
      for update;
    if not found then raise exception 'A product in this cart is unavailable'; end if;
    if v_product.quantity < v_qty then raise exception 'Insufficient stock for %',v_product.product_name; end if;
    v_original_price := case when lower(coalesce(p_price_tier,'retail'))='wholesale' and coalesce(v_product.wholesale_price,0)>0 then v_product.wholesale_price else v_product.selling_price end;
    v_discount_per_unit := 0;
    if coalesce(v_promotion.enabled,false) then
      if v_promotion.discount_type='PERCENT' then v_discount_per_unit := round(v_original_price*coalesce(v_promotion.discount_value,0)/100,2);
      else v_discount_per_unit := least(v_original_price,coalesce(v_promotion.discount_value,0)); end if;
    end if;
    v_discount_per_unit := least(v_original_price,greatest(0,v_discount_per_unit));
    v_price := round(v_original_price-v_discount_per_unit,2);
    v_original_line := round(v_original_price*v_qty,2);
    v_line := round(v_price*v_qty,2);
    v_subtotal := v_subtotal + v_original_line;
    v_total := v_total + v_line;
    v_discount_total := v_discount_total + (v_original_line-v_line);
  end loop;
  v_subtotal := round(v_subtotal,2);
  v_total := round(v_total,2);
  v_discount_total := round(v_discount_total,2);

  for v_payment in select * from jsonb_array_elements(p_payments) loop
    v_method := v_payment->>'method';
    if v_method not in ('Cash','M-Pesa','Airtel Money','Card','Credit') then raise exception 'Unsupported payment method'; end if;
    if (v_payment->>'amount')::numeric < 0 then raise exception 'Payment cannot be negative'; end if;
    v_payment_total := v_payment_total + (v_payment->>'amount')::numeric;
    if v_method='Cash' then v_cash := v_cash + (v_payment->>'amount')::numeric; end if;
    if v_method='Credit' then v_credit := v_credit + (v_payment->>'amount')::numeric; end if;
    if v_method='M-Pesa' and coalesce(p_mpesa_code,'')='' then raise exception 'Enter the M-Pesa confirmation code'; end if;
  end loop;
  if abs(round(v_payment_total,2)-v_total) > 0.01 then raise exception 'Payment amounts must equal the sale total'; end if;
  if v_cash > coalesce(p_cash_tendered,0) then raise exception 'Cash tendered is less than cash payment'; end if;
  if v_credit > 0 then
    if p_credit_customer_id is null then raise exception 'Select a customer credit account'; end if;
    select * into v_credit_account from public.credits where id=p_credit_customer_id and organisation_id=p_organisation_id and ledger_type='CUSTOMER_DENI' and status='ACTIVE' for update;
    if not found then raise exception 'Customer credit account not found'; end if;
    if v_credit_account.credit_limit > 0 and v_credit_account.balance + v_credit > v_credit_account.credit_limit then raise exception 'This sale would exceed the customer credit limit'; end if;
  end if;

  v_receipt := 'MF-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.sales(organisation_id,receipt_number,cashier_id,cashier_name,subtotal,discount,tax,total,amount_paid,balance,payment_method,status,client_tx_id,payments,cash_tendered,change_due,memo,sale_date,credit_customer_id,mpesa_code)
  values(p_organisation_id,v_receipt,p_member_id,p_member_name,v_subtotal,v_discount_total,0,v_total,v_total-v_credit,v_credit,
    (select string_agg(distinct x.value->>'method',' + ') from jsonb_array_elements(p_payments) as x(value)),'COMPLETED',nullif(p_client_tx_id,''),p_payments,coalesce(p_cash_tendered,0),greatest(0,coalesce(p_cash_tendered,0)-v_cash),left(coalesce(p_memo,''),250),p_local_date,p_credit_customer_id,nullif(p_mpesa_code,''))
  returning * into v_sale;

  for v_item in select jsonb_build_object('id',x->>'id','qty',sum((x->>'qty')::numeric)) from jsonb_array_elements(p_items) as e(x) group by x->>'id' loop
    select * into v_product from public.products where id=(v_item->>'id')::uuid and organisation_id=p_organisation_id for update;
    v_qty := (v_item->>'qty')::numeric;
    v_original_price := case when lower(coalesce(p_price_tier,'retail'))='wholesale' and coalesce(v_product.wholesale_price,0)>0 then v_product.wholesale_price else v_product.selling_price end;
    v_discount_per_unit := 0;
    if coalesce(v_promotion.enabled,false) then
      if v_promotion.discount_type='PERCENT' then v_discount_per_unit := round(v_original_price*coalesce(v_promotion.discount_value,0)/100,2);
      else v_discount_per_unit := least(v_original_price,coalesce(v_promotion.discount_value,0)); end if;
    end if;
    v_discount_per_unit := least(v_original_price,greatest(0,v_discount_per_unit));
    v_price := round(v_original_price-v_discount_per_unit,2);
    v_line := round(v_price*v_qty,2);
    update public.products set quantity=quantity-v_qty,updated_at=now() where id=v_product.id and organisation_id=p_organisation_id;
    insert into public.sale_items(organisation_id,sale_id,product_id,product_name,unit,quantity,unit_price,unit_cost,line_total,original_unit_price,promotion_discount)
      values(p_organisation_id,v_sale.id,v_product.id,v_product.product_name,coalesce(nullif(v_product.unit,''),'unit'),v_qty,v_price,coalesce(v_product.cost_price,0),v_line,v_original_price,v_discount_per_unit);
    insert into public.inventory_movements(organisation_id,product_id,member_id,movement_type,quantity_change,product_name,quantity_after,reference_id,actor_name)
      values(p_organisation_id,v_product.id,p_member_id,'sale',-v_qty,v_product.product_name,v_product.quantity-v_qty,v_receipt,p_member_name);
  end loop;
  if v_credit > 0 then update public.credits set balance=balance+v_credit,updated_at=now() where id=p_credit_customer_id and organisation_id=p_organisation_id; end if;
  insert into public.transactions(organisation_id,transaction_type,amount,payment_method,actor_id,actor_name,reference_id,details)
    values(p_organisation_id,'SALE',v_total,(select string_agg(distinct x.value->>'method',' + ') from jsonb_array_elements(p_payments) as x(value)),p_member_id,p_member_name,v_receipt,jsonb_build_object('sale_id',v_sale.id,'payments',p_payments));
  update public.shifts set cash_sales=cash_sales+v_cash,expected_cash=expected_cash+v_cash
    where organisation_id=p_organisation_id and member_id=p_member_id and status='OPEN';
  insert into public.audit_logs(organisation_id,member_id,action,details)
    values(p_organisation_id,p_member_id,'SALE_RECORDED',jsonb_build_object('saleId',v_sale.id,'receipt',v_receipt,'total',v_total,'subtotal',v_subtotal,'discount',v_discount_total));
  return jsonb_build_object('sale',to_jsonb(v_sale),'duplicate',false);
end;
$function$
;

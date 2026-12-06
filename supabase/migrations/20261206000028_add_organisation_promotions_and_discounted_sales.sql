create table if not exists public.organisation_promotions (
  organisation_id uuid primary key references public.organisations(id) on delete cascade,
  enabled boolean not null default false,
  discount_type text not null default 'PERCENT' check (discount_type in ('PERCENT','FIXED')),
  discount_value numeric(14,2) not null default 0 check (discount_value >= 0),
  version integer not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.organisation_promotions enable row level security;
revoke all on table public.organisation_promotions from public, anon, authenticated;
grant all on table public.organisation_promotions to service_role;

alter table public.sale_items
  add column if not exists original_unit_price numeric(14,2),
  add column if not exists promotion_discount numeric(14,2) not null default 0;
update public.sale_items set original_unit_price=unit_price where original_unit_price is null;
alter table public.sale_items alter column original_unit_price set not null;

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
    raise exception 'Promotion settings changed. Refresh checkout and review the new total before completing this sale.';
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

CREATE OR REPLACE FUNCTION public.mf_public_receipt_check(p_code text, p_ip_hash text, p_code_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_sale record;
  v_items jsonb := '[]'::jsonb;
  v_refunds jsonb := '[]'::jsonb;
  v_methods jsonb := '[]'::jsonb;
  v_status text;
BEGIN
  IF coalesce(p_ip_hash,'') = '' OR length(p_ip_hash) > 128 THEN
    RAISE EXCEPTION 'Invalid receipt check request';
  END IF;

  IF NOT public.mf_consume_rate_limit('MF_PUBLIC_RECEIPT_IP_' || p_ip_hash,120,900) THEN
    RAISE EXCEPTION 'Too many receipt checks from this network. Wait a few minutes and try again.';
  END IF;

  IF coalesce(p_code,'') !~ '^MF1-[A-HJ-NP-Z2-9]{14}$' THEN
    RETURN jsonb_build_object('success',true,'verified',false,'status','INVALID',
      'message','No matching receipt was found. Check the code and try again.');
  END IF;

  IF coalesce(p_code_hash,'') = '' OR length(p_code_hash) > 128 THEN
    RAISE EXCEPTION 'Invalid receipt check request';
  END IF;

  IF NOT public.mf_consume_rate_limit('MF_PUBLIC_RECEIPT_CODE_' || p_code_hash,120,900) THEN
    RAISE EXCEPTION 'This receipt has been checked too many times. Try again later.';
  END IF;

  SELECT s.*, o.organisation_name AS business_name, o.currency AS business_currency
    INTO v_sale
  FROM public.sales s
  JOIN public.organisations o
    ON o.id=s.organisation_id AND o.status='ACTIVE'
  WHERE s.receipt_verification_code=p_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success',true,'verified',false,'status','NOT_FOUND',
      'message','No matching receipt was found. Check the code and try again.');
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'name',si.product_name,
      'unit',coalesce(si.unit,'unit'),
      'quantity',si.quantity,
      'refundedQuantity',coalesce(r.refunded_quantity,0),
      'remainingQuantity',greatest(0,si.quantity-coalesce(r.refunded_quantity,0)),
      'originalUnitPrice',coalesce(si.original_unit_price,si.unit_price),
      'promotionDiscount',coalesce(si.promotion_discount,0),
      'unitPrice',si.unit_price,
      'lineTotal',si.line_total
    ) ORDER BY si.created_at
  ),'[]'::jsonb)
  INTO v_items
  FROM public.sale_items si
  LEFT JOIN LATERAL (
    SELECT sum(sri.quantity) AS refunded_quantity
    FROM public.sale_refund_items sri
    WHERE sri.sale_item_id=si.id AND sri.organisation_id=si.organisation_id
  ) r ON true
  WHERE si.organisation_id=v_sale.organisation_id AND si.sale_id=v_sale.id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'number',sr.refund_number,
      'amount',sr.amount,
      'method',sr.payment_method,
      'createdAt',sr.created_at
    ) ORDER BY sr.created_at DESC
  ),'[]'::jsonb)
  INTO v_refunds
  FROM public.sale_refunds sr
  WHERE sr.organisation_id=v_sale.organisation_id AND sr.sale_id=v_sale.id;

  SELECT coalesce(jsonb_agg(DISTINCT p->>'method') FILTER (WHERE nullif(p->>'method','') IS NOT NULL),'[]'::jsonb)
  INTO v_methods
  FROM jsonb_array_elements(coalesce(v_sale.payments,'[]'::jsonb)) p;

  v_status := CASE
    WHEN upper(coalesce(v_sale.status,'')) LIKE '%PARTIALLY_REFUNDED%' THEN 'PARTIALLY_REFUNDED'
    WHEN upper(coalesce(v_sale.status,'')) LIKE '%REFUND%' THEN 'REFUNDED'
    WHEN upper(coalesce(v_sale.status,'')) LIKE '%VOID%' THEN 'VOIDED'
    ELSE 'VALID'
  END;

  RETURN jsonb_build_object(
    'success',true,
    'verified',true,
    'status',v_status,
    'statusLabel',CASE v_status
      WHEN 'VALID' THEN 'Genuine receipt'
      WHEN 'PARTIALLY_REFUNDED' THEN 'Partially refunded'
      WHEN 'VOIDED' THEN 'Voided receipt'
      ELSE 'Refunded receipt'
    END,
    'businessName',coalesce(v_sale.business_name,'Business'),
    'receiptNumber',coalesce(v_sale.receipt_number,''),
    'createdAt',v_sale.created_at,
    'total',coalesce(v_sale.total,0),
    'currency',coalesce(v_sale.business_currency,'KES'),
    'paymentMethods',v_methods,
    'items',v_items,
    'refunds',v_refunds,
    'message',CASE v_status
      WHEN 'VALID' THEN 'This receipt matches the original sale recorded by this business.'
      WHEN 'PARTIALLY_REFUNDED' THEN 'This receipt is genuine. Some items have been refunded.'
      WHEN 'VOIDED' THEN 'This receipt is genuine but has been marked void.'
      ELSE 'This receipt is genuine but has been marked refunded.'
    END
  );
END;
$function$
;

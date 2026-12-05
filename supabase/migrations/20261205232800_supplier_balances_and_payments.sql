-- Track supplier payables when purchase orders are received and record settlements.
-- Payment records are bookkeeping only; this does not initiate or verify a transfer.
create unique index if not exists transactions_supplier_payment_reference_unique
  on public.transactions (organisation_id, reference_id)
  where reference_id like 'SUPPLIER_PAYMENT:%';

create or replace function public.mf_record_supplier_payment(
  p_organisation_id uuid,
  p_member_id uuid,
  p_supplier_id uuid,
  p_amount numeric,
  p_method text,
  p_note text,
  p_client_tx_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_member public.members%rowtype;
  v_supplier public.suppliers%rowtype;
  v_reference text;
  v_method text;
  v_note text;
  v_tx_id uuid;
  v_balance numeric;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000000000
     or p_amount <> round(p_amount, 2) then
    raise exception 'Payment amount must be greater than zero and have at most 2 decimal places';
  end if;

  v_method := left(btrim(coalesce(p_method, '')), 30);
  if v_method not in ('Cash','M-Pesa','Airtel Money','Bank Transfer','Card','Cheque','Other') then
    raise exception 'Choose a supported supplier payment method';
  end if;

  if nullif(btrim(coalesce(p_client_tx_id, '')), '') is null then
    raise exception 'A payment reference is required';
  end if;
  v_reference := 'SUPPLIER_PAYMENT:' || left(btrim(p_client_tx_id), 100);
  v_note := left(btrim(coalesce(p_note, '')), 180);

  select * into v_member from public.members
   where id = p_member_id and organisation_id = p_organisation_id and status = 'ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;

  select * into v_supplier from public.suppliers
   where id = p_supplier_id and organisation_id = p_organisation_id and status = 'ACTIVE'
   for update;
  if not found then raise exception 'Supplier not found in this organisation'; end if;

  select id into v_tx_id from public.transactions
   where organisation_id = p_organisation_id and reference_id = v_reference;
  if found then
    return jsonb_build_object('success',true,'duplicate',true,'balanceDue',v_supplier.balance_due,'transactionId',v_tx_id);
  end if;

  if p_amount > coalesce(v_supplier.balance_due, 0) then
    raise exception 'Payment is greater than the outstanding supplier balance';
  end if;

  insert into public.transactions (
    organisation_id, transaction_type, amount, payment_method,
    actor_id, actor_name, reference_id, details
  ) values (
    p_organisation_id, 'SUPPLIER_PAYMENT', p_amount, v_method,
    p_member_id, v_member.full_name, v_reference,
    jsonb_build_object('supplierId',p_supplier_id,'supplierName',v_supplier.supplier_name,
      'note',v_note,'clientTxId',left(btrim(p_client_tx_id),100))
  )
  on conflict (organisation_id, reference_id)
    where reference_id like 'SUPPLIER_PAYMENT:%'
  do nothing
  returning id into v_tx_id;

  if v_tx_id is null then
    select balance_due into v_balance from public.suppliers
     where id = p_supplier_id and organisation_id = p_organisation_id;
    return jsonb_build_object('success',true,'duplicate',true,'balanceDue',v_balance);
  end if;

  update public.suppliers
     set balance_due = round(balance_due - p_amount, 2), updated_at = now()
   where id = p_supplier_id and organisation_id = p_organisation_id and status = 'ACTIVE'
  returning balance_due into v_balance;

  insert into public.audit_logs (organisation_id, member_id, action, details)
  values (p_organisation_id,p_member_id,'SUPPLIER_PAYMENT_RECORDED',
    jsonb_build_object('supplierId',p_supplier_id,'supplierName',v_supplier.supplier_name,
      'amount',p_amount,'method',v_method,'balanceDue',v_balance,'note',v_note,
      'clientTxId',left(btrim(p_client_tx_id),100)));

  return jsonb_build_object('success',true,'duplicate',false,'balanceDue',v_balance,'transactionId',v_tx_id);
end;
$function$;

revoke all on function public.mf_record_supplier_payment(uuid, uuid, uuid, numeric, text, text, text) from public;
revoke all on function public.mf_record_supplier_payment(uuid, uuid, uuid, numeric, text, text, text) from anon, authenticated;
grant execute on function public.mf_record_supplier_payment(uuid, uuid, uuid, numeric, text, text, text) to service_role;

create or replace function public.mf_receive_purchase_order(p_organisation_id uuid, p_member_id uuid, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_order public.purchase_orders%rowtype;
  v_item public.purchase_order_items%rowtype;
  v_product public.products%rowtype;
  v_supplier public.suppliers%rowtype;
  v_member public.members%rowtype;
  v_new_quantity numeric;
  v_item_count integer;
  v_supplier_balance numeric;
begin
  select * into v_member from public.members
   where id = p_member_id and organisation_id = p_organisation_id and status = 'ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;

  select * into v_order from public.purchase_orders
   where id = p_order_id and organisation_id = p_organisation_id
   for update;
  if not found or v_order.status in ('RECEIVED', 'CANCELLED') then
    raise exception 'This purchase order cannot be received';
  end if;

  select * into v_supplier from public.suppliers
   where id = v_order.supplier_id and organisation_id = p_organisation_id
   for update;
  if not found then raise exception 'The supplier for this order no longer exists'; end if;

  select count(*) into v_item_count from public.purchase_order_items
   where purchase_order_id = v_order.id and organisation_id = p_organisation_id;
  if v_item_count <> 1 then
    raise exception 'This purchase order must contain exactly one item before receiving';
  end if;

  select * into v_item from public.purchase_order_items
   where purchase_order_id = v_order.id and organisation_id = p_organisation_id
   for update;
  if v_item.quantity_received <> 0 then
    raise exception 'This purchase order item has already been received';
  end if;

  select * into v_product from public.products
   where id = v_item.product_id and organisation_id = p_organisation_id
   for update;
  if not found then raise exception 'The ordered product no longer exists'; end if;

  v_new_quantity := coalesce(v_product.quantity, 0) + v_item.quantity_ordered;

  update public.products
     set quantity = v_new_quantity, cost_price = v_item.unit_cost,
         updated_at = now(), updated_by = p_member_id
   where id = v_product.id and organisation_id = p_organisation_id;

  update public.purchase_order_items
     set quantity_received = quantity_ordered
   where id = v_item.id and organisation_id = p_organisation_id;

  update public.purchase_orders
     set status = 'RECEIVED', received_at = now(), received_by = p_member_id, updated_at = now()
   where id = v_order.id and organisation_id = p_organisation_id;

  if v_item.batch_number is not null or v_item.expiry_date is not null then
    insert into public.product_batches(
      organisation_id, product_id, batch_number, expiry_date, quantity, created_by, status
    ) values (
      p_organisation_id, v_product.id, v_item.batch_number, v_item.expiry_date,
      v_item.quantity_ordered, p_member_id, 'ACTIVE'
    );
  end if;

  insert into public.inventory_movements(
    organisation_id, product_id, member_id, movement_type, quantity_change,
    product_name, quantity_after, notes
  ) values (
    p_organisation_id, v_product.id, p_member_id, 'purchase',
    v_item.quantity_ordered, v_product.product_name, v_new_quantity,
    'Received ' || v_order.order_number
  );

  update public.suppliers
     set balance_due = round(balance_due + v_order.total_amount, 2), updated_at = now()
   where id = v_supplier.id and organisation_id = p_organisation_id
  returning balance_due into v_supplier_balance;

  insert into public.transactions(
    organisation_id, transaction_type, amount, payment_method,
    actor_id, actor_name, reference_id, details
  ) values (
    p_organisation_id, 'SUPPLIER_PURCHASE', v_order.total_amount, 'CREDIT',
    p_member_id, v_member.full_name, 'PURCHASE_ORDER:' || v_order.id::text,
    jsonb_build_object('supplierId',v_supplier.id,'supplierName',v_supplier.supplier_name,
      'orderId',v_order.id,'orderNumber',v_order.order_number,'balanceDue',v_supplier_balance)
  );

  insert into public.audit_logs(organisation_id, member_id, action, details)
  values (
    p_organisation_id, p_member_id, 'PURCHASE_ORDER_RECEIVED',
    jsonb_build_object('orderId',v_order.id,'orderNumber',v_order.order_number,
      'quantity',v_item.quantity_ordered,'quantityAfter',v_new_quantity,
      'supplierId',v_supplier.id,'supplierBalanceDue',v_supplier_balance)
  );

  return jsonb_build_object('success',true,'orderId',v_order.id,
    'quantityAdded',v_item.quantity_ordered,'supplierBalanceDue',v_supplier_balance);
end;
$function$;

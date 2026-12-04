-- Make purchase-order creation and receiving atomic.
-- The Edge Function authenticates the member and calls these RPCs using service_role.
-- All writes within each function commit or roll back together.
create or replace function public.mf_create_purchase_order(
  p_organisation_id uuid,
  p_member_id uuid,
  p_supplier_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_unit_cost numeric,
  p_batch_number text default null,
  p_expiry_date date default null,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_supplier public.suppliers%rowtype;
  v_product public.products%rowtype;
  v_member public.members%rowtype;
  v_order public.purchase_orders%rowtype;
  v_order_number text;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity <> trunc(p_quantity) then
    raise exception 'Order quantity must be a positive whole number';
  end if;
  if p_unit_cost is null or p_unit_cost < 0 then
    raise exception 'Unit cost must be zero or greater';
  end if;

  select * into v_member from public.members
   where id = p_member_id and organisation_id = p_organisation_id and status = 'ACTIVE';
  if not found then raise exception 'Member is not active in this organisation'; end if;

  select * into v_supplier from public.suppliers
   where id = p_supplier_id and organisation_id = p_organisation_id and status = 'ACTIVE';
  if not found then raise exception 'Choose a valid active supplier'; end if;

  select * into v_product from public.products
   where id = p_product_id and organisation_id = p_organisation_id and status = 'ACTIVE'
   for update;
  if not found then raise exception 'Choose a valid active product'; end if;

  v_order_number := 'PO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.purchase_orders(
    organisation_id, supplier_id, order_number, status, total_amount,
    created_by, notes
  ) values (
    p_organisation_id, p_supplier_id, v_order_number, 'ORDERED',
    round(p_quantity * p_unit_cost, 2), p_member_id, left(coalesce(p_notes, ''), 250)
  ) returning * into v_order;

  insert into public.purchase_order_items(
    organisation_id, purchase_order_id, product_id, quantity_ordered,
    quantity_received, unit_cost, batch_number, expiry_date
  ) values (
    p_organisation_id, v_order.id, p_product_id, p_quantity, 0,
    p_unit_cost, nullif(left(coalesce(p_batch_number, ''), 80), ''),
    p_expiry_date
  );

  insert into public.audit_logs(organisation_id, member_id, action, details)
  values (
    p_organisation_id, p_member_id, 'PURCHASE_ORDER_CREATED',
    jsonb_build_object('orderId', v_order.id, 'orderNumber', v_order_number,
      'product', v_product.product_name, 'quantity', p_quantity,
      'total', round(p_quantity * p_unit_cost, 2))
  );

  return jsonb_build_object('success', true, 'orderId', v_order.id, 'orderNumber', v_order_number);
end;
$$;

create or replace function public.mf_receive_purchase_order(
  p_organisation_id uuid,
  p_member_id uuid,
  p_order_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.purchase_orders%rowtype;
  v_item public.purchase_order_items%rowtype;
  v_product public.products%rowtype;
  v_member public.members%rowtype;
  v_new_quantity numeric;
  v_item_count integer;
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
      organisation_id, product_id, batch_number, expiry_date,
      quantity, created_by, status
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

  insert into public.audit_logs(organisation_id, member_id, action, details)
  values (
    p_organisation_id, p_member_id, 'PURCHASE_ORDER_RECEIVED',
    jsonb_build_object('orderId', v_order.id, 'orderNumber', v_order.order_number,
      'quantity', v_item.quantity_ordered, 'quantityAfter', v_new_quantity)
  );

  return jsonb_build_object('success', true, 'orderId', v_order.id, 'quantityAdded', v_item.quantity_ordered);
end;
$$;

-- These privileged functions are only callable by the server-side service role.
revoke all on function public.mf_create_purchase_order(uuid, uuid, uuid, uuid, numeric, numeric, text, date, text) from public, anon, authenticated;
revoke all on function public.mf_receive_purchase_order(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.mf_create_purchase_order(uuid, uuid, uuid, uuid, numeric, numeric, text, date, text) to service_role;
grant execute on function public.mf_receive_purchase_order(uuid, uuid, uuid) to service_role;

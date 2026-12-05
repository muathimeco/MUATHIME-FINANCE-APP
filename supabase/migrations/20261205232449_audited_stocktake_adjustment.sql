-- Audited physical stocktaking. This function is callable only by the server-side service role.
-- Every stock adjustment is tenant-scoped, locked, audited and idempotent.
create unique index if not exists inventory_movements_stocktake_reference_unique
  on public.inventory_movements (organisation_id, reference_id)
  where reference_id like 'STOCKTAKE:%';

create or replace function public.mf_stocktake_adjust(
  p_organisation_id uuid,
  p_member_id uuid,
  p_product_id uuid,
  p_counted_quantity numeric,
  p_reason text,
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
  v_product public.products%rowtype;
  v_movement_id uuid;
  v_reference text;
  v_reason text;
  v_note text;
  v_change numeric;
begin
  if p_counted_quantity is null
     or p_counted_quantity < 0
     or p_counted_quantity > 100000000
     or p_counted_quantity <> round(p_counted_quantity, 3) then
    raise exception 'Counted quantity must be non-negative with at most 3 decimal places';
  end if;

  v_reason := left(btrim(coalesce(p_reason, '')), 80);
  if v_reason not in (
    'Routine physical count',
    'Damaged / expired stock',
    'Missing stock',
    'Opening balance / correction'
  ) then
    raise exception 'Choose a valid stocktake reason';
  end if;

  if nullif(btrim(coalesce(p_client_tx_id, '')), '') is null then
    raise exception 'A stocktake reference is required';
  end if;
  v_reference := 'STOCKTAKE:' || left(btrim(p_client_tx_id), 100);
  v_note := left(btrim(coalesce(p_note, '')), 180);

  select * into v_member
    from public.members
   where id = p_member_id
     and organisation_id = p_organisation_id
     and status = 'ACTIVE';
  if not found then
    raise exception 'Member is not active in this organisation';
  end if;

  select * into v_product
    from public.products
   where id = p_product_id
     and organisation_id = p_organisation_id
     and status = 'ACTIVE'
   for update;
  if not found then
    raise exception 'Product not found in this organisation';
  end if;

  select id into v_movement_id
    from public.inventory_movements
   where organisation_id = p_organisation_id
     and reference_id = v_reference;
  if found then
    return jsonb_build_object(
      'success', true,
      'duplicate', true,
      'quantityChange', 0,
      'quantityAfter', v_product.quantity,
      'movementId', v_movement_id
    );
  end if;

  v_change := round(p_counted_quantity - coalesce(v_product.quantity, 0), 3);

  insert into public.inventory_movements (
    organisation_id, product_id, member_id, movement_type,
    quantity_change, product_name, quantity_after, reference_id,
    actor_name, notes
  ) values (
    p_organisation_id, p_product_id, p_member_id, 'stocktake',
    v_change, v_product.product_name, p_counted_quantity, v_reference,
    v_member.full_name,
    v_reason || case when v_note <> '' then ' — ' || v_note else '' end
  )
  on conflict (organisation_id, reference_id)
    where reference_id like 'STOCKTAKE:%'
  do nothing
  returning id into v_movement_id;

  if v_movement_id is null then
    select id into v_movement_id
      from public.inventory_movements
     where organisation_id = p_organisation_id
       and reference_id = v_reference;
    return jsonb_build_object(
      'success', true,
      'duplicate', true,
      'quantityChange', 0,
      'quantityAfter', v_product.quantity,
      'movementId', v_movement_id
    );
  end if;

  update public.products
     set quantity = p_counted_quantity,
         updated_by = p_member_id,
         updated_at = now()
   where id = p_product_id
     and organisation_id = p_organisation_id
     and status = 'ACTIVE';

  insert into public.audit_logs (organisation_id, member_id, action, details)
  values (
    p_organisation_id,
    p_member_id,
    'STOCKTAKE_ADJUSTED',
    jsonb_build_object(
      'productId', p_product_id,
      'productName', v_product.product_name,
      'previousQuantity', v_product.quantity,
      'countedQuantity', p_counted_quantity,
      'quantityChange', v_change,
      'reason', v_reason,
      'note', v_note,
      'clientTxId', left(btrim(p_client_tx_id), 100)
    )
  );

  return jsonb_build_object(
    'success', true,
    'duplicate', false,
    'quantityChange', v_change,
    'quantityAfter', p_counted_quantity,
    'movementId', v_movement_id
  );
end;
$function$;

revoke all on function public.mf_stocktake_adjust(uuid, uuid, uuid, numeric, text, text, text) from public;
revoke all on function public.mf_stocktake_adjust(uuid, uuid, uuid, numeric, text, text, text) from anon, authenticated;
grant execute on function public.mf_stocktake_adjust(uuid, uuid, uuid, numeric, text, text, text) to service_role;

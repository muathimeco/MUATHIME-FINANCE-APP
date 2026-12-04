-- Protect purchase-order creation from accidental duplicate clicks and network retries.
alter table public.purchase_orders add column if not exists client_tx_id text;
create unique index if not exists purchase_orders_org_client_tx_unique on public.purchase_orders(organisation_id,client_tx_id) where client_tx_id is not null;
drop function if exists public.mf_create_purchase_order(uuid,uuid,uuid,uuid,numeric,numeric,text,date,text);

create function public.mf_create_purchase_order(
 p_organisation_id uuid,p_member_id uuid,p_supplier_id uuid,p_product_id uuid,
 p_quantity numeric,p_unit_cost numeric,p_batch_number text,p_expiry_date date,
 p_notes text,p_client_tx_id text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_supplier public.suppliers%rowtype; v_product public.products%rowtype;
 v_member public.members%rowtype; v_order public.purchase_orders%rowtype;
 v_order_number text; v_client_tx_id text:=nullif(left(coalesce(p_client_tx_id,''),100),'');
begin
 if p_quantity is null or p_quantity<=0 or p_quantity<>trunc(p_quantity) then raise exception 'Order quantity must be a positive whole number'; end if;
 if p_unit_cost is null or p_unit_cost<0 then raise exception 'Unit cost must be zero or greater'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Member is not active in this organisation'; end if;
 if v_client_tx_id is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_organisation_id::text||':purchase:'||v_client_tx_id,0));
  select * into v_order from public.purchase_orders where organisation_id=p_organisation_id and client_tx_id=v_client_tx_id;
  if found then return jsonb_build_object('success',true,'duplicate',true,'orderId',v_order.id,'orderNumber',v_order.order_number); end if;
 end if;
 select * into v_supplier from public.suppliers where id=p_supplier_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Choose a valid active supplier'; end if;
 select * into v_product from public.products where id=p_product_id and organisation_id=p_organisation_id and status='ACTIVE' for update;
 if not found then raise exception 'Choose a valid active product'; end if;
 v_order_number:='PO-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
 insert into public.purchase_orders(organisation_id,supplier_id,order_number,status,total_amount,created_by,notes,client_tx_id)
 values(p_organisation_id,p_supplier_id,v_order_number,'ORDERED',round(p_quantity*p_unit_cost,2),p_member_id,left(coalesce(p_notes,''),250),v_client_tx_id)
 returning * into v_order;
 insert into public.purchase_order_items(organisation_id,purchase_order_id,product_id,quantity_ordered,quantity_received,unit_cost,batch_number,expiry_date)
 values(p_organisation_id,v_order.id,p_product_id,p_quantity,0,p_unit_cost,nullif(left(coalesce(p_batch_number,''),80),''),p_expiry_date);
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'PURCHASE_ORDER_CREATED',jsonb_build_object('orderId',v_order.id,'orderNumber',v_order_number,'product',v_product.product_name,'quantity',p_quantity,'total',round(p_quantity*p_unit_cost,2)));
 return jsonb_build_object('success',true,'duplicate',false,'orderId',v_order.id,'orderNumber',v_order_number);
end; $$;

revoke all on function public.mf_create_purchase_order(uuid,uuid,uuid,uuid,numeric,numeric,text,date,text,text) from public,anon,authenticated;
grant execute on function public.mf_create_purchase_order(uuid,uuid,uuid,uuid,numeric,numeric,text,date,text,text) to service_role;

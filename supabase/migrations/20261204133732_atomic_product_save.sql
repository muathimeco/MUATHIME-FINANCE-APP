-- Save product data, stock movements, batch tracking and audit trail atomically.
create or replace function public.mf_save_product(
 p_organisation_id uuid,p_member_id uuid,p_product_id uuid,p_name text,p_sku text,
 p_category text,p_unit text,p_cost numeric,p_selling_price numeric,p_wholesale_price numeric,
 p_quantity numeric,p_reorder_level numeric,p_batch_number text,p_expiry_date date
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_member public.members%rowtype; v_product public.products%rowtype; v_batch public.product_batches%rowtype;
 v_old_quantity numeric; v_is_new boolean:=false; v_sku text:=nullif(upper(btrim(coalesce(p_sku,''))),'');
 v_batch_number text:=nullif(left(btrim(coalesce(p_batch_number,'')),80),'');
begin
 if nullif(btrim(coalesce(p_name,'')),'') is null then raise exception 'Product name is required'; end if;
 if p_selling_price is null or p_selling_price<=0 then raise exception 'Selling price must be greater than zero'; end if;
 if p_cost is null or p_cost<0 or p_wholesale_price is null or p_wholesale_price<0 then raise exception 'Product costs cannot be negative'; end if;
 if p_quantity is null or p_quantity<0 or p_quantity<>trunc(p_quantity) then raise exception 'Stock quantity must be a non-negative whole number'; end if;
 if p_reorder_level is null or p_reorder_level<0 or p_reorder_level<>trunc(p_reorder_level) then raise exception 'Reorder threshold must be a non-negative whole number'; end if;
 select * into v_member from public.members where id=p_member_id and organisation_id=p_organisation_id and status='ACTIVE';
 if not found then raise exception 'Member is not active in this organisation'; end if;
 select * into v_product from public.products where id=p_product_id and organisation_id=p_organisation_id for update;
 v_is_new:=not found;
 if v_is_new and p_product_id is null then raise exception 'Product identifier is required'; end if;
 if v_sku is not null and exists(select 1 from public.products where organisation_id=p_organisation_id and status='ACTIVE' and upper(btrim(sku))=v_sku and id<>p_product_id) then
  raise exception 'That SKU is already in use';
 end if;
 if v_is_new then
  insert into public.products(id,organisation_id,product_name,sku,category,unit,cost_price,selling_price,wholesale_price,quantity,reorder_level,status,created_by,updated_by,updated_at)
  values(p_product_id,p_organisation_id,left(btrim(p_name),120),v_sku,left(coalesce(p_category,'General'),60),left(coalesce(p_unit,'unit'),20),p_cost,p_selling_price,p_wholesale_price,p_quantity,p_reorder_level,'ACTIVE',p_member_id,p_member_id,now())
  returning * into v_product;
 else
  v_old_quantity:=coalesce(v_product.quantity,0);
  update public.products set product_name=left(btrim(p_name),120),sku=v_sku,category=left(coalesce(p_category,'General'),60),unit=left(coalesce(p_unit,'unit'),20),cost_price=p_cost,selling_price=p_selling_price,wholesale_price=p_wholesale_price,quantity=p_quantity,reorder_level=p_reorder_level,status='ACTIVE',updated_by=p_member_id,updated_at=now()
  where id=p_product_id and organisation_id=p_organisation_id returning * into v_product;
 end if;
 if v_is_new or v_old_quantity is distinct from p_quantity then
  insert into public.inventory_movements(organisation_id,product_id,member_id,movement_type,quantity_change,product_name,quantity_after,notes)
  values(p_organisation_id,p_product_id,p_member_id,case when v_is_new then 'purchase' else 'adjustment' end,case when v_is_new then p_quantity else p_quantity-v_old_quantity end,v_product.product_name,p_quantity,case when v_is_new then 'Opening stock' else 'Stock quantity updated' end);
 end if;
 if v_batch_number is not null or p_expiry_date is not null then
  select * into v_batch from public.product_batches where organisation_id=p_organisation_id and product_id=p_product_id and batch_number is not distinct from v_batch_number and status='ACTIVE' order by created_at desc limit 1 for update;
  if found then update public.product_batches set expiry_date=p_expiry_date,quantity=p_quantity,updated_at=now() where id=v_batch.id and organisation_id=p_organisation_id;
  else insert into public.product_batches(organisation_id,product_id,batch_number,expiry_date,quantity,created_by,status) values(p_organisation_id,p_product_id,v_batch_number,p_expiry_date,p_quantity,p_member_id,'ACTIVE');
  end if;
 end if;
 insert into public.audit_logs(organisation_id,member_id,action,details) values(p_organisation_id,p_member_id,'PRODUCT_SAVED',jsonb_build_object('productId',p_product_id,'name',v_product.product_name,'quantity',p_quantity));
 return jsonb_build_object('success',true,'productId',p_product_id,'created',v_is_new);
end; $$;

revoke all on function public.mf_save_product(uuid,uuid,uuid,text,text,text,text,numeric,numeric,numeric,numeric,numeric,text,date) from public,anon,authenticated;
grant execute on function public.mf_save_product(uuid,uuid,uuid,text,text,text,text,numeric,numeric,numeric,numeric,numeric,text,date) to service_role;

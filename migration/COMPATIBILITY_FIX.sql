-- Muathime migration compatibility fixes (additive and safe to rerun).
-- Does not delete or rewrite existing organisations, members, access codes or sales.
begin;

alter table public.suppliers add column if not exists notes text;
alter table public.suppliers add column if not exists status text not null default 'ACTIVE';
alter table public.suppliers add column if not exists created_by uuid references public.members(id) on delete set null;
alter table public.suppliers add column if not exists updated_at timestamptz not null default now();

create table if not exists public.purchase_orders (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 supplier_id uuid not null references public.suppliers(id),
 order_number text not null,
 status text not null default 'ORDERED' check(status in ('ORDERED','RECEIVED','CANCELLED')),
 total_amount numeric(14,2) not null default 0 check(total_amount>=0),
 created_by uuid references public.members(id) on delete set null,
 notes text,
 created_at timestamptz not null default now(),
 received_at timestamptz,
 received_by uuid references public.members(id) on delete set null,
 unique(organisation_id,order_number)
);
create table if not exists public.purchase_order_items (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
 product_id uuid not null references public.products(id),
 quantity_ordered numeric(14,3) not null check(quantity_ordered>0),
 unit_cost numeric(14,2) not null check(unit_cost>=0),
 quantity_received numeric(14,3) not null default 0,
 batch_number text,
 expiry_date date,
 created_at timestamptz not null default now()
);
create table if not exists public.product_batches (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 product_id uuid not null references public.products(id),
 batch_number text,
 expiry_date date,
 quantity numeric(14,3) not null default 0,
 created_by uuid references public.members(id) on delete set null,
 status text not null default 'ACTIVE',
 created_at timestamptz not null default now()
);
create table if not exists public.credit_sale_details (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 credit_id uuid not null references public.credits(id),
 receipt_number text not null,
 customer_name text not null,
 customer_phone text,
 products jsonb not null default '[]'::jsonb,
 total numeric(14,2) not null default 0,
 created_at timestamptz not null default now(),
 unique(organisation_id,receipt_number)
);

create table if not exists public.ceo_recovery_attempts (
 code_hash text primary key,
 attempts integer not null default 0,
 window_started_at timestamptz not null default now(),
 locked_until timestamptz
);

create or replace function public.mf_allow_ceo_recovery(p_code_hash text)
returns boolean
language plpgsql security definer set search_path=public
as $$
declare v public.ceo_recovery_attempts%rowtype;
begin
 insert into public.ceo_recovery_attempts as current_attempt(code_hash,attempts,window_started_at,locked_until)
 values(p_code_hash,1,now(),null)
 on conflict(code_hash) do update set
   attempts=case when current_attempt.window_started_at < now()-interval '15 minutes' then 1 else current_attempt.attempts+1 end,
   window_started_at=case when current_attempt.window_started_at < now()-interval '15 minutes' then now() else current_attempt.window_started_at end,
   locked_until=case when current_attempt.window_started_at < now()-interval '15 minutes' then null
     when current_attempt.attempts+1 >= 5 then now()+interval '15 minutes'
     else current_attempt.locked_until end
 returning * into v;
 return v.attempts <= 5 and (v.locked_until is null or v.locked_until <= now());
end;
$$;

create or replace function public.mf_reset_ceo_recovery(p_code_hash text)
returns void language sql security definer set search_path=public
as $$ delete from public.ceo_recovery_attempts where code_hash=p_code_hash; $$;

create or replace function public.mf_receive_purchase_order(p_organisation_id uuid,p_member_id uuid,p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_order public.purchase_orders%rowtype; v_item public.purchase_order_items%rowtype;
 v_product public.products%rowtype; v_new_qty numeric;
begin
 select * into v_order from public.purchase_orders
  where id=p_order_id and organisation_id=p_organisation_id for update;
 if not found or v_order.status in ('RECEIVED','CANCELLED') then raise exception 'This purchase order cannot be received'; end if;
 select * into v_item from public.purchase_order_items
  where purchase_order_id=v_order.id and organisation_id=p_organisation_id limit 1 for update;
 if not found then raise exception 'Purchase order item not found'; end if;
 if exists(select 1 from public.purchase_order_items where purchase_order_id=v_order.id and organisation_id=p_organisation_id and id<>v_item.id) then
  raise exception 'Multi-item purchase orders are not supported by this receiving workflow';
 end if;
 select * into v_product from public.products where id=v_item.product_id and organisation_id=p_organisation_id for update;
 if not found then raise exception 'The ordered product no longer exists'; end if;
 if v_item.quantity_received>0 then raise exception 'This order item has already been received'; end if;
 v_new_qty:=v_product.quantity+v_item.quantity_ordered;
 update public.products set quantity=v_new_qty,cost_price=v_item.unit_cost,updated_at=now(),updated_by=p_member_id
  where id=v_product.id and organisation_id=p_organisation_id;
 update public.purchase_order_items set quantity_received=quantity_ordered where id=v_item.id and organisation_id=p_organisation_id;
 update public.purchase_orders set status='RECEIVED',received_at=now(),received_by=p_member_id
  where id=v_order.id and organisation_id=p_organisation_id;
 if v_item.batch_number is not null or v_item.expiry_date is not null then
  insert into public.product_batches(organisation_id,product_id,batch_number,expiry_date,quantity,created_by,status)
  values(p_organisation_id,v_product.id,v_item.batch_number,v_item.expiry_date,v_item.quantity_ordered,p_member_id,'ACTIVE');
 end if;
 insert into public.inventory_movements(organisation_id,product_id,member_id,movement_type,quantity_change,product_name,quantity_after,reference_id,actor_name,notes)
 values(p_organisation_id,v_product.id,p_member_id,'purchase',v_item.quantity_ordered,v_product.product_name,v_new_qty,v_order.order_number,
  (select full_name from public.members where id=p_member_id and organisation_id=p_organisation_id),'Received '||v_order.order_number);
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'PURCHASE_ORDER_RECEIVED',jsonb_build_object('orderId',v_order.id,'orderNumber',v_order.order_number,'quantity',v_item.quantity_ordered));
 return jsonb_build_object('success',true,'orderId',v_order.id,'productId',v_product.id,'quantity',v_item.quantity_ordered);
end;
$$;


create or replace function public.mf_register_workspace(
 p_org_id uuid,p_member_id uuid,p_org_name text,p_org_code text,p_category text,p_currency text,p_owner_email text,
 p_ceo_name text,p_org_code_hash text,p_ceo_code_hash text
) returns void language plpgsql security definer set search_path=public
as $$
begin
 insert into public.organisations(id,organisation_name,organisation_code,category,status,currency,owner_email)
 values(p_org_id,p_org_name,p_org_code,lower(p_category),'ACTIVE',p_currency,nullif(p_owner_email,''));
 insert into public.members(id,organisation_id,full_name,member_code,password_hash,role,status)
 values(p_member_id,p_org_id,p_ceo_name,p_ceo_code_hash,p_ceo_code_hash,'ceo','ACTIVE');
 insert into public.access_codes(code_hash,organisation_id,member_id,code_kind,status) values
 (p_org_code_hash,p_org_id,null,'ORGANISATION','ACTIVE'),
 (p_ceo_code_hash,p_org_id,p_member_id,'MEMBER','ACTIVE');
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_org_id,p_member_id,'ORGANISATION_CREATED',jsonb_build_object('name',p_org_name,'category',p_category));
end;
$$;

create or replace function public.mf_create_purchase_order(
 p_organisation_id uuid,p_member_id uuid,p_supplier_id uuid,p_product_id uuid,
 p_order_number text,p_quantity numeric,p_unit_cost numeric,p_batch_number text,p_expiry_date date,p_notes text
) returns uuid language plpgsql security definer set search_path=public
as $$
declare v_order_id uuid;
begin
 if not exists(select 1 from public.suppliers where id=p_supplier_id and organisation_id=p_organisation_id and status ilike 'active') then raise exception 'Choose a valid supplier'; end if;
 if not exists(select 1 from public.products where id=p_product_id and organisation_id=p_organisation_id and status ilike 'active') then raise exception 'Choose a valid product'; end if;
 if p_quantity<=0 or p_unit_cost<0 then raise exception 'Invalid purchase order quantity or unit cost'; end if;
 insert into public.purchase_orders(organisation_id,supplier_id,order_number,status,total_amount,created_by,notes)
 values(p_organisation_id,p_supplier_id,p_order_number,'ORDERED',round(p_quantity*p_unit_cost,2),p_member_id,left(coalesce(p_notes,''),250))
 returning id into v_order_id;
 insert into public.purchase_order_items(organisation_id,purchase_order_id,product_id,quantity_ordered,unit_cost,quantity_received,batch_number,expiry_date)
 values(p_organisation_id,v_order_id,p_product_id,p_quantity,p_unit_cost,0,nullif(p_batch_number,''),p_expiry_date);
 insert into public.audit_logs(organisation_id,member_id,action,details)
 values(p_organisation_id,p_member_id,'PURCHASE_ORDER_CREATED',jsonb_build_object('orderId',v_order_id,'orderNumber',p_order_number,'quantity',p_quantity,'total',round(p_quantity*p_unit_cost,2)));
 return v_order_id;
end;
$$;

revoke all on function public.mf_register_workspace(uuid,uuid,text,text,text,text,text,text,text,text) from public,anon,authenticated;
revoke all on function public.mf_create_purchase_order(uuid,uuid,uuid,uuid,text,numeric,numeric,text,date,text) from public,anon,authenticated;
grant execute on function public.mf_register_workspace(uuid,uuid,text,text,text,text,text,text,text,text) to service_role;
grant execute on function public.mf_create_purchase_order(uuid,uuid,uuid,uuid,text,numeric,numeric,text,date,text) to service_role;

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.product_batches enable row level security;
alter table public.credit_sale_details enable row level security;
alter table public.ceo_recovery_attempts enable row level security;

revoke all on function public.mf_allow_ceo_recovery(text) from public, anon, authenticated;
revoke all on function public.mf_reset_ceo_recovery(text) from public, anon, authenticated;
revoke all on function public.mf_receive_purchase_order(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.mf_allow_ceo_recovery(text) to service_role;
grant execute on function public.mf_reset_ceo_recovery(text) to service_role;
grant execute on function public.mf_receive_purchase_order(uuid,uuid,uuid) to service_role;

create index if not exists idx_po_org_created on public.purchase_orders(organisation_id,created_at desc);
create index if not exists idx_po_items_org_order on public.purchase_order_items(organisation_id,purchase_order_id);
create index if not exists idx_batches_org_expiry on public.product_batches(organisation_id,expiry_date);
create index if not exists idx_credit_sale_details_org_credit on public.credit_sale_details(organisation_id,credit_id);

commit;

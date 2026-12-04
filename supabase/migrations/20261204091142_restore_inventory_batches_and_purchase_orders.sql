-- Restore schema objects required by the deployed inventory and purchasing API.
create table if not exists public.product_batches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  batch_number text,
  expiry_date date,
  quantity numeric not null default 0 check (quantity >= 0),
  created_by uuid references public.members(id) on delete set null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  order_number text not null,
  status text not null default 'ORDERED',
  total_amount numeric not null default 0 check (total_amount >= 0),
  created_by uuid references public.members(id) on delete set null,
  notes text,
  received_at timestamptz,
  received_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, order_number)
);
create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity_ordered numeric not null check (quantity_ordered > 0),
  unit_cost numeric not null default 0 check (unit_cost >= 0),
  quantity_received numeric not null default 0 check (quantity_received >= 0),
  batch_number text,
  expiry_date date,
  created_at timestamptz not null default now()
);
alter table public.suppliers
  add column if not exists notes text,
  add column if not exists status text not null default 'ACTIVE',
  add column if not exists created_by uuid references public.members(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists product_batches_org_status_expiry_idx on public.product_batches (organisation_id, status, expiry_date);
create index if not exists product_batches_product_idx on public.product_batches (product_id);
create index if not exists product_batches_created_by_idx on public.product_batches(created_by);
create index if not exists purchase_orders_org_created_idx on public.purchase_orders (organisation_id, created_at desc);
create index if not exists purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index if not exists purchase_orders_created_by_idx on public.purchase_orders(created_by);
create index if not exists purchase_orders_received_by_idx on public.purchase_orders(received_by);
create index if not exists purchase_order_items_order_idx on public.purchase_order_items (purchase_order_id);
create index if not exists purchase_order_items_product_idx on public.purchase_order_items (product_id);
create index if not exists purchase_order_items_org_idx on public.purchase_order_items (organisation_id);
create index if not exists suppliers_org_status_idx on public.suppliers (organisation_id, status);
alter table public.product_batches enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
revoke all privileges on table public.product_batches, public.purchase_orders, public.purchase_order_items from anon, authenticated;
grant all privileges on table public.product_batches, public.purchase_orders, public.purchase_order_items to service_role;

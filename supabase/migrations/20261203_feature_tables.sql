-- Muathime Finance feature tables
-- Run once in Supabase SQL Editor. Existing tables and records are not altered.
create table if not exists public.product_batches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  batch_number text,
  expiry_date date,
  quantity numeric(14,2) not null default 0,
  status text not null default 'ACTIVE',
  created_by uuid references public.members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists product_batches_org_expiry_idx
  on public.product_batches(organisation_id, expiry_date);
create index if not exists product_batches_product_idx
  on public.product_batches(organisation_id, product_id);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  supplier_name text not null,
  phone text,
  email text,
  notes text,
  status text not null default 'ACTIVE',
  created_by uuid references public.members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists suppliers_org_name_idx
  on public.suppliers(organisation_id, supplier_name);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id),
  order_number text not null,
  status text not null default 'ORDERED',
  total_amount numeric(14,2) not null default 0,
  notes text,
  created_by uuid references public.members(id),
  received_by uuid references public.members(id),
  created_at timestamptz not null default now(),
  received_at timestamptz,
  unique(organisation_id, order_number)
);
create index if not exists purchase_orders_org_created_idx
  on public.purchase_orders(organisation_id, created_at desc);

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity_ordered numeric(14,2) not null,
  quantity_received numeric(14,2) not null default 0,
  unit_cost numeric(14,2) not null default 0,
  batch_number text,
  expiry_date date,
  created_at timestamptz not null default now()
);
create index if not exists purchase_order_items_org_order_idx
  on public.purchase_order_items(organisation_id, purchase_order_id);

-- This app accesses Supabase through server-side Apps Script using the service key.
-- Do not expose that key in index.html or a public GitHub repository.
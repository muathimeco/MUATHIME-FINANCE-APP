alter table public.members add column if not exists email text;
alter table public.members add column if not exists email_verified_at timestamptz;
create unique index if not exists members_email_verified_unique on public.members (lower(email)) where email is not null and email_verified_at is not null and status='ACTIVE';
create table if not exists public.customer_displays (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 pair_code text unique,
 display_token_hash text not null unique,
 status text not null default 'ACTIVE' check (status in ('ACTIVE','CLOSED','EXPIRED')),
 display_data jsonb not null default '{"items":[],"total":0,"showPaymentDetails":false,"payments":[]}'::jsonb,
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists customer_displays_org_status_idx on public.customer_displays (organisation_id,status,expires_at);
alter table public.customer_displays enable row level security;
revoke all on public.customer_displays from public, anon, authenticated;
grant all on public.customer_displays to service_role;
create table if not exists public.member_email_otps (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null references public.members(id) on delete cascade,
 email text not null,
 otp_hash text not null,
 purpose text not null check (purpose in ('VERIFY_EMAIL','RECOVER_CODE')),
 attempts integer not null default 0,
 expires_at timestamptz not null,
 consumed_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists member_email_otps_lookup_idx on public.member_email_otps (member_id,purpose,created_at desc);
alter table public.member_email_otps enable row level security;
revoke all on public.member_email_otps from public, anon, authenticated;
grant all on public.member_email_otps to service_role;
create table if not exists public.security_rate_limits (
  key text primary key,
  attempts integer not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.security_rate_limits enable row level security;
revoke all on public.security_rate_limits from anon, authenticated;
grant all on public.security_rate_limits to service_role;

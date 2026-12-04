alter table public.customer_displays
  add column if not exists access_mode text not null default 'display',
  add column if not exists device_name text,
  add column if not exists device_type text not null default 'monitor';

alter table public.customer_displays
  drop constraint if exists customer_displays_access_mode_check;
alter table public.customer_displays
  add constraint customer_displays_access_mode_check
  check (access_mode in ('dashboard','display'));

alter table public.customer_displays
  drop constraint if exists customer_displays_device_type_check;
alter table public.customer_displays
  add constraint customer_displays_device_type_check
  check (device_type in ('phone','tablet','monitor','computer','other'));

create index if not exists customer_displays_member_devices_idx
  on public.customer_displays (organisation_id, member_id, status, created_at desc);

comment on column public.customer_displays.access_mode is
  'dashboard grants a paired session with the same member role; display is read-only customer information only.';
comment on column public.customer_displays.display_token_hash is
  'Hash of one-time-paired display token or paired dashboard session token; never expose this hash to clients.';

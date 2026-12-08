-- Kenya-first accountant controls and reconciliation workspace.
-- Additive only: no legacy transaction backfill and no automatic posting activation.
create table if not exists public.accounting_organisation_settings (
  organisation_id uuid primary key references public.organisations(id) on delete cascade,
  base_currency text not null default 'KES' check (base_currency ~ '^[A-Z]{3}$'),
  country_code text not null default 'KE' check (country_code = 'KE'),
  timezone text not null default 'Africa/Nairobi',
  tax_mode text not null default 'NOT_CONFIGURED' check (tax_mode in ('NOT_CONFIGURED','NON_VAT','VAT_REGISTERED','EXEMPT')),
  vat_registration_number text,
  automatic_posting_enabled boolean not null default false,
  opening_balances_verified boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.accounting_event_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  event_code text not null check (event_code in (
    'POS_CASH_SALE','POS_MOBILE_MONEY_SALE','POS_BANK_CARD_SALE','POS_CREDIT_SALE',
    'POS_COGS','POS_REFUND','EXPENSE_PAID','CREDIT_REPAYMENT',
    'SUPPLIER_BILL','SUPPLIER_PAYMENT','STOCK_LOSS','PAYMENT_FEE'
  )),
  description text not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 2 and 20),
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,event_code)
);

create or replace function public.mf_validate_accounting_event_template()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  item jsonb;
  account_uuid uuid;
  side text;
  basis text;
  account_org uuid;
  line_count integer := 0;
begin
  for item in select value from jsonb_array_elements(new.lines)
  loop
    line_count := line_count + 1;
    if jsonb_typeof(item) <> 'object'
       or coalesce(item->>'side','') not in ('DEBIT','CREDIT')
       or coalesce(item->>'amount_basis','') not in (
         'GROSS','NET','TAX','DISCOUNT','COST_OF_GOODS','PAYMENT_AMOUNT','BALANCE_DUE','FIXED'
       )
       or coalesce(item->>'amount_basis','') = ''
       or coalesce(item->>'account_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then raise exception 'Each template line needs a valid account, DEBIT/CREDIT side and supported amount basis'; end if;
    account_uuid := (item->>'account_id')::uuid;
    select organisation_id into account_org from public.accounting_accounts
      where id=account_uuid and is_active=true;
    if account_org is distinct from new.organisation_id then
      raise exception 'Template account must be active and belong to the same business';
    end if;
  end loop;
  if line_count < 2 then raise exception 'An accounting template needs at least two lines'; end if;
  return new;
end $$;

drop trigger if exists mf_validate_accounting_event_template on public.accounting_event_templates;
create trigger mf_validate_accounting_event_template
before insert or update of organisation_id,lines on public.accounting_event_templates
for each row execute function public.mf_validate_accounting_event_template();

create table if not exists public.accounting_cash_accounts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  account_id uuid not null references public.accounting_accounts(id),
  display_name text not null,
  channel text not null check (channel in ('CASH','MPESA_PAYBILL','MPESA_TILL','AIRTEL_MONEY','BANK','CARD','OTHER')),
  provider_name text,
  account_reference text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organisation_id,display_name),
  unique (organisation_id,id)
);

create table if not exists public.accounting_statement_imports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  cash_account_id uuid not null,
  source_name text not null,
  statement_reference text,
  period_start date not null,
  period_end date not null,
  opening_balance numeric(18,2),
  closing_balance numeric(18,2),
  status text not null default 'IMPORTED' check (status in ('IMPORTED','IN_REVIEW','RECONCILED','VOID')),
  imported_by uuid,
  imported_at timestamptz not null default now(),
  check (period_end >= period_start),
  foreign key (organisation_id,cash_account_id)
    references public.accounting_cash_accounts(organisation_id,id) on delete restrict
);

create table if not exists public.accounting_statement_lines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  import_id uuid not null references public.accounting_statement_imports(id) on delete cascade,
  transaction_date date not null,
  description text not null,
  reference text,
  debit numeric(18,2) not null default 0 check (debit >= 0),
  credit numeric(18,2) not null default 0 check (credit >= 0),
  running_balance numeric(18,2),
  matched_journal_entry_id uuid references public.journal_entries(id) on delete restrict,
  match_status text not null default 'UNMATCHED' check (match_status in ('UNMATCHED','MATCHED','IGNORED')),
  created_at timestamptz not null default now(),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0)),
  unique (organisation_id,import_id,id)
);

create index if not exists accounting_event_templates_org_idx on public.accounting_event_templates(organisation_id,event_code);
create index if not exists accounting_cash_accounts_org_idx on public.accounting_cash_accounts(organisation_id,is_active);
create index if not exists accounting_statement_imports_period_idx on public.accounting_statement_imports(organisation_id,period_start,period_end);
create index if not exists accounting_statement_lines_unmatched_idx on public.accounting_statement_lines(organisation_id,transaction_date) where match_status='UNMATCHED';

alter table public.accounting_organisation_settings enable row level security;
alter table public.accounting_event_templates enable row level security;
alter table public.accounting_cash_accounts enable row level security;
alter table public.accounting_statement_imports enable row level security;
alter table public.accounting_statement_lines enable row level security;

revoke all on public.accounting_organisation_settings, public.accounting_event_templates,
 public.accounting_cash_accounts, public.accounting_statement_imports,
 public.accounting_statement_lines from public, anon, authenticated;
grant all on public.accounting_organisation_settings, public.accounting_event_templates,
 public.accounting_cash_accounts, public.accounting_statement_imports,
 public.accounting_statement_lines to service_role;

comment on table public.accounting_event_templates is 'Multi-line accounting templates. Disabled until each business verifies its chart and opening balances.';
comment on column public.accounting_organisation_settings.automatic_posting_enabled is 'Always false by default; enable only after opening balances and mappings are reviewed.';
comment on table public.accounting_statement_lines is 'Imported bank and mobile-money statement lines for accountant-led reconciliation; import does not create or alter journals.';

-- Enforce organisation boundaries for cash-account mappings and imported reconciliation rows.
create or replace function public.mf_validate_accounting_cash_account()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare account_org uuid;
begin
  select organisation_id into account_org from public.accounting_accounts
    where id=new.account_id and is_active=true;
  if account_org is distinct from new.organisation_id then
    raise exception 'Cash account must point to an active ledger account in the same business';
  end if;
  return new;
end $$;
drop trigger if exists mf_validate_accounting_cash_account on public.accounting_cash_accounts;
create trigger mf_validate_accounting_cash_account
before insert or update of organisation_id,account_id on public.accounting_cash_accounts
for each row execute function public.mf_validate_accounting_cash_account();

create or replace function public.mf_validate_accounting_statement_line()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare import_org uuid; journal_org uuid;
begin
  select organisation_id into import_org from public.accounting_statement_imports where id=new.import_id;
  if import_org is distinct from new.organisation_id then
    raise exception 'Statement line must belong to the same business as its import';
  end if;
  if new.matched_journal_entry_id is not null then
    select organisation_id into journal_org from public.journal_entries where id=new.matched_journal_entry_id;
    if journal_org is distinct from new.organisation_id then
      raise exception 'Matched journal must belong to the same business';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists mf_validate_accounting_statement_line on public.accounting_statement_lines;
create trigger mf_validate_accounting_statement_line
before insert or update of organisation_id,import_id,matched_journal_entry_id on public.accounting_statement_lines
for each row execute function public.mf_validate_accounting_statement_line();

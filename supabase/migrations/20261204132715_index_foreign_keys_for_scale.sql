-- Index foreign-key columns used in tenant-scoped reads and joins.
-- These indexes prevent scans from growing with every organisation's activity.
create index if not exists access_codes_member_id_idx on public.access_codes(member_id);
create index if not exists access_codes_organisation_id_idx on public.access_codes(organisation_id);
create index if not exists audit_logs_member_id_idx on public.audit_logs(member_id);
create index if not exists audit_logs_organisation_created_idx on public.audit_logs(organisation_id, created_at desc);
create index if not exists customers_organisation_id_idx on public.customers(organisation_id);
create index if not exists expenses_recorded_by_idx on public.expenses(recorded_by);
create index if not exists inventory_movements_member_id_idx on public.inventory_movements(member_id);
create index if not exists inventory_movements_product_id_idx on public.inventory_movements(product_id);
create index if not exists repayments_credit_id_idx on public.repayments(credit_id);
create index if not exists repayments_member_id_idx on public.repayments(member_id);
create index if not exists repayments_organisation_id_idx on public.repayments(organisation_id);
create index if not exists sale_items_product_id_idx on public.sale_items(product_id);
create index if not exists sale_items_sale_id_idx on public.sale_items(sale_id);
create index if not exists sales_cashier_id_idx on public.sales(cashier_id);
create index if not exists sales_customer_id_idx on public.sales(customer_id);
create index if not exists sessions_organisation_id_idx on public.sessions(organisation_id);
create index if not exists shifts_member_id_idx on public.shifts(member_id);
create index if not exists suppliers_created_by_idx on public.suppliers(created_by);
create index if not exists transactions_actor_id_idx on public.transactions(actor_id);

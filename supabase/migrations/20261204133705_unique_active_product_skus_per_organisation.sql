-- A barcode/SKU must identify one active product within an organisation.
create unique index if not exists products_org_active_sku_unique
on public.products(organisation_id, upper(btrim(sku)))
where status='ACTIVE' and sku is not null and btrim(sku)<>'';
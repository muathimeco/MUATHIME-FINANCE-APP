create or replace function public.mf_save_organisation_promotion(
  p_organisation_id uuid,
  p_member_id uuid,
  p_enabled boolean,
  p_discount_type text,
  p_discount_value numeric
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_member public.members%rowtype;
  v_row public.organisation_promotions%rowtype;
begin
  select * into v_member
  from public.members
  where id=p_member_id
    and organisation_id=p_organisation_id
    and status='ACTIVE'
  for update;
  if not found or v_member.role <> 'CEO' then
    raise exception 'Only the organisation owner can change promotion settings';
  end if;
  if upper(coalesce(p_discount_type,'')) not in ('PERCENT','FIXED') then
    raise exception 'Choose percentage or fixed-amount promotion';
  end if;
  if p_discount_value is null or p_discount_value < 0 then
    raise exception 'Promotion discount must be a non-negative amount';
  end if;
  if upper(p_discount_type)='PERCENT' and p_discount_value > 100 then
    raise exception 'Percentage discount cannot exceed 100 percent';
  end if;
  if coalesce(p_enabled,false) and p_discount_value <= 0 then
    raise exception 'Enter a discount greater than zero, or turn the promotion off';
  end if;

  insert into public.organisation_promotions(
    organisation_id,enabled,discount_type,discount_value,version,updated_at
  ) values (
    p_organisation_id,coalesce(p_enabled,false),upper(p_discount_type),round(p_discount_value,2),1,now()
  )
  on conflict (organisation_id) do update
    set enabled=excluded.enabled,
        discount_type=excluded.discount_type,
        discount_value=excluded.discount_value,
        version=public.organisation_promotions.version+1,
        updated_at=now()
  returning * into v_row;

  return jsonb_build_object(
    'enabled',v_row.enabled,
    'discount_type',v_row.discount_type,
    'discount_value',v_row.discount_value,
    'version',v_row.version
  );
end;
$function$;

revoke all on function public.mf_save_organisation_promotion(uuid,uuid,boolean,text,numeric) from public, anon, authenticated;
grant execute on function public.mf_save_organisation_promotion(uuid,uuid,boolean,text,numeric) to service_role;

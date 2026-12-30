-- Keep source categories intact when an admin selects approved artwork or a photo.
alter table public.brand_assets drop constraint brand_assets_check,
  add constraint brand_assets_check check (not is_primary_logo or
    (approved and (category='logo' or (category in ('icon','other')
      and lower(original_filename) ~ '\.(svg|ai|pdf|png|jpe?g)$'))));

create or replace function public.set_primary_brand_logo(p_asset_id uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare target public.brand_assets;
begin
  select * into target from public.brand_assets where id=p_asset_id for update;
  if target.id is null or not target.approved or not (
    target.category='logo' or (target.category in ('icon','other')
      and lower(target.original_filename) ~ '\.(svg|ai|pdf|png|jpe?g)$')
  ) or not coalesce(private.is_org_admin(target.organization_id)
    or private.has_delegated_org_capability(target.organization_id,'brand'),false) then
    raise exception 'An approved organization logo or image is required';
  end if;
  update public.brand_assets set is_primary_logo=false,updated_at=now()
    where organization_id=target.organization_id and is_primary_logo;
  update public.brand_assets set is_primary_logo=true,updated_at=now() where id=target.id;
  if not found then raise exception 'Unable to update the workspace logo'; end if;
end $$;

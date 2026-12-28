-- Optional snapshot. Null deliberately selects the original renderer.
alter table public.templates add column production_spec jsonb
  check (production_spec is null or (jsonb_typeof(production_spec)='object' and octet_length(production_spec::text)<4096));
grant insert(production_spec),update(production_spec) on public.templates to authenticated;

create function private.ditto_revision() returns trigger language plpgsql set search_path='' as $$
begin
  if old.status not in ('draft','testing') then raise exception 'Return the template to draft first'; end if;
  new.revision:=old.revision+1;
  new.status:='draft';
  return new;
end $$;
revoke all on function private.ditto_revision() from public,anon,authenticated;
create trigger ditto_spec_change before update of production_spec on public.templates
  for each row when (old.production_spec is distinct from new.production_spec)
  execute function private.ditto_revision();

create function public.save_ditto_template(p_template_id uuid,p_revision integer,p_fields jsonb,p_spec jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare r integer;
begin
  r:=public.save_template_fields(p_template_id,p_revision,p_fields);
  update public.templates set production_spec=p_spec where id=p_template_id and revision=r returning revision into strict r;
  return r;
end $$;
revoke all on function public.save_ditto_template(uuid,integer,jsonb,jsonb) from public,anon;
grant execute on function public.save_ditto_template(uuid,integer,jsonb,jsonb) to authenticated;

-- Older renderers must never publish a preset without actually testing it.
create function private.ditto_publish_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from public.template_compilations c where c.template_id=new.id
    and c.revision=new.revision and c.report->'production'=new.production_spec) then
    raise exception 'The production renderer must test this size before publishing. Reopen the draft after the renderer update.';
  end if;
  return new;
end $$;
revoke all on function private.ditto_publish_guard() from public,anon,authenticated;
create trigger ditto_test_required before update of status on public.templates
  for each row when (new.production_spec is not null and new.status in ('testing','published'))
  execute function private.ditto_publish_guard();

create table public.production_presets(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  spec jsonb not null check (jsonb_typeof(spec)='object' and octet_length(spec::text)<4096
    and spec->>'kind' in ('print','large','digital','social')),
  is_default boolean not null default false,
  unique(organization_id,name)
);
create unique index ditto_default on public.production_presets(organization_id,(spec->>'kind')) where is_default;
alter table public.production_presets enable row level security;
revoke all on public.production_presets from public,anon,authenticated;
grant select,insert,delete on public.production_presets to authenticated;
grant update(name,spec,is_default) on public.production_presets to authenticated;
create policy preset_admin on public.production_presets for all to authenticated
  using (private.is_org_admin(organization_id) or private.has_delegated_org_capability(organization_id,'templates'))
  with check (private.is_org_admin(organization_id) or private.has_delegated_org_capability(organization_id,'templates'));

create function public.save_ditto_preset(org uuid,settings jsonb,make_default boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare saved uuid;
begin
  if make_default then
    update public.production_presets set is_default=false
    where organization_id=org and is_default and spec->>'kind'=settings->>'kind';
  end if;
  insert into public.production_presets(organization_id,name,spec,is_default)
  values(org,trim(settings->>'name'),settings,make_default)
  on conflict(organization_id,name) do update set spec=excluded.spec,is_default=excluded.is_default
  returning id into saved;
  return saved;
end $$;
revoke all on function public.save_ditto_preset(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_ditto_preset(uuid,jsonb,boolean) to authenticated;

-- Only share product settings from active parent agencies, never their clients or artwork.
create function private.ditto_inherited(org uuid) returns setof public.production_presets
language sql stable security definer set search_path='' as $$
  select p.* from public.production_presets p join public.organization_relationships r
  on r.managing_organization_id=p.organization_id
  where r.client_organization_id=org and r.status='active'
    and (private.is_org_admin(org) or private.has_delegated_org_capability(org,'templates'))
    and p.is_default order by r.created_at,p.id
$$;
create function public.ditto_inherited(org uuid) returns setof public.production_presets
language sql stable security invoker set search_path='' as $$ select * from private.ditto_inherited(org) $$;
revoke all on function private.ditto_inherited(uuid),public.ditto_inherited(uuid) from public,anon;
grant execute on function private.ditto_inherited(uuid),public.ditto_inherited(uuid) to authenticated;

-- Activate only a newly signed-up owner's own standalone workspace. No client grants are created.
create function private.ditto_agency(org uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  update public.organizations o set organization_type='partner'
  where o.id=org and o.organization_type='company'
    and exists(select 1 from public.organization_members m join auth.users u on u.id=m.user_id
      where m.organization_id=org and m.role='owner' and m.user_id=auth.uid()
      and u.raw_user_meta_data->>'ditto_workspace'='agency'
      and o.created_at between u.created_at-interval '1 minute' and u.created_at+interval '1 minute'
      and right(o.slug,8)=left(u.id::text,8))
    and not exists(select 1 from public.organization_relationships where client_organization_id=org);
  if not found then raise exception 'Only a new standalone agency owner can activate this workspace'; end if;
end $$;
create function public.ditto_agency(org uuid) returns void language sql security invoker set search_path='' as $$ select private.ditto_agency(org) $$;
revoke all on function private.ditto_agency(uuid),public.ditto_agency(uuid) from public,anon;
grant execute on function private.ditto_agency(uuid),public.ditto_agency(uuid) to authenticated;

-- Assign a fellow agency administrator only capabilities held by the caller.
create function private.ditto_delegate(rel uuid,person uuid,rights text[]) returns void language plpgsql security definer set search_path='' as $$
declare agency uuid; mine public.organization_access_grants;
begin
  select managing_organization_id into agency from public.organization_relationships where id=rel and status='active' for update;
  select * into mine from public.organization_access_grants where relationship_id=rel and user_id=auth.uid();
  if agency is null or person=auth.uid() or not private.is_org_admin(agency) or not coalesce(mine.can_view and mine.can_manage_members,false)
    then raise exception 'Client team management permission required'; end if;
  if cardinality(rights)=0 then
    delete from public.organization_access_grants where relationship_id=rel and user_id=person and granted_by=auth.uid();
    if not found then raise exception 'Only the assigning admin can revoke this grant'; end if;
    return;
  end if;
  if not exists(select 1 from public.organization_members where organization_id=agency and user_id=person and role in ('owner','admin'))
    or not ('view'=any(rights)) or ('templates'=any(rights) and not mine.can_manage_templates)
    or ('brand'=any(rights) and not mine.can_manage_brand) or ('settings'=any(rights) and not mine.can_manage_settings)
    or ('approvals'=any(rights) and not mine.can_review_approvals) then raise exception 'Choose authorized access for an agency admin'; end if;
  insert into public.organization_access_grants(relationship_id,user_id,can_view,can_manage_templates,can_manage_brand,can_manage_settings,can_review_approvals,granted_by)
  values(rel,person,true,'templates'=any(rights),'brand'=any(rights),'settings'=any(rights),'approvals'=any(rights),auth.uid())
  on conflict (relationship_id,user_id) do update set can_view=true,can_manage_templates=excluded.can_manage_templates,
    can_manage_brand=excluded.can_manage_brand,can_manage_settings=excluded.can_manage_settings,can_review_approvals=excluded.can_review_approvals
    where organization_access_grants.granted_by=auth.uid();
  if not found then raise exception 'This grant belongs to another administrator'; end if;
end $$;
create function public.ditto_delegate(rel uuid,person uuid,rights text[]) returns void language sql security invoker set search_path='' as $$ select private.ditto_delegate(rel,person,rights) $$;
revoke all on function private.ditto_delegate(uuid,uuid,text[]),public.ditto_delegate(uuid,uuid,text[]) from public,anon;
grant execute on function private.ditto_delegate(uuid,uuid,text[]),public.ditto_delegate(uuid,uuid,text[]) to authenticated;

create table public.ditto_requests(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations on delete cascade,
 user_id uuid not null default auth.uid() references public.profiles on delete cascade,
 template_id uuid not null references public.templates on delete cascade,
 revision integer not null,
 asset_id uuid references public.generated_assets on delete cascade,
 quantity integer check(quantity between 1 and 100000),
 field_values jsonb not null default '{}'::jsonb check(jsonb_typeof(field_values)='object' and octet_length(field_values::text)<180000),
 status text not null default 'pending' check(status in ('pending','approved','declined')),
 created_at timestamptz not null default now(),
 check ((asset_id is null)=(quantity is null))
);
create index ditto_requests_org on public.ditto_requests(organization_id,created_at desc);
create index ditto_requests_user on public.ditto_requests(user_id,template_id,revision);
create index ditto_requests_assets on public.ditto_requests(asset_id);
create index ditto_requests_templates on public.ditto_requests(template_id);
alter table public.ditto_requests enable row level security;
revoke all on public.ditto_requests from public,anon,authenticated;
grant select,insert(organization_id,template_id,revision,field_values,quantity,asset_id),update(status) on public.ditto_requests to authenticated;
create policy ditto_read on public.ditto_requests for select to authenticated using(
  (user_id=(select auth.uid()) and (private.is_org_member(organization_id) or private.has_delegated_org_access(organization_id)))
  or private.is_org_admin(organization_id) or private.has_delegated_org_capability(organization_id,'approvals'));
create policy ditto_submit on public.ditto_requests for insert to authenticated with check(
  user_id=(select auth.uid()) and status='pending'
  and (private.is_org_member(organization_id) or private.has_delegated_org_access(organization_id))
  and exists(select 1 from public.templates t where t.id=template_id and t.organization_id=ditto_requests.organization_id
    and t.revision=ditto_requests.revision and t.status='published'
    and ((asset_id is null and t.production_spec->>'review'='true') or
      (t.production_spec->>'format'='pdf' and exists(select 1 from public.generated_assets a where a.id=ditto_requests.asset_id
      and a.organization_id=t.organization_id and a.template_id=t.id and a.output_format='pdf' and a.user_id=(select auth.uid()))))));
create policy ditto_decide on public.ditto_requests for update to authenticated using(
  status='pending' and user_id<>(select auth.uid()) and
  (private.is_org_admin(organization_id) or private.has_delegated_org_capability(organization_id,'approvals')))
  with check(status in ('approved','declined') and user_id<>(select auth.uid()) and
  (private.is_org_admin(organization_id) or private.has_delegated_org_capability(organization_id,'approvals')));

-- Membership downgrades cannot leave delegated administrator grants active.
create function private.ditto_end_admin_grants() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.organization_access_grants g set can_view=false,can_manage_members=false,
    can_manage_templates=false,can_manage_brand=false,can_manage_settings=false,can_review_approvals=false
    from public.organization_relationships r
    where r.id=g.relationship_id and r.managing_organization_id=old.organization_id and g.user_id=old.user_id;
  return new;
end $$;
revoke all on function private.ditto_end_admin_grants() from public,anon,authenticated;
create trigger ditto_end_admin_grants after update of role on public.organization_members
  for each row when (old.role in ('owner','admin') and new.role='member') execute function private.ditto_end_admin_grants();

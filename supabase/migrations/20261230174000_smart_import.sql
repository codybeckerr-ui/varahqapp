-- The existing single-file picker and other Storage policies are unchanged.
create policy "Import EMB masters for authorized brand managers" on storage.objects
for insert to authenticated with check (
  bucket_id='brand-library' and lower(storage.extension(name))='emb'
  and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.emb$'
    then private.is_org_admin(split_part(name,'/',1)::uuid)
      or private.has_delegated_org_capability(split_part(name,'/',1)::uuid,'brand')
    else false end
);

-- Same owner/admin gate and grants as partner-management. Serialize imports per
-- agency. A concurrent match must be reviewed before any files can go to it.
create function private.smart_import_client(agency uuid, client_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  label text := btrim(client_name);
  normalized text := regexp_replace(lower(label),'[[:space:][:punct:]]+','','g');
  client uuid := gen_random_uuid();
  relation uuid;
begin
  if actor is null or not exists (
    select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.user_id=actor and m.organization_id=agency and m.role in ('owner','admin')
      and o.organization_type='partner'
  ) then raise exception 'Agency admin access required'; end if;
  if normalized is null or normalized='' or length(label)>120 or label ~ '[[:cntrl:]]' then
    raise exception 'Enter a valid client name'; end if;
  perform pg_advisory_xact_lock(hashtextextended(agency::text,0));
  if exists (
    select 1 from public.organization_relationships r join public.organizations o on o.id=r.client_organization_id
    where r.managing_organization_id=agency
      and regexp_replace(lower(o.name),'[[:space:][:punct:]]+','','g')=normalized
  ) then raise exception 'A matching client already exists. Review the destination again.'; end if;
  insert into public.organizations(id,name,slug,organization_type)
    values(client,label,'client-'||client::text,'company');
  insert into public.organization_relationships(managing_organization_id,client_organization_id,created_by)
    values(agency,client,actor) returning id into relation;
  insert into public.organization_access_grants(relationship_id,user_id,can_view,can_manage_templates,
    can_manage_brand,can_manage_members,can_manage_settings,can_review_approvals,granted_by)
    values(relation,actor,true,true,true,true,true,true,actor);
  return client;
end $$;
revoke all on function private.smart_import_client(uuid,text) from public,anon;
grant execute on function private.smart_import_client(uuid,text) to authenticated;
create function public.smart_import_client(agency uuid,client_name text)
returns uuid language sql security invoker set search_path = '' as $$
  select private.smart_import_client(agency,client_name);
$$;
revoke all on function public.smart_import_client(uuid,text) from public,anon;
grant execute on function public.smart_import_client(uuid,text) to authenticated;

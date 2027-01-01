-- Only an explicit publish can release the original. The normal renderer and test guards stay intact.
alter table public.templates add column download_only boolean not null default false,
  add column original_print_settings jsonb,
  add constraint download_only_pdf check (not download_only or
    (production_spec is null and status in ('draft','published') and master_file_path=organization_id::text||'/'||id::text||'/master.pdf'));

create function private.set_download_template(p_id uuid,p_revision integer,p_publish boolean)
returns void language plpgsql security definer set search_path='' as $$
declare t public.templates%rowtype;
begin
  select * into t from public.templates where id=p_id for update;
  if not found or auth.uid() is null or not coalesce(private.is_org_admin(t.organization_id)
    or private.has_delegated_org_capability(t.organization_id,'templates'),false)
  then raise exception 'Template management access required.'; end if;
  if p_revision is distinct from t.revision then raise exception 'The draft changed. Reopen it and review again.'; end if;
  if p_publish then
    if t.status<>'draft' or coalesce((t.production_spec->>'review')::boolean,false)
      or exists(select 1 from public.template_fields where template_id=t.id)
      or exists(select 1 from public.template_compilations where template_id=t.id)
    then raise exception 'Use a fresh PDF draft without saved fields, prior tests or required approval.'; end if;
    if not exists(select 1 from storage.objects o where o.bucket_id='template-masters' and o.name=t.master_file_path)
    then raise exception 'The original PDF is unavailable.'; end if;
    -- No production transformations for original files. Restore the draft preset on return.
    update public.templates set original_print_settings=production_spec, production_spec=null,
      download_only=true, revision=t.revision+1 where id=t.id;
    update public.templates set status='published' where id=t.id;
  elsif p_publish=false and t.download_only then
    update public.templates set status='draft',download_only=false where id=t.id;
    update public.templates set production_spec=original_print_settings,original_print_settings=null,
      revision=t.revision+1 where id=t.id;
  else raise exception 'Reopen this template and try again.';
  end if;
end $$;
revoke all on function private.set_download_template(uuid,integer,boolean) from public,anon;
grant execute on function private.set_download_template(uuid,integer,boolean) to authenticated;
create function public.set_download_template(p_id uuid,p_revision integer,p_publish boolean)
returns void language sql security invoker set search_path='' as $$
  select private.set_download_template(p_id,p_revision,p_publish)
$$;
revoke all on function public.set_download_template(uuid,integer,boolean) from public,anon;
grant execute on function public.set_download_template(uuid,integer,boolean) to authenticated;

-- The template SELECT policy separately checks membership. No access to editable masters.
create policy published_download_template on storage.objects for select to authenticated using (
  bucket_id='template-masters' and exists(
    select 1 from public.templates t where t.download_only and t.status='published'
      and t.master_file_path=objects.name and private.is_org_member(t.organization_id)
  )
);
create index templates_download_paths on public.templates(master_file_path) where download_only and status='published';

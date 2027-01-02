-- Retain the source, approvals and generated files. Archived rows cannot be
-- download_only under the existing PDF constraint, so remember that flag privately.
create table private.archived_fixed_templates (
  template_id uuid primary key references public.templates(id) on delete cascade
);
revoke all on private.archived_fixed_templates from public, anon, authenticated;

create function private.manage_template(
  p_company uuid, p_id uuid, p_revision integer, p_updated timestamptz,
  p_action text, p_details jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.templates%rowtype;
  fixed boolean;
begin
  if auth.uid() is null or not coalesce(private.is_org_admin(p_company)
      or private.has_delegated_org_capability(p_company,'templates'),false) then
    raise exception 'Template management access required.' using errcode='42501';
  end if;
  select * into t from public.templates
    where organization_id=p_company and id=p_id for update;
  if not found or t.revision is distinct from p_revision or t.updated_at is distinct from p_updated then
    raise exception 'This template changed. Refresh Templates and try again.';
  end if;

  if p_action='restore' and t.status='archived' then
    delete from private.archived_fixed_templates where template_id=t.id;
    fixed := found;
    update public.templates set status='draft', download_only=fixed, revision=t.revision+1 where id=t.id;
  elsif p_action='details' and t.status<>'archived' then
    if not coalesce(length(trim(p_details->>'name')) between 1 and 120
      and length(trim(p_details->>'category')) between 1 and 80
      and length(coalesce(p_details->>'description',''))<=500,false) then
      raise exception 'Check the template name, category and description.';
    end if;
    update public.templates set name=trim(p_details->>'name'),
      library_category=trim(p_details->>'category'),description=trim(coalesce(p_details->>'description',''))
      where id=t.id;
  elsif (p_action='archive' and t.status<>'archived')
     or (p_action='edit' and t.status='published' and not t.download_only) then
    if exists (select 1 from public.ditto_requests where template_id=t.id
        and status='pending' and asset_id is null and revision=t.revision) then
      raise exception 'Finish the pending proof reviews before removing this template from the gallery.';
    end if;
    if t.download_only then
      insert into private.archived_fixed_templates values(t.id);
    end if;
    update public.templates set status=case when p_action='archive' then 'archived'::public.template_status
      else 'draft'::public.template_status end, download_only=false, revision=t.revision+1 where id=t.id;
  else
    raise exception 'This action is unavailable. Refresh Templates and try again.';
  end if;
end $$;

create function public.manage_template(
  p_company uuid, p_id uuid, p_revision integer, p_updated timestamptz,
  p_action text, p_details jsonb
) returns void language sql security invoker set search_path = '' as $$
  select private.manage_template(p_company,p_id,p_revision,p_updated,p_action,p_details)
$$;
revoke all on function private.manage_template(uuid,uuid,integer,timestamptz,text,jsonb),
  public.manage_template(uuid,uuid,integer,timestamptz,text,jsonb) from public,anon;
grant execute on function private.manage_template(uuid,uuid,integer,timestamptz,text,jsonb),
  public.manage_template(uuid,uuid,integer,timestamptz,text,jsonb) to authenticated;

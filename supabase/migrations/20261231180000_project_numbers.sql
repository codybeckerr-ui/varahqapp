alter table private.work_folders add column project_number text
 check(project_number is null or (parent is null and length(project_number) between 1 and 64));
alter table private.workspace_tools add column number_label text not null default 'Project #'
 check(length(number_label) between 1 and 30);
update private.workspace_tools set number_label='N #' where org='103bfc08-181f-421d-ad78-1be52342452a';

create or replace function public.ditto_project_clients(workspace uuid, action text default 'list', args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  clients jsonb;
  fid uuid;
  prev uuid;
  target uuid;
  num text:=nullif(btrim(args->>'number'),'');
begin
  if private.is_org_admin(workspace) is not true or not exists (
    select from public.organizations o join private.workspace_tools t on t.org=o.id
    where o.id=workspace and o.organization_type='partner'
      and lower(trim(coalesce(o.specialty,''))) <> 'magazine publishing'
      and t.options @> '{"projects":true}'
  ) then raise exception 'Agency projects unavailable'; end if;

  select coalesce(jsonb_object_agg(r.id::text,o.name),'{}') into clients
  from public.organization_relationships r
  join public.organization_access_grants g on g.relationship_id=r.id
  join public.organizations o on o.id=r.client_organization_id
  where r.managing_organization_id=workspace and r.status='active'
    and g.user_id=auth.uid() and g.can_view;

  if action='label' then
    update private.workspace_tools set number_label=coalesce(nullif(btrim(args->>'label'),''),'Project #') where org=workspace;
    return '{}';
  end if;
  if action='number' then
    update private.work_folders f set project_number=num
    where f.org=workspace and f.parent is null and f.id=(args->>'folder')::uuid
      and f.project_number is not distinct from nullif(args->>'prior','')
      and not exists(select from private.mag_issues i where i.folder=f.id)
      and not exists(select from private.project_clients p where p.project=f.id and not (clients ? p.relationship::text));
    if not found then raise exception 'Project changed or unavailable. Refresh before editing.';end if;
    return '{}';
  end if;
  if action='list' then
    return jsonb_build_object('numberLabel',(select number_label from private.workspace_tools where org=workspace),
      'numbers',(select coalesce(jsonb_object_agg(f.id::text,f.project_number),'{}')
        from private.work_folders f left join private.project_clients p on p.project=f.id
        where f.org=workspace and f.project_number is not null and (p.relationship is null or clients ? p.relationship::text)),
      'clients',clients,'links',(
      select coalesce(jsonb_object_agg(p.project::text,
        case when clients ? p.relationship::text then p.relationship end),'{}')
      from private.project_clients p join private.work_folders f on f.id=p.project
      where f.org=workspace and f.parent is null
    ));
  end if;
  target:=nullif(args->>'client','')::uuid;
  if target is not null and not (clients ? target::text) then
    raise exception 'Client unavailable';
  end if;
  if action='create' and (target is not null or num is not null) then
    fid:=(public.ditto_workspace(workspace,'create_folder',jsonb_build_object('name',args->>'name'))#>>'{}')::uuid;
    if num is not null then update private.work_folders set project_number=num where id=fid and org=workspace;end if;
  elsif action='link' and args ? 'client' and args ? 'previous' then
    fid:=(args->>'folder')::uuid;
    perform from private.work_folders f where f.id=fid and f.org=workspace and f.parent is null
      and not exists(select from private.mag_issues i where i.folder=f.id) for update;
    if not found then raise exception 'Project unavailable'; end if;
    select p.relationship into prev from private.project_clients p where p.project=fid;
    if (prev is not null and not (clients ? prev::text))
      or prev is distinct from nullif(args->>'previous','')::uuid then
      raise exception 'Client assignment changed or unavailable. Refresh the project.';
    end if;
  else raise exception 'Invalid project action'; end if;

  if target is null then
    delete from private.project_clients where project=fid;
  else
    insert into private.project_clients(project,relationship) values(fid,target)
    on conflict(project) do update set relationship=excluded.relationship;
  end if;
  return to_jsonb(fid);
end $$;
revoke all on function public.ditto_project_clients(uuid,text,jsonb) from public, anon;
grant execute on function public.ditto_project_clients(uuid,text,jsonb) to authenticated;

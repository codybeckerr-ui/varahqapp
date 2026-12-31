-- Keep project ownership and asset permissions in the agency.
create table private.project_clients (
  project uuid primary key references private.work_folders(id) on delete cascade,
  relationship uuid not null references public.organization_relationships(id) on delete cascade
);
create index project_clients_relationship on private.project_clients(relationship);
alter table private.project_clients enable row level security;
revoke all on private.project_clients from public, anon, authenticated;

create function public.ditto_project_clients(workspace uuid, action text default 'list', args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  clients jsonb;
  fid uuid;
  prev uuid;
  target uuid;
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

  if action='list' then
    return jsonb_build_object('clients',clients,'links',(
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
  if action='create' and target is not null then
    fid:=(public.ditto_workspace(workspace,'create_folder',jsonb_build_object('name',args->>'name'))#>>'{}')::uuid;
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

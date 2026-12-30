-- Platform provisioning is independent of organization roles and metadata.
create table private.workspace_creators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on private.workspace_creators from public,anon,authenticated;
insert into private.workspace_creators values ('91cb6a51-e4bc-482d-a4e1-ee072b176001');

create function public.ditto_can_create_workspace()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.workspace_creators where user_id=auth.uid());
$$;
revoke all on function public.ditto_can_create_workspace() from public,anon;
grant execute on function public.ditto_can_create_workspace() to authenticated;

create function public.ditto_create_workspace(details jsonb, features jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  workspace_id uuid:=gen_random_uuid();
  label text:=btrim(details->>'name');
  kind text:=details->>'kind';
  sector text:=nullif(btrim(details->>'industry'),'');
  specialty text:=nullif(btrim(details->>'specialty'),'');
begin
  if actor is null or not public.ditto_can_create_workspace() then
    raise exception 'This account cannot create independent workspaces.' using errcode='42501';
  end if;
  if label is null or length(label) not between 1 and 120 or label ~ '[[:cntrl:]]'
    or kind is null or kind not in ('company','partner') or length(sector)>100 or length(specialty)>80
    or jsonb_typeof(features) is distinct from 'object' then
    raise exception 'Check the workspace name, type and settings.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
  if exists(select from public.organization_members m join public.organizations o on o.id=m.organization_id
    where m.user_id=actor and lower(btrim(o.name))=lower(label)) then
    raise exception 'You already have a workspace with that name. Use the workspace switcher.';
  end if;
  insert into public.organizations(id,name,slug,organization_type,industry,specialty)
    values(workspace_id,label,'workspace-'||workspace_id::text,kind,sector,specialty);
  insert into public.organization_members(organization_id,user_id,role) values(workspace_id,actor,'owner');
  perform public.ditto_workspace(workspace_id,'configure',features);
  return workspace_id;
end $$;
revoke all on function public.ditto_create_workspace(jsonb,jsonb) from public,anon;
grant execute on function public.ditto_create_workspace(jsonb,jsonb) to authenticated;

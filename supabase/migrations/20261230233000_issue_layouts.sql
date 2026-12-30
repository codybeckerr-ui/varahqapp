-- References only. Access is checked for the viewer on each read, including after placement.
create table private.issue_layouts(
 workspace uuid not null references public.organizations on delete cascade,
 folder uuid references private.work_folders on delete cascade,
 revision int not null default 0,
 sequence text[] not null default '{}',
 demo boolean not null default false,
 unique nulls not distinct(workspace,folder)
);
revoke all on private.issue_layouts from public,anon,authenticated;

create function private.issue_assets(w uuid, ids uuid[])
returns table(id uuid,organization_id uuid,client text,name text,original_filename text,file_path text,category text)
language sql stable set search_path='' as $$
  with eligible as materialized (
    select o.id,o.name from public.organizations o
    where o.id<>w and exists(select from public.organization_relationships r where r.client_organization_id=o.id and r.status='active')
      and (private.has_delegated_org_capability(o.id,'brand') or private.is_org_admin(o.id) or private.is_org_member(o.id))
  )
  select a.id,a.organization_id,e.name::text,a.name::text,a.original_filename::text,a.file_path::text,a.category::text
  from public.brand_assets a join eligible e on e.id=a.organization_id
  where a.approved and (ids is null or a.id=any(ids)) order by e.name,a.name,a.id
$$;
revoke all on function private.issue_assets(uuid,uuid[]) from public,anon,authenticated;

create function public.ditto_layout(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 f uuid:=(args->>'folder')::uuid;
 k text:=args->>'key';
 current_layout private.issue_layouts;
 items text[]; changed text[]; files uuid[]; shares uuid[];
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true or not exists(
   select from public.organizations o join private.workspace_tools w on w.org=o.id where o.id=workspace
   and lower(o.specialty)='magazine publishing' and w.options @> '{"projects":true}')
 then raise exception 'Publisher administrator required';end if;
 if f is not null and not exists(select from private.work_folders z where z.org=workspace and z.id=f and z.parent is null)
 then raise exception 'Issue unavailable';end if;
 if action='catalog' then
   return jsonb_build_object('assets',coalesce((select jsonb_agg(t) from private.issue_assets(workspace,null) t),'[]'),
   'shared',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'client',o.name,'name',d.name,'original_filename',d.filename,'category','Approved ad') order by o.name,d.name)
     from private.mag_ads d join public.organizations o on o.id=d.client where d.publisher=workspace and not d.withdrawn and (d.expires is null or d.expires>=current_date)
     and d.client<>workspace and exists(select from public.organization_relationships r join public.organization_access_grants g on g.relationship_id=r.id
       where r.managing_organization_id=workspace and r.client_organization_id=d.client and r.status='active' and g.user_id=auth.uid() and g.can_view)),'[]'));
 end if;
 if action in ('add','remove','sort','reset') then
    insert into private.issue_layouts(workspace,folder) values(workspace,f) on conflict do nothing;
    select * into current_layout from private.issue_layouts l where l.workspace=$1 and l.folder is not distinct from f for update;
    if current_layout.revision is distinct from (args->>'revision')::int then raise exception 'Layout changed. Refresh before editing.';end if;
 elsif action='read' then
    select * into current_layout from private.issue_layouts l where l.workspace=$1 and l.folder is not distinct from f;
 else raise exception 'Unknown layout action';end if;
 -- Reconcile existing issue files and bookings, including changes made through the original screens.
 if f is null then
    items:=array(select 'issue:'||z.id from private.work_folders z where z.org=workspace and z.parent is null order by lower(z.name));
 else
    items:=array(select 'file:'||a.asset from private.work_files a where a.folder=f order by a.asset)
       ||array(select 'booking:'||b.id from private.mag_bookings b join private.mag_sizes s on s.id=b.spec where s.folder=f order by b.id)
       ||array(select x from unnest(current_layout.sequence) x where split_part(x,':',1) in ('asset','ad','demo'));
 end if;
 items:=array(select x from unnest(items) with ordinality t(x,n) order by array_position(current_layout.sequence,x),n);
 if action='sort' then
    changed:=array(select jsonb_array_elements_text(args->'sequence'));
    if array(select unnest(changed) order by 1)<>array(select unnest(items) order by 1) then raise exception 'Pages changed. Refresh before editing.';end if;
    items:=changed;
 elsif action='add' and f is not null then
    if k like 'asset:%' and exists(select from private.issue_assets(workspace,array[split_part(k,':',2)::uuid]) t where 'asset:'||t.id=k) then null;
    elsif k like 'ad:%' and exists(select from jsonb_array_elements(public.ditto_layout(workspace,'catalog','{}')->'shared') a where 'ad:'||(a->>'id')=k) then null;
    else raise exception 'Approved file unavailable';end if;
    if k=any(items) then raise exception 'Already in this issue';end if;
    items:=array_append(items,k);
 elsif action='remove' and f is not null and split_part(k,':',1) in ('asset','ad') then
    items:=array_remove(items,k);
 elsif action='reset' and current_layout.demo then
    items:=array(select 'demo:'||n from generate_series(0,12) n)||array(select x from unnest(items) x where x not like 'demo:%');
 elsif action<>'read' then raise exception 'Layout action unavailable';end if;
 if action<>'read' then
   update private.issue_layouts l set sequence=items,revision=l.revision+1 where l.workspace=$1 and l.folder is not distinct from f returning * into current_layout;
 end if;
 files:=array(select split_part(x,':',2)::uuid from unnest(items) x where x like 'asset:%');
 shares:=array(select split_part(x,':',2)::uuid from unnest(items) x where x like 'ad:%');
 return jsonb_build_object('revision',coalesce(current_layout.revision,0),'sequence',items,'demo',current_layout.demo,
   'counts',case when f is null then (select jsonb_object_agg(z.id::text,
      (select count(*) from private.work_files where folder=z.id)
     +(select count(*) from private.mag_bookings b join private.mag_sizes s on s.id=b.spec where s.folder=z.id)
     +(select count(*) from unnest(l.sequence) k1 where split_part(k1,':',1) in ('demo','asset','ad')))
     from private.work_folders z left join private.issue_layouts l on l.folder=z.id and l.workspace=$1
     where z.org=$1 and z.parent is null) end,
   'assets',case when cardinality(files)>0 then coalesce((select jsonb_agg(t) from private.issue_assets(workspace,files) t),'[]') else '[]'::jsonb end,
   'shared',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'client',o.name,'name',d.name,'original_filename',d.filename,'thumb',d.thumb))
     from private.mag_ads d join public.organizations o on o.id=d.client where d.id=any(shares) and d.publisher=workspace and not d.withdrawn and (d.expires is null or d.expires>=current_date)
     and exists(select from public.organization_relationships r join public.organization_access_grants g on g.relationship_id=r.id
       where r.managing_organization_id=workspace and r.client_organization_id=d.client and r.status='active' and g.user_id=auth.uid() and g.can_view)),'[]'));
end $$;
revoke all on function public.ditto_layout(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_layout(uuid,text,jsonb) to authenticated;

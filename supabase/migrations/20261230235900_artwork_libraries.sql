-- Originals stay in the private ad store. A proof is tied to one exact file and version.
alter table private.mag_ads
 add column proof uuid,
 add column edition int,
 add column category text not null default 'Advertisement' check(length(category) between 1 and 60),
 add column season text check(length(season)<=60),
 add constraint ad_version foreign key(proof,edition) references private.art_versions(proof,version) match full,
 add constraint one_file_per_version unique(proof,edition);

create function private.mag_clients(w uuid) returns uuid[] language sql stable set search_path='' as $$
 select array[w]||array(select distinct r.client_organization_id
   from public.organization_relationships r
   join public.organization_access_grants g on g.relationship_id=r.id and g.user_id=auth.uid()
   where r.status='active' and g.can_view and (r.managing_organization_id=w
      or (private.has_delegated_org_capability(r.client_organization_id,'brand')
          and not exists(select from public.organization_relationships direct
              where direct.managing_organization_id=w and direct.client_organization_id=r.client_organization_id))))
$$;
revoke all on function private.mag_clients(uuid) from public,anon,authenticated;

-- Existing placements retain their original approved version. New placements use the latest approval.
create view private.mag_released as
 select d.* from private.mag_ads d where d.proof is null or exists(
 select from private.art_versions v where v.proof=d.proof and v.version=d.edition and v.status='Approved');
create view private.mag_current as
 select d.* from private.mag_released d where not exists(
 select from private.mag_released newer where newer.proof=d.proof and newer.edition>d.edition);
revoke all on private.mag_released,private.mag_current from public,anon,authenticated;

create function public.ditto_media(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 pub uuid:=coalesce((args->>'publisher')::uuid,workspace);
 owner_id uuid:=coalesce((args->>'client')::uuid,workspace);
 target uuid:=(args->>'id')::uuid;
 prior private.mag_ads;
 review_id uuid;
 rev int;
 proofing boolean:=coalesce((args->>'review')::boolean,false);
 allowed uuid[];
 label text:=btrim(args->>'name');
 deadline date:=(args->>'expires')::date;
 result_id uuid;
 is_pub boolean;
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true then raise exception 'Workspace administrator required';end if;
 select exists(select from public.organizations o join private.workspace_tools w on w.org=o.id
    where o.id=workspace and lower(o.specialty)='magazine publishing' and w.options @> '{"projects":true}') into is_pub;
 if is_pub then allowed:=private.mag_clients(workspace);else allowed:=array[workspace];end if;
 if action='list' then
   return jsonb_build_object(
   'clients',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name) order by o.name)
      from public.organizations o where o.id=any(allowed) and o.id<>workspace),'[]'),
   'publishers',public.ditto_magazine(workspace,'inbox'),
   'items',coalesce((select jsonb_agg(jsonb_build_object(
     'id',d.id,'client',d.client,'publisher',d.publisher,'clientName',c.name,'publisherName',p.name,
     'name',d.name,'filename',d.filename,'category',d.category,'season',d.season,'expires',d.expires,
     'info',d.info,'thumb',d.thumb,'proof',d.proof,'version',coalesce(d.edition,1),
     'latest',coalesce(d.edition=r.current_version,true),'canReview',coalesce(r.org=workspace,false),
     'date',coalesce(v.decided_at,d.approved_at),'status',
       case when d.withdrawn then 'Withdrawn' when d.expires<current_date then 'Expired'
       when v.status='Awaiting review' and v.expires<=now() then 'Review expired'
       when v.status='Approved' and not exists(select from private.mag_current mc where mc.id=d.id) then 'Previous version'
       else coalesce(v.status,'Approved') end,
     'history',coalesce((select string_agg(distinct usage.name,', ') from (
       select f.name from private.mag_bookings b join private.mag_sizes s on s.id=b.spec join private.work_folders f on f.id=s.folder where b.ad=d.id
       union select f.name from private.issue_layouts l join private.work_folders f on f.id=l.folder where l.workspace=d.publisher and ('ad:'||d.id)=any(l.sequence)
     ) usage),'')
   ) order by d.approved_at desc)
   from private.mag_ads d join public.organizations c on c.id=d.client join public.organizations p on p.id=d.publisher
   left join private.art_versions v on v.proof=d.proof and v.version=d.edition
   left join private.art_reviews r on r.id=d.proof
   where (is_pub and d.publisher=workspace and d.client=any(allowed)
     and (d.client=workspace or r.org=workspace or (not d.withdrawn and (d.proof is null or v.status='Approved')))) or (d.client=workspace and d.publisher<>workspace)),'[]'));
 end if;
 if target is not null then
   select * into prior from private.mag_ads d where d.id=target and
    ((is_pub and d.publisher=workspace and d.client=any(allowed)) or (d.client=workspace and d.publisher<>workspace)) for update;
   if not found then raise exception 'Artwork unavailable';end if;
   if prior.client<>workspace and not exists(select from private.art_reviews where id=prior.proof and org=workspace)
      and (prior.withdrawn or not exists(select from private.mag_released where id=prior.id) or action<>'download')
   then raise exception 'Artwork unavailable';end if;
   if action='download' then return to_jsonb(encode(prior.original,'base64'));end if;
   if action='withdraw' then
     update private.mag_ads set withdrawn=true where id=target;
     update private.art_versions set status='Revoked' where proof=prior.proof and version=prior.edition and status='Awaiting review';
     return '{}';
   end if;
   owner_id:=prior.client;pub:=prior.publisher;
 end if;
 if action is distinct from 'upload' then raise exception 'Action unavailable';end if;
 if pub=workspace then
   if not is_pub or owner_id<>all(allowed) then raise exception 'Client unavailable';end if;
   if owner_id<>workspace then proofing:=true;end if;
 else
   if owner_id<>workspace or not public.ditto_magazine(workspace,'inbox') @> jsonb_build_array(jsonb_build_object('id',pub)) then raise exception 'Publisher unavailable';end if;
 end if;
 if deadline<current_date or jsonb_typeof(args->'info') is distinct from 'object' or length((args->'info')::text)>500
    or coalesce(length(label),0) not between 1 and 140 then raise exception 'Check title, artwork and expiration';end if;
 if prior.proof is not null then
    proofing:=true;
    select current_version into rev from private.art_reviews where id=prior.proof and org=workspace for update;
    if not found or rev<>prior.edition or prior.withdrawn then raise exception 'Open the latest version in the originating workspace';end if;
    review_id:=prior.proof;
    update private.art_versions set status='Superseded' where proof=review_id and version=rev and status='Awaiting review';
    rev:=rev+1;
    update private.art_reviews set current_version=rev,title=label where id=review_id;
 end if;
 if proofing then
    if not exists(select from private.workspace_tools where org=workspace and options @> '{"proofs":true}') then raise exception 'Enable Proofs in workspace settings first.';end if;
    if left(args->>'preview',23) is distinct from 'data:image/jpeg;base64,' or length(args->>'preview')>7900000 then raise exception 'Check proof preview';end if;
    if review_id is null then
      insert into private.art_reviews(org,title) values(workspace,label) returning id,current_version into review_id,rev;
    end if;
    insert into private.art_versions(proof,version,filename,images,created_by)
      values(review_id,rev,args->>'filename',jsonb_build_array(args->>'preview'),auth.uid());
 elsif args->>'approved' is distinct from 'true' then raise exception 'Approve the file before sharing';end if;
 insert into private.mag_ads(publisher,client,name,filename,approved_by,expires,info,thumb,original,proof,edition,category,season)
 values(pub,owner_id,label,args->>'filename',auth.uid(),deadline,args->'info',args->>'thumb',decode(args->>'bytes','base64'),review_id,rev,
    case when owner_id=pub then coalesce(nullif(args->>'category',''),'Editorial') else 'Advertisement' end,nullif(btrim(args->>'season'),''))
 returning id into result_id;
 return jsonb_build_object('id',result_id,'proof',review_id);
end $$;
revoke all on function public.ditto_media(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_media(uuid,text,jsonb) to authenticated;

create or replace function public.ditto_magazine(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 pub uuid:=coalesce((args->>'publisher')::uuid,workspace);
 customer uuid:=coalesce((args->>'client')::uuid,workspace);
 edition uuid:=(args->>'folder')::uuid;
 magazine uuid:=(args->>'publication')::uuid;
 sid uuid:=(args->>'spec')::uuid;
 bid uuid:=(args->>'booking')::uuid;
 aid uuid:=(args->>'ad')::uuid;
 label text:=btrim(args->>'name');
 due date:=(args->>'deadline')::date;
 stopdate date:=(args->>'expires')::date;
 manager boolean;
 allowed uuid[];
 s private.mag_sizes;
 b private.mag_bookings;
 a private.mag_ads;
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true then raise exception 'Workspace administrator required'; end if;
 select exists(select from public.organizations o join private.workspace_tools w on w.org=o.id
  where o.id=workspace and lower(o.specialty)='magazine publishing' and w.options @> '{"projects":true}') into manager;
 if action='inbox' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name))
    from public.organizations o join private.workspace_tools w on w.org=o.id
    where o.id<>workspace and (
      exists(select from public.organization_relationships r where r.client_organization_id=workspace and r.managing_organization_id=o.id and r.status='active')
      or (not exists(select from public.organization_relationships r where r.client_organization_id=workspace and r.managing_organization_id=o.id)
        and exists(select from public.organization_relationships r where r.client_organization_id=workspace and r.status='active')
        and (exists(select from private.mag_ads d where d.publisher=o.id and d.client=workspace and not d.withdrawn)
          or exists(select from private.mag_bookings bk join private.mag_sizes sz on sz.id=bk.spec join private.mag_publications p on p.id=sz.publication where bk.client=workspace and p.publisher=o.id))))
    and lower(o.specialty)='magazine publishing' and w.options @> '{"projects":true}'),'[]');
 end if;
 if pub=workspace then
   if not manager then raise exception 'Magazine workspace required';end if;
   allowed:=private.mag_clients(workspace);
 else
   if not public.ditto_magazine(workspace,'inbox','{}') @> jsonb_build_array(jsonb_build_object('id',pub)) then raise exception 'Publisher unavailable';end if;
   allowed:=array[workspace];
 end if;
 if customer<>all(allowed) then raise exception 'Client unavailable';end if;
 if action='board' then
   return jsonb_build_object(
    'publications',coalesce((select jsonb_agg(p order by p.name) from private.mag_publications p where publisher=pub and pub=workspace),'[]'),
    'clients',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from public.organizations where id=any(allowed)),'[]'),
    'issues',coalesce((select jsonb_agg(i) from private.mag_issues i join private.mag_publications p on p.id=i.publication where p.publisher=pub and pub=workspace),'[]'),
    'sizes',coalesce((select jsonb_agg(t order by t.name) from (select z.*,
      (select count(*) from private.mag_bookings k where k.spec=z.id) as reserved,
      (select count(*) from private.mag_bookings k join private.mag_released d on d.id=k.ad where k.spec=z.id and k.client=any(allowed) and not d.withdrawn and (d.expires is null or d.expires>=current_date)) as filled
      from private.mag_sizes z join private.mag_publications p on p.id=z.publication where p.publisher=pub and pub=workspace and (z.folder is null or z.folder=edition)) t),'[]'),
    'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'spec',k.spec,'client',k.client,'ad',k.ad,'art',(select jsonb_build_object('name',d.name,'filename',d.filename,'info',d.info,'expired',coalesce(d.expires<current_date,false),'expires',d.expires,'thumb',d.thumb) from private.mag_released d where d.id=k.ad and not d.withdrawn),'issue',f.name,'publication',p.name,'deadline',i.deadline,'size',z))
      from private.mag_bookings k join private.mag_sizes z on z.id=k.spec join private.mag_issues i on i.folder=z.folder
      join private.work_folders f on f.id=i.folder join private.mag_publications p on p.id=i.publication
      where p.publisher=pub and k.client=any(allowed) and (pub<>workspace or i.folder=edition)),'[]'));
 end if;
 if action='ads' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'client',d.client,'name',d.name,'filename',d.filename,
    'approved',coalesce((select v.decided_at from private.art_versions v where v.proof=d.proof and v.version=d.edition),d.approved_at),'expires',d.expires,'expired',coalesce(d.expires<current_date,false),'info',d.info,'thumb',d.thumb,
    'used',(select string_agg(distinct f.name,', ') from private.mag_bookings k join private.mag_sizes z on z.id=k.spec
       join private.work_folders f on f.id=z.folder where k.ad=d.id)) order by d.approved_at desc)
    from private.mag_current d where d.publisher=pub and d.client=customer and not d.withdrawn),'[]');
 end if;
 if action='withdraw' then
   update private.mag_ads set withdrawn=true where id=aid and publisher=pub and client=workspace;
   return '{}';
 end if;
 if action='download' then
   return (select to_jsonb(encode(original,'base64')) from private.mag_released where id=aid and publisher=pub and client=any(allowed)
       and not withdrawn and (expires is null or expires>=current_date));
 end if;
 if pub<>workspace and action not in ('approve','place') then raise exception 'Publisher only';end if;
 if action='publication' then
   insert into private.mag_publications(publisher,name) values(pub,label) returning id into magazine;
   return to_jsonb(magazine);
 end if;
 if action in ('issue','deadline','size','remove') then
   perform from private.mag_publications where id=magazine and publisher=pub for update;
   if not found then raise exception 'Publication unavailable';end if;
   if action='issue' then
     if edition is null then edition:=(public.ditto_workspace(pub,'create_folder',jsonb_build_object('name',label))#>>'{}')::uuid;
     elsif not exists(select from private.work_folders where org=pub and id=edition and parent is null) then raise exception 'Issue unavailable';end if;
     insert into private.mag_issues values(edition,magazine,due);
     insert into private.mag_sizes(publication,folder,name,width,height,bleed,capacity)
      select magazine,edition,name,width,height,bleed,capacity from private.mag_sizes where publication=magazine and folder is null;
     return to_jsonb(edition);
   end if;
   if edition is not null and not exists(select from private.mag_issues where folder=edition and publication=magazine) then raise exception 'Issue unavailable';end if;
   if action='deadline' then update private.mag_issues set deadline=due where folder=edition;return '{}';end if;
   if sid is not null then
     select * into s from private.mag_sizes where id=sid and publication=magazine and folder is not distinct from edition for update;
     if not found then raise exception 'Size unavailable';end if;
     if exists(select from private.mag_bookings where spec=sid) and (action='remove' or
        (s.name,s.width,s.height,s.bleed) is distinct from (label,(args->>'width')::numeric,(args->>'height')::numeric,(args->>'bleed')::numeric)
        or (args->>'capacity')::int<(select count(*) from private.mag_bookings where spec=sid))
       then raise exception 'Release affected bookings before changing this placement.';end if;
     if action='remove' then delete from private.mag_sizes where id=sid;return '{}';end if;
     update private.mag_sizes set name=label,width=(args->>'width')::numeric,height=(args->>'height')::numeric,bleed=(args->>'bleed')::numeric,capacity=(args->>'capacity')::int where id=sid;
   elsif action='size' then
     insert into private.mag_sizes(publication,folder,name,width,height,bleed,capacity)
     values(magazine,edition,label,(args->>'width')::numeric,(args->>'height')::numeric,(args->>'bleed')::numeric,(args->>'capacity')::int);
   end if;
   return '{}';
 end if;
 if action='approve' then
   if stopdate<current_date or jsonb_typeof(args->'info') is distinct from 'object' or length((args->'info')::text)>500 then raise exception 'Check expiration and artwork';end if;
   insert into private.mag_ads(publisher,client,name,filename,approved_by,expires,info,thumb,original)
    values(pub,workspace,label,args->>'filename',auth.uid(),stopdate,args->'info',args->>'thumb',decode(args->>'bytes','base64')) returning id into aid;
   if bid is null and sid is null then return to_jsonb(aid);end if;
   customer:=workspace;
 end if;
 if bid is not null then
   select k.* into b from private.mag_bookings k join private.mag_sizes z on z.id=k.spec join private.mag_publications p on p.id=z.publication
    where k.id=bid and p.publisher=pub and k.client=any(allowed) for update of k;
   if not found then raise exception 'Booking unavailable';end if;
   if b.ad is distinct from (args->>'previous')::uuid then raise exception 'Artwork changed. Refresh this issue.';end if;
   if action='release' then delete from private.mag_bookings where id=bid;return '{}';end if;
   sid:=b.spec;customer:=b.client;
 elsif pub<>workspace then raise exception 'Select your assigned placement';end if;
 select z.* into s from private.mag_sizes z join private.mag_publications p on p.id=z.publication
  where z.id=sid and p.publisher=pub and z.folder is not null for update of z;
 if not found then raise exception 'Placement unavailable';end if;
 if action in ('place','approve') then
   select * into a from private.mag_ads where exists(select from private.mag_current mc where mc.id=aid) and id=aid and client=customer and publisher=pub and not withdrawn and (expires is null or expires>=current_date) for share;
   if not found then raise exception 'Ad unavailable or expired';end if;
 elsif action='reserve' and pub=workspace then aid:=null;
 else raise exception 'Action unavailable';end if;
 if bid is null then
   if (select count(*) from private.mag_bookings where spec=sid)>=s.capacity then raise exception 'Placement full';end if;
   insert into private.mag_bookings(spec,client,ad) values(sid,customer,aid);
 else
   update private.mag_bookings set ad=aid where id=bid;
 end if;
 return '{}';
end $$;

create or replace function public.ditto_layout(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 f uuid:=(args->>'folder')::uuid;
 k text:=args->>'key';
 current_layout private.issue_layouts;
 groups_json jsonb; grp jsonb; members text[]; seen text[]:='{}';
 items text[]; changed text[]; files uuid[]; shares uuid[];
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true or not exists(
   select from public.organizations o join private.workspace_tools w on w.org=o.id where o.id=workspace
   and lower(o.specialty)='magazine publishing' and w.options @> '{"projects":true}')
 then raise exception 'Publisher administrator required';end if;
 if f is not null and not exists(select from private.work_folders z where z.org=workspace and z.id=f)
 then raise exception 'Issue unavailable';end if;
 if action='catalog' then
   return jsonb_build_object('assets','[]'::jsonb,'shared',coalesce((select jsonb_agg(
     jsonb_build_object('id',d.id,'client',o.name,'owner',d.client,'name',d.name,'original_filename',d.filename,
      'category',d.category,'season',d.season,'info',d.info,'thumb',d.thumb,'version',coalesce(d.edition,1)) order by o.name,d.name)
     from private.mag_current d join public.organizations o on o.id=d.client where d.publisher=workspace and d.client=any(private.mag_clients(workspace))
     and not d.withdrawn and (d.expires is null or d.expires>=current_date)),'[]'));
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
    if k like 'ad:%' and exists(select from private.mag_current d where d.publisher=workspace and 'ad:'||d.id=k
       and d.client=any(private.mag_clients(workspace)) and not d.withdrawn and (d.expires is null or d.expires>=current_date)) then null;
    else raise exception 'Approved file unavailable';end if;
    if k=any(items) then raise exception 'Already in this issue';end if;
    items:=array_append(items,k);
 elsif action='remove' and f is not null and split_part(k,':',1) in ('asset','ad') then
    items:=array_remove(items,k);
 elsif action='reset' and current_layout.demo then
    items:=array(select 'demo:'||n from generate_series(0,12) n)||array(select x from unnest(items) x where x not like 'demo:%');
 elsif action<>'read' then raise exception 'Layout action unavailable';end if;
 groups_json:=private.valid_panels(coalesce(current_layout.panels,'[]'),items);
 if action='reset' then groups_json:='[]';end if;
 if action='sort' and args ? 'panels' then
   groups_json:=args->'panels';
   if f is null or jsonb_typeof(groups_json) is distinct from 'array' or jsonb_array_length(groups_json)>cardinality(items)
   then raise exception 'Invalid page layout';end if;
   for grp in select value from jsonb_array_elements(groups_json) loop
     if coalesce(grp->>'mode','') not in ('rows','columns','quarters')
       or jsonb_typeof(grp->'slots') is distinct from 'array'
       or jsonb_array_length(grp->'slots')<>(case when grp->>'mode'='quarters' then 4 else 2 end)
       or grp<>jsonb_build_object('mode',grp->>'mode','slots',grp->'slots')
     then raise exception 'Invalid page layout';end if;
     members:=array(select value from jsonb_array_elements_text(grp->'slots') where value is not null);
     if cardinality(members)=0 or not (members <@ items) or members && seen
        or members && array['demo:0','demo:1','demo:12']
        or cardinality(members)<>(select count(distinct m) from unnest(members) m)
     then raise exception 'Each ad must occupy one slot in this issue';end if;
     seen:=seen||members;
   end loop;
 end if;
 if action<>'read' then
   update private.issue_layouts l set sequence=items,panels=groups_json,revision=l.revision+1 where l.workspace=$1 and l.folder is not distinct from f returning * into current_layout;
 end if;
 files:=array(select split_part(x,':',2)::uuid from unnest(items) x where x like 'asset:%');
 shares:=array(select split_part(x,':',2)::uuid from unnest(items) x where x like 'ad:%');
 return jsonb_build_object('revision',coalesce(current_layout.revision,0),'sequence',items,'panels',groups_json,'demo',current_layout.demo,
   'counts',case when f is null then (select jsonb_object_agg(z.id::text,
      (select count(*) from private.work_files where folder=z.id)
     +(select count(*) from private.mag_bookings b join private.mag_sizes s on s.id=b.spec where s.folder=z.id)
     +(select count(*) from unnest(l.sequence) k1 where split_part(k1,':',1) in ('demo','asset','ad'))
     -(select coalesce(sum(greatest(0,(select count(*) from jsonb_array_elements_text(g->'slots') t(v)
           where split_part(v,':',1) in ('demo','asset','ad')
           or exists(select from private.work_files wf where wf.folder=z.id and 'file:'||wf.asset=v)
           or exists(select from private.mag_bookings b join private.mag_sizes s on s.id=b.spec where s.folder=z.id and 'booking:'||b.id=v))-1)),0)
       from jsonb_array_elements(l.panels) g))
     from private.work_folders z left join private.issue_layouts l on l.folder=z.id and l.workspace=$1
     where z.org=$1 and z.parent is null) end,
   'assets',case when cardinality(files)>0 then coalesce((select jsonb_agg(t) from private.issue_assets(workspace,files) t),'[]') else '[]'::jsonb end,
   'shared',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'client',o.name,'name',d.name,'original_filename',d.filename,'thumb',d.thumb))
     from private.mag_released d join public.organizations o on o.id=d.client where d.id=any(shares) and d.publisher=workspace and not d.withdrawn and (d.expires is null or d.expires>=current_date)
     and d.client=any(private.mag_clients(workspace))),'[]'));
end $$;

create or replace function public.ditto_workspace(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 admin boolean:=coalesce(private.is_org_admin(workspace),false);
 brand boolean:=admin or coalesce(private.has_delegated_org_capability(workspace,'brand'),false);
 settings boolean:=admin or coalesce(private.has_delegated_org_capability(workspace,'settings'),false);
 opts jsonb;
 folder_id uuid:=(args->>'folder')::uuid;
 asset_id uuid:=(args->>'asset')::uuid;
 review_id uuid:=(args->>'proof')::uuid;
 label text:=btrim(args->>'name');
 rev int; original text; result_id uuid;
begin
 if auth.uid() is null or not (brand or settings or exists(select from public.organization_members where organization_id=workspace and user_id=auth.uid())
 or coalesce(private.has_delegated_org_capability(workspace,'view'),false)) then raise exception 'Workspace access required'; end if;
 select options into opts from private.workspace_tools where org=workspace;
 opts:=coalesce(opts,'{}');
 if action='options' then return opts; end if;
 if action='configure' and settings then
   if jsonb_typeof(args)<>'object' or exists(select from jsonb_each(args) t where
      case when key='label' then jsonb_typeof(value)<>'string' or length(btrim(args->>'label')) not between 1 and 30
      else key not in ('projects','proofs','reports','requests','approvals','templates','storage','downloads','mylibrary') or jsonb_typeof(value)<>'boolean' end)
   then raise exception 'Check workspace settings';end if;
   insert into private.workspace_tools values(workspace,args) on conflict(org) do update set options=excluded.options;
   return args;
 end if;
 if not brand then raise exception 'Brand manager access required';end if;
 if action in ('folders','create_folder','attach','detach','rename') and opts @> '{"projects":true}' then
   if folder_id is not null and not exists(select from private.work_folders where org=workspace and id=folder_id) then raise exception 'Folder unavailable';end if;
   if action='folders' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'parent',parent,'name',name,'files',
      coalesce((select jsonb_agg(asset) from private.work_files where folder=f.id),'[]')) order by lower(name))
      from private.work_folders f where org=workspace),'[]');
   elsif action='create_folder' then
    insert into private.work_folders(org,parent,name) values(workspace,folder_id,label) returning id into result_id;
    return to_jsonb(result_id);
   elsif action='rename' then
    update private.work_folders set name=label where id=folder_id and org=workspace;
   elsif action='attach' then
    if not exists(select from public.brand_assets where id=asset_id and organization_id=workspace) then raise exception 'File unavailable';end if;
    insert into private.work_files values(folder_id,asset_id) on conflict do nothing;
   else
    delete from private.work_files where folder=folder_id and asset=asset_id;
   end if;
   return '{}';
 end if;
 if not opts @> '{"proofs":true}' then raise exception 'Turn on Proofs in workspace settings';end if;
 if action='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'version',v.version,'media',exists(select from private.mag_ads ma where ma.proof=r.id),
    'filename',v.filename,'created',v.created_at,'expires',v.expires,'reviewer',v.reviewer,'feedback',v.feedback,'decided',v.decided_at,
    'status',case when v.status='Awaiting review' and v.expires<=now() then 'Expired' else v.status end,
    'token',case when v.status='Awaiting review' and v.expires>now() and v.version=r.current_version then v.token end)
    order by v.created_at desc,v.version desc) from private.art_reviews r join private.art_versions v on v.proof=r.id
    where r.org=workspace),'[]');
 end if;
 if review_id is not null then
   select current_version into rev from private.art_reviews where id=review_id and org=workspace for update;
   if not found then raise exception 'Proof unavailable';end if;
   if action='preview' then return (select images from private.art_versions where proof=review_id and version=(args->>'version')::int);end if;
   if rev is distinct from (args->>'version')::int then raise exception 'Version changed. Refresh Proofs.';end if;
 end if;
 if action='revoke' and review_id is not null then
   update private.art_versions set status='Revoked' where proof=review_id and version=rev and status='Awaiting review';
   return '{}';
 elsif action='publish' then
   if exists(select from private.mag_ads ma where ma.proof=review_id) then raise exception 'Revise this file through its artwork library';end if;
   select original_filename into original from public.brand_assets where id=asset_id and organization_id=workspace;
   if original is null or jsonb_typeof(args->'images') is distinct from 'array' or jsonb_array_length(args->'images') not between 1 and 50
      or octet_length((args->'images')::text)>8000000 or exists(select from jsonb_array_elements_text(args->'images') p(img)
      where img is null or left(img,23)<>'data:image/jpeg;base64,') then raise exception 'Select valid proof artwork';end if;
   if review_id is null then
     insert into private.art_reviews(org,title) values(workspace,label) returning id,current_version into review_id,rev;
   else
     update private.art_versions set status='Superseded' where proof=review_id and version=rev and status='Awaiting review';
     update private.art_reviews set current_version=current_version+1 where id=review_id returning current_version into rev;
   end if;
   insert into private.art_versions(proof,version,filename,images,created_by) values(review_id,rev,original,args->'images',auth.uid());
   return to_jsonb(review_id);
 end if;
 raise exception 'Action unavailable';
end $$;

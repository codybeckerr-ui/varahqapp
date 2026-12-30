-- Issues remain normal root folders. Defaults are copied once, never joined for production.
create table private.mag_publications(
 id uuid primary key default gen_random_uuid(), publisher uuid not null references public.organizations on delete cascade,
 name text not null check(length(name) between 1 and 100), unique(publisher,name)
);
create table private.mag_issues(
 folder uuid primary key references private.work_folders on delete cascade,
 publication uuid not null references private.mag_publications on delete cascade, deadline date
);
create table private.mag_sizes(
 id uuid primary key default gen_random_uuid(), publication uuid not null references private.mag_publications on delete cascade,
 folder uuid references private.mag_issues on delete cascade, name text not null check(length(name) between 1 and 100),
 width numeric not null check(width>0 and width<=200), height numeric not null check(height>0 and height<=200),
 bleed numeric not null check(bleed between 0 and 5), capacity int not null check(capacity between 1 and 100000),
 unique nulls not distinct(publication,folder,name)
);
-- Keep the exact approved bytes independent of mutable library paths and proof previews.
create table private.mag_ads(
 id uuid primary key default gen_random_uuid(), publisher uuid not null references public.organizations on delete cascade,
 client uuid not null references public.organizations on delete cascade, name text not null check(length(name) between 1 and 140),
 filename text not null check(length(filename)<=255 and filename ~* '\.(pdf|png|jpe?g)$'),
 approved_at timestamptz not null default now(), approved_by uuid not null, expires date, withdrawn boolean not null default false,
 info jsonb not null, thumb text not null check(length(thumb)<=150000 and thumb like 'data:image/jpeg;base64,%'),
 original bytea not null check(octet_length(original) between 1 and 26214400)
);
create index mag_owner on private.mag_ads(publisher,client);
create table private.mag_bookings(
 id uuid primary key default gen_random_uuid(), spec uuid not null references private.mag_sizes,
 client uuid not null references public.organizations on delete cascade, ad uuid references private.mag_ads on delete set null
);
create index mag_slot on private.mag_bookings(spec);
create index mag_history on private.mag_bookings(ad);
revoke all on private.mag_publications,private.mag_issues,private.mag_sizes,private.mag_ads,private.mag_bookings from public,anon,authenticated;

create function public.ditto_magazine(workspace uuid,action text,args jsonb default '{}')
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
    from public.organization_relationships r join public.organizations o on o.id=r.managing_organization_id
    join private.workspace_tools w on w.org=o.id where r.client_organization_id=workspace and r.status='active'
    and lower(o.specialty)='magazine publishing' and w.options @> '{"projects":true}'),'[]');
 end if;
 if pub=workspace then
   if not manager then raise exception 'Magazine workspace required';end if;
   select array[workspace]||array(select r.client_organization_id from public.organization_relationships r
     join public.organization_access_grants g on g.relationship_id=r.id where r.managing_organization_id=workspace
     and r.status='active' and g.user_id=auth.uid() and g.can_view) into allowed;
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
      (select count(*) from private.mag_bookings k join private.mag_ads d on d.id=k.ad where k.spec=z.id and k.client=any(allowed) and not d.withdrawn and (d.expires is null or d.expires>=current_date)) as filled
      from private.mag_sizes z join private.mag_publications p on p.id=z.publication where p.publisher=pub and pub=workspace and (z.folder is null or z.folder=edition)) t),'[]'),
    'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'spec',k.spec,'client',k.client,'ad',k.ad,'art',(select jsonb_build_object('name',d.name,'filename',d.filename,'info',d.info,'expired',coalesce(d.expires<current_date,false),'expires',d.expires,'thumb',d.thumb) from private.mag_ads d where d.id=k.ad and not d.withdrawn),'issue',f.name,'publication',p.name,'deadline',i.deadline,'size',z))
      from private.mag_bookings k join private.mag_sizes z on z.id=k.spec join private.mag_issues i on i.folder=z.folder
      join private.work_folders f on f.id=i.folder join private.mag_publications p on p.id=i.publication
      where p.publisher=pub and k.client=any(allowed) and (pub<>workspace or i.folder=edition)),'[]'));
 end if;
 if action='ads' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'client',d.client,'name',d.name,'filename',d.filename,
    'approved',d.approved_at,'expires',d.expires,'expired',coalesce(d.expires<current_date,false),'info',d.info,'thumb',d.thumb,
    'used',(select string_agg(distinct f.name,', ') from private.mag_bookings k join private.mag_sizes z on z.id=k.spec
       join private.work_folders f on f.id=z.folder where k.ad=d.id)) order by d.approved_at desc)
    from private.mag_ads d where d.publisher=pub and d.client=customer and not d.withdrawn),'[]');
 end if;
 if action='withdraw' then
   update private.mag_ads set withdrawn=true where id=aid and publisher=pub and client=workspace;
   return '{}';
 end if;
 if action='download' then
   return (select to_jsonb(encode(original,'base64')) from private.mag_ads where id=aid and publisher=pub and client=any(allowed)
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
   select * into a from private.mag_ads where id=aid and client=customer and publisher=pub and not withdrawn and (expires is null or expires>=current_date) for share;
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
revoke all on function public.ditto_magazine(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_magazine(uuid,text,jsonb) to authenticated;

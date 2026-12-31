create table private.dashboard_layouts(
 workspace uuid references public.organizations on delete cascade,
 member uuid not null, audience text not null, config jsonb not null,
 primary key(workspace,member,audience)
);
create table private.publication_preferences(
 publication uuid references private.mag_publications on delete cascade,
 scope uuid not null, config jsonb not null, primary key(publication,scope)
);
alter table private.dashboard_layouts enable row level security;
alter table private.publication_preferences enable row level security;
revoke all on private.dashboard_layouts,private.publication_preferences from public,anon,authenticated;
create function public.dashboard_views(workspace uuid,audience text,config jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if private.is_org_member($1) is not true or auth.uid() is null or $2 not in ('agency','employee','company') then raise exception 'Membership required'; end if;
 if $3 is not null then
  if jsonb_typeof($3)<>'object' or length($3::text)>32000 then raise exception 'Invalid layout';end if;
  insert into private.dashboard_layouts values($1,auth.uid(),$2,$3)
    on conflict on constraint dashboard_layouts_pkey do update set config=excluded.config;
 end if;
 return (select d.config from private.dashboard_layouts d where d.workspace=$1 and d.member=auth.uid() and d.audience=$2);
end $$;

create function public.publication_desk(workspace uuid,publication uuid default null,issue uuid default null,config jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if private.is_org_admin($1) is not true or not exists(select from private.workspace_tools t join public.organizations o on o.id=t.org where t.org=$1 and lower(o.specialty)='magazine publishing' and t.options @> '{"projects":true}') then raise exception 'Publisher required';end if;
 if $4 is not null then
  if jsonb_typeof($4)<>'object' or length($4::text)>5000 or not exists(select from private.mag_publications p where p.publisher=$1 and p.id=$2)
    or ($3 is not null and not exists(select from private.mag_issues i where i.publication=$2 and i.folder=$3)) then raise exception 'Invalid publication';end if;
  insert into private.publication_preferences values($2,coalesce($3,$2),$4)
    on conflict on constraint publication_preferences_pkey do update set config=excluded.config;
  return $4;
 end if;
 return jsonb_build_object('preferences',coalesce((select jsonb_object_agg(x.scope,x.config) from private.publication_preferences x join private.mag_publications p on p.id=x.publication where p.publisher=$1),'{}'),
 'issues',coalesce((select jsonb_agg(jsonb_build_object('id',i.folder,'name',f.name,'publication',p.id,'title',p.name,'deadline',i.deadline,
 'cover',case when $3 is null then coalesce(a.thumb,'data:image/jpeg;base64,'||replace(encode(d.thumb,'base64'),chr(10),'')) end,
 'pages',greatest(0,cardinality(l.sequence)-coalesce((select sum(greatest(0,(select count(*) from jsonb_array_elements_text(panel->'slots') k where k is not null)-1)) from jsonb_array_elements(l.panels) panel),0)),
 'counts',s.counts,'missing',m.missing) order by i.deadline nulls last,f.name)
 from private.mag_issues i join private.mag_publications p on p.id=i.publication join private.work_folders f on f.id=i.folder and f.org=p.publisher
 left join private.issue_layouts l on l.folder=i.folder and l.workspace=p.publisher
 left join private.mag_bookings b on 'booking:'||b.id=l.sequence[1] and exists(select from private.mag_sizes z where z.id=b.spec and z.folder=i.folder)
 left join private.issue_drafts d on d.booking=b.id
 left join private.mag_ads a on a.publisher=p.publisher and (a.id=b.ad or 'ad:'||a.id=l.sequence[1]) and not a.withdrawn
 cross join lateral (select count(*) missing from private.mag_bookings k join private.mag_sizes z on z.id=k.spec where z.folder=i.folder and k.ad is null and not exists(select from private.issue_drafts dr where dr.booking=k.id)) m
 cross join lateral (select jsonb_object_agg(status,n) counts from (
 select case when v.status='Awaiting review' and v.expires<=now() then 'Expired' else v.status end status,count(*) n
 from private.art_reviews r join private.art_versions v on v.proof=r.id and v.version=r.current_version
 where r.org=p.publisher and exists(select from private.mag_ads ad where ad.publisher=p.publisher and ad.client<>p.publisher and ad.proof=r.id and
 (ad.info->>'sourceIssue'=i.folder::text or 'ad:'||ad.id=any(l.sequence) or exists(select from private.mag_bookings bk join private.mag_sizes z on z.id=bk.spec where z.folder=i.folder and bk.ad=ad.id)))
 and exists(select from private.mag_ads latest where latest.proof=r.id and latest.edition=r.current_version and not latest.withdrawn)
 group by 1) q) s
 where p.publisher=$1 and ($3 is null or i.folder=$3)),'[]'));
end $$;
revoke all on function public.dashboard_views(uuid,text,jsonb),public.publication_desk(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.dashboard_views(uuid,text,jsonb),public.publication_desk(uuid,uuid,uuid,jsonb) to authenticated;

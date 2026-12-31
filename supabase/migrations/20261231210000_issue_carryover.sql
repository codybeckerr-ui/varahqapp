-- Share immutable file bytes across issues, keeping the review, token and decision independent.
alter table private.mag_ads add column source_art uuid references private.mag_ads(id),
 alter column original drop not null,
 add constraint ad_has_original check ((original is null) = (source_art is not null));
alter table private.art_versions add column source_art uuid references private.mag_ads(id),
 alter column images drop not null,
 add constraint proof_has_images check ((images is null) = (source_art is not null));
alter table private.issue_drafts add column source_art uuid references private.mag_ads(id);

create function private.issue_images(source_id uuid) returns jsonb
language sql stable strict set search_path='' as $$
 select v.images from private.mag_ads a join private.art_versions v on v.proof=a.proof and v.version=a.edition
 where a.id=source_id
$$;
revoke all on function private.issue_images(uuid) from public,anon,authenticated;

-- Preserve checks on the destination review and ad. Only resolve bytes after authorization.
do $patch$
declare change record; def text;
begin
 for change in select * from (values
 ('public.ditto_review(uuid,text,text,text)', $s$'images',v.images$s$, $s$'images',coalesce(v.images,private.issue_images(v.source_art))$s$),
 ('public.ditto_workspace(uuid,text,jsonb)', 'select images from private.art_versions where proof=review_id',
  'select coalesce(images,private.issue_images(source_art)) from private.art_versions where proof=review_id'),
 ('public.ditto_media(uuid,text,jsonb)', 'encode(prior.original,',
  'encode(coalesce(prior.original,(select src.original from private.mag_ads src where src.id=prior.source_art)),'),
 ('public.ditto_magazine(uuid,text,jsonb)', $s$encode(original,'base64')$s$,
  $s$encode(coalesce(original,(select src.original from private.mag_ads src join private.mag_ads dest on dest.source_art=src.id where dest.id=aid)),'base64')$s$),
 ('public.issue_drafts(uuid,uuid,uuid)', $s$to_jsonb(encode(d.preview,'base64'))$s$,
  $s$to_jsonb(coalesce(encode(d.preview,'base64'),substr(private.issue_images(d.source_art)->>0,24)))$s$),
 ('public.issue_drafts(uuid,uuid,uuid)', $s$'data:image/jpeg;base64,'||replace(encode(d.thumb,'base64'),chr(10),'')$s$,
  $s$coalesce('data:image/jpeg;base64,'||replace(encode(d.thumb,'base64'),chr(10),''),(select a.thumb from private.mag_ads a where a.id=d.source_art))$s$)
 ) as updates(fn,before_text,after_text) loop
   def:=pg_get_functiondef(change.fn::regprocedure);
   if strpos(def,change.before_text)=0 then raise exception 'Unexpected definition %',change.fn;end if;
   execute replace(def,change.before_text,change.after_text);
 end loop;
end $patch$;

alter table private.mag_issues add column created_at timestamptz;
alter table private.mag_issues alter column created_at set default now();

-- One entry per placement or proof family. Imported classifieds may have no booking.
create function private.issue_choices(w uuid, pub uuid) returns jsonb
language sql stable set search_path='' as $$
with issues as (
 select i.*,f.name,l.sequence from private.mag_issues i join private.work_folders f on f.id=i.folder and f.org=w
 left join private.issue_layouts l on l.workspace=w and l.folder=f.id where i.publication=pub
), linked as (
 select i.folder,a.id,coalesce('booking:'||b.id,'ad:'||a.id) as k,b.spec
 from issues i join private.mag_ads a on a.publisher=w
 left join lateral (
   select b.id,b.spec from private.mag_bookings b join private.mag_sizes s on s.id=b.spec
   left join private.issue_drafts d on d.booking=b.id
   where s.folder=i.folder and b.client=a.client and (b.ad=a.id or
    (b.ad is null and a.info->>'sourceIssue'=i.folder::text and
      (a.info->>'sourceBooking'=b.id::text or (not a.info ? 'sourceBooking' and d.source_page::text=a.info->>'sourcePage'))))
 ) b on true
 where a.client<>w and a.category='Advertisement' and a.client=any((select private.mag_clients(w))::uuid[])
 and (b.id is not null or 'ad:'||a.id=any(i.sequence) or a.info->>'sourceIssue'=i.folder::text)
), eligible as (
 select distinct on (l.folder,x.id,case when l.spec is not null then l.k end)
 l.folder,x.id,l.k,l.spec,c.name as advertiser,x.name as title,coalesce(s.name,x.info->>'format','Ad') as format,
 array_position(i.sequence,l.k) as pos, (x.proof is not null and r.org=w) as review
 from linked l join issues i on i.folder=l.folder join private.mag_ads a on a.id=l.id
 left join private.art_reviews r on r.id=a.proof
 join private.mag_ads x on (x.id=a.id and a.proof is null) or (x.proof=a.proof and x.edition=r.current_version)
 join public.organizations c on c.id=x.client left join private.mag_sizes s on s.id=l.spec
 where x.client=a.client and x.publisher=w and not x.withdrawn and not a.withdrawn
 and (x.expires is null or x.expires>=current_date)
 and (x.proof is null or r.org=w or exists(select from private.mag_current released where released.id=x.id))
 and (l.spec is not null or not exists(
   select from linked k join private.mag_ads origin on origin.id=k.id
   where k.folder=l.folder and k.spec is not null and origin.proof=x.proof))
 and not exists(select from private.art_versions v where v.proof=x.proof and v.version=x.edition and v.status='Revoked')
)
select coalesce(jsonb_agg(jsonb_build_object('id',i.folder,'name',i.name,'ads',(
 select coalesce(jsonb_agg(jsonb_build_object('key',e.k||'/'||e.id,'client',e.advertiser,'name',e.title,
 'format',e.format,'review',e.review,'placed',e.spec is not null) order by e.pos,e.advertiser,e.title,e.id),'[]')
 from eligible e where e.folder=i.folder)) order by i.created_at desc nulls last,i.deadline desc nulls last,i.name desc),'[]')
from issues i
$$;
revoke all on function private.issue_choices(uuid,uuid) from public,anon,authenticated;

create function public.ditto_issue_start(workspace uuid, publication_id uuid, options jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 choices jsonb; source uuid; dest uuid; chosen jsonb; item jsonb; ad private.mag_ads; origin uuid;
 newproof uuid; oldkey text; newkey text; spec_id uuid; placement uuid; data jsonb;
 oldlayout private.issue_layouts; mapping jsonb:='{}'; ordered text[]:='{}'; groups_new jsonb:='[]'; panel jsonb; slots jsonb;
begin
 if not coalesce(private.is_org_admin(workspace),false) or not exists(
   select from private.mag_publications p join private.workspace_tools t on t.org=p.publisher
   where p.publisher=workspace and p.id=publication_id and t.options @> '{"projects":true}'
 ) then raise exception 'Publication unavailable';end if;
 choices:=private.issue_choices(workspace,publication_id);
 if options is null then return choices;end if;
 source:=(options->>'source')::uuid;
 chosen:=options->'selected';
 if jsonb_typeof(chosen) is distinct from 'array' or jsonb_array_length(chosen)=0 then raise exception 'Select ads or start blank.';end if;
 select x->'ads' into choices from jsonb_array_elements(choices) x where x->>'id'=source::text;
 if (select count(*) from jsonb_array_elements(choices) x where chosen ? (x->>'key'))<>jsonb_array_length(chosen)
 then raise exception 'Source ads changed. Reopen New issue to refresh.';end if;
 dest:=(public.ditto_magazine(workspace,'issue',jsonb_build_object('publication',publication_id,'publisher',workspace,
   'name',options->>'name','deadline',options->>'deadline'))#>>'{}')::uuid;
 select * into oldlayout from private.issue_layouts l where l.folder=source and l.workspace=$1;
 for item in select x from jsonb_array_elements(choices) x where chosen ? (x->>'key') loop
   oldkey:=split_part(item->>'key','/',1);
   select * into strict ad from private.mag_ads where id=split_part(item->>'key','/',2)::uuid and publisher=workspace and not withdrawn for share;
   placement:=null;spec_id:=null;newkey:=null;
   if oldkey like 'booking:%' then
     select fresh.id into spec_id from private.mag_bookings b join private.mag_sizes prior on prior.id=b.spec
     join private.mag_sizes fresh on fresh.folder=dest and lower(fresh.name)=lower(prior.name)
     where b.id=split_part(oldkey,':',2)::uuid and prior.folder=source and b.client=ad.client
     and fresh.capacity>(select count(*) from private.mag_bookings where spec=fresh.id) limit 1;
   end if;
   if spec_id is not null then
     insert into private.mag_bookings(spec,client,ad) values(spec_id,ad.client,case when not (item->>'review')::boolean then ad.id end) returning id into placement;
     newkey:='booking:'||placement;
   end if;
   if (item->>'review')::boolean then
     if not exists(select from private.workspace_tools t where t.org=workspace and t.options @> '{"proofs":true}') then raise exception 'Enable Proofs to carry forward review artwork.';end if;
     origin:=coalesce(ad.source_art,ad.id);
     insert into private.art_reviews(org,title) values(workspace,ad.name) returning id into newproof;
     insert into private.art_versions(proof,version,filename,source_art,created_by) values(newproof,1,ad.filename,origin,auth.uid());
     data:=(ad.info-'sourceBooking')||jsonb_build_object('sourceIssue',dest);
     if placement is not null then
       data:=data||jsonb_build_object('sourceBooking',placement);
       insert into private.issue_drafts(booking,title,filename,source_page,source_art)
       values(placement,ad.name,'proof.jpg',coalesce(array_position(oldlayout.sequence,oldkey),cardinality(ordered)+1),
         origin);
     end if;
     insert into private.mag_ads(publisher,client,name,filename,approved_by,expires,info,thumb,source_art,proof,edition,category,season)
       values(workspace,ad.client,ad.name,ad.filename,auth.uid(),ad.expires,data,ad.thumb,origin,newproof,1,'Advertisement',left(options->>'name',60));
   elsif newkey is null then newkey:='ad:'||ad.id;
   end if;
   if newkey is not null and not newkey=any(ordered) then
     mapping:=mapping||jsonb_build_object(oldkey,newkey);ordered:=array_append(ordered,newkey);
   end if;
 end loop;
 for panel in select value from jsonb_array_elements(oldlayout.panels) loop
   select jsonb_agg(mapping->x order by n) into slots from jsonb_array_elements_text(panel->'slots') with ordinality t(x,n);
   if exists(select from jsonb_array_elements_text(slots) x where x is not null) then
     groups_new:=groups_new||jsonb_build_array(jsonb_set(panel,'{slots}',slots));
   end if;
 end loop;
 update private.mag_issues set has_drafts=exists(select from private.issue_drafts d join private.mag_bookings b on b.id=d.booking join private.mag_sizes s on s.id=b.spec where s.folder=dest) where folder=dest;
 insert into private.issue_layouts(workspace,folder,sequence,panels) values(workspace,dest,ordered,groups_new);
 return to_jsonb(dest);
end $$;
revoke all on function public.ditto_issue_start(uuid,uuid,jsonb) from public,anon;
grant execute on function public.ditto_issue_start(uuid,uuid,jsonb) to authenticated;

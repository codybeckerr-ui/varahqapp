-- Imported editorial drafts and publisher library files share a fill-page designation.
create function private.issue_fills(w uuid, src uuid) returns table(k text,title text,format text)
language sql stable set search_path='' as $$
 select 'booking:'||b.id,coalesce(a.name,d.title),s.name
 from private.mag_sizes s join private.mag_bookings b on b.spec=s.id
 join private.work_folders f on f.id=s.folder and f.org=w
 left join private.issue_drafts d on d.booking=b.id
 left join private.mag_released a on a.id=b.ad and a.publisher=w and a.client=w and not a.withdrawn and (a.expires is null or a.expires>=current_date)
 where s.folder=src and b.client=w and
 ((b.ad is null and d.title ~* '^fill page([[:space:][:punct:]·]|$)') or
 (a.category='Fill page' or a.name ~* '^fill page([[:space:][:punct:]·]|$)'))
 union all
 select 'ad:'||a.id,a.name,'Publication Library'
 from private.issue_layouts l join private.mag_released a on ('ad:'||a.id)=any(l.sequence)
 where l.folder=src and l.workspace=w and a.publisher=w and a.client=w and not a.withdrawn
 and (a.expires is null or a.expires>=current_date) and (a.category='Fill page' or a.name ~* '^fill page([[:space:][:punct:]·]|$)')
$$;
revoke all on function private.issue_fills(uuid,uuid) from public,anon,authenticated;

create function private.copy_issue_fill(w uuid,src uuid,dest uuid,k text) returns text
language plpgsql set search_path='' as $$
declare target uuid; prior uuid; next_id uuid; artwork uuid;
begin
 if not exists(select from private.issue_fills(w,src) x where x.k=$4) or not exists(
   select from private.mag_issues i join private.mag_issues j on j.publication=i.publication
   join private.mag_publications p on p.id=i.publication
   where i.folder=src and j.folder=dest and src<>dest and p.publisher=w
 ) then raise exception 'Fill page unavailable. Refresh and try again.';end if;
 if k like 'ad:%' then return k;end if;
 prior:=split_part(k,':',2)::uuid;
 select s.id,b.ad into target,artwork from private.mag_bookings b join private.mag_sizes oldsize on oldsize.id=b.spec
 join private.mag_sizes s on s.folder=dest and lower(s.name)=lower(oldsize.name)
 where b.id=prior and oldsize.folder=src and b.client=w
 and s.capacity>(select count(*) from private.mag_bookings x where x.spec=s.id)
 limit 1;
 if target is null then raise exception 'No matching open placement for a fill page. Check publication sizes or deselect that page.';end if;
 insert into private.mag_bookings(spec,client,ad) values(target,w,artwork) returning id into next_id;
 if artwork is null then
   insert into private.issue_drafts(booking,title,filename,source_page,thumb,preview)
   select next_id,title,filename,source_page,thumb,preview from private.issue_drafts where booking=prior;
   if not found then raise exception 'Source fill page changed.';end if;
 end if;
 return 'booking:'||next_id;
end $$;
revoke all on function private.copy_issue_fill(uuid,uuid,uuid,text) from public,anon,authenticated;

-- Keep the existing ad and proof logic intact. Merge fills in previous layout order.
alter function private.issue_choices(uuid,uuid) rename to issue_ad_choices;
create function private.issue_choices(w uuid,pub uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_set(i,'{ads}',(
   select coalesce(jsonb_agg(item order by array_position(l.sequence,split_part(item->>'key','/',1)),ord),'[]')
   from (
     select a item,n ord from jsonb_array_elements(i->'ads') with ordinality ads(a,n)
     union all
     select jsonb_build_object('key',f.k||'/fill','name',f.title,'client','Fill page','fill',true,'format',f.format),null::bigint
     from private.issue_fills(w,(i->>'id')::uuid) f
   ) combined
 )) order by idx),'[]')
 from jsonb_array_elements(private.issue_ad_choices(w,pub)) with ordinality t(i,idx)
 left join private.issue_layouts l on l.workspace=w and l.folder=(i->>'id')::uuid
$$;
revoke all on function private.issue_choices(uuid,uuid) from public,anon,authenticated;

do $patch$
declare def text;
begin
 def:=pg_get_functiondef('public.ditto_issue_start(uuid,uuid,jsonb)'::regprocedure);
 def:=replace(def,'select * into strict ad from private.mag_ads', $new$
   if item->>'fill'='true' then
     newkey:=private.copy_issue_fill(workspace,source,dest,oldkey);
     mapping:=mapping||jsonb_build_object(oldkey,newkey);
     ordered:=array_append(ordered,newkey);
     continue;
   end if;
   select * into strict ad from private.mag_ads$new$);
 if strpos(def,'private.copy_issue_fill')=0 then raise exception 'Unexpected issue definition';end if;
 execute def;
 def:=pg_get_functiondef('public.ditto_layout(uuid,text,jsonb)'::regprocedure);
 def:=replace(def,$old$'original_filename',d.filename,'thumb',d.thumb$old$,$new$'original_filename',d.filename,'thumb',d.thumb,'category',d.category$new$);
 if strpos(def,$check$'thumb',d.thumb,'category',d.category$check$)=0 then raise exception 'Unexpected layout definition';end if;
 execute def;
 def:=pg_get_functiondef('public.ditto_magazine(uuid,text,jsonb)'::regprocedure);
 def:=replace(def,$old$'name',d.name,'filename',d.filename,'info',d.info,'expired'$old$,$new$'name',d.name,'filename',d.filename,'category',d.category,'info',d.info,'expired'$new$);
 execute def;
end $patch$;

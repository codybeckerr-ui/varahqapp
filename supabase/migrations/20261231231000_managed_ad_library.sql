-- Read only the selected agency-client relationship, never the client's other publishers.
create function public.ditto_managed_ads(workspace uuid, relationship uuid, client_id uuid, download_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare items jsonb; drafts jsonb; source uuid; proof_access boolean;
begin
 if not coalesce(private.is_org_admin(workspace),false) or not exists(
   select from public.organization_relationships r
   join public.organization_access_grants g on g.relationship_id=r.id
   where r.id=relationship and r.managing_organization_id=workspace and r.client_organization_id=client_id
   and r.status='active' and g.user_id=auth.uid() and g.can_view and client_id<>workspace
 ) then raise exception 'Client access required';end if;
 select t.options @> '{"proofs":true}' into proof_access from private.workspace_tools t where t.org=workspace;
 if not exists(select from public.organizations o join private.workspace_tools t on t.org=o.id
    where o.id=workspace and lower(o.specialty)='magazine publishing' and t.options @> '{"projects":true}') then
   if download_id is not null then raise exception 'Artwork unavailable';end if;
   return '{"items":[],"proofs":false}'::jsonb;
 end if;
 if download_id is not null then
   if exists(select from private.mag_ads a where a.id=download_id and a.publisher=workspace and a.client=client_id) then
     return public.ditto_media(workspace,'download',jsonb_build_object('id',download_id));
   end if;
   select s.folder into source from private.mag_bookings b join private.mag_sizes s on s.id=b.spec
   join private.mag_publications p on p.id=s.publication
   where b.id=download_id and b.client=client_id and p.publisher=workspace and b.ad is null;
   if source is null then raise exception 'Artwork unavailable';end if;
   return public.issue_drafts(workspace,source,download_id)->download_id::text;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',a.id,'name',a.name,'filename',a.filename,'thumb',a.thumb,'issue',f.name,'season',a.season,
   'version',coalesce(a.edition,1),'proof',case when r.org=workspace and proof_access then a.proof end,
   'status',case when a.withdrawn then 'Withdrawn' when a.expires<current_date then 'Expired'
     when v.status='Awaiting review' and v.expires<=now() then 'Review expired'
     when v.status='Approved' and not exists(select from private.mag_current mc where mc.id=a.id) then 'Previous version'
     else coalesce(v.status,'Approved') end
   ) order by a.approved_at desc),'[]') into items
 from private.mag_ads a left join private.art_reviews r on r.id=a.proof
 left join private.art_versions v on v.proof=a.proof and v.version=a.edition
 left join private.work_folders f on f.id::text=a.info->>'sourceIssue' and f.org=workspace
 where a.client=client_id and a.publisher=workspace
 and (r.org=workspace or (not a.withdrawn and (a.proof is null or v.status='Approved')));
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',d.title,'issue',f.name,'draft',true,
   'filename',d.filename,'status','Draft','thumb','data:image/jpeg;base64,'||replace(encode(d.thumb,'base64'),chr(10),''))
   order by f.name,d.source_page),'[]') into drafts
 from private.issue_drafts d join private.mag_bookings b on b.id=d.booking
 join private.mag_sizes s on s.id=b.spec join private.work_folders f on f.id=s.folder
 where f.org=workspace and b.client=client_id and b.ad is null and d.preview is not null
 and not exists(select from private.mag_ads a where a.client=client_id and a.publisher=workspace and a.info->>'sourceIssue'=f.id::text
   and (a.info->>'sourceBooking'=b.id::text or a.info->>'sourcePage'=d.source_page::text));
 return jsonb_build_object('items',items||drafts,'proofs',coalesce(proof_access,false));
end $$;
revoke all on function public.ditto_managed_ads(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.ditto_managed_ads(uuid,uuid,uuid,uuid) to authenticated;

-- Only active brand managers can see upload metadata. No link tokens or file bodies.
create function public.agency_incoming_artwork(workspace uuid)
returns table(relationship_id uuid, submission uuid, file_index integer, filename text)
language sql stable security definer set search_path='' as $$
 select r.id,u.id,(f.n-1)::int,f.value->>'name'
 from private.client_uploads u
 join public.organization_relationships r on r.id=u.relationship and r.managing_organization_id=u.agency
   and r.client_organization_id=u.client and r.status='active'
 join public.organization_access_grants g on g.relationship_id=r.id and g.user_id=auth.uid()
   and g.can_manage_brand and g.can_view
 cross join lateral jsonb_array_elements(u.files) with ordinality f(value,n)
 left join private.client_upload_reviews v on v.submission=u.id and v.position_no=f.n-1
 where u.agency=workspace and private.is_org_admin(workspace) and v.approved_at is null
 order by u.created desc,f.n
$$;
revoke all on function public.agency_incoming_artwork(uuid) from public,anon;
grant execute on function public.agency_incoming_artwork(uuid) to authenticated;

-- Follow intentional email overrides on review pages. Upload links keep their client palette.
create or replace function private.review_palette(workspace uuid, review_id uuid) returns jsonb
language sql stable set search_path='' as $$
 with recursive folders as (
  select f.id,f.parent from private.art_reviews a join private.work_folders f on f.id=a.project_folder and f.org=a.org
   where a.id=review_id and a.org=workspace
  union
  select f.id,f.parent from private.work_folders f join folders s on f.id=s.parent where f.org=workspace
 ), clients as (
  select r.id as id from public.organization_relationships r
  where r.managing_organization_id=workspace and r.status='active' and (
    exists(select from private.mag_ads m where m.proof=review_id and m.publisher=workspace and m.client=r.client_organization_id and m.category='Advertisement')
    or exists(select from folders f join private.project_clients pc on pc.project=f.id where pc.relationship=r.id and f.parent is null))
 )
 , linked as (
   select distinct i.folder,i.publication
   from private.mag_ads m join private.mag_issues i on i.folder::text=m.info->>'sourceIssue'
   join private.mag_publications p on p.id=i.publication and p.publisher=workspace
   where m.proof=review_id and m.publisher=workspace
 ), chosen as (
   select * from linked where (select count(*) from linked)=1
 ), settings as (
   select private.workspace_palette(workspace) as base,
    coalesce((select config from private.agency_email_branding where org=workspace and scope_key='agency'),'{}') ||
    coalesce((select config from private.agency_email_branding where org=workspace and scope_key='client:'||
     (select min(id::text) from clients having count(*)=1)),'{}') ||
    coalesce((select a.config from private.publication_preferences a join chosen c on a.publication=c.publication and a.scope=c.publication),'{}') ||
    coalesce((select a.config from private.agency_email_branding a join chosen c on a.scope_key='publication:'||c.publication::text where a.org=workspace),'{}') ||
    coalesce((select a.config from private.publication_preferences a join chosen c on a.publication=c.publication and a.scope=c.folder),'{}') as prefs
 )
 select base||jsonb_build_object(
  'primary',coalesce(nullif(prefs->>'button',''),base->>'primary'),
  'secondary',coalesce(nullif(prefs->>'accent',''),base->>'secondary'))
 from settings
$$;

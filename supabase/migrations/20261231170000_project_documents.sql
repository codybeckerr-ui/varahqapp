insert into storage.buckets(id,name,public,file_size_limit)
values('project-documents','project-documents',false,52428800);

create table private.document_reviews (
 proof uuid, version int, document uuid not null, folder uuid not null,
 primary key(proof,version),
 foreign key(proof,version) references private.art_versions on delete cascade
);
create index document_review_source on private.document_reviews(document);
alter table private.document_reviews enable row level security;
revoke all on private.document_reviews from public,anon,authenticated;

-- Paths use organization/folder/random UUID/filename. No update or public read policy.
create function private.project_document_access(path text) returns boolean
language sql stable security definer set search_path='' as $$
 with recursive tree as (
 select f.org,f.id,f.parent from private.work_folders f
 join public.organizations o on o.id=f.org join private.workspace_tools t on t.org=f.org
 where f.org::text=split_part(path,'/',1) and f.id::text=split_part(path,'/',2)
 and private.is_org_admin(f.org) and o.organization_type='partner'
 and lower(trim(coalesce(o.specialty,'')))<>'magazine publishing'
 and t.options @> '{"projects":true}'
 union all
 select f.org,f.id,f.parent from tree t join private.work_folders f on f.id=t.parent and f.org=t.org
 )
 select exists(select from tree t left join private.project_clients p on p.project=t.id
 where t.parent is null and not exists(select from private.mag_issues where folder=t.id)
 and (p.relationship is null or exists(
 select from public.organization_relationships r join public.organization_access_grants g on g.relationship_id=r.id
 where r.id=p.relationship and r.managing_organization_id=t.org and r.status='active'
 and g.user_id=auth.uid() and g.can_view)))
$$;
revoke all on function private.project_document_access(text) from public,anon;
grant execute on function private.project_document_access(text) to authenticated;
create policy project_document_upload on storage.objects for insert to authenticated
with check(bucket_id='project-documents' and name ~* '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}/[a-z0-9_. -]{1,200}\.(pdf|ai|eps|png|jpe?g|svg|webp|tiff?|psd|indd|zip|docx?|xlsx?|pptx?|txt|csv|emb|dst)$'
and private.project_document_access(name));
create policy project_document_read on storage.objects for select to authenticated
using(bucket_id='project-documents' and private.project_document_access(name));

-- Keep existing publication, preview validation and version handling intact.
do $migration$
declare
 def text:=pg_get_functiondef('public.ditto_workspace(uuid,text,jsonb)'::regprocedure);
begin
 def:=replace(def,$old$'files',
      coalesce((select jsonb_agg(asset)$old$,$new$
 'documents',case when private.project_document_access(workspace::text||'/'||f.id::text) then
 coalesce((select jsonb_agg(jsonb_build_object('id',ob.id,'file_path',ob.name,'original_filename',split_part(ob.name,'/',4),
 'created_at',ob.created_at,'proof',last_review.proof,'status',last_review.status,'version',last_review.version) order by ob.created_at desc)
 from storage.objects ob left join lateral (
 select dr.proof,dr.version,case when v.status='Awaiting review' and v.expires<=now() then 'Expired' else v.status end as status
 from private.document_reviews dr join private.art_versions v using(proof,version)
 where dr.document=ob.id order by v.created_at desc limit 1
 ) last_review on true
 where ob.bucket_id='project-documents' and ob.name like workspace::text||'/'||f.id::text||'/%'),'[]') end,
 'files',
      coalesce((select jsonb_agg(asset)$new$);
 def:=replace(def,$old$'filename',v.filename$old$,$new$'document_folder',(select dr.folder from private.document_reviews dr where dr.proof=r.id and dr.version=v.version),'filename',v.filename$new$);
 def:=replace(def,$old$select original_filename into original from public.brand_assets where id=asset_id and organization_id=workspace;$old$,$new$
 if args->>'document' is not null then
   if review_id is not null and not exists(select from private.document_reviews dr where dr.proof=review_id and dr.folder=folder_id) then
     raise exception 'Choose a revision from the same project folder'; end if;
   select split_part(ob.name,'/',4) into original from storage.objects ob
   where ob.id=(args->>'document')::uuid and ob.bucket_id='project-documents'
   and ob.name like workspace::text||'/'||folder_id::text||'/%' and private.project_document_access(ob.name);
 else
   if exists(select from private.document_reviews dr where dr.proof=review_id) then raise exception 'Choose a project document';end if;
   select original_filename into original from public.brand_assets where id=asset_id and organization_id=workspace;
 end if;$new$);
 def:=replace(def,'return to_jsonb(review_id);',$new$
 if args->>'document' is not null then
   insert into private.document_reviews(proof,version,document,folder) values(review_id,rev,(args->>'document')::uuid,folder_id);
 end if;
 return to_jsonb(review_id);$new$);
 if def not like '%last_review.proof%' or def not like '%document_folder%' or def not like '%Choose a project document%' or def not like '%insert into private.document_reviews%' then raise exception 'Unexpected workspace definition';end if;
 execute def;
end $migration$;

-- Retain the source folder across revisions. Resolve its current root at email time.
alter table private.art_reviews add column project_folder uuid references private.work_folders(id) on delete set null;
update private.art_reviews r set project_folder=d.folder
 from private.document_reviews d join private.work_folders f on f.id=d.folder
 where r.id=d.proof and r.current_version=d.version and r.org=f.org;

create function private.review_project_title(w uuid, folder_id uuid) returns text
language sql stable strict set search_path='' as $$
 with recursive path as (
   select id,parent,name,project_number from private.work_folders where org=w and id=folder_id
   union all
   select f.id,f.parent,f.name,f.project_number from private.work_folders f join path p on f.id=p.parent where f.org=w
 )
 select concat_ws(' · ',t.number_label||' '||p.project_number,p.name)
 from path p join private.workspace_tools t on t.org=w
 where p.parent is null and private.project_document_access(w::text||'/'||p.id::text)
$$;
revoke all on function private.review_project_title(uuid,uuid) from public,anon,authenticated;

do $migration$
declare
 def text:=pg_get_functiondef('public.ditto_workspace(uuid,text,jsonb)'::regprocedure);
begin
 def:=replace(def,$old$'document_folder',(select dr.folder$old$,$new$
 'project_title',private.review_project_title(r.org,r.project_folder),
 'document_folder',(select dr.folder$new$);
 def:=replace(def,$old$insert into private.art_reviews(org,title) values(workspace,label)$old$,$new$
   if args->>'document' is null then
     folder_id:=(args->>'source_folder')::uuid;
     if folder_id is not null and (not private.project_document_access(workspace::text||'/'||folder_id::text)
       or not exists(select from private.work_files where folder=folder_id and asset=asset_id))
       then raise exception 'Project file unavailable. Reopen the project.';end if;
   end if;
   insert into private.art_reviews(org,title,project_folder) values(workspace,label,folder_id)$new$);
 if def not like '%private.review_project_title(r.org,%' or def not like '%org,title,project_folder%' then
   raise exception 'Unexpected workspace definition';end if;
 execute def;
end $migration$;

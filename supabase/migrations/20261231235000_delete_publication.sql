-- Delete the publication structure, never shared artwork or proof records.
create function public.ditto_delete_publication(workspace uuid,action text,args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 target uuid:=(args->>'publication')::uuid;
 title text;
 folders uuid[];
 retained int;
begin
 if action is distinct from 'delete' or auth.uid() is null or private.is_org_admin(workspace) is not true
 or not exists(select from public.organizations o join private.workspace_tools t on t.org=o.id
   where o.id=workspace and lower(o.specialty)='magazine publishing' and t.options @> '{"projects":true}')
 then raise exception 'Publisher administrator required.';end if;
 select p.name into title from private.mag_publications p where p.publisher=workspace and p.id=target for update;
 if not found or title is distinct from args->>'name' then raise exception 'Check the publication name and try again.';end if;
 perform from private.mag_issues i where i.publication=target for update;
 select coalesce(array_agg(i.folder order by i.folder),'{}') into folders from private.mag_issues i where i.publication=target;
 if to_jsonb(folders) is distinct from args->'issues' then raise exception 'Issues changed. Refresh Publications and review the list again.';end if;
 perform from private.work_folders f where f.id=any(folders) for update;
 if exists(select from private.work_folders f where f.id=any(folders) and f.org<>workspace)
 or exists(select from private.mag_sizes s where s.folder=any(folders) and s.publication<>target)
 then raise exception 'Issue ownership changed. Refresh Publications.';end if;
 delete from private.mag_bookings b using private.mag_sizes s where b.spec=s.id and s.publication=target;
 delete from private.issue_layouts l where l.workspace=$1 and l.folder=any(folders);
 -- Cascades to issues, settings, sizes and issue-specific reminder schedules.
 delete from private.mag_publications p where p.id=target and p.publisher=workspace;
 delete from private.work_folders f where f.id=any(folders) and f.org=workspace
   and f.project_number is null
   and not exists(select from private.work_folders c where c.parent=f.id)
   and not exists(select from private.work_files w where w.folder=f.id)
   and not exists(select from private.project_clients pc where pc.project=f.id)
   and not exists(select from private.art_reviews r where r.project_folder=f.id)
   and not exists(select from storage.objects o where o.bucket_id='project-documents'
     and o.name like workspace::text||'/'||f.id::text||'/%');
 select count(*) into retained from private.work_folders f where f.id=any(folders);
 return jsonb_build_object('deleted',target,'retained',retained);
end $$;
revoke all on function public.ditto_delete_publication(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_delete_publication(uuid,text,jsonb) to authenticated;

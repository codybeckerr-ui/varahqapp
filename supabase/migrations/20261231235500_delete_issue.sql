-- Remove one issue only. The publication and its default sizes have no issue folder.
create function public.ditto_delete_issue(workspace uuid,action text,args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 target uuid:=(args->>'issue')::uuid;
 pub uuid:=(args->>'publication')::uuid;
 title text;
begin
 if action is distinct from 'delete' or auth.uid() is null or private.is_org_admin(workspace) is not true
 or not exists(select from public.organizations o join private.workspace_tools t on t.org=o.id
   where o.id=workspace and lower(o.specialty)='magazine publishing' and t.options @> '{"projects":true}')
 then raise exception 'Publisher administrator required.';end if;
 perform from private.mag_publications p where p.publisher=workspace and p.id=pub for update;
 if not found then raise exception 'Publication unavailable.';end if;
 select f.name into title from private.mag_issues i join private.work_folders f on f.id=i.folder
 where f.org=workspace and i.folder=target and i.publication=pub for update of i,f;
 if not found or title is distinct from args->>'name' then raise exception 'Issue changed. Refresh and check the issue name.';end if;
 if exists(select from private.mag_sizes s where s.folder=target and s.publication<>pub)
 then raise exception 'Issue ownership changed. Refresh Publications.';end if;
 delete from private.mag_bookings b using private.mag_sizes s where b.spec=s.id and s.folder=target and s.publication=pub;
 delete from private.issue_layouts l where l.workspace=$1 and l.folder=target;
 delete from private.publication_preferences p where p.publication=pub and p.scope=target and p.scope<>pub;
 delete from private.mag_issues i where i.folder=target and i.publication=pub;
 delete from private.work_folders f where f.id=target and f.org=workspace
   and f.project_number is null
   and not exists(select from private.work_folders c where c.parent=f.id)
   and not exists(select from private.work_files w where w.folder=f.id)
   and not exists(select from private.project_clients pc where pc.project=f.id)
   and not exists(select from private.art_reviews r where r.project_folder=f.id)
   and not exists(select from storage.objects o where o.bucket_id='project-documents'
     and o.name like workspace::text||'/'||f.id::text||'/%');
 return jsonb_build_object('deleted',target,'retained',not found);
end $$;
revoke all on function public.ditto_delete_issue(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_delete_issue(uuid,text,jsonb) to authenticated;

-- Keep all decisions in one transaction, using the same checks and audit as a single approval.
create function public.ditto_issue_approve(workspace uuid, action text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 issue_id uuid:=(args->>'issue')::uuid;
 item record;
 n int:=0;
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true
   or action is distinct from 'approve_selected' or not exists(
     select from private.mag_issues i join private.work_folders f on f.id=i.folder
     where i.folder=issue_id and f.org=workspace
   ) then raise exception 'Issue unavailable';end if;
 if jsonb_typeof(args->'items') is distinct from 'array' or jsonb_array_length(args->'items')=0 then
    raise exception 'Select pending ads first.';end if;
 for item in select * from jsonb_to_recordset(args->'items') as x(proof uuid,version int) order by proof loop
   if not exists (
     select from private.mag_ads a
     where a.publisher=workspace and a.client<>workspace and a.proof=item.proof
       and a.category='Advertisement' and (
         a.info->>'sourceIssue'=issue_id::text
         or exists(select from private.issue_layouts l where l.workspace=$1 and l.folder=issue_id and 'ad:'||a.id=any(l.sequence))
         or exists(select from private.mag_bookings b join private.mag_sizes s on s.id=b.spec where b.ad=a.id and s.folder=issue_id)
       )
   ) then raise exception 'An ad is no longer in this issue. Refresh and try again.';end if;
   perform public.ditto_manual_art(workspace,'manual',(args-'items')||jsonb_build_object('proof',item.proof,'version',item.version));
   n:=n+1;
 end loop;
 return jsonb_build_object('approved',n);
end $$;
revoke all on function public.ditto_issue_approve(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_issue_approve(uuid,text,jsonb) to authenticated;

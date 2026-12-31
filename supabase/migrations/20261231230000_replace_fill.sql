-- Store a new publication file and replace one placement in the same transaction.
create function public.ditto_replace_fill(workspace uuid,args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 f uuid:=(args->>'folder')::uuid;
 k text:=args->>'key';
 l private.issue_layouts;
 previous uuid;
 result jsonb;
 new_id uuid;
begin
 if private.is_org_admin(workspace) is not true or not exists(
   select from private.mag_issues i join private.mag_publications p on p.id=i.publication
   where i.folder=f and p.publisher=workspace
 ) then raise exception 'Publisher access required';end if;
 select * into l from private.issue_layouts x where x.workspace=$1 and x.folder=f for update;
 if not found or l.revision is distinct from (args->>'revision')::int or not k=any(l.sequence)
 then raise exception 'Layout changed. Refresh before replacing this page.';end if;
 if k like 'booking:%' then
   select b.ad into previous from private.mag_bookings b join private.mag_sizes s on b.spec=s.id
    where s.folder=f and b.client=workspace and 'booking:'||b.id=k for update of b;
   if not found or previous is distinct from (args->>'previous')::uuid then raise exception 'Placement changed. Refresh the issue.';end if;
 end if;
 if not exists(select from private.issue_fills(workspace,f) x where x.k=$2->>'key')
 then raise exception 'Only publisher fill pages can be replaced here.';end if;
 if args->>'approved' is distinct from 'true' then raise exception 'Confirm the replacement first.';end if;
 result:=public.ditto_media(workspace,'upload',jsonb_build_object(
   'publisher',workspace,'client',workspace,'category','Fill page','approved',true,
   'name',args->>'name','season',args->>'season','expires',args->>'expires',
   'filename',args->>'filename','bytes',args->>'bytes','thumb',args->>'thumb','info',args->'info'));
 new_id:=(result->>'id')::uuid;
 if k like 'booking:%' then
   update private.mag_bookings set ad=new_id where id=split_part(k,':',2)::uuid;
 else
   l.sequence:=array_replace(l.sequence,k,'ad:'||new_id);
   l.panels:=replace(l.panels::text,to_jsonb(k)::text,to_jsonb('ad:'||new_id)::text)::jsonb;
 end if;
 update private.issue_layouts x set sequence=l.sequence,panels=l.panels,revision=l.revision+1 where x.workspace=$1 and x.folder=f;
 return result;
end $$;
revoke all on function public.ditto_replace_fill(uuid,jsonb) from public,anon;
grant execute on function public.ditto_replace_fill(uuid,jsonb) to authenticated;

-- Record the signed-in operator separately from the person who authorized use.
alter table private.art_versions add column manual_by uuid;
create function public.ditto_manual_art(workspace uuid, action text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 pid uuid:=(args->>'proof')::uuid;
 edition_no int:=(args->>'version')::int;
 person text:=btrim(coalesce(args->>'person',''));
 method text:=coalesce(args->>'method','');
 note text:=btrim(coalesce(args->>'note',''));
 capability uuid;
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true then
   raise exception 'Workspace administrator required';
 end if;
 if action is distinct from 'manual' or args->>'confirm' is distinct from 'yes'
    or person !~ '[^[:space:]]' or length(person)>100 or length(note)>1000
    or method not in ('Email','Phone','In person','Text message','Internal sign-off','Other') then
   raise exception 'Enter the approver and method, then confirm this version.';
 end if;
 select v.token into capability from private.art_reviews r
 join private.art_versions v on v.proof=r.id and v.version=r.current_version
 join private.mag_ads a on a.proof=r.id and a.edition=v.version
 where r.org=workspace and r.id=pid and r.current_version=edition_no
   and not a.withdrawn and (a.expires is null or a.expires>=current_date)
   and ((a.publisher=workspace and a.client=any(private.mag_clients(workspace)))
     or (a.client=workspace and public.ditto_magazine(workspace,'inbox') @> jsonb_build_array(jsonb_build_object('id',a.publisher))))
 for update of a,r,v;
 if capability is null then raise exception 'Artwork unavailable or changed. Refresh the proof.';end if;
 perform public.ditto_review(capability,'Approved',person,
   'Manual approval · '||method||' · Recorded by '||coalesce(auth.jwt()->>'email',auth.uid()::text)
   ||case when note='' then '' else chr(10)||note end);
 update private.art_versions set manual_by=auth.uid() where proof=pid and version=edition_no;
 return jsonb_build_object('status','Approved');
end $$;
revoke all on function public.ditto_manual_art(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_manual_art(uuid,text,jsonb) to authenticated;

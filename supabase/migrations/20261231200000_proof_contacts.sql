create table private.proof_contacts (
 relationship uuid not null references public.organization_relationships(id) on delete cascade,
 email text not null check(length(email)<=254 and email ~ '^[^@[:space:],;<>]+@[^@[:space:],;<>]+[.][^@[:space:],;<>]+$'),
 contact_name text not null default '' check(length(contact_name)<=100),
 primary key(relationship,email)
);
alter table private.proof_contacts enable row level security;
revoke all on private.proof_contacts from public,anon,authenticated;

-- Resolve the recipient company from the actual proof, never a supplied company name.
create function public.ditto_proof_contacts(workspace uuid, review uuid, op text default 'list', details jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 rid uuid; cid uuid; company text; address text:=lower(trim(details->>'email'));
begin
 if not coalesce(private.is_org_admin(workspace),false) or not exists(
   select from private.workspace_tools where org=workspace and options @> '{"proofs":true}'
 ) then raise exception 'Proof access required';end if;
 with recursive folder as (
   select f.id,f.parent from private.art_reviews a join private.work_folders f on f.id=a.project_folder
   where a.id=review and a.org=workspace and f.org=workspace
   union all
   select f.id,f.parent from private.work_folders f join folder s on f.id=s.parent where f.org=workspace
 ), eligible as (
   select pc.relationship from folder f join private.project_clients pc on pc.project=f.id
   where f.parent is null and private.project_document_access(workspace::text||'/'||f.id::text)
   union
   select r.id from private.mag_ads ma join private.art_reviews a on a.id=ma.proof and a.org=ma.publisher
   join public.organization_relationships r on r.managing_organization_id=ma.publisher and r.client_organization_id=ma.client
   where ma.proof=review and ma.publisher=workspace and a.project_folder is null and ma.category='Advertisement' and r.status='active'
 )
 select r.id,c.id,c.name into rid,cid,company from eligible e
 join public.organization_relationships r on r.id=e.relationship
 join public.organizations c on c.id=r.client_organization_id
 join public.organization_access_grants g on g.relationship_id=r.id
 where r.managing_organization_id=workspace and r.status='active' and g.user_id=auth.uid() and g.can_view
 and (select count(*) from eligible)=1;
 if op<>'list' then
   if rid is null or rid is distinct from (details->>'relationship')::uuid then
     raise exception 'Client changed. Reopen the proof.';end if;
   if op='save' then
     insert into private.proof_contacts(relationship,email,contact_name)
     values(rid,address,trim(coalesce(details->>'name','')))
     on conflict(relationship,email) do update set contact_name=excluded.contact_name;
   elsif op='remove' then
     delete from private.proof_contacts where relationship=rid and email=address;
   else raise exception 'Invalid action';end if;
 end if;
 if rid is null then return null;end if;
 return jsonb_build_object('relationship',rid,'company',company,'contacts',(
   with candidates as (
     select email,contact_name as name,true as saved from private.proof_contacts where relationship=rid
     union all
     select lower(trim(email)),'',false from private.publisher_contacts where publisher=workspace and client=cid
     union all
     select lower(trim(p.email)),coalesce(p.full_name,''),false from public.organization_members m
     join public.profiles p on p.id=m.user_id where m.organization_id=cid and m.role in ('admin','owner')
   ), unique_contacts as (
     select distinct on (email) email,name,saved from candidates where length(email)<=254
     and email ~ '^[^@[:space:],;<>]+@[^@[:space:],;<>]+[.][^@[:space:],;<>]+$'
     order by email,saved desc,name desc
   )
   select coalesce(jsonb_agg(to_jsonb(u) order by lower(u.name),u.email),'[]') from unique_contacts u
 ));
end $$;
revoke all on function public.ditto_proof_contacts(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_proof_contacts(uuid,uuid,text,jsonb) to authenticated;

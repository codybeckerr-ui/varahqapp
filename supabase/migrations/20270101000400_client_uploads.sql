-- Share a write-only URL scoped to one active agency/client relationship.
create table private.client_upload_links(
 relationship uuid primary key references public.organization_relationships(id) on delete cascade,
 agency uuid not null references public.organizations(id) on delete cascade,
 client uuid not null references public.organizations(id) on delete cascade,
 token uuid unique default gen_random_uuid(),
 check(client<>agency)
);
create table private.client_uploads(
 id uuid primary key default gen_random_uuid(),
 relationship uuid not null,
 agency uuid not null references public.organizations(id) on delete cascade,
 client uuid not null references public.organizations(id) on delete cascade,
 created timestamptz not null default now(),
 contact text not null, email text not null, note text not null,
 files jsonb not null, bytes int not null
);
create index on private.client_uploads(client,relationship,created);
revoke all on private.client_upload_links,private.client_uploads from public,anon,authenticated;

create function public.client_upload_box(client_id uuid, relationship_id uuid default null,
 action text default 'list', entry uuid default null, file_index int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid; share uuid; result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if relationship_id is not null then
  select r.managing_organization_id into owner_id
  from public.organization_relationships r
  join public.organization_access_grants g on g.relationship_id=r.id and g.user_id=auth.uid()
  where r.id=client_upload_box.relationship_id and r.client_organization_id=client_id and r.status='active'
   and g.can_view and g.can_manage_brand and private.is_org_admin(r.managing_organization_id);
  if owner_id is null then raise exception 'Client access required'; end if;
  if action='create' then
   insert into private.client_upload_links as l(relationship,agency,client) values(relationship_id,owner_id,client_id)
   on conflict(relationship) do update set token=coalesce(l.token,gen_random_uuid())
   where l.agency=owner_id and l.client=client_id;
  elsif action in ('rotate','disable') then
   update private.client_upload_links set token=case when action='rotate' then gen_random_uuid() end
    where relationship=relationship_id and agency=owner_id and client=client_id;
  end if;
  select token into share from private.client_upload_links
   where relationship=relationship_id and client=client_id and agency=owner_id;
 elsif not coalesce(private.is_org_admin(client_id),false) or action not in ('list','download','remove') then
  raise exception 'Client access required';
 end if;
 if action='download' then
  select u.files->file_index into result from private.client_uploads u
   where u.client=client_id and u.id=entry and file_index>=0
    and (relationship_id is null or (u.relationship=relationship_id and u.agency=owner_id));
  if result is null then raise exception 'File unavailable';end if;
  return result;
 elsif action='remove' then
  delete from private.client_uploads u where u.id=entry and u.client=client_id
    and (relationship_id is null or (u.relationship=relationship_id and u.agency=owner_id));
 elsif action not in ('list','create','rotate','disable') then raise exception 'Invalid action';
 end if;
 select jsonb_agg(jsonb_build_object('id',u.id,'created',u.created,'contact',u.contact,'email',u.email,'note',u.note,
  'names',(select jsonb_agg(f->>'name' order by ord) from jsonb_array_elements(u.files) with ordinality a(f,ord))) order by u.created desc)
 into result from private.client_uploads u where u.client=client_id
 and (relationship_id is null or (u.relationship=relationship_id and u.agency=owner_id));
 return jsonb_build_object('token',share,'items',coalesce(result,'[]'::jsonb));
end $$;
revoke all on function public.client_upload_box(uuid,uuid,text,uuid,int) from public,anon;
grant execute on function public.client_upload_box(uuid,uuid,text,uuid,int) to authenticated;

create function public.client_upload_submit(link uuid, submission jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 target uuid; workspace uuid; rel uuid; label text; agency_name text; item jsonb; raw bytea; total int:=0;
 sender text:=btrim(submission->>'contact');
 address text:=btrim(submission->>'email');
 message text:=coalesce(submission->>'note','');
begin
 select l.client,l.agency,l.relationship,c.name,a.name into target,workspace,rel,label,agency_name
 from private.client_upload_links l join public.organization_relationships r
 on r.id=l.relationship and r.client_organization_id=l.client and r.managing_organization_id=l.agency
 join public.organizations c on c.id=l.client join public.organizations a on a.id=l.agency
 where l.token=link and r.status='active' and a.organization_type='partner';
 if target is null then raise exception 'This link is unavailable.';end if;
 if submission is null then return jsonb_build_object('client',label,'agency',agency_name);end if;
 if octet_length(submission::text)>14000000
 or jsonb_typeof(submission->'contact') is distinct from 'string'
 or jsonb_typeof(submission->'email') is distinct from 'string'
 or coalesce(length(sender),0) not between 1 and 100 or address is null or length(address)>254
 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(message)>1000
 or jsonb_typeof(submission->'files') is distinct from 'array' or jsonb_array_length(submission->'files') not between 1 and 10
 then raise exception 'Check the contact details and file limits.';end if;
 for item in select value from jsonb_array_elements(submission->'files') loop
   if jsonb_typeof(item->'name') is distinct from 'string' or length(item->>'name')>200
   or item->>'name' ~ '[[:cntrl:]/\\]' or item->>'name' !~* '^.+[.](pdf|png|jpg|jpeg|ai|eps)$'
   or item->>'data' ~ '[[:space:]]' or jsonb_typeof(item->'data') is distinct from 'string' then raise exception 'Unsupported file.';end if;
   raw:=decode(item->>'data','base64');
   if not (case when item->>'name' ~* '[.]png$' then substring(raw,1,8)=decode('89504e470d0a1a0a','hex')
      when item->>'name' ~* '[.]jpe?g$' then substring(raw,1,3)=decode('ffd8ff','hex')
      when item->>'name' ~* '[.]pdf$' then substring(raw,1,5)=convert_to('%PDF-','UTF8')
      else substring(raw,1,5)=convert_to('%PDF-','UTF8') or substring(raw,1,4)=convert_to('%!PS','UTF8') end)
   then raise exception 'Check the artwork file format.';end if;
   total:=total+octet_length(raw);
 end loop;
 if total>10485760 then raise exception 'Use up to 10 MB per submission.';end if;
 perform 1 from private.client_upload_links l join public.organization_relationships r on r.id=l.relationship
 where l.token=link and l.relationship=rel and l.client=target and l.agency=workspace
 and r.client_organization_id=target and r.managing_organization_id=workspace and r.status='active'
 for update of l for share of r;
 if not found then raise exception 'This link is unavailable.';end if;
 if (select count(*)>=500 or count(*) filter(where created>now()-interval '1 hour')>=50
    or coalesce(sum(bytes),0)+total>262144000 from private.client_uploads
    where relationship=rel and client=target and agency=workspace)
 then raise exception 'Upload inbox full. Please contact the recipient.';end if;
 insert into private.client_uploads(relationship,agency,client,contact,email,note,files,bytes)
 select rel,workspace,target,sender,address,message,
 jsonb_agg(jsonb_build_object('name',f->>'name','data',f->>'data') order by ord),total
 from jsonb_array_elements(submission->'files') with ordinality a(f,ord);
 return '"received"'::jsonb;
end $$;
revoke all on function public.client_upload_submit(uuid,jsonb) from public;
grant execute on function public.client_upload_submit(uuid,jsonb) to anon,authenticated;

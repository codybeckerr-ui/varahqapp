create table private.quick_links(
 agency uuid primary key references public.organizations on delete cascade,
 token uuid unique not null default gen_random_uuid()
);
create table private.quick_submissions(
 id uuid primary key default gen_random_uuid(),
 agency uuid not null references private.quick_links on delete cascade,
 created timestamptz not null default now(),
 company text not null, contact text not null, email text not null, note text not null,
 files jsonb not null, bytes int not null
);
create index on private.quick_submissions(agency,created);
revoke all on private.quick_links,private.quick_submissions from public,anon,authenticated;

insert into private.quick_links(agency)
 select id from public.organizations where id='103bfc08-181f-421d-ad78-1be52342452a' and organization_type='partner';

create function public.quick_submit(link uuid, submission jsonb default null)
returns text language plpgsql security definer set search_path='' as $$
declare
 target uuid; label text; item jsonb; raw bytea; total int:=0;
 company_name text:=btrim(submission->>'company');
 sender text:=btrim(submission->>'contact');
 address text:=btrim(submission->>'email');
 message text:=coalesce(submission->>'note','');
begin
 select l.agency,o.name into target,label from private.quick_links l join public.organizations o on o.id=l.agency
 where l.token=link and o.organization_type='partner';
 if target is null then raise exception 'This link is unavailable.';end if;
 if submission is null then return label;end if;
 if octet_length(submission::text)>14000000 or coalesce(length(company_name),0) not between 1 and 120
 or coalesce(length(sender),0) not between 1 and 100 or address is null or length(address)>254
 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(message)>1000
 or jsonb_typeof(submission->'files') is distinct from 'array' or jsonb_array_length(submission->'files')>10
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
 perform 1 from private.quick_links where token=link and agency=target for update;
 if not found then raise exception 'This link is unavailable.';end if;
 if (select count(*)>=500 or count(*) filter(where created>now()-interval '1 hour')>=50
     or coalesce(sum(bytes),0)+total>262144000 from private.quick_submissions where agency=target)
 then raise exception 'Upload inbox full. Please contact the recipient.';end if;
 insert into private.quick_submissions(agency,company,contact,email,note,files,bytes)
 select target,company_name,sender,address,message,
 coalesce(jsonb_agg(jsonb_build_object('name',f->>'name','data',f->>'data')),'[]'),total
 from jsonb_array_elements(submission->'files') f;
 return 'received';
end $$;
revoke all on function public.quick_submit(uuid,jsonb) from public;
grant execute on function public.quick_submit(uuid,jsonb) to anon,authenticated;

create function public.quick_inbox(workspace uuid, action text default 'list', entry uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(private.is_org_admin(workspace),false)
 or not exists(select from private.quick_links where agency=workspace) then raise exception 'Agency admin required';end if;
 if action='rotate' then update private.quick_links set token=gen_random_uuid() where agency=workspace;
 elsif action='delete' then delete from private.quick_submissions where agency=workspace and id=entry;
 elsif action='files' then
  select files into result from private.quick_submissions where agency=workspace and id=entry;
  if result is null then raise exception 'Submission unavailable';end if;
  return result;
 elsif action<>'list' then raise exception 'Unknown action';end if;
 return jsonb_build_object('token',(select token from private.quick_links where agency=workspace),
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'company',company,'contact',contact,'email',email,
 'note',note,'created',created,'names',jsonb_path_query_array(files,'$[*].name')) order by created desc)
 from private.quick_submissions where agency=workspace),'[]'));
end $$;
revoke all on function public.quick_inbox(uuid,text,uuid) from public,anon;
grant execute on function public.quick_inbox(uuid,text,uuid) to authenticated;

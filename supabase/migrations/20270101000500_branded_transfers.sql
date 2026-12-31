-- Resolve each color independently. Legacy untouched defaults are not overrides.
create function private.workspace_palette(workspace uuid, customer uuid default null)
returns jsonb language plpgsql stable set search_path='' as $$
declare a public.organizations; c public.organizations;
begin
 select * into a from public.organizations where id=workspace;
 if a.organization_type='company' and customer is null then
  select * into c from public.organizations where id=workspace;
  select * into a from public.organizations where id=(
    select (array_agg(distinct managing_organization_id))[1] from public.organization_relationships
    where client_organization_id=workspace and status='active' having count(distinct managing_organization_id)=1);
 elsif customer is not null then
  select * into c from public.organizations where id=customer;
 end if;
 return jsonb_build_object(
  'primary',coalesce(case when c.theme_logo_primary is not null or upper(c.primary_color)<>'#0F2D24' then c.primary_color end,
   case when a.theme_logo_primary is not null or upper(a.primary_color)<>'#0F2D24' then a.primary_color end,'#334155'),
  'secondary',coalesce(case when c.theme_logo_secondary is not null or upper(c.secondary_color)<>'#7A9B87' then c.secondary_color end,
   case when a.theme_logo_secondary is not null or upper(a.secondary_color)<>'#7A9B87' then a.secondary_color end,
   case when upper(c.primary_color)<>'#0F2D24' then c.primary_color end,
   case when upper(a.primary_color)<>'#0F2D24' then a.primary_color end,'#64748B'),
  'background',coalesce(case when upper(c.background_color)<>'#E8E7E1' then c.background_color end,
   case when upper(a.background_color)<>'#E8E7E1' then a.background_color end,'#F5F6F8'));
end $$;
revoke all on function private.workspace_palette(uuid,uuid) from public,anon,authenticated;

create function public.parent_palette(workspace uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select private.workspace_palette((array_agg(distinct r.managing_organization_id))[1])
 from public.organization_relationships r
 where r.client_organization_id=workspace and r.status='active'
 and exists(select from public.organization_members m where m.organization_id=workspace and m.user_id=auth.uid())
 having count(distinct r.managing_organization_id)=1
$$;
revoke all on function public.parent_palette(uuid) from public,anon;
grant execute on function public.parent_palette(uuid) to authenticated;

create function public.upload_info(link uuid, client_mode boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare info jsonb; org uuid; customer uuid;
begin
 if client_mode then
  info:=public.client_upload_submit(link);
  select agency,client into org,customer from private.client_upload_links where token=link;
 else
  info:=jsonb_build_object('agency',public.quick_submit(link));
  select agency into org from private.quick_links where token=link;
 end if;
 if org is null then raise exception 'This link is unavailable.';end if;
 return info||jsonb_build_object('palette',private.workspace_palette(org,customer));
end $$;
revoke all on function public.upload_info(uuid,boolean) from public;
grant execute on function public.upload_info(uuid,boolean) to anon,authenticated;

create function private.review_palette(workspace uuid, review_id uuid) returns jsonb
language sql stable set search_path='' as $$
 with recursive folders as (
  select f.id,f.parent from private.art_reviews a join private.work_folders f on f.id=a.project_folder and f.org=a.org
   where a.id=review_id and a.org=workspace
  union
  select f.id,f.parent from private.work_folders f join folders s on f.id=s.parent where f.org=workspace
 ), clients as (
  select r.client_organization_id as id from public.organization_relationships r
  where r.managing_organization_id=workspace and r.status='active' and (
    exists(select from private.mag_ads m where m.proof=review_id and m.publisher=workspace and m.client=r.client_organization_id and m.category='Advertisement')
    or exists(select from folders f join private.project_clients pc on pc.project=f.id where pc.relationship=r.id and f.parent is null))
 )
 select private.workspace_palette(workspace,case when count(distinct id)=1 then (array_agg(id))[1] end) from clients
$$;
revoke all on function private.review_palette(uuid,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.ditto_review(link uuid, decision text DEFAULT NULL::text, person text DEFAULT NULL::text, note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 r private.art_reviews; v private.art_versions; company text;
begin
 select a.* into r from private.art_reviews a join private.art_versions b on b.proof=a.id where b.token=link for update of a;
 select * into v from private.art_versions where proof=r.id and version=r.current_version;
 if r.id is null or v.token is distinct from link or v.status<>'Awaiting review' or v.expires<=now()
   or not exists(select from private.workspace_tools where org=r.org and options @> '{"proofs":true}') then
   raise exception 'This review link is no longer active.';end if;
 if decision is null then
   select name into company from public.organizations where id=r.org;
   return jsonb_build_object('company',company,'palette',private.review_palette(r.org,r.id),'title',r.title,'version',v.version,'images',coalesce(v.images,private.issue_images(v.source_art)));
 end if;
 if decision not in ('Approved','Changes requested') or length(btrim(coalesce(person,''))) not between 1 and 100
   or length(coalesce(note,''))>3000 or (decision='Changes requested' and btrim(coalesce(note,''))='') then raise exception 'Check your name and feedback.';end if;
 update private.art_versions set status=decision,reviewer=btrim(person),feedback=btrim(note),decided_at=now()
 where proof=r.id and version=v.version;
 return jsonb_build_object('status',decision);
end $function$
;
CREATE OR REPLACE FUNCTION public.quick_submit(link uuid, submission jsonb DEFAULT NULL::jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if pg_column_size(submission)>14000000 or coalesce(length(company_name),0) not between 1 and 120
 or coalesce(length(sender),0) not between 1 and 100 or address is null or length(address)>254
 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(message)>1000
 or jsonb_typeof(submission->'files') is distinct from 'array' or jsonb_array_length(submission->'files')>10
 then raise exception 'Check the contact details and file limits.';end if;
 for item in select value from jsonb_array_elements(submission->'files') loop
   if jsonb_typeof(item->'name') is distinct from 'string' or length(item->>'name')>200
   or item->>'name' ~ '[[:cntrl:]/\\]' or item->>'name' !~* '^.+[.](pdf|png|jpg|jpeg|ai|eps)$'
   or jsonb_typeof(item->'data') is distinct from 'string' then raise exception 'Unsupported file.';end if;
   raw:=decode(item->>'data','base64');
   if octet_length(item->>'data')<>4*((octet_length(raw)+2)/3) then raise exception 'Check the artwork file format.';end if;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.client_upload_submit(link uuid, submission jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if pg_column_size(submission)>14000000
 or jsonb_typeof(submission->'contact') is distinct from 'string'
 or jsonb_typeof(submission->'email') is distinct from 'string'
 or coalesce(length(sender),0) not between 1 and 100 or address is null or length(address)>254
 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(message)>1000
 or jsonb_typeof(submission->'files') is distinct from 'array' or jsonb_array_length(submission->'files') not between 1 and 10
 then raise exception 'Check the contact details and file limits.';end if;
 for item in select value from jsonb_array_elements(submission->'files') loop
   if jsonb_typeof(item->'name') is distinct from 'string' or length(item->>'name')>200
   or item->>'name' ~ '[[:cntrl:]/\\]' or item->>'name' !~* '^.+[.](pdf|png|jpg|jpeg|ai|eps)$'
   or jsonb_typeof(item->'data') is distinct from 'string' then raise exception 'Unsupported file.';end if;
   raw:=decode(item->>'data','base64');
   if octet_length(item->>'data')<>4*((octet_length(raw)+2)/3) then raise exception 'Check the artwork file format.';end if;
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
end $function$
;-- Store individually bounded pieces so a large file never has to be parsed,
-- written or returned as a single request. Only metadata is finalized.
create table private.upload_batches(
 id uuid primary key, link_id uuid not null, client_mode boolean not null,
 created timestamptz not null default now(),
 client_entry uuid unique references private.client_uploads(id) on delete cascade,
 agency_entry uuid unique references private.quick_submissions(id) on delete cascade
);
create index on private.upload_batches(link_id,created);
create table private.upload_pieces(
 batch_id uuid references private.upload_batches(id) on delete cascade,
 file_no int, piece int, bytes int not null, signature bytea not null, body bytea not null,
 primary key(batch_id,file_no,piece)
);
alter table private.upload_pieces alter column body set storage external;
revoke all on private.upload_batches,private.upload_pieces from public,anon,authenticated;
select cron.schedule('expire-upload-parts','*/15 * * * *',
 $$delete from private.upload_batches where created<now()-interval '1 hour' and client_entry is null and agency_entry is null$$);

create function public.upload_part(link uuid,client_mode boolean,transfer uuid,file_index int,part int,chunk text)
returns text language plpgsql security definer set search_path='' as $$
declare raw bytea; used bigint; b private.upload_batches;
begin
 if transfer is null or client_mode is null or file_index is null or file_index not between 0 and 9
 or part is null or part not between 0 and 53 or chunk is null or octet_length(chunk) not between 4 and 262144
 then raise exception 'Invalid file transfer.';end if;
 perform public.upload_info(link,client_mode);
 raw:=decode(chunk,'base64');
 if octet_length(raw) not between 1 and 196608 then raise exception 'Invalid file transfer.';end if;
 perform pg_advisory_xact_lock(hashtextextended(link::text,0));
 select * into b from private.upload_batches where id=transfer for update;
 if found then
  if b.link_id<>link or b.client_mode<>client_mode then raise exception 'Invalid file transfer.';end if;
  if b.agency_entry is not null or b.client_entry is not null then return 'received';end if;
 else
  if (select count(*)>=50 from private.upload_batches where link_id=link and client_entry is null and agency_entry is null)
  then raise exception 'Too many unfinished uploads. Try again later.';end if;
  insert into private.upload_batches(id,link_id,client_mode) values(transfer,link,client_mode);
 end if;
 select sum(p.bytes) into used from private.upload_pieces p join private.upload_batches t on t.id=p.batch_id
 where t.link_id=link and t.client_entry is null and t.agency_entry is null;
 if used>52428800 then raise exception 'Too many unfinished uploads. Try again later.';end if;
 insert into private.upload_pieces values(transfer,file_index,part,octet_length(raw),substring(raw,1,8),raw)
 on conflict do nothing;
 return 'continue';
end $$;
revoke all on function public.upload_part(uuid,boolean,uuid,int,int,text) from public;
grant execute on function public.upload_part(uuid,boolean,uuid,int,int,text) to anon,authenticated;

create function public.finish_upload(link uuid,client_mode boolean,transfer uuid,submission jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
 target uuid; workspace uuid; rel uuid; item jsonb; raw bytea; total int:=0;
 company_name text:=btrim(submission->>'company');
 sender text:=btrim(submission->>'contact');
 address text:=btrim(submission->>'email');
 message text:=coalesce(submission->>'note','');
 saved uuid; b private.upload_batches; idx int:=0; n int; size int; last_part int; manifest jsonb:='[]';
begin
 if client_mode is null or transfer is null or submission is null then raise exception 'Invalid file transfer.';end if;
 perform public.upload_info(link,client_mode);
 if client_mode then
  select l.agency,l.client,l.relationship into workspace,target,rel from private.client_upload_links l
   join public.organization_relationships r on r.id=l.relationship and r.managing_organization_id=l.agency
    and r.client_organization_id=l.client and r.status='active' where l.token=link for update of l for share of r;
 else
  select agency into workspace from private.quick_links where token=link for update;
 end if;
 if workspace is null then raise exception 'This link is unavailable.';end if;
 select * into b from private.upload_batches where id=transfer and link_id=link and upload_batches.client_mode=$2 for update;
 if not found then raise exception 'Incomplete upload. Please retry.';end if;
 if b.client_entry is not null or b.agency_entry is not null then return 'received';end if;
 if pg_column_size(submission)>50000 or (not client_mode and coalesce(length(company_name),0) not between 1 and 120)
 or coalesce(length(sender),0) not between 1 and 100 or address is null or length(address)>254
 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(message)>1000
 or jsonb_typeof(submission->'files') is distinct from 'array' or jsonb_array_length(submission->'files') not between 1 and 10
 then raise exception 'Check the contact details and file limits.';end if;
 for item in select value from jsonb_array_elements(submission->'files') loop
   if jsonb_typeof(item->'name') is distinct from 'string' or length(item->>'name')>200
   or item->>'name' ~ '[[:cntrl:]/\\]' or item->>'name' !~* '^.+[.](pdf|png|jpg|jpeg|ai|eps)$'
   then raise exception 'Unsupported file.';end if;
   select count(*),sum(bytes),max(piece) into n,size,last_part from private.upload_pieces where batch_id=transfer and file_no=idx;
   if n=0 or n<>last_part+1 or size::text is distinct from item->>'size' then raise exception 'Incomplete upload. Please retry.';end if;
   select signature into raw from private.upload_pieces where batch_id=transfer and file_no=idx and piece=0;
   if not (case when item->>'name' ~* '[.]png$' then substring(raw,1,8)=decode('89504e470d0a1a0a','hex')
      when item->>'name' ~* '[.]jpe?g$' then substring(raw,1,3)=decode('ffd8ff','hex')
      when item->>'name' ~* '[.]pdf$' then substring(raw,1,5)=convert_to('%PDF-','UTF8')
      else substring(raw,1,5)=convert_to('%PDF-','UTF8') or substring(raw,1,4)=convert_to('%!PS','UTF8') end)
   then raise exception 'Check the artwork file format.';end if;

   total:=total+size;
   manifest:=manifest||jsonb_build_array(jsonb_build_object('name',item->>'name','parts',n,'size',size));
   idx:=idx+1;
 end loop;
 if total>10485760 or exists(select from private.upload_pieces where batch_id=transfer and file_no>=idx)
 then raise exception 'Use up to 10 MB per submission.';end if;
 if client_mode then
  if (select count(*)>=500 or count(*) filter(where created>now()-interval '1 hour')>=50 or coalesce(sum(bytes),0)+total>262144000
    from private.client_uploads where relationship=rel and client=target and agency=workspace)
  then raise exception 'Upload inbox full. Please contact the recipient.';end if;
  insert into private.client_uploads(relationship,agency,client,contact,email,note,files,bytes)
  values(rel,workspace,target,sender,address,message,manifest,total) returning id into saved;
  update private.upload_batches set client_entry=saved where id=transfer;
 else
  if (select count(*)>=500 or count(*) filter(where created>now()-interval '1 hour')>=50 or coalesce(sum(bytes),0)+total>262144000
    from private.quick_submissions where agency=workspace)
  then raise exception 'Upload inbox full. Please contact the recipient.';end if;
  insert into private.quick_submissions(agency,company,contact,email,note,files,bytes)
  values(workspace,company_name,sender,address,message,manifest,total) returning id into saved;
  update private.upload_batches set agency_entry=saved where id=transfer;
 end if;
 return 'received';
end $$;
revoke all on function public.finish_upload(uuid,boolean,uuid,jsonb) from public;
grant execute on function public.finish_upload(uuid,boolean,uuid,jsonb) to anon,authenticated;

create function public.read_upload_part(workspace uuid,relationship_id uuid,client_mode boolean,entry uuid,file_index int,part int)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if client_mode then
   perform public.client_upload_box(workspace,relationship_id,'download',entry,file_index);
 else
   perform public.quick_inbox(workspace,'files',entry);
 end if;
 select replace(encode(p.body,'base64'),chr(10),'') into result from private.upload_batches b
 join private.upload_pieces p on p.batch_id=b.id where p.file_no=file_index and p.piece=part
 and (case when $3 then b.client_entry else b.agency_entry end)=entry;
 if result is null then raise exception 'File unavailable';end if;
 return result;
end $$;
revoke all on function public.read_upload_part(uuid,uuid,boolean,uuid,int,int) from public,anon;
grant execute on function public.read_upload_part(uuid,uuid,boolean,uuid,int,int) to authenticated;


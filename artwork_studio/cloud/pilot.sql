-- REVIEW ONLY: not an active migration. Apply on a disposable database first.
-- Existing Ditto tables, policies, presets, functions and PIOT are unchanged.
begin;
create table private.artwork_pilot_workspaces (
  org uuid primary key references public.organizations(id) on delete cascade,
  enabled boolean not null default false,
  paused boolean not null default true
);
create table private.artwork_pilot_workers (
  org uuid references private.artwork_pilot_workspaces(org) on delete cascade,
  person uuid references auth.users(id) on delete cascade,
  last_seen timestamptz,
  primary key(org,person)
);
create table private.artwork_pilot_jobs (
  id uuid primary key default gen_random_uuid(),
  org uuid not null references private.artwork_pilot_workspaces(org) on delete cascade,
  filename text not null, service text not null check(service in ('preflight','bleed','vectorize')),
  options jsonb not null, source bytea not null, input_hash text not null,
  request_key text not null, status text not null default 'queued' check(status in ('queued','running','review','ready','failed','blocked','approved')),
  created_at timestamptz not null default now(), attempts integer not null default 0,
  worker uuid, lease uuid, expires timestamptz, report jsonb, error text,
  result bytea, result_hash text, preview bytea,
  unique(org,request_key)
);
alter table private.artwork_pilot_workspaces enable row level security;
alter table private.artwork_pilot_workers enable row level security;
alter table private.artwork_pilot_jobs enable row level security;
revoke all on private.artwork_pilot_workspaces,private.artwork_pilot_workers,private.artwork_pilot_jobs from public,anon,authenticated;

-- Direct workspace admin pilot only; delegated access is deliberately not enabled yet.
create function private.artwork_pilot_admin(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
select auth.uid() is not null and private.is_org_admin(p_org)
  and exists(select 1 from private.artwork_pilot_workspaces where org=p_org and enabled)
$$;
create function private.artwork_pilot_worker(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
select auth.uid() is not null and exists(
  select 1 from private.artwork_pilot_workers w join private.artwork_pilot_workspaces s using(org)
  where w.org=p_org and w.person=auth.uid() and s.enabled)
$$;
create function private.artwork_pilot_summary(j private.artwork_pilot_jobs) returns jsonb
language sql stable set search_path='' as $$
select to_jsonb(j) - array['source','result','preview','lease','worker','expires','request_key']
  || jsonb_build_object('has_preview',(j).preview is not null,'has_output',(j).result is not null)
$$;
revoke all on function private.artwork_pilot_admin(uuid),private.artwork_pilot_worker(uuid),private.artwork_pilot_summary(private.artwork_pilot_jobs) from public,anon,authenticated;

create function public.artwork_pilot_status(p_org uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s private.artwork_pilot_workspaces;
begin
 if not private.artwork_pilot_admin(p_org) then return jsonb_build_object('enabled',false); end if;
 select * into s from private.artwork_pilot_workspaces where org=p_org;
 return jsonb_build_object('enabled',true,'paused',s.paused,'online',exists(select 1 from private.artwork_pilot_workers where org=p_org and last_seen>now()-interval '90 seconds'));
end $$;
create function public.artwork_pilot_pause(p_org uuid,p_paused boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not private.artwork_pilot_admin(p_org) then raise exception 'Artwork Studio unavailable'; end if;
 update private.artwork_pilot_workspaces set paused=p_paused where org=p_org;
 return public.artwork_pilot_status(p_org);
end $$;
create function public.artwork_pilot_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not private.artwork_pilot_admin(p_org) then raise exception 'Artwork Studio unavailable'; end if;
 return coalesce((select jsonb_agg(item order by created_at desc) from
  (select private.artwork_pilot_summary(j) item,j.created_at from private.artwork_pilot_jobs j where org=p_org order by created_at desc limit 100) q),'[]'::jsonb);
end $$;
create function public.artwork_pilot_enqueue(p_org uuid,p_filename text,p_service text,p_options jsonb,p_source text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare raw bytea; fp text; req text; j private.artwork_pilot_jobs;
begin
 if not private.artwork_pilot_admin(p_org) then raise exception 'Artwork Studio unavailable'; end if;
 if p_filename is null or length(p_filename) not between 1 and 180 or p_filename ~ '[[:cntrl:]/\\]' or
    p_service is null or p_service not in ('preflight','bleed','vectorize') or
    jsonb_typeof(p_options) is distinct from 'object' or length(p_options::text)>1024 or
    p_source is null or length(p_source)>6990512 then raise exception 'Invalid artwork request'; end if;
 raw=decode(p_source,'base64');
 if octet_length(raw) not between 1 and 5242880 then raise exception 'File must be 5 MB or smaller'; end if;
 if p_service!='vectorize' and substring(raw from 1 for 5)!=convert_to('%PDF-','UTF8') then raise exception 'Print pilot requires PDF'; end if;
 fp=encode(sha256(raw),'hex');
 req=encode(sha256(convert_to(jsonb_build_array(fp,p_service,p_options,'studio-pilot-1')::text,'UTF8')),'hex');
 -- Serialize capacity decision per organization; duplicate retries are safe.
 perform 1 from private.artwork_pilot_workspaces where org=p_org for update;
 if not private.artwork_pilot_admin(p_org) then raise exception 'Artwork Studio unavailable'; end if;
 select * into j from private.artwork_pilot_jobs where org=p_org and request_key=req;
 if found then return private.artwork_pilot_summary(j); end if;
 if (select count(*) from private.artwork_pilot_jobs where org=p_org)>=50 then raise exception 'Pilot storage limit reached'; end if;
 insert into private.artwork_pilot_jobs(org,filename,service,options,source,input_hash,request_key,status,report)
 values(p_org,p_filename,p_service,p_options,raw,fp,req,
  case when p_service='vectorize' then 'blocked' else 'queued' end,
  case when p_service='vectorize' then jsonb_build_object('reason','VectorCraft adapter not connected; no local application launched.') else null end)
 returning * into j;
 return private.artwork_pilot_summary(j);
end $$;
create function public.artwork_pilot_claim(p_org uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j private.artwork_pilot_jobs; s private.artwork_pilot_workspaces;
begin
 if not private.artwork_pilot_worker(p_org) then raise exception 'Worker not authorized'; end if;
 -- Serialize claims per org; pause does not interrupt a valid active lease.
 select * into s from private.artwork_pilot_workspaces where org=p_org for update;
 if not s.enabled or not private.artwork_pilot_worker(p_org) then raise exception 'Worker not authorized'; end if;
 update private.artwork_pilot_workers set last_seen=now() where org=p_org and person=auth.uid();
 if s.paused then return jsonb_build_object('paused',true); end if;
 update private.artwork_pilot_jobs set status='failed',error='Worker lease expired; review before retry.',lease=null,expires=null
 where org=p_org and status='running' and expires<=now() and attempts>=3;
 if exists(select 1 from private.artwork_pilot_jobs where org=p_org and status='running' and expires>now()) then
  return jsonb_build_object('busy',true);
 end if;
 select * into j from private.artwork_pilot_jobs
 where org=p_org and service in ('preflight','bleed') and attempts<3 and (status='queued' or (status='running' and expires<=now()))
 order by created_at limit 1 for update skip locked;
 if not found then return '{}'::jsonb; end if;
 update private.artwork_pilot_jobs set status='running',worker=auth.uid(),lease=gen_random_uuid(),expires=now()+interval '5 minutes',attempts=attempts+1
 where id=j.id returning * into j;
 return private.artwork_pilot_summary(j)||jsonb_build_object('lease',j.lease,'source_b64',encode(j.source,'base64'));
end $$;
create function public.artwork_pilot_finish(p_org uuid,p_job uuid,p_lease uuid,p_status text,p_report jsonb,p_error text,p_result text,p_preview text) returns boolean
language plpgsql security definer set search_path='' as $$
declare j private.artwork_pilot_jobs; result_bytes bytea; preview_bytes bytea;
begin
 if not private.artwork_pilot_worker(p_org) then raise exception 'Worker not authorized'; end if;
 select * into j from private.artwork_pilot_jobs where id=p_job and org=p_org and worker=auth.uid() and lease=p_lease and status='running' and expires>now() for update;
 if not found then raise exception 'Lease is no longer valid'; end if;
 if p_status is null or p_status not in ('review','ready','failed') or coalesce(length(p_report::text),0)>100000 or coalesce(length(p_error),0)>500 or coalesce(length(p_result),0)>27962028 or coalesce(length(p_preview),0)>2796204 then raise exception 'Invalid result'; end if;
 if p_result is not null then result_bytes=decode(p_result,'base64'); end if;
 if p_preview is not null then preview_bytes=decode(p_preview,'base64'); end if;
 if (result_bytes is not null and (j.service!='bleed' or p_status!='review' or octet_length(result_bytes) not between 5 and 20971520 or substring(result_bytes from 1 for 5)!=convert_to('%PDF-','UTF8'))) or
    (preview_bytes is not null and (octet_length(preview_bytes) not between 8 and 2097152 or substring(preview_bytes from 1 for 8)!=decode('89504e470d0a1a0a','hex'))) or
    (p_status='failed' and (result_bytes is not null or preview_bytes is not null)) or
    (j.service='bleed' and p_status!='failed' and (result_bytes is null or preview_bytes is null or p_status!='review')) then raise exception 'Output failed validation'; end if;
 update private.artwork_pilot_jobs set status=p_status,report=p_report,error=p_error,result=result_bytes,
 result_hash=case when result_bytes is not null then encode(sha256(result_bytes),'hex') else null end,preview=preview_bytes,lease=null,expires=null
 where id=j.id;
 return true;
end $$;
create function public.artwork_pilot_artifact(p_org uuid,p_job uuid,p_kind text) returns text
language plpgsql security definer set search_path='' as $$
declare data bytea;
begin
 if not private.artwork_pilot_admin(p_org) then raise exception 'Artwork Studio unavailable'; end if;
 if p_kind='preview' then select preview into data from private.artwork_pilot_jobs where id=p_job and org=p_org and status in ('review','ready','approved');
 elsif p_kind='result' then select result into data from private.artwork_pilot_jobs where id=p_job and org=p_org and status='approved';
 else raise exception 'Invalid artifact'; end if;
 if data is null then raise exception 'Artifact unavailable'; end if;
 return encode(data,'base64');
end $$;
create function public.artwork_pilot_approve(p_org uuid,p_job uuid,p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not private.artwork_pilot_admin(p_org) then raise exception 'Artwork Studio unavailable'; end if;
 update private.artwork_pilot_jobs set status='approved' where org=p_org and id=p_job and status='review' and result_hash=p_hash and result is not null and preview is not null and case when jsonb_typeof(report->'pages')='array' then jsonb_array_length(report->'pages')=1 else false end;
 if not found then raise exception 'Output changed or unavailable'; end if;
 return true;
end $$;
do $$ declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'artwork_pilot_%'
 loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
commit;
-- Manual sandbox-only enablement: explicitly allow ONE synthetic test workspace,
-- and assign a dedicated non-admin Auth user. Never use a service-role key on Mac.

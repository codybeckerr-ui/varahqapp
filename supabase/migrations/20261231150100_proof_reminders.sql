create table private.reminder_worker (id boolean primary key check(id), digest text not null);
create table private.proof_followups (
 id uuid primary key default gen_random_uuid(),
 proof uuid not null, version int not null,
 recipient text not null, due date not null, deadline date not null,
 issue uuid references private.mag_issues(folder) on delete cascade,
 original_deadline date, details jsonb not null,
 state text not null default 'scheduled', attempts int not null default 0,
 ticket uuid, lease timestamptz, provider_id text, request_id bigint,
 foreign key(proof,version) references private.art_versions(proof,version) on delete cascade,
 unique(proof,version,recipient,due)
);
alter table private.proof_followups enable row level security;
alter table private.reminder_worker enable row level security;
revoke all on private.proof_followups,private.reminder_worker from public,anon,authenticated;

create function public.ditto_followups(workspace uuid,review uuid,edition int,cancel_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if private.is_org_admin($1) is not true or not exists(select from private.art_reviews r where r.org=$1 and r.id=$2) then raise exception 'Admin required';end if;
 if $4 is not null then
  update private.proof_followups set state='cancelled',ticket=null where id=$4 and proof=$2 and version=$3 and state in ('scheduled','queued');
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'recipient',recipient,'due',due,'state',state) order by due),'[]')
 from private.proof_followups where proof=$2 and version=$3 and state<>'cancelled');
end $$;
revoke all on function public.ditto_followups(uuid,uuid,int,uuid) from public,anon;
grant execute on function public.ditto_followups(uuid,uuid,int,uuid) to authenticated;

create function private.followup_active(job private.proof_followups)
returns boolean language sql stable set search_path='' as $$
 select exists(select from private.art_reviews r join private.art_versions v on v.proof=r.id and v.version=r.current_version
 join private.workspace_tools t on t.org=r.org and t.options @> '{"proofs":true}'
 where r.id=job.proof and r.current_version=job.version and v.status='Awaiting review' and v.expires>now()
 and job.deadline >= (now() at time zone 'America/Chicago')::date
 and not exists(select from private.mag_ads a where a.proof=r.id and a.edition=v.version and (a.withdrawn or a.expires<(now() at time zone 'America/Chicago')::date))
 and (job.issue is null or exists(select from private.mag_issues i where i.folder=job.issue and i.deadline is not distinct from job.original_deadline
 and not exists(select from private.publication_preferences p where p.scope=i.folder and p.config->>'stage'='Published'))))
$$;

create function public.ditto_mail_worker(secret text,op text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 j private.proof_followups; d date; n int:=0; issue_id uuid; art_date date; expiry timestamptz;
begin
 if not exists(select from private.reminder_worker where digest=encode(sha256(convert_to($1,'UTF8')),'hex')) then raise exception 'Access denied';end if;
 if op='schedule' then
  select v.expires into expiry from private.art_reviews r join private.art_versions v on v.proof=r.id and r.current_version=v.version
    where r.id=(payload->>'proof')::uuid and r.org=(payload->>'workspace')::uuid and v.version=(payload->>'version')::int
    and v.status='Awaiting review' and v.expires>now();
  if not found then raise exception 'Inactive';end if;
  issue_id:=nullif(payload->>'issue','')::uuid;
  if issue_id is not null then
   select i.deadline into art_date from private.mag_issues i join private.mag_publications p on p.id=i.publication
     where i.folder=issue_id and p.publisher=(payload->>'workspace')::uuid;
   if not found then raise exception 'Unknown issue';end if;
  end if;
  update private.proof_followups set state='cancelled',ticket=null
   where proof=(payload->>'proof')::uuid and version=(payload->>'version')::int and recipient=lower(payload->>'to') and state in ('scheduled','queued');
  for d in select distinct value::date from jsonb_array_elements_text(payload->'dates') loop
   if d<=(now() at time zone 'America/Chicago')::date or d>(payload->>'deadline')::date or ((d+time '09:00') at time zone 'America/Chicago')>=expiry then continue;end if;
   insert into private.proof_followups(proof,version,recipient,due,deadline,issue,original_deadline,details)
    values((payload->>'proof')::uuid,(payload->>'version')::int,lower(payload->>'to'),d,(payload->>'deadline')::date,issue_id,art_date,payload->'details')
    on conflict(proof,version,recipient,due) do update set state='scheduled',attempts=0,details=excluded.details,
     deadline=excluded.deadline,issue=excluded.issue,original_deadline=excluded.original_deadline,lease=null,ticket=null
     where private.proof_followups.state='cancelled';
   if found then n:=n+1;end if;
  end loop;
  return to_jsonb(n);
 end if;
 select * into j from private.proof_followups where ticket=(payload->>'ticket')::uuid and lease>now() for update;
 if not found then return null;end if;
 if op='accepted' and j.state='sending' then
   update private.proof_followups set state='sent',ticket=null,provider_id=payload->>'provider' where id=j.id;
   return 'true';
 end if;
 if op<>'claim' or j.state<>'queued' then return null;end if;
 if not private.followup_active(j) then
   update private.proof_followups set state='cancelled',ticket=null where id=j.id;return null;
 end if;
 update private.proof_followups set state='sending' where id=j.id;
 return (select jsonb_build_object('id',j.id,'org',r.org,'to',j.recipient,'details',j.details,'proof',
   jsonb_build_object('title',r.title,'version',v.version,'token',v.token,'expires',v.expires))
   from private.art_reviews r join private.art_versions v on v.proof=r.id where r.id=j.proof and v.version=j.version);
end $$;
revoke all on function public.ditto_mail_worker(text,text,jsonb) from public,authenticated;
grant execute on function public.ditto_mail_worker(text,text,jsonb) to anon;

create function private.dispatch_followups() returns int language plpgsql security definer set search_path='' as $$
declare
 local_now timestamp:=now() at time zone 'America/Chicago';
 item uuid; job_key uuid; req bigint; n int:=0;
begin
 delete from private.proof_followups where deadline<local_now::date-30;
 update private.proof_followups j set state='cancelled',ticket=null where state in ('scheduled','queued','sending')
   and not private.followup_active(j) and (state<>'sending' or lease<now());
 update private.proof_followups set state='failed',ticket=null where state in ('queued','sending') and lease<now() and attempts>=3;
 if local_now::time not between time '09:00' and time '16:59' then return 0;end if;
 for item in select distinct on(proof,version,recipient) id from private.proof_followups
  where due<=local_now::date and (state='scheduled' or (state in ('queued','sending') and lease<now())) and attempts<3
  order by proof,version,recipient,due desc limit 5 loop
  job_key:=gen_random_uuid();
  update private.proof_followups set state='queued',ticket=job_key,lease=now()+interval '12 minutes',attempts=attempts+1
    where id=item and (state='scheduled' or (state in ('queued','sending') and lease<now()));
  if not found then continue;end if;
  update private.proof_followups j set state='cancelled',ticket=null from private.proof_followups k
    where k.id=item and (j.proof,j.version,j.recipient)=(k.proof,k.version,k.recipient) and j.due<k.due and j.state='scheduled';
  select net.http_post(url:='https://dittosuite.com/api/approval',body:=jsonb_build_object('dispatch',job_key),timeout_milliseconds:=30000) into req;
  update private.proof_followups set request_id=req where id=item;n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function private.dispatch_followups(),private.followup_active(private.proof_followups) from public,anon,authenticated;
select cron.schedule('ditto-proof-reminders','*/5 * * * *','select private.dispatch_followups()');

-- The last valid instant is the end of the seventh Central calendar day.
create function private.proof_end(d date) returns timestamptz
language sql stable strict set search_path='' as $$
 select ((d+8)::timestamp at time zone 'America/Chicago') - interval '1 second'
$$;
revoke all on function private.proof_end(date) from public,anon,authenticated;

-- Match issue Proofing, including revisions whose earlier edition was placed.
create view private.proof_issue_dates as
 select distinct r.id proof,i.folder,i.deadline
 from private.art_reviews r join private.mag_ads a on a.proof=r.id and a.publisher=r.org
 join private.work_folders f on f.org=r.org
 join private.mag_issues i on i.folder=f.id
 where a.info->>'sourceIssue'=i.folder::text
 or exists(select from private.issue_layouts l where l.workspace=r.org and l.folder=i.folder and 'ad:'||a.id=any(l.sequence))
 or exists(select from private.mag_bookings b join private.mag_sizes s on s.id=b.spec where b.ad=a.id and s.folder=i.folder);
revoke all on private.proof_issue_dates from public,anon,authenticated;

create function private.sync_proof_end() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid; fid uuid;
begin
 if tg_table_name='mag_ads' then
   pid:=new.proof;
   if pid is null then return new;end if;
 else
   fid:=new.folder;
 end if;
 with dates as (
   select d.proof,max(d.deadline) due from private.proof_issue_dates d
   where (d.proof=pid or d.proof in (select x.proof from private.proof_issue_dates x where x.folder=fid))
   group by d.proof
 )
 update private.art_versions v set expires=coalesce(private.proof_end(d.due),v.created_at+interval '30 days')
 from dates d join private.art_reviews r on r.id=d.proof
 where v.proof=r.id and v.version=r.current_version and v.status='Awaiting review' and v.expires>now()
 and (d.due is not null or fid is not null);
 return new;
end $$;
revoke all on function private.sync_proof_end() from public,anon,authenticated;
create trigger sync_issue_deadline after update of deadline on private.mag_issues
 for each row when(old.deadline is distinct from new.deadline) execute function private.sync_proof_end();
create trigger sync_ad_deadline after insert or update of info,proof,edition on private.mag_ads
 for each row when(new.proof is not null) execute function private.sync_proof_end();

-- A specific deadline entered in Email proof can also belong to a standalone project.
create function public.ditto_proof_deadline(workspace uuid,review uuid,edition int,due date)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare result timestamptz;
begin
 if auth.uid() is null or not (coalesce(private.is_org_admin(workspace),false)
   or coalesce(private.has_delegated_org_capability(workspace,'brand'),false))
   or not exists(select from private.workspace_tools w where w.org=workspace and w.options @> '{"proofs":true}')
   or due is null or not isfinite(due) or private.proof_end(due)<=now() then raise exception 'Check workspace and deadline';end if;
 perform 1 from private.art_reviews r where r.org=workspace and r.id=review and r.current_version=edition for update;
 if not found then raise exception 'Proof changed';end if;
 update private.art_versions v set expires=private.proof_end(due)
 where v.proof=review and v.version=edition and v.status='Awaiting review' and v.expires>now()
 returning v.expires into result;
 if not found then raise exception 'Review is closed';end if;
 return result;
end $$;
revoke all on function public.ditto_proof_deadline(uuid,uuid,int,date) from public,anon;
grant execute on function public.ditto_proof_deadline(uuid,uuid,int,date) to authenticated;

-- Prefer the current issue deadline over older email schedules. Keep tokens intact.
with dates as (
 select r.id,r.current_version,coalesce(
   (select max(d.deadline) from private.proof_issue_dates d where d.proof=r.id),
   (select max(j.deadline) from private.proof_followups j where j.proof=r.id and j.version=r.current_version
    and j.state in ('scheduled','queued','sent') and (j.issue is null or exists(
      select from private.mag_issues i where i.folder=j.issue and i.deadline is not distinct from j.original_deadline)))
 ) due from private.art_reviews r
)
update private.art_versions v set expires=private.proof_end(d.due)
from dates d where v.proof=d.id and v.version=d.current_version and d.due is not null
 and v.status='Awaiting review' and v.expires>now();

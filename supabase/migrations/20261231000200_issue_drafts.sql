-- Keep imported proof artwork separate from approvals. Replacing the booking with
-- approved art takes precedence. Releasing the booking removes its draft.
alter table private.mag_issues add column has_drafts boolean not null default false;
create table private.issue_drafts(
 booking uuid primary key references private.mag_bookings on delete cascade,
 title text not null, filename text not null, source_page integer not null,
 thumb bytea, preview bytea
);
create table private.publisher_contacts(
 publisher uuid not null references public.organizations on delete cascade,
 client uuid not null references public.organizations on delete cascade,
 phone text, address text, email text, primary key(publisher,client)
);
revoke all on private.issue_drafts,private.publisher_contacts from public,anon,authenticated;
create function public.issue_drafts(workspace uuid,issue uuid,placement uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare allowed uuid[];
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true or not exists(
  select from private.mag_issues i join private.mag_publications p on p.id=i.publication
  where i.folder=issue and p.publisher=workspace and i.has_drafts
 ) then raise exception 'Issue unavailable';end if;
 allowed:=private.mag_clients(workspace);
 return (select coalesce(jsonb_object_agg(b.id,case when placement is null then
   jsonb_build_object('name',d.title,'source',d.source_page,'filename',d.filename,
   'contact',concat_ws(' · ',c.phone,c.email,c.address),
   'thumb','data:image/jpeg;base64,'||replace(encode(d.thumb,'base64'),chr(10),''))
   else to_jsonb(encode(d.preview,'base64')) end),'{}')
 from private.issue_drafts d join private.mag_bookings b on b.id=d.booking
 join private.mag_sizes s on s.id=b.spec
 left join private.publisher_contacts c on c.client=b.client and c.publisher=workspace
 where s.folder=issue and b.client=any(allowed) and b.ad is null and (placement is null or d.booking=placement));
end $$;
revoke all on function public.issue_drafts(uuid,uuid,uuid) from public,anon;
grant execute on function public.issue_drafts(uuid,uuid,uuid) to authenticated;

-- A review exists only after an admin chooses a category or starts approval.
-- Unreviewed files (including older submissions) are read from the original inbox.
create table private.client_upload_reviews (
 submission uuid references private.client_uploads(id) on delete cascade,
 position_no int check(position_no >= 0),
 category text not null check(length(category) between 1 and 80),
 asset_id uuid not null unique default gen_random_uuid(),
 approved_at timestamptz,
 primary key(submission,position_no)
);
revoke all on private.client_upload_reviews from public,anon,authenticated;

create function public.client_library_uploads(client_id uuid, relationship_id uuid default null,
 entry uuid default null, file_index int default null, category text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare box jsonb; result jsonb;
begin
 if entry is not null then
  perform public.client_upload_box(client_id,relationship_id,'download',entry,file_index);
  if category is null or length(trim(category)) not between 1 and 80 or trim(category)='All' then
   raise exception 'Choose a library category.';
  end if;
  insert into private.client_upload_reviews as r(submission,position_no,category)
   values(entry,file_index,trim(category))
   on conflict(submission,position_no) do update set category=excluded.category
   where r.approved_at is null
   returning jsonb_build_object('asset_id',r.asset_id) into result;
  if result is null then raise exception 'Already approved. Refresh the library.'; end if;
  return result;
 end if;
 box:=public.client_upload_box(client_id,relationship_id,'list');
 select jsonb_agg(jsonb_build_object('entry',item->>'id','file_index',n-1,'name',filename,
   'created',item->'created','note',item->'note','category',coalesce(r.category,'Client Uploads'))
   order by seq,n) into result
 from jsonb_array_elements(box->'items') with ordinality i(item,seq)
 cross join lateral jsonb_array_elements_text(item->'names') with ordinality f(filename,n)
 left join private.client_upload_reviews r on r.submission=(item->>'id')::uuid and r.position_no=n-1
 where r.approved_at is null;
 return coalesce(result,'[]'::jsonb);
end $$;
revoke all on function public.client_library_uploads(uuid,uuid,uuid,int,text) from public,anon;
grant execute on function public.client_library_uploads(uuid,uuid,uuid,int,text) to authenticated;

-- Record success atomically with the normal RLS-checked asset insert. Deleting an
-- approved asset later must not cause its inbox original to reappear for review.
create function private.complete_client_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update private.client_upload_reviews r set approved_at=now()
 where r.asset_id=new.id and exists (
  select 1 from private.client_uploads u where u.id=r.submission and u.client=new.organization_id);
 return new;
end $$;
revoke all on function private.complete_client_review() from public,anon,authenticated;
create trigger complete_client_review after insert on public.brand_assets
 for each row when (new.approved) execute function private.complete_client_review();

-- Private records. All calls are scoped by the signed-in user's current grants
-- or by one expiring, single-decision review capability.
create table private.workspace_tools(
 org uuid primary key references public.organizations on delete cascade,
 options jsonb not null
);
create table private.work_folders(
 id uuid primary key default gen_random_uuid(),
 org uuid not null references public.organizations on delete cascade,
 parent uuid references private.work_folders on delete cascade,
 name text not null check(length(name) between 1 and 100)
);
create unique index work_folder_name on private.work_folders(org,parent,lower(name)) nulls not distinct;
create table private.work_files(
 folder uuid references private.work_folders on delete cascade,
 asset uuid references public.brand_assets on delete cascade,
 primary key(folder,asset)
);
create table private.art_reviews(
 id uuid primary key default gen_random_uuid(),
 org uuid not null references public.organizations on delete cascade,
 title text not null check(length(title) between 1 and 140),
 current_version int not null default 1
);
create table private.art_versions(
 proof uuid references private.art_reviews on delete cascade,
 version int not null,
 token uuid not null unique default gen_random_uuid(),
 filename text not null,
 images jsonb not null,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 expires timestamptz not null default now()+interval '30 days',
 status text not null default 'Awaiting review',
 reviewer text, feedback text, decided_at timestamptz,
 primary key(proof,version)
);
revoke all on private.workspace_tools,private.work_folders,private.work_files,private.art_reviews,private.art_versions from public,anon,authenticated;

create function public.ditto_workspace(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 admin boolean:=coalesce(private.is_org_admin(workspace),false);
 brand boolean:=admin or coalesce(private.has_delegated_org_capability(workspace,'brand'),false);
 settings boolean:=admin or coalesce(private.has_delegated_org_capability(workspace,'settings'),false);
 opts jsonb;
 folder_id uuid:=(args->>'folder')::uuid;
 asset_id uuid:=(args->>'asset')::uuid;
 review_id uuid:=(args->>'proof')::uuid;
 label text:=btrim(args->>'name');
 rev int; original text; result_id uuid;
begin
 if auth.uid() is null or not (brand or settings or exists(select from public.organization_members where organization_id=workspace and user_id=auth.uid())
 or coalesce(private.has_delegated_org_capability(workspace,'view'),false)) then raise exception 'Workspace access required'; end if;
 select options into opts from private.workspace_tools where org=workspace;
 opts:=coalesce(opts,'{}');
 if action='options' then return opts; end if;
 if action='configure' and settings then
   if jsonb_typeof(args)<>'object' or exists(select from jsonb_each(args) t where
      case when key='label' then jsonb_typeof(value)<>'string' or length(btrim(args->>'label')) not between 1 and 30
      else key not in ('projects','proofs','reports','requests','approvals','templates','storage','downloads','mylibrary') or jsonb_typeof(value)<>'boolean' end)
   then raise exception 'Check workspace settings';end if;
   insert into private.workspace_tools values(workspace,args) on conflict(org) do update set options=excluded.options;
   return args;
 end if;
 if not brand then raise exception 'Brand manager access required';end if;
 if action in ('folders','create_folder','attach','detach','rename') and opts @> '{"projects":true}' then
   if folder_id is not null and not exists(select from private.work_folders where org=workspace and id=folder_id) then raise exception 'Folder unavailable';end if;
   if action='folders' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'parent',parent,'name',name,'files',
      coalesce((select jsonb_agg(asset) from private.work_files where folder=f.id),'[]')) order by lower(name))
      from private.work_folders f where org=workspace),'[]');
   elsif action='create_folder' then
    insert into private.work_folders(org,parent,name) values(workspace,folder_id,label) returning id into result_id;
    return to_jsonb(result_id);
   elsif action='rename' then
    update private.work_folders set name=label where id=folder_id and org=workspace;
   elsif action='attach' then
    if not exists(select from public.brand_assets where id=asset_id and organization_id=workspace) then raise exception 'File unavailable';end if;
    insert into private.work_files values(folder_id,asset_id) on conflict do nothing;
   else
    delete from private.work_files where folder=folder_id and asset=asset_id;
   end if;
   return '{}';
 end if;
 if not opts @> '{"proofs":true}' then raise exception 'Turn on Proofs in workspace settings';end if;
 if action='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'version',v.version,
    'filename',v.filename,'created',v.created_at,'expires',v.expires,'reviewer',v.reviewer,'feedback',v.feedback,'decided',v.decided_at,
    'status',case when v.status='Awaiting review' and v.expires<=now() then 'Expired' else v.status end,
    'token',case when v.status='Awaiting review' and v.expires>now() and v.version=r.current_version then v.token end)
    order by v.created_at desc,v.version desc) from private.art_reviews r join private.art_versions v on v.proof=r.id
    where r.org=workspace),'[]');
 end if;
 if review_id is not null then
   select current_version into rev from private.art_reviews where id=review_id and org=workspace for update;
   if not found then raise exception 'Proof unavailable';end if;
   if action='preview' then return (select images from private.art_versions where proof=review_id and version=(args->>'version')::int);end if;
   if rev is distinct from (args->>'version')::int then raise exception 'Version changed. Refresh Proofs.';end if;
 end if;
 if action='revoke' and review_id is not null then
   update private.art_versions set status='Revoked' where proof=review_id and version=rev and status='Awaiting review';
   return '{}';
 elsif action='publish' then
   select original_filename into original from public.brand_assets where id=asset_id and organization_id=workspace;
   if original is null or jsonb_typeof(args->'images') is distinct from 'array' or jsonb_array_length(args->'images') not between 1 and 50
      or octet_length((args->'images')::text)>8000000 or exists(select from jsonb_array_elements_text(args->'images') p(img)
      where img is null or left(img,23)<>'data:image/jpeg;base64,') then raise exception 'Select valid proof artwork';end if;
   if review_id is null then
     insert into private.art_reviews(org,title) values(workspace,label) returning id,current_version into review_id,rev;
   else
     update private.art_versions set status='Superseded' where proof=review_id and version=rev and status='Awaiting review';
     update private.art_reviews set current_version=current_version+1 where id=review_id returning current_version into rev;
   end if;
   insert into private.art_versions(proof,version,filename,images,created_by) values(review_id,rev,original,args->'images',auth.uid());
   return to_jsonb(review_id);
 end if;
 raise exception 'Action unavailable';
end $$;
revoke all on function public.ditto_workspace(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_workspace(uuid,text,jsonb) to authenticated;

create function public.ditto_review(link uuid,decision text default null,person text default null,note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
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
   return jsonb_build_object('company',company,'title',r.title,'version',v.version,'images',v.images);
 end if;
 if decision not in ('Approved','Changes requested') or length(btrim(coalesce(person,''))) not between 1 and 100
   or length(coalesce(note,''))>3000 or (decision='Changes requested' and btrim(coalesce(note,''))='') then raise exception 'Check your name and feedback.';end if;
 update private.art_versions set status=decision,reviewer=btrim(person),feedback=btrim(note),decided_at=now()
 where proof=r.id and version=v.version;
 return jsonb_build_object('status',decision);
end $$;
revoke all on function public.ditto_review(uuid,text,text,text) from public;
grant execute on function public.ditto_review(uuid,text,text,text) to anon,authenticated;

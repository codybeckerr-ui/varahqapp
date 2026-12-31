create table private.smart_preferences(
 org uuid primary key references public.organizations on delete cascade,
 config jsonb not null default '{}', serial_no bigint not null default 0
);
create table private.smart_projects(
 folder uuid primary key references private.work_folders on delete cascade,
 details jsonb not null, sample jsonb, created timestamptz not null default now()
);
alter table private.smart_preferences enable row level security;
alter table private.smart_projects enable row level security;
revoke all on private.smart_projects,private.smart_preferences from public,anon,authenticated;

-- Publishers get document access only under designated project roots, never issues.
do $m$
declare src text:=pg_get_functiondef('private.project_document_access(text)'::regprocedure);
begin
 src:=replace(src,$old$and lower(trim(coalesce(o.specialty,'')))<>'magazine publishing'$old$,'');
 src:=replace(src,'where t.parent is null and not exists', $new$where t.parent is null
 and (exists(select from public.organizations o where o.id=t.org and lower(trim(coalesce(o.specialty,'')))<>'magazine publishing')
 or exists(select from private.smart_projects sp where sp.folder=t.id))
 and not exists$new$);
 if src not like '%smart_projects%' or src like '%and lower(trim(coalesce(o.specialty,'''')))<>''magazine publishing''%and t.options%' then raise exception 'Check project access definition';end if;
 execute src;
end $m$;
create function private.check_smart_issue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from private.smart_projects where folder=new.folder) then raise exception 'This folder belongs to a project.';end if;
 return new;
end $$;
revoke all on function private.check_smart_issue() from public,anon,authenticated;
create trigger protect_smart_project before insert or update of folder on private.mag_issues
 for each row execute function private.check_smart_issue();

create function public.ditto_smart_projects(workspace uuid,action text,args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg jsonb; clients jsonb; label text; fid uuid; rel uuid; num text; title text; meta jsonb; seq bigint;
begin
 if auth.uid() is null or private.is_org_admin(workspace) is not true then raise exception 'Agency admin required';end if;
 select t.number_label into label from private.workspace_tools t join public.organizations o on o.id=t.org
 where t.org=workspace and o.organization_type='partner' and t.options @> '{"projects":true}';
 if not found then raise exception 'Enable Projects in agency settings.';end if;
 if action in ('create','settings','forget') then
   insert into private.smart_preferences(org) values(workspace) on conflict do nothing;
   perform from private.smart_preferences where org=workspace for update;
 end if;
 select config into cfg from private.smart_preferences where org=workspace;
 cfg:=coalesce(cfg,'{}');
 if action='settings' then
   if jsonb_typeof(args) is distinct from 'object' or length(args::text)>6000 or args->>'mode' not in ('Assisted','Quick Create','Automatic')
    or length(coalesce(args->>'prefix',''))>30 then raise exception 'Check upload preferences.';end if;
   update private.smart_preferences set config=args where org=workspace;
   return args;
 elsif action='forget' then
   update private.smart_projects sp set sample=null from private.work_folders f where f.org=workspace and sp.folder=f.id;
   return '{}';
 end if;
 select coalesce(jsonb_object_agg(r.id::text,o.name),'{}') into clients
 from public.organization_relationships r join public.organization_access_grants g on g.relationship_id=r.id
 join public.organizations o on o.id=r.client_organization_id
 where r.managing_organization_id=workspace and r.status='active' and g.user_id=auth.uid() and g.can_view;
 if action='list' then
   return jsonb_build_object('config',cfg,'label',label,'clients',clients,'projects',coalesce((
     select jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'number',f.project_number,'client',p.relationship,
       'details',s.details,'sample',case when cfg->>'learn' is distinct from 'off' then s.sample end) order by s.created desc nulls last,f.name)
     from private.work_folders f left join private.project_clients p on p.project=f.id left join private.smart_projects s on s.folder=f.id
     where f.org=workspace and f.parent is null and private.project_document_access(workspace::text||'/'||f.id::text)
   ),'[]'));
 end if;
 if action in ('get','learn','edit') then
   fid:=(args->>'folder')::uuid;
   if not private.project_document_access(workspace::text||'/'||fid::text) then raise exception 'Project unavailable';end if;
   if action='learn' and cfg->>'learn' is distinct from 'off' and jsonb_typeof(args->'sample')='object' and length(args::text)<4000 then
     update private.smart_projects set sample=args->'sample' where folder=fid;
   elsif action='edit' and jsonb_typeof(args->'details')='object' and length(args::text)<12000 then
     update private.smart_projects set details=args->'details' where folder=fid;
   end if;
   return (select jsonb_build_object('details',s.details,'client',clients->>p.relationship::text,'number',f.project_number,'label',label)
      from private.smart_projects s join private.work_folders f on f.id=s.folder left join private.project_clients p on p.project=f.id where s.folder=fid);
 end if;
 if action is distinct from 'create' or cfg is distinct from args->'config' then raise exception 'Preferences changed. Reopen Smart Project Upload.';end if;
 rel:=nullif(args->>'client','')::uuid;
 if rel is not null and not (clients ? rel::text) then raise exception 'Client unavailable';end if;
 meta:=args->'details';
 if jsonb_typeof(meta) is distinct from 'object' or length(meta::text)>11000 then raise exception 'Check project details.';end if;
 title:=btrim(args->>'name');
 num:=nullif(btrim(args->>'number'),'');
 if cfg->>'numbering'='Automatic' and num is null then
   loop
     update private.smart_preferences set serial_no=serial_no+1 where org=workspace returning serial_no into seq;
     num:=coalesce(cfg->>'prefix','')||lpad(seq::text,greatest(5,length(seq::text)),'0');
     exit when not exists(select from private.work_folders where org=workspace and lower(project_number)=lower(num));
   end loop;
 end if;
 if (cfg->>'clientRequired'='on' and rel is null) or (cfg->>'numberRequired'='on' and num is null)
 or (cfg->>'dueRequired'='on' and nullif(meta->>'Deadline','') is null)
 or (cfg->>'qtyRequired'='on' and nullif(meta->>'Quantity','') is null)
 then raise exception 'Fill in the required fields.';end if;
 if num is not null and exists(select from private.work_folders where org=workspace and lower(project_number)=lower(num))
 then raise exception 'Number already used. Choose the existing project or change the number.';end if;
 if exists(select from private.work_folders where org=workspace and parent is null and lower(name)=lower(title)) and num is not null then
   title:=left(title,97-length(num))||' · '||num;
 end if;
 insert into private.work_folders(org,name,project_number) values(workspace,title,num) returning id into fid;
 insert into private.smart_projects(folder,details) values(fid,meta);
 if rel is not null then insert into private.project_clients(project,relationship) values(fid,rel);end if;
 return to_jsonb(fid);
end $$;
revoke all on function public.ditto_smart_projects(uuid,text,jsonb) from public,anon;
grant execute on function public.ditto_smart_projects(uuid,text,jsonb) to authenticated;

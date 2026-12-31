-- Keep the shared folder switch for existing clients. jobs and publishing select
-- the two interfaces. Missing keys preserve pre-upgrade workspace behavior.
do $migration$
declare patched integer:=0; f record; src text; original text; gate text; opt text;
begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('ditto_magazine','ditto_layout','ditto_media','publication_desk',
 'ditto_managed_ads','ditto_delete_publication','ditto_delete_issue','ditto_workspace','ditto_project_clients')
 loop
  original:=pg_get_functiondef(f.oid);
  src:=original;
  if f.proname='ditto_workspace' then
   src:=replace(src,$a$'downloads','mylibrary')$a$,$b$'downloads','mylibrary','jobs','publishing','ads','smart','clientNav','reminders')$b$);
   src:=replace(src,$a$'id',f.id,'parent',parent$a$,$b$'id',f.id,'issue',exists(select from private.mag_issues mi where mi.folder=f.id),'parent',parent$b$);
   src:=replace(src,$a$if action='options' then return opts;$a$,$b$if action='options' then
     if not (opts ? 'jobs') and opts @> '{"projects":true}' and exists(
       select from private.work_folders f join private.smart_projects s on s.folder=f.id where f.org=workspace
     ) then opts:=opts||'{"jobs":true}'::jsonb;end if;
     return opts;$b$);
   if position('clientNav' in src)=0 or position('mi.folder=f.id' in src)=0 or position('opts ? ''jobs''' in src)=0 then raise exception 'Unexpected folder or settings schema';end if;
  elsif f.proname='ditto_project_clients' then
   src:=replace(src,$a$lower(trim(coalesce(o.specialty,''))) <> 'magazine publishing'$a$,
    $b$coalesce((t.options->>'jobs')::boolean,lower(trim(coalesce(o.specialty,''))) <> 'magazine publishing'
       or exists(select from private.work_folders wf join private.smart_projects sp on sp.folder=wf.id where wf.org=o.id))$b$);
  else
   opt:=case when f.proname in ('ditto_magazine','ditto_media','ditto_layout') then 'w.options' else 't.options' end;
   gate:=format($a$(coalesce((%s->>'publishing')::boolean,lower(o.specialty)='magazine publishing') and %s @> '{"projects":true}')$a$,opt,opt);
   if f.proname in ('ditto_media','ditto_managed_ads') then
     gate:=format($a$(%s or %s @> '{"ads":true}')$a$,gate,opt);
   end if;
   src:=replace(src,format($a$lower(o.specialty)='magazine publishing' and %s @> '{"projects":true}'$a$,opt),gate);
   if f.proname='ditto_magazine' then
     -- Also list independent ad managers in the client upload destination picker.
     src:=replace(src,gate||$a$),'[]'$a$,'('||gate||$a$ or w.options @> '{"ads":true}')),'[]'$a$);
   end if;
  end if;
  if src=original then raise exception 'Unexpected workspace function %',f.proname;end if;
  execute src;patched:=patched+1;
 end loop;
 if patched<>9 then raise exception 'Expected nine workspace functions, found %',patched;end if;
 -- Retain the admin, client grant, workspace, path and issue exclusions.
 src:=pg_get_functiondef('private.project_document_access(text)'::regprocedure);
 original:=src;
 src:=replace(src,$a$lower(trim(coalesce(o.specialty,'')))<>'magazine publishing'$a$,
  $b$exists(select from private.workspace_tools wt where wt.org=o.id and coalesce((wt.options->>'jobs')::boolean,lower(trim(coalesce(o.specialty,'')))<>'magazine publishing'))$b$);
 if src=original then raise exception 'Unexpected project access function';end if;
 execute src;
end $migration$;

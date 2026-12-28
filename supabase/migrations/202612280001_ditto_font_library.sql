-- Separate opt-in assets. Existing brand files and published bundles stay untouched.
create table private.ditto_typefaces (
 id uuid primary key default gen_random_uuid(),
 org uuid not null references public.organizations(id) on delete cascade,
 face text not null check(length(face) between 1 and 180),
 payload text not null check(length(payload) between 100 and 6990510),
 shared boolean not null default false,
 unique(org,face)
);
create table private.ditto_font_choices (
 org uuid not null references public.organizations(id) on delete cascade,
 source_key text not null check(length(source_key) between 1 and 200),
 font_id text not null check(length(font_id) between 1 and 240),
 primary key(org,source_key)
);
alter table private.ditto_typefaces enable row level security;
alter table private.ditto_font_choices enable row level security;
revoke all on private.ditto_typefaces,private.ditto_font_choices from public,anon,authenticated;
create function private.ditto_fonts(company uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(private.is_org_admin(company) or private.has_delegated_org_capability(company,'templates'),false)
 then raise exception 'Template management access required' using errcode='42501'; end if;
 if op='remember' then
   insert into private.ditto_font_choices values(company,args->>'source',args->>'font')
   on conflict(org,source_key) do update set font_id=excluded.font_id;
   return 'true';
 elsif op='forget' then
   delete from private.ditto_font_choices where org=company and source_key=args->>'source';
   return 'true';
 elsif op='add' then
   if not coalesce(private.is_org_admin(company),false) then raise exception 'Company administrator required' using errcode='42501'; end if;
   if (args->>'shared')::boolean and not exists(select 1 from public.organizations where id=company and organization_type='partner') then raise exception 'Agency required'; end if;
   insert into private.ditto_typefaces(org,face,payload,shared) values(company,args->>'name',args->>'data',coalesce((args->>'shared')::boolean,false))
   returning to_jsonb(id) into result;
   return result;
 elsif op='list' or op='read' then
   select coalesce(jsonb_agg(case when op='list' then jsonb_build_object('id','library:'||f.id,'name',f.face,'source',case when f.org=company then 'organization' else 'agency' end)
      else jsonb_build_object('data',f.payload) end),'[]'::jsonb) into result
   from private.ditto_typefaces f where (op='list' or 'library:'||f.id=args->>'font')
   and (f.org=company or (f.shared and exists(select 1 from public.organization_relationships r
       where r.managing_organization_id=f.org and r.client_organization_id=company and r.status='active')));
   if op='read' then return result; end if;
   return jsonb_build_object('fonts',result,'choices',coalesce((select jsonb_object_agg(source_key,font_id)
     from private.ditto_font_choices where org=company),'{}'::jsonb));
 end if;
 raise exception 'Unknown operation';
end $$;
create function public.ditto_fonts(company uuid,op text,args jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select private.ditto_fonts(company,op,args) $$;
revoke all on function private.ditto_fonts(uuid,text,jsonb),public.ditto_fonts(uuid,text,jsonb) from public,anon;
grant execute on function private.ditto_fonts(uuid,text,jsonb),public.ditto_fonts(uuid,text,jsonb) to authenticated;

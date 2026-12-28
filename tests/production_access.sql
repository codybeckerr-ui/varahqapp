-- Integration test. All synthetic accounts and rows exist only in this transaction.
begin;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 agency uuid; client uuid; rel uuid;
begin
 insert into auth.users(id,email,created_at,raw_user_meta_data) values
 (a,a::text||'@example.invalid',now(),'{"organization_name":"Ditto Agency Test","ditto_workspace":"agency"}'),
 (b,b::text||'@example.invalid',now(),'{"organization_name":"Ditto Company Test","ditto_workspace":"company"}'),
 (c,c::text||'@example.invalid',now(),'{}');
 select organization_id into strict agency from public.organization_members where user_id=a;
 select organization_id into strict client from public.organization_members where user_id=b;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.ditto_agency(agency);
 insert into public.organization_members(user_id,organization_id,role) values(c,agency,'admin');
 insert into public.organization_relationships(managing_organization_id,client_organization_id,created_by)
 values(agency,client,a) returning id into rel;
 insert into public.organization_access_grants(relationship_id,user_id,can_view,can_manage_templates,can_manage_members,granted_by)
 values(rel,a,true,true,true,a);
 perform set_config('test.agency',agency::text,true);
 perform set_config('test.client',client::text,true);
 perform set_config('test.rel',rel::text,true);
 perform set_config('test.owner',a::text,true);
 perform set_config('test.company',b::text,true);
 perform set_config('test.admin',c::text,true);
end $$;
set local role authenticated;
do $$
declare agency uuid:=current_setting('test.agency')::uuid; client uuid:=current_setting('test.client')::uuid;
 rel uuid:=current_setting('test.rel')::uuid; c uuid:=current_setting('test.admin')::uuid;
begin
 perform public.save_ditto_preset(agency,'{"name":"Agency test","kind":"print"}',true);
 perform set_config('request.jwt.claim.sub',current_setting('test.company'),true);
 if (select count(*) from public.ditto_inherited(client))<>1 then raise exception 'Missing inherited default'; end if;
 if exists(select 1 from public.production_presets where organization_id=agency) then raise exception 'Cross-tenant data'; end if;
 perform public.save_ditto_preset(client,'{"name":"Local test","kind":"print"}',true);
 perform set_config('request.jwt.claim.sub',c::text,true);
 if exists(select 1 from public.production_presets where organization_id=client) then raise exception 'Unexpected client permission'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
 perform public.ditto_delegate(rel,c,array['view','templates']);
 perform set_config('request.jwt.claim.sub',c::text,true);
 if not exists(select 1 from public.production_presets where organization_id=client) then raise exception 'Missing delegated access'; end if;
 if private.has_delegated_org_capability(client,'members') then raise exception 'Unexpected team access'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
 perform public.ditto_delegate(rel,c,array[]::text[]);
 perform set_config('request.jwt.claim.sub',c::text,true);
 if private.has_delegated_org_access(client) then raise exception 'Revoke failed'; end if;
end $$;
select 'passed' as access_checks;
rollback;

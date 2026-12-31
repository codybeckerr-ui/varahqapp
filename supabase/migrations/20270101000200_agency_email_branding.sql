-- Agency defaults plus optional relationship and publication overrides.
create table private.agency_email_branding (
 org uuid references public.organizations on delete cascade,
 scope_key text not null,
 config jsonb not null,
 revision uuid not null default gen_random_uuid(),
 primary key(org,scope_key)
);
create table private.email_test_limit (
 member uuid primary key references auth.users on delete cascade,
 sent_at timestamptz not null
);
alter table private.agency_email_branding enable row level security;
alter table private.email_test_limit enable row level security;
revoke all on private.agency_email_branding,private.email_test_limit from public,anon,authenticated;

create function public.ditto_email_branding(workspace uuid, op text default 'read', target text default 'agency',
 settings jsonb default null, prior uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); recipient text; pub uuid; saved jsonb; rev uuid; existing jsonb;
begin
 if uid is null or private.is_org_admin(workspace) is not true or not exists(
   select from public.organizations o where o.id=workspace and o.organization_type='partner')
 then raise exception 'Agency administrator required';end if;
 if op in ('preview','test') then
   select email into recipient from auth.users where id=uid and email_confirmed_at is not null;
   if op='test' then
     if recipient is null then raise exception 'Confirm your sign-in email first';end if;
     insert into private.email_test_limit as lim values(uid,now())
       on conflict(member) do update set sent_at=excluded.sent_at where lim.sent_at<now()-interval '30 seconds';
     if not found then raise exception 'Wait 30 seconds between tests';end if;
   end if;
   return jsonb_build_object('email',recipient);
 end if;
 if op='choices' then
   return jsonb_build_object('clients',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',c.name) order by c.name)
     from public.organization_relationships r join public.organizations c on c.id=r.client_organization_id
     join public.organization_access_grants g on g.relationship_id=r.id and g.user_id=uid and g.can_view
     where r.managing_organization_id=workspace and r.status='active'),'[]'),
     'publications',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name)
       from private.mag_publications p where p.publisher=workspace),'[]'));
 end if;
 if target like 'client:%' then
   if not exists(select from public.organization_relationships r join public.organization_access_grants g on g.relationship_id=r.id
     where 'client:'||r.id::text=target and r.managing_organization_id=workspace and r.status='active' and g.user_id=uid and g.can_view)
   then raise exception 'Client unavailable';end if;
 elsif target like 'publication:%' then
   select id into pub from private.mag_publications p where p.publisher=workspace and 'publication:'||p.id::text=target;
   if pub is null then raise exception 'Publication unavailable';end if;
   select config into existing from private.publication_preferences where scope=pub and publication=pub;
 elsif target is distinct from 'agency' then raise exception 'Invalid selection';end if;
 select config,revision into saved,rev from private.agency_email_branding where org=workspace and scope_key=target;
 if op='save' then
   if jsonb_typeof(settings) is distinct from 'object' or length(settings::text)>145000 or exists(
     select from jsonb_each(settings) x where jsonb_typeof(value)<>'string'
     or key not in ('brand','sender','accent','button','subject','message','reminder','signature','logo')
     or length(settings->>key)>case when key='logo' then 135000 when key in ('message','reminder') then 1200 when key='signature' then 500 when key='subject' then 120 else 120 end
     or (key in ('accent','button') and settings->>key !~ '^#[0-9a-fA-F]{6}$')
     or (key in ('sender','brand','subject') and settings->>key ~ '[[:cntrl:]]')
     or (key='sender' and settings->>key ~ '[<>]')
     or (key='logo' and settings->>key !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$'))
   then raise exception 'Check the email settings';end if;
   if prior is distinct from rev then raise exception 'Settings changed. Reopen Email Branding.';end if;
   insert into private.agency_email_branding as b(org,scope_key,config) values(workspace,target,settings)
    on conflict(org,scope_key) do update set config=excluded.config, revision=excluded.revision where b.revision=prior
    returning revision,config into rev,saved;
   if not found then raise exception 'Settings changed. Reopen Email Branding.';end if;
 elsif op is distinct from 'read' then raise exception 'Invalid operation';end if;
 return jsonb_build_object('config',coalesce(saved,'{}'),'revision',rev,'publication',coalesce(existing,'{}'));
end $$;
revoke all on function public.ditto_email_branding(uuid,text,text,jsonb,uuid) from public,anon;
grant execute on function public.ditto_email_branding(uuid,text,text,jsonb,uuid) to authenticated;

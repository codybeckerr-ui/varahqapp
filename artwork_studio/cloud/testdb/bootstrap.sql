-- Isolated fixtures only: run in a DISPOSABLE Postgres database, never Ditto production.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema private;
grant usage on schema auth,private,public to authenticated;
grant usage on schema auth,public to anon;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable set search_path='' as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.organizations(id uuid primary key,name text not null);
create table public.organization_members(organization_id uuid references public.organizations(id),user_id uuid references auth.users(id),role text not null,primary key(organization_id,user_id));
create function private.is_org_admin(p_org uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.organization_members m where m.organization_id=p_org and m.user_id=auth.uid() and m.role in ('owner','admin'))
$$;
create table public.production_presets(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),name text not null,spec jsonb not null,is_default boolean not null default false,unique(organization_id,name));
create unique index ditto_default on public.production_presets(organization_id,(spec->>'kind')) where is_default;
create table public.organization_relationships(managing_organization_id uuid references public.organizations(id),client_organization_id uuid references public.organizations(id),status text not null,created_at timestamptz default now());
create function private.ditto_inherited(org uuid) returns setof public.production_presets language sql stable security definer set search_path='' as $$
 select p.* from public.production_presets p join public.organization_relationships r on r.managing_organization_id=p.organization_id
 where r.client_organization_id=org and r.status='active' and private.is_org_admin(org) and p.is_default order by r.created_at,p.id
$$;

-- One bounded PNG per direct membership. No organization-wide profile access.
create table public.member_portraits (
  organization_id uuid not null,
  user_id uuid not null default auth.uid(),
  portrait text not null check (
    octet_length(portrait) between 60 and 950000
    and left(portrait, 33) = 'data:image/png;base64,iVBORw0KGgo'
    and substring(portrait from 23) !~ '[^a-zA-Z0-9+/=]'
  ),
  revision uuid not null default gen_random_uuid(),
  primary key (organization_id, user_id),
  foreign key (organization_id,user_id) references public.organization_members(organization_id,user_id) on delete cascade
);
alter table public.member_portraits enable row level security;
revoke all on public.member_portraits from public, anon, authenticated;
grant select,insert,update,delete on public.member_portraits to authenticated;
create policy "Members manage their own headshot" on public.member_portraits
  for all to authenticated
  using (user_id = (select auth.uid()) and private.is_org_member(organization_id))
  with check (user_id = (select auth.uid()) and private.is_org_member(organization_id));

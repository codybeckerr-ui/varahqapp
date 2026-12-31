create table private.employee_home (
  workspace uuid primary key references public.organizations(id) on delete cascade,
  layout jsonb not null
);
alter table private.employee_home enable row level security;
revoke all on private.employee_home from public,anon,authenticated;

create function public.ditto_home(workspace uuid, layout jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if private.is_org_member($1) is not true then
    raise exception 'Membership required' using errcode='42501';
  end if;
  if $2 is not null then
    if private.is_org_admin($1) is not true then
      raise exception 'Administrator required' using errcode='42501';
    end if;
    if $2='{}' then
      delete from private.employee_home h where h.workspace=$1;
    else
      if (jsonb_typeof($2)='object' and $2-'shown'-'order'='{}'
        and length($2::text)<512 and jsonb_typeof($2->'order')='array'
        and jsonb_typeof($2->'shown')='array' and $2->'shown'<>'[]'
        and $2->'order' @> ($2->'shown')
        and '["templates","recent","actions","metrics","favorites","requests"]'::jsonb @> ($2->'order')) is not true
      then raise exception 'Invalid layout'; end if;
      insert into private.employee_home values ($1,$2)
        on conflict on constraint employee_home_pkey do update set layout=excluded.layout;
    end if;
  end if;
  return (select h.layout from private.employee_home h where h.workspace=$1);
end $$;
revoke all on function public.ditto_home(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ditto_home(uuid,jsonb) to authenticated;

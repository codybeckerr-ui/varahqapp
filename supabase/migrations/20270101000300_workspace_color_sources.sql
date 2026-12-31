-- A hex value records the last logo-derived value of that slot. An explicit
-- manual selection remains manual, including a selection of a default color.
alter table public.organizations
 add column theme_logo_primary text check(theme_logo_primary='manual' or theme_logo_primary ~ '^#[0-9A-F]{6}$'),
 add column theme_logo_secondary text check(theme_logo_secondary='manual' or theme_logo_secondary ~ '^#[0-9A-F]{6}$');
grant update(theme_logo_primary,theme_logo_secondary) on public.organizations to authenticated;

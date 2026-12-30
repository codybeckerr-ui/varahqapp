-- Industry already exists. Keep legacy labels and make the optional specialty available to settings admins.
alter table public.organizations add column if not exists specialty text check (char_length(specialty)<=80);
notify pgrst, 'reload schema';

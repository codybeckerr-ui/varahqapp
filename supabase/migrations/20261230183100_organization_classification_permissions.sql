-- Same organization admin / delegated settings row policies as the name and website.
grant update (industry,specialty) on public.organizations to authenticated;
notify pgrst, 'reload schema';

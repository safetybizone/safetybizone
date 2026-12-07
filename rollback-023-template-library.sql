-- Undo migration 023 (Template library). Uploaded files in the "library" bucket are left in storage.
drop table if exists public.library_templates;
drop function if exists public.library_touch();
drop function if exists public.lib_can_see(text[], text);
drop function if exists public.lib_client();
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute 'drop policy if exists library_read on storage.objects';
    execute 'drop policy if exists library_insert on storage.objects';
    execute 'drop policy if exists library_delete on storage.objects';
  end if;
end $$;

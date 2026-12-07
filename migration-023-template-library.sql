-- Safetybiz One migration 023: Template library (6 Dec 2026).
-- A separate page from the Topic library (which is unchanged). It holds ready-made documents for health and safety,
-- fire safety and food safety: checklists, logs, forms, policies, procedures (SOPs) and assessment templates
-- (e.g. fire risk assessment, fire alarm and emergency lighting service records).
--  * Only Safetybiz superadmins add, change or retire templates (agreed 6 Dec: "Safetybiz only").
--  * Safetybiz administrators see everything.
--  * Organisation administrators and managers see active templates for General and their organisation's sectors.
--    Templates marked "Organisation administrators only" are hidden from managers.
--  * Staff do not see the library.
--  * A template prints from its layout (content) and/or carries an uploaded Word or PDF file (bucket "library").
-- Run once; safe to run again.

create table if not exists public.library_templates (
  id uuid primary key default gen_random_uuid(),
  code text,
  title text not null,
  area text not null check (area in ('Health and safety', 'Fire safety', 'Food safety')),
  kind text not null check (kind in ('Assessment', 'Checklist', 'Log', 'Form', 'Policy', 'SOP')),
  sectors text[] not null default '{General}',
  summary text,
  frequency text,
  content jsonb not null default '{}'::jsonb,
  file_path text,
  file_name text,
  audience text not null default 'everyone' check (audience in ('everyone', 'admins')),
  version int not null default 1,
  reviewed_on date not null default current_date,
  change_note text,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create unique index if not exists library_templates_code on public.library_templates (code) where code is not null;

-- The organisation of the signed-in person (organisation administrators, managers and staff).
create or replace function public.lib_client() returns uuid
language sql stable security definer set search_path = public as $$
  select client_id from public.profiles where id = auth.uid() and role in ('client_admin', 'manager', 'staff');
$$;
revoke execute on function public.lib_client() from public, anon;
grant execute on function public.lib_client() to authenticated;

-- Organisation administrators see templates for General and their sectors; managers the same, unless admins only.
create or replace function public.lib_can_see(secs text[], aud text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.clients c on c.id = p.client_id
    where p.id = auth.uid()
      and (p.role = 'client_admin' or (p.role = 'manager' and aud = 'everyone'))
      and (secs && array['General'] or secs && c.sectors));
$$;
revoke execute on function public.lib_can_see(text[], text) from public, anon;
grant execute on function public.lib_can_see(text[], text) to authenticated;

alter table public.library_templates enable row level security;
drop policy if exists lt_admin_read on public.library_templates;
create policy lt_admin_read on public.library_templates for select to authenticated using (public.is_admin());
drop policy if exists lt_client_read on public.library_templates;
create policy lt_client_read on public.library_templates for select to authenticated using (active and public.lib_can_see(sectors, audience));
drop policy if exists lt_super on public.library_templates;
create policy lt_super on public.library_templates for all to authenticated using (public.is_super()) with check (public.is_super());
revoke all on public.library_templates from anon;
grant select, insert, update, delete on public.library_templates to authenticated;

create or replace function public.library_touch() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists library_touch on public.library_templates;
create trigger library_touch before update on public.library_templates for each row execute function public.library_touch();

-- Uploaded template files (Word or PDF). Anyone signed in to the portal may read them (they are blank templates);
-- only superadmins upload or remove them.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('library', 'library', false, 20971520) on conflict (id) do nothing;
    execute 'drop policy if exists library_read on storage.objects';
    execute 'drop policy if exists library_insert on storage.objects';
    execute 'drop policy if exists library_delete on storage.objects';
    execute $p$create policy library_read on storage.objects for select to authenticated using (bucket_id = 'library' and (public.is_admin() or public.lib_client() is not null))$p$;
    execute $p$create policy library_insert on storage.objects for insert to authenticated with check (bucket_id = 'library' and public.is_super())$p$;
    execute $p$create policy library_delete on storage.objects for delete to authenticated using (bucket_id = 'library' and public.is_super())$p$;
  end if;
end $$;

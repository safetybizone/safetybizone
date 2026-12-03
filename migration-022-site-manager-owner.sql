-- Safetybiz One migration 022: an organisation administrator (e.g. the business owner) can be a site's manager.
-- Run once in Supabase SQL Editor; safe to run again. Needs migration 014.
--  * Site managers can now be people with the role Site manager OR Company administrator in the same organisation.
--  * The rule that a site is Open only while it has a manager is unchanged.
--  * If someone stops being a manager or company administrator (e.g. becomes staff), their site assignments end
--    and an open site left with no manager returns to Pending setup, as before.

create or replace function public.check_site_manager() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.portal_invites i join public.sites s on s.client_id = i.client_id
                 where i.id = new.invite_id and s.id = new.site_id and i.role in ('manager', 'client_admin')) then
    raise exception 'Choose a manager or company administrator from this organisation';
  end if;
  return new;
end $$;

create or replace function public.end_site_manager_roles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role not in ('manager', 'client_admin') or new.client_id is distinct from old.client_id then
    delete from public.site_managers where invite_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists trg_end_site_manager_roles on public.portal_invites;
create trigger trg_end_site_manager_roles after update of role, client_id on public.portal_invites
  for each row execute function public.end_site_manager_roles();

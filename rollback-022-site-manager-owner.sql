-- Rollback for migration 022: only Site managers can be assigned to sites again.
-- Company administrators currently assigned to sites are removed from them (sites left with no manager go to Pending setup).
drop trigger if exists trg_end_site_manager_roles on public.portal_invites;
drop function if exists public.end_site_manager_roles();
delete from public.site_managers m using public.portal_invites i where i.id = m.invite_id and i.role <> 'manager';
create or replace function public.check_site_manager() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.portal_invites i join public.sites s on s.client_id = i.client_id
                 where i.id = new.invite_id and s.id = new.site_id and i.role = 'manager') then
    raise exception 'Choose a manager from this organisation';
  end if;
  return new;
end $$;

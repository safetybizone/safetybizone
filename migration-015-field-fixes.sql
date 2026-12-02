-- Release B1 (field testing, 28 Nov 2026)
-- 1. A risk assessment that has been published or signed can't be moved to another organisation or site.
--    Copy it to the other site and archive this one, so no document or sign-off is lost.
-- 2. Business types: a configurable list (superadmins) replacing the free-text business activity on sites.
--    Each type maps to a topic library sector, so relevant templates, hazards and controls can be suggested.

-- 1. Lock reassignment once published or signed ---------------------------------------------------------
create or replace function public.guard_ra_reassign() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.site_id is not distinct from old.site_id and new.client_id is not distinct from old.client_id then return new; end if;
  if coalesce(old.published_version, 0) > 0
     or exists (select 1 from public.published_assessments where assessment_id = old.id)
     or exists (select 1 from public.acknowledgements where assessment_id = old.id) then
    raise exception 'This risk assessment has been published or signed, so it can''t be moved. Copy it to the other site and archive this one.';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_ra_reassign on public.assessments;
create trigger trg_guard_ra_reassign before update of site_id, client_id on public.assessments
  for each row execute function public.guard_ra_reassign();

-- 2. Business types --------------------------------------------------------------------------------------
create table if not exists public.business_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sector text,                       -- topic library sector it maps to (null: General topics only)
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists business_types_name on public.business_types (lower(name));
alter table public.business_types enable row level security;
drop policy if exists bt_read on public.business_types;
create policy bt_read on public.business_types for select to authenticated using (true);
drop policy if exists bt_super on public.business_types;
create policy bt_super on public.business_types for all to authenticated using (public.is_super()) with check (public.is_super());
grant select, insert, update, delete on public.business_types to authenticated;

alter table public.sites add column if not exists business_type_id uuid references public.business_types(id) on delete set null;

insert into public.business_types (name, sector, sort) values
  ('Restaurant', 'Restaurants, takeaways, pubs and catering', 10),
  ('Takeaway', 'Restaurants, takeaways, pubs and catering', 11),
  ('Café', 'Restaurants, takeaways, pubs and catering', 12),
  ('Pub or bar', 'Restaurants, takeaways, pubs and catering', 13),
  ('Catering or central kitchen', 'Restaurants, takeaways, pubs and catering', 14),
  ('Hotel or B&B', 'Hotels', 20),
  ('Shop or retail store', 'Retail', 30),
  ('Office', 'Commercial', 40),
  ('Care home', 'Care', 50),
  ('Home care (domiciliary)', 'Care', 51),
  ('Nursery or childcare', 'Childcare and nurseries', 60),
  ('School or college', 'Education', 70),
  ('GP, dental or clinic', 'Medical and dental', 80),
  ('Veterinary practice', 'Veterinary', 90),
  ('Gym or leisure centre', 'Sport, fitness and leisure', 100),
  ('Construction site', 'Construction', 110),
  ('Factory or manufacturing', 'Manufacturing', 120),
  ('Warehouse', 'Warehousing', 130),
  ('Transport or distribution depot', 'Transport and distribution', 140),
  ('Farm', 'Farming and agriculture', 150),
  ('Garden centre or horticulture', 'Horticulture', 160),
  ('Waste or recycling site', 'Waste and recycling', 170),
  ('Other', null, 900)
on conflict do nothing;

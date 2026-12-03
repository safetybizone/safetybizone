-- Migration 021: deals (bundled prices), e.g. "Fire extinguishers + PAT testing = £90 per site".
-- A deal belongs to one organisation, or to all organisations (client_id null). On a draft invoice, "Apply deal"
-- looks at each site that has every service in the deal and adds the saving as a minus "Deal" line
-- (Discount service), so those services together cost the deal price for that site. A deal is applied once per
-- site per invoice, and only where it saves money.

create table if not exists public.billing_deals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete restrict,   -- null = all organisations
  name text not null,
  price numeric(12,2) not null check (price >= 0),
  active boolean not null default true,
  note text, created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create table if not exists public.billing_deal_services (
  deal_id uuid not null references public.billing_deals(id) on delete cascade,
  service_id uuid not null references public.billing_services(id),
  primary key (deal_id, service_id)
);

alter table public.billing_lines add column if not exists deal_id uuid references public.billing_deals(id);
create unique index if not exists billing_lines_one_deal_per_site on public.billing_lines(invoice_id, deal_id, coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where deal_id is not null and status = 'in_draft';

-- A deal already applied to a line can't be repriced or deleted: switch it off and add a new one
create or replace function public.trg_deal_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from billing_lines where deal_id = old.id) then
    if tg_op = 'DELETE' or new.price <> old.price or new.client_id is distinct from old.client_id then
      raise exception 'This deal has been used: switch it off and add a new one instead';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists deal_guard on public.billing_deals;
create trigger deal_guard before update or delete on public.billing_deals for each row execute function public.trg_deal_guard();

create or replace function public.apply_deal(iid uuid, did uuid) returns int
language plpgsql security definer set search_path = public as $$
declare inv invoices; dl billing_deals; disc uuid; nsvc int; r record; n int := 0;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  select * into inv from invoices where id = iid;
  if inv.status is distinct from 'draft' then raise exception 'Deals can only be applied to a draft invoice'; end if;
  select * into dl from billing_deals where id = did and active;
  if dl.id is null or (dl.client_id is not null and dl.client_id <> inv.client_id) then raise exception 'That deal is not available for this organisation'; end if;
  select count(*) into nsvc from billing_deal_services where deal_id = did;
  if nsvc < 2 then raise exception 'A deal needs at least two services'; end if;
  select id into disc from billing_services where code = 'discount';
  for r in
    select l.site_id, sum(l.amount) total
      from billing_lines l join billing_deal_services ds on ds.deal_id = did and ds.service_id = l.service_id
     where l.invoice_id = iid and l.status = 'in_draft'
     group by l.site_id
    having count(distinct l.service_id) = nsvc
  loop
    if r.total > dl.price and not exists (select 1 from billing_lines where invoice_id = iid and deal_id = did and status = 'in_draft' and site_id is not distinct from r.site_id) then
      insert into billing_lines (client_id, site_id, service_id, source, completed_on, qty, unit_rate, description, invoice_id, deal_id)
      values (inv.client_id, r.site_id, disc, 'manual', inv.work_date, 1, -(r.total - dl.price),
              'Deal: ' || dl.name || ' (' || to_char(dl.price, 'FM£999,990.00') || ')', iid, did);
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'Nothing to apply: no site on this invoice has all the services in the deal at a higher price, or it is already applied'; end if;
  return n;
end $$;
revoke execute on function public.apply_deal(uuid,uuid) from public, anon;
grant execute on function public.apply_deal(uuid,uuid) to authenticated;
revoke execute on function public.trg_deal_guard() from public, anon, authenticated;

-- Billing users only
revoke all on public.billing_deals, public.billing_deal_services from anon;
grant select, insert, update, delete on public.billing_deals, public.billing_deal_services to authenticated;
grant all on public.billing_deals, public.billing_deal_services to service_role;
alter table public.billing_deals enable row level security;
alter table public.billing_deal_services enable row level security;
drop policy if exists bill_deal on public.billing_deals;
create policy bill_deal on public.billing_deals for all to authenticated using (is_billing()) with check (is_billing());
drop policy if exists bill_deal_svc on public.billing_deal_services;
create policy bill_deal_svc on public.billing_deal_services for all to authenticated using (is_billing()) with check (is_billing());

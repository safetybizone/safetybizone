-- Migration 018: per-item pricing for fire extinguishers and PAT testing.
--  * Fire extinguisher service is charged per extinguisher: qty = extinguishers on the certificate's register
--    (fire blankets not counted, minimum 1).
--  * PAT testing is a fixed charge that covers up to 50 items, plus a charge per item over 50. An issued PAT
--    certificate with more than 50 items gets a second line, "PAT testing: items over 50", for the extra items.
--  * Starting rates for every organisation: £7.50 per extinguisher, £75 PAT (up to 50 items), £1.10 per extra item.
--    Each organisation's rate card can be changed afterwards.

-- A service can include a number of items, with a separate service for each item over that number
alter table public.billing_services add column if not exists included_qty int check (included_qty > 0);
alter table public.billing_services add column if not exists extra_service_id uuid references public.billing_services(id);

insert into public.billing_services (code, name, unit) values ('pat_extra', 'PAT testing: items over 50', 'appliance')
on conflict (code) do nothing;
update public.billing_services set unit = 'extinguisher' where code = 'ext';
update public.billing_services set name = 'PAT testing (up to 50 items)', unit = 'visit', included_qty = 50,
       extra_service_id = (select id from public.billing_services where code = 'pat_extra') where code = 'pat';

-- The extra-items line points at its certificate too (one per certificate, so it can't be billed twice)
alter table public.billing_lines add column if not exists extra_for_job uuid unique references public.service_jobs(id) on delete set null;

-- Items counted on a certificate's register
create or replace function public.billing_item_count(j public.service_jobs) returns int
language sql immutable set search_path = public as $$
  select (select count(*) from jsonb_array_elements(case when jsonb_typeof(j.data->'reg') = 'array' then j.data->'reg' else '[]'::jsonb end) r
           where j.type <> 'ext' or coalesce(r->>'type','') <> 'Fire blanket')::int;
$$;
revoke execute on function public.billing_item_count(public.service_jobs) from public, anon, authenticated;

create or replace function public.trg_job_to_billing() returns trigger
language plpgsql security definer set search_path = public as $$
declare svc billing_services; rc rate_cards; xrc rate_cards; d date; n int; q numeric;
begin
  if new.status <> 'Issued' or (tg_op = 'UPDATE' and old.status = 'Issued') then return new; end if;
  if exists (select 1 from billing_lines where service_job_id = new.id) then return new; end if;
  select * into svc from billing_services where job_type = new.type and active;
  d := coalesce(new.visit_date, new.issued_at::date, current_date);
  n := billing_item_count(new);
  q := case when svc.unit = 'extinguisher' then greatest(1, n) else 1 end;
  if svc.id is not null then rc := agreed_rate(new.client_id, svc.id, d); end if;
  insert into billing_lines (client_id, site_id, service_id, source, service_job_id, completed_on, qty,
                             unit_rate, rate_card_id, status, review_reason, created_by)
  values (new.client_id, new.site_id, svc.id, 'job', new.id, d, q, rc.rate, rc.id,
          case when rc.id is null then 'needs_review' else 'ready' end,
          case when svc.id is null then 'No billable service for this job type'
               when rc.id is null then 'No agreed rate for this organisation' end,
          new.created_by);
  -- items over the number the charge includes (PAT over 50)
  if svc.included_qty is not null and svc.extra_service_id is not null and n > svc.included_qty then
    xrc := agreed_rate(new.client_id, svc.extra_service_id, d);
    insert into billing_lines (client_id, site_id, service_id, source, extra_for_job, completed_on, qty,
                               unit_rate, rate_card_id, status, review_reason, created_by)
    values (new.client_id, new.site_id, svc.extra_service_id, 'job', new.id, d, n - svc.included_qty, xrc.rate, xrc.id,
            case when xrc.id is null then 'needs_review' else 'ready' end,
            case when xrc.id is null then 'No agreed rate for this organisation' end,
            new.created_by);
  end if;
  return new;
end $$;
revoke execute on function public.trg_job_to_billing() from public, anon, authenticated;

-- A deleted certificate also voids its extra-items line
create or replace function public.trg_job_billing_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('safetybiz.billing_fn','on',true);
  update billing_lines set status = 'void', void_reason = 'Certificate deleted', invoice_id = null
   where (service_job_id = old.id or extra_for_job = old.id)
     and (invoice_id is null or invoice_id in (select id from invoices where status = 'draft'));
  perform invoice_total(i.id) from invoices i where i.status = 'draft';
  update billing_lines set description = coalesce(description, 'Certificate ' || old.cert_no || ' (deleted)') where service_job_id = old.id or extra_for_job = old.id;
  return old;
end $$;
revoke execute on function public.trg_job_billing_delete() from public, anon, authenticated;

-- Existing certificates not yet invoiced: extinguisher quantities, and PAT items over 50
update public.billing_lines b set qty = greatest(1, public.billing_item_count(j))
  from public.service_jobs j
 where b.service_job_id = j.id and j.type = 'ext' and b.invoice_id is null and b.status in ('needs_review','ready');
insert into public.billing_lines (client_id, site_id, service_id, source, extra_for_job, completed_on, qty, status, review_reason, created_by)
select b.client_id, b.site_id, s.extra_service_id, 'job', j.id, b.completed_on, public.billing_item_count(j) - s.included_qty,
       'needs_review', coalesce(b.review_reason, 'No agreed rate for this organisation'), b.created_by
  from public.billing_lines b join public.service_jobs j on j.id = b.service_job_id join public.billing_services s on s.id = b.service_id
 where s.included_qty is not null and s.extra_service_id is not null and b.invoice_id is null and b.status in ('needs_review','ready')
   and public.billing_item_count(j) > s.included_qty
   and not exists (select 1 from public.billing_lines x where x.extra_for_job = j.id);

-- Starting rates for every organisation (only where it has no rate for that service yet)
insert into public.rate_cards (client_id, service_id, rate, valid_from, note)
select c.id, s.id, v.rate, date '2026-01-01', v.note
  from public.clients c
  cross join (values ('ext', 7.50, 'Per extinguisher'), ('pat', 75.00, 'Covers up to 50 items'), ('pat_extra', 1.10, 'Per item over 50')) v(code, rate, note)
  join public.billing_services s on s.code = v.code
 where not exists (select 1 from public.rate_cards r where r.client_id = c.id and r.service_id = s.id);

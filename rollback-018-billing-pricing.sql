-- Rollback 018: back to one charge per visit (run only while no 018 line or rate is on an approved invoice)
update public.billing_lines b set qty = 1 from public.service_jobs j where b.service_job_id = j.id and j.type = 'ext' and b.invoice_id is null;
alter table public.billing_lines disable trigger billing_line_guard;
delete from public.billing_lines where extra_for_job is not null and invoice_id is null;
alter table public.billing_lines enable trigger billing_line_guard;
delete from public.rate_cards r using public.billing_services s where s.id = r.service_id and s.code in ('ext','pat','pat_extra')
   and r.valid_from = date '2026-01-01' and r.note in ('Per extinguisher','Covers up to 50 items','Per item over 50')
   and not exists (select 1 from public.billing_lines l where l.rate_card_id = r.id);
update public.billing_services set name = 'PAT testing', unit = 'visit', included_qty = null, extra_service_id = null where code = 'pat';
update public.billing_services set unit = 'visit' where code = 'ext';
delete from public.billing_services where code = 'pat_extra' and not exists (select 1 from public.billing_lines where service_id = billing_services.id) and not exists (select 1 from public.rate_cards where service_id = billing_services.id);
create or replace function public.trg_job_to_billing() returns trigger
language plpgsql security definer set search_path = public as $$
declare svc billing_services; rc rate_cards; d date;
begin
  if new.status <> 'Issued' or (tg_op = 'UPDATE' and old.status = 'Issued') then return new; end if;
  if exists (select 1 from billing_lines where service_job_id = new.id) then return new; end if;
  select * into svc from billing_services where job_type = new.type and active;
  d := coalesce(new.visit_date, new.issued_at::date, current_date);
  if svc.id is not null then rc := agreed_rate(new.client_id, svc.id, d); end if;
  insert into billing_lines (client_id, site_id, service_id, source, service_job_id, completed_on, qty,
                             unit_rate, rate_card_id, status, review_reason, created_by)
  values (new.client_id, new.site_id, svc.id, 'job', new.id, d, 1, rc.rate, rc.id,
          case when rc.id is null then 'needs_review' else 'ready' end,
          case when svc.id is null then 'No billable service for this job type'
               when rc.id is null then 'No agreed rate for this organisation' end,
          new.created_by);
  return new;
end $$;
create or replace function public.trg_job_billing_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('safetybiz.billing_fn','on',true);
  update billing_lines set status = 'void', void_reason = 'Certificate deleted', invoice_id = null
   where service_job_id = old.id and (invoice_id is null or invoice_id in (select id from invoices where status = 'draft'));
  perform invoice_total(i.id) from invoices i where i.status = 'draft';
  update billing_lines set description = coalesce(description, 'Certificate ' || old.cert_no || ' (deleted)') where service_job_id = old.id;
  return old;
end $$;
revoke execute on function public.trg_job_to_billing(), public.trg_job_billing_delete() from public, anon, authenticated;
drop function if exists public.billing_item_count(public.service_jobs);
alter table public.billing_lines drop column if exists extra_for_job;
alter table public.billing_services drop column if exists extra_service_id;
alter table public.billing_services drop column if exists included_qty;

-- Rollback for migration 017 (billing). Removes billing tables, functions and triggers,
-- restores guard_profile as it was in 016, and drops profiles.can_bill. Service jobs are untouched.
begin;
drop trigger if exists job_to_billing on public.service_jobs;
drop trigger if exists job_billing_delete on public.service_jobs;
drop trigger if exists job_billing_deleted on public.service_jobs;
drop view if exists public.invoices_v;
drop table if exists public.invoice_payments, public.billing_lines, public.invoices, public.rate_cards, public.billing_services, public.billing_accounts, public.billing_settings cascade;
drop function if exists public.trg_job_to_billing(), public.trg_job_billing_delete(), public.trg_job_billing_deleted(), public.trg_billing_line_guard(),
  public.trg_billing_line_total(), public.trg_rate_fill(), public.trg_rate_guard(), public.trg_invoice_guard(), public.trg_billing_settings_guard(),
  public.invoice_total(uuid), public.build_billing_drafts(), public.approve_invoice(uuid), public.cancel_invoice(uuid,text), public.mark_invoice_sent(uuid,text),
  public.record_invoice_payment(uuid,numeric,date,text,text,text), public.remove_invoice_payment(uuid,text), public.agreed_rate(uuid,uuid,date);
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_super() then return new; end if;
  if new.is_super is distinct from old.is_super
     or (old.role = 'admin' and new.role is distinct from 'admin')
     or (new.role = 'admin' and old.role is distinct from 'admin') then
    raise exception 'Only a superadmin can change Safetybiz administrator access';
  end if;
  return new;
end $$;
drop function if exists public.is_billing();
alter table public.profiles drop column if exists can_bill;
commit;

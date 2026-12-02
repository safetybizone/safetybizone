-- Migration 017: billing Phase 1 (DRAFT, not applied)
-- Zoho Invoice issues invoices. Safetybiz One keeps rates, billable work, daily drafts
-- and a record of the Zoho invoice number, due date, payment status and balance.
-- Phase 2 (Zoho API) columns are present but unused: zoho_* ids, sync fields.

-- Who may bill: superadmins, plus Safetybiz admins given the billing permission
alter table public.profiles add column if not exists can_bill boolean not null default false;
create or replace function public.is_billing() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and (is_super or can_bill));
$$;

-- Only a superadmin can give or remove the billing permission
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_super() then return new; end if;
  if new.is_super is distinct from old.is_super
     or new.can_bill is distinct from old.can_bill
     or (old.role = 'admin' and new.role is distinct from 'admin')
     or (new.role = 'admin' and old.role is distinct from 'admin') then
    raise exception 'Only a superadmin can change Safetybiz administrator access';
  end if;
  return new;
end $$;

-- Billing details per organisation (the billing organisation = clients row)
create table if not exists public.billing_accounts (
  client_id uuid primary key references public.clients(id) on delete restrict,
  billing_name text, billing_email text, billing_address text,
  payment_terms_days int not null default 30,
  zoho_customer_id text unique,                 -- Phase 2
  notes text, updated_at timestamptz not null default now()
);

-- Service catalogue (maps portal job types to billable services)
create table if not exists public.billing_services (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,                    -- 'fra','fa','el','ext','pat', or own codes
  name text not null,
  unit text not null default 'visit',           -- visit, item, hour, site ...
  job_type text unique,                         -- service_jobs.type that bills this service
  zoho_item_id text,                            -- Phase 2
  active boolean not null default true
);
insert into public.billing_services (code, name, unit, job_type) values
 ('fra','Fire risk assessment','visit','fra'),
 ('fa','Fire alarm service','visit','fa'),
 ('el','Emergency lighting service','visit','el'),
 ('ext','Fire extinguisher service','visit','ext'),
 ('pat','PAT testing','visit','pat'),
 ('ra','Health and safety risk assessment','site',null)
on conflict (code) do nothing;

-- Rate card: agreed rate per organisation and service, with dates so history is kept
create table if not exists public.rate_cards (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  service_id uuid not null references public.billing_services(id),
  rate numeric(12,2) not null check (rate >= 0),
  valid_from date not null default current_date,
  valid_to date,
  note text, created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from)
);
create index if not exists rate_cards_lookup on public.rate_cards(client_id, service_id, valid_from);

create or replace function public.agreed_rate(cid uuid, sid uuid, on_day date) returns public.rate_cards
language sql stable security definer set search_path = public as $$
  select * from rate_cards where client_id = cid and service_id = sid
    and valid_from <= on_day and (valid_to is null or valid_to >= on_day)
  order by valid_from desc limit 1;
$$;

-- Invoices recorded from Zoho (one per draft)
create table if not exists public.billing_drafts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  draft_date date not null,                      -- the work completion day it groups
  status text not null default 'draft' check (status in ('draft','approved','issued','cancelled')),
  total numeric(12,2) not null default 0,
  approved_by uuid, approved_at timestamptz,
  zoho_invoice_number text unique,               -- entered by hand in Phase 1
  zoho_invoice_id text unique,                   -- Phase 2
  issued_on date, due_date date,
  payment_status text check (payment_status in ('unpaid','part_paid','paid','void')),
  amount_paid numeric(12,2), balance numeric(12,2),
  balance_updated_at timestamptz, sync_source text not null default 'manual' check (sync_source in ('manual','zoho')),
  notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists billing_drafts_one_per_day on public.billing_drafts(client_id, draft_date) where status <> 'cancelled';

-- Billable work: one line per portal job or manual entry; rate frozen at completion
create table if not exists public.billing_lines (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  site_id uuid references public.sites(id),
  service_id uuid references public.billing_services(id),
  source text not null check (source in ('job','manual')),
  service_job_id uuid unique references public.service_jobs(id) on delete set null,  -- a job bills once
  description text,
  completed_on date not null,
  qty numeric(10,2) not null default 1 check (qty > 0),
  unit_rate numeric(12,2),                       -- frozen copy of the agreed rate
  rate_card_id uuid references public.rate_cards(id),
  amount numeric(12,2) generated always as (round(qty*unit_rate,2)) stored,
  status text not null default 'needs_review' check (status in ('needs_review','ready','in_draft','billed_elsewhere','void')),
  review_reason text,
  draft_id uuid references public.billing_drafts(id),
  void_reason text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index if not exists billing_lines_draft on public.billing_lines(draft_id);
create index if not exists billing_lines_open on public.billing_lines(client_id, completed_on) where draft_id is null;

-- Completed portal jobs become billing lines automatically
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
drop trigger if exists job_to_billing on public.service_jobs;
create trigger job_to_billing after insert or update of status on public.service_jobs
  for each row execute function public.trg_job_to_billing();

-- A deleted certificate (superadmin, delete_certificate) voids its unbilled line; an invoiced line is kept
create or replace function public.trg_job_billing_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('safetybiz.billing_fn','on',true);
  update billing_lines set status = 'void', void_reason = 'Certificate deleted', draft_id = null
   where service_job_id = old.id and (draft_id is null or draft_id in (select id from billing_drafts where status = 'draft'));
  update billing_drafts d set total = coalesce((select sum(amount) from billing_lines where draft_id = d.id and status = 'in_draft'),0)
   where status = 'draft';
  update billing_lines set description = coalesce(description, 'Certificate ' || old.cert_no || ' (deleted)') where service_job_id = old.id;
  return old;
end $$;
-- the flag is switched off again once the delete (and the FK's set null) has finished
create or replace function public.trg_job_billing_deleted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('safetybiz.billing_fn','off',true);
  return old;
end $$;
drop trigger if exists job_billing_delete on public.service_jobs;
create trigger job_billing_delete before delete on public.service_jobs
  for each row execute function public.trg_job_billing_delete();
drop trigger if exists job_billing_deleted on public.service_jobs;
create trigger job_billing_deleted after delete on public.service_jobs
  for each row execute function public.trg_job_billing_deleted();

-- Lines in an approved/issued draft cannot change
create or replace function public.trg_billing_line_guard() returns trigger
language plpgsql set search_path = public as $$
declare st text;
begin
  select status into st from billing_drafts where id = coalesce(old.draft_id, new.draft_id);
  if st in ('approved','issued') and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'This line is on an approved or issued invoice';
  end if;
  if tg_op = 'DELETE' then
    if old.source = 'job' then raise exception 'Job lines cannot be deleted; void them with a reason'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.source = 'manual' then
    new.status := case when new.unit_rate is not null and new.service_id is not null then 'ready' else 'needs_review' end;
    new.review_reason := case when new.status = 'needs_review' then 'No agreed charge entered' end;
    new.draft_id := null;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.draft_id is distinct from old.draft_id and current_setting('safetybiz.billing_fn', true) is distinct from 'on'
     and new.draft_id is not null then
    raise exception 'Lines go into drafts only through Build drafts';
  end if;
  if tg_op = 'UPDATE' and new.status = 'in_draft' and new.draft_id is null then new.status := 'ready'; end if;
  -- a line waiting for a rate becomes ready when it gets one (a line held back on purpose stays held)
  if tg_op = 'UPDATE' and old.unit_rate is null and new.unit_rate is not null and new.service_id is not null and new.status = 'needs_review' and new.draft_id is null
     and coalesce(new.review_reason,'') not like 'Completed before billing%' then
    new.status := 'ready'; new.review_reason := null;
  end if;
  return new;
end $$;
drop trigger if exists billing_line_guard on public.billing_lines;
create trigger billing_line_guard before insert or update or delete on public.billing_lines
  for each row execute function public.trg_billing_line_guard();

-- A new rate fills in lines that were waiting for one (not the pre-billing ones)
create or replace function public.trg_rate_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update billing_lines l set unit_rate = new.rate, rate_card_id = new.id
   where l.client_id = new.client_id and l.service_id = new.service_id and l.unit_rate is null and l.status = 'needs_review'
     and l.source = 'job' and coalesce(l.review_reason,'') not like 'Completed before billing%'
     and l.completed_on >= new.valid_from and (new.valid_to is null or l.completed_on <= new.valid_to);
  return new;
end $$;
drop trigger if exists rate_fill on public.rate_cards;
create trigger rate_fill after insert on public.rate_cards for each row execute function public.trg_rate_fill();

-- A rate used on a line can't be changed: end it and add a new one
create or replace function public.trg_rate_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from billing_lines where rate_card_id = old.id) then
    if tg_op = 'DELETE' or new.rate <> old.rate or new.client_id <> old.client_id or new.service_id <> old.service_id or new.valid_from <> old.valid_from then
      raise exception 'This rate has been used: set an end date and add a new rate instead';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists rate_guard on public.rate_cards;
create trigger rate_guard before update or delete on public.rate_cards for each row execute function public.trg_rate_guard();

create or replace function public.billing_draft_total(did uuid) returns void
language sql security definer set search_path = public as $$
  update billing_drafts set total = coalesce((select sum(amount) from billing_lines where draft_id = did and status = 'in_draft'),0),
    updated_at = now() where id = did;
$$;

create or replace function public.trg_billing_line_total() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' and old.draft_id is not null then perform billing_draft_total(old.draft_id); end if;
  if tg_op <> 'DELETE' and new.draft_id is not null and new.draft_id is distinct from old.draft_id then perform billing_draft_total(new.draft_id); end if;
  if tg_op = 'UPDATE' and new.draft_id is not null and new.draft_id = old.draft_id then perform billing_draft_total(new.draft_id); end if;
  return null;
end $$;
drop trigger if exists billing_line_total on public.billing_lines;
create trigger billing_line_total after insert or update or delete on public.billing_lines
  for each row execute function public.trg_billing_line_total();

-- Put every ready line into the draft for its organisation and completion day
create or replace function public.build_billing_drafts() returns int
language plpgsql security definer set search_path = public as $$
declare r record; did uuid; n int := 0; k int;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  perform set_config('safetybiz.billing_fn','on',true);
  for r in select distinct client_id, completed_on from billing_lines where status = 'ready' and draft_id is null loop
    select id into did from billing_drafts where client_id = r.client_id and draft_date = r.completed_on and status <> 'cancelled';
    if did is null then
      insert into billing_drafts (client_id, draft_date) values (r.client_id, r.completed_on) returning id into did;
    elsif (select status from billing_drafts where id = did) <> 'draft' then
      continue;  -- day already approved/issued: lines wait for review
    end if;
    update billing_lines set draft_id = did, status = 'in_draft'
     where client_id = r.client_id and completed_on = r.completed_on and status = 'ready' and draft_id is null;
    get diagnostics k = row_count; n := n + k;
    perform billing_draft_total(did);
  end loop;
  perform set_config('safetybiz.billing_fn','off',true);
  return n;
end $$;

create or replace function public.approve_billing_draft(did uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  perform billing_draft_total(did);
  update billing_drafts set status = 'approved', approved_by = auth.uid(), approved_at = now(), updated_at = now()
   where id = did and status = 'draft' and total > 0;
  if not found then raise exception 'Only a draft with lines can be approved'; end if;
end $$;

create or replace function public.reopen_billing_draft(did uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  update billing_drafts set status = 'draft', approved_by = null, approved_at = null, updated_at = now()
   where id = did and status = 'approved';
  if not found then raise exception 'Only an approved draft can be reopened'; end if;
end $$;

-- Record the Zoho invoice once issued there
create or replace function public.record_zoho_invoice(did uuid, inv_no text, issued date, due date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  if coalesce(trim(inv_no),'') = '' or due is null then raise exception 'Zoho invoice number and due date are required'; end if;
  update billing_drafts set status = 'issued', zoho_invoice_number = trim(inv_no), issued_on = coalesce(issued, current_date),
    due_date = due, payment_status = 'unpaid', amount_paid = 0, balance = total, balance_updated_at = now(), updated_at = now()
   where id = did and status = 'approved';
  if not found then raise exception 'Approve the draft before recording the Zoho invoice'; end if;
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'billing_invoice_recorded', jsonb_build_object('draft', did, 'zoho', inv_no));
end $$;

create or replace function public.record_invoice_payment(did uuid, pstatus text, outstanding numeric, note text) returns void
language plpgsql security definer set search_path = public as $$
declare t numeric;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  select total into t from billing_drafts where id = did and status = 'issued';
  if t is null then raise exception 'Only issued invoices have payments'; end if;
  if outstanding < 0 or outstanding > t then raise exception 'Balance must be between 0 and the invoice total'; end if;
  if pstatus = 'paid' then outstanding := 0; end if;
  update billing_drafts set payment_status = pstatus, balance = outstanding, amount_paid = t - outstanding,
    balance_updated_at = now(), notes = coalesce(note, notes), updated_at = now() where id = did;
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'billing_payment_recorded',
    jsonb_build_object('draft', did, 'status', pstatus, 'balance', outstanding, 'note', note));
end $$;

-- Outstanding / overdue view
create or replace view public.billing_invoices_v with (security_invoker = true) as
  select d.*, c.name as client_name,
    case when d.status = 'issued' and coalesce(d.balance,0) > 0 and d.due_date < current_date then 'overdue'
         when d.status = 'issued' and coalesce(d.balance,0) > 0 then 'outstanding'
         when d.status = 'issued' then 'paid' else d.status end as state
  from billing_drafts d join clients c on c.id = d.client_id;

-- Security: billing users only. Company admins, managers and staff see nothing.
revoke all on public.billing_accounts, public.billing_services, public.rate_cards, public.billing_drafts, public.billing_lines, public.billing_invoices_v from anon;
alter table public.billing_accounts enable row level security;
alter table public.billing_services enable row level security;
alter table public.rate_cards enable row level security;
alter table public.billing_drafts enable row level security;
alter table public.billing_lines enable row level security;
create policy bill_acc on public.billing_accounts for all to authenticated using (is_billing()) with check (is_billing());
create policy bill_svc on public.billing_services for all to authenticated using (is_billing()) with check (is_billing());
create policy bill_rate on public.rate_cards for all to authenticated using (is_billing()) with check (is_billing());
create policy bill_draft_r on public.billing_drafts for select to authenticated using (is_billing());
create policy bill_draft_u on public.billing_drafts for update to authenticated using (is_billing() and status = 'draft') with check (is_billing() and status = 'draft');
create policy bill_line on public.billing_lines for all to authenticated using (is_billing()) with check (is_billing());

revoke execute on function public.is_billing(), public.agreed_rate(uuid,uuid,date), public.build_billing_drafts(),
  public.approve_billing_draft(uuid), public.reopen_billing_draft(uuid), public.record_zoho_invoice(uuid,text,date,date),
  public.record_invoice_payment(uuid,text,numeric,text), public.billing_draft_total(uuid) from public, anon;
grant execute on function public.is_billing(), public.agreed_rate(uuid,uuid,date), public.build_billing_drafts(),
  public.approve_billing_draft(uuid), public.reopen_billing_draft(uuid), public.record_zoho_invoice(uuid,text,date,date),
  public.record_invoice_payment(uuid,text,numeric,text) to authenticated;
-- Only superadmins can grant the billing permission (profiles RLS already limits admin edits; checked in tests)

-- Existing work: every certificate already issued before billing went live becomes a line
-- flagged for review ("may already be invoiced in Zoho"). Safetybiz either confirms it
-- (it then goes into a draft) or marks it "Already billed" so it is never billed twice.
insert into public.billing_lines (client_id, site_id, service_id, source, service_job_id, completed_on, qty,
                                  unit_rate, rate_card_id, status, review_reason, created_by)
select j.client_id, j.site_id, s.id, 'job', j.id, coalesce(j.visit_date, j.issued_at::date), 1,
       null, null, 'needs_review', 'Completed before billing started: check whether it is already invoiced in Zoho', j.created_by
from public.service_jobs j left join public.billing_services s on s.job_type = j.type
where j.status = 'Issued' and not exists (select 1 from public.billing_lines b where b.service_job_id = j.id);

-- Migration 017: billing Phase 1
-- Safetybiz One prices the work, builds and approves invoices, numbers them, makes the PDF and emails the client.
-- Xero is used for payment matching (bank reconciliation). In Phase 1 an authorised Safetybiz admin records each
-- payment matched in Xero here; the outstanding balance and overdue status follow from those payments.
-- Phase 2 (not built): sync matched payments and balances from Xero (xero_* columns, invoice_payments.source = 'xero').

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
  billing_name text, billing_email text, billing_address text, po_number text,
  payment_terms_days int not null default 30,
  xero_contact_id text unique,                  -- Phase 2: Xero contact for payment sync
  notes text, updated_at timestamptz not null default now()
);

-- Catalogue of services and items Safetybiz bills for (portal job types map to services)
create table if not exists public.billing_services (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,                    -- 'fra','fa','el','ext','pat', or own codes
  name text not null,
  unit text not null default 'visit',           -- visit, item, hour, site ...
  kind text not null default 'service' check (kind in ('service','item')),  -- item = goods supplied, e.g. a new extinguisher
  default_price numeric(12,2) check (default_price >= 0),  -- items only: list price when the organisation has no agreed rate
  invoice_group text not null default 'standard' check (invoice_group in ('standard','consultancy')),  -- consultancy is invoiced separately
  job_type text unique,                         -- service_jobs.type that bills this service
  xero_account_code text,                       -- Phase 2 (optional): Xero sales account
  active boolean not null default true
);
insert into public.billing_services (code, name, unit, job_type) values
 ('fra','Fire risk assessment','visit','fra'),
 ('fa','Fire alarm service','visit','fa'),
 ('el','Emergency lighting service','visit','el'),
 ('ext','Fire extinguisher service','visit','ext'),
 ('pat','PAT testing','visit','pat'),
 ('ra','Health and safety risk assessment','site',null),
 ('consult','Consultancy visit','visit',null)
on conflict (code) do nothing;
update public.billing_services set invoice_group = 'consultancy' where code = 'consult';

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


-- Safetybiz's own details for invoices (one row). Superadmins edit; billing users read.
create table if not exists public.billing_settings (
  id boolean primary key default true check (id),
  legal_name text, trading_name text default 'Safetybiz', address text, company_number text,
  email text, phone text, website text default 'www.safetybiz.co.uk',
  vat_registered boolean not null default false, vat_number text, vat_rate numeric(5,2) not null default 20 check (vat_rate between 0 and 100),
  bank_name text, bank_account_name text, bank_sort_code text, bank_account_no text,
  payment_terms_days int not null default 30 check (payment_terms_days between 0 and 365),
  number_prefix text not null default 'SB-', next_number int not null default 1 check (next_number > 0),
  email_message text default 'Please find attached our invoice. Payment details are on the invoice. If you have any questions, just reply to this email.',
  updated_at timestamptz not null default now()
);
insert into public.billing_settings (id) values (true) on conflict do nothing;

-- Invoices: built as drafts (one per organisation per completion day), approved and numbered here.
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  work_date date not null,                       -- the completion day this invoice groups
  invoice_group text not null default 'standard' check (invoice_group in ('standard','consultancy')),
  status text not null default 'draft' check (status in ('draft','approved','cancelled')),
  number text unique,                            -- given on approval, never reused
  issue_date date, due_date date,
  bill_to_name text, bill_to_address text, bill_to_email text, po_number text,
  seller jsonb,                                  -- Safetybiz's details as printed, frozen on approval
  vat_rate numeric(5,2) not null default 0,
  subtotal numeric(12,2) not null default 0, vat numeric(12,2) not null default 0, total numeric(12,2) not null default 0,
  approved_by uuid, approved_at timestamptz,
  sent_at timestamptz, sent_to text, send_count int not null default 0,
  cancelled_at timestamptz, cancel_reason text,
  xero_invoice_id text unique,                   -- Phase 2
  notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists invoices_one_draft_per_day on public.invoices(client_id, work_date, invoice_group) where status = 'draft';
create index if not exists invoices_client on public.invoices(client_id);

-- Payments matched in Xero, recorded against the invoice (Phase 1 by hand; Phase 2 from Xero)
create table if not exists public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null,
  xero_ref text not null,                        -- Xero payment / bank transaction reference
  method text not null default 'Bank transfer',
  note text,
  source text not null default 'manual' check (source in ('manual','xero')),
  xero_payment_id text unique,                   -- Phase 2: makes the sync idempotent
  removed_at timestamptz, removed_by uuid, remove_reason text,
  recorded_by uuid default auth.uid(), recorded_at timestamptz not null default now()
);
create index if not exists invoice_payments_inv on public.invoice_payments(invoice_id);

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
  invoice_id uuid references public.invoices(id),
  void_reason text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index if not exists billing_lines_invoice on public.billing_lines(invoice_id);
create index if not exists billing_lines_open on public.billing_lines(client_id, completed_on) where invoice_id is null;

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
  update billing_lines set status = 'void', void_reason = 'Certificate deleted', invoice_id = null
   where service_job_id = old.id and (invoice_id is null or invoice_id in (select id from invoices where status = 'draft'));
  perform invoice_total(i.id) from invoices i where i.status = 'draft';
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
  select status into st from invoices where id = coalesce(old.invoice_id, new.invoice_id);
  if st in ('approved','cancelled') and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'This line is on an approved invoice and cannot change';
  end if;
  if tg_op = 'DELETE' then
    if old.source = 'job' then raise exception 'Job lines cannot be deleted; void them with a reason'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.source = 'manual' then
    if new.invoice_id is not null then
      -- a line added straight onto a draft invoice: same organisation, priced, and the draft still open
      if st is distinct from 'draft' then raise exception 'Lines can only be added to a draft invoice'; end if;
      if new.client_id is distinct from (select client_id from invoices where id = new.invoice_id) then raise exception 'That line belongs to another organisation'; end if;
      if new.unit_rate is null or new.service_id is null then raise exception 'Choose what it is and enter the charge'; end if;
      new.status := 'in_draft'; new.review_reason := null;
      return new;
    end if;
    new.status := case when new.unit_rate is not null and new.service_id is not null then 'ready' else 'needs_review' end;
    new.review_reason := case when new.status = 'needs_review' then 'No agreed charge entered' end;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.invoice_id is distinct from old.invoice_id and current_setting('safetybiz.billing_fn', true) is distinct from 'on'
     and new.invoice_id is not null then
    raise exception 'Lines go into invoices only through Build drafts';
  end if;
  if tg_op = 'UPDATE' and new.status = 'in_draft' and new.invoice_id is null then new.status := 'ready'; end if;
  -- a line waiting for a rate becomes ready when it gets one (a line held back on purpose stays held)
  if tg_op = 'UPDATE' and old.unit_rate is null and new.unit_rate is not null and new.service_id is not null and new.status = 'needs_review' and new.invoice_id is null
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

create or replace function public.invoice_total(did uuid) returns void
language sql security definer set search_path = public as $$
  update invoices i set subtotal = s.sub, vat = round(s.sub * i.vat_rate / 100, 2), total = s.sub + round(s.sub * i.vat_rate / 100, 2), updated_at = now()
    from (select coalesce(sum(amount),0) sub from billing_lines where invoice_id = did and status = 'in_draft') s
   where i.id = did and i.status = 'draft';
$$;

create or replace function public.trg_billing_line_total() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' and old.invoice_id is not null then perform invoice_total(old.invoice_id); end if;
  if tg_op <> 'DELETE' and new.invoice_id is not null and new.invoice_id is distinct from old.invoice_id then perform invoice_total(new.invoice_id); end if;
  if tg_op = 'UPDATE' and new.invoice_id is not null and new.invoice_id = old.invoice_id then perform invoice_total(new.invoice_id); end if;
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
  for r in select distinct l.client_id, l.completed_on, coalesce(s.invoice_group,'standard') grp
             from billing_lines l left join billing_services s on s.id = l.service_id where l.status = 'ready' and l.invoice_id is null loop
    -- one open draft per organisation per day (consultancy on its own invoice); late work for a day already invoiced starts a new draft
    did := null;
    select id into did from invoices where client_id = r.client_id and work_date = r.completed_on and invoice_group = r.grp and status = 'draft';
    if did is null then
      insert into invoices (client_id, work_date, invoice_group) values (r.client_id, r.completed_on, r.grp) returning id into did;
    end if;
    update billing_lines l set invoice_id = did, status = 'in_draft'
     where l.client_id = r.client_id and l.completed_on = r.completed_on and l.status = 'ready' and l.invoice_id is null
       and coalesce((select invoice_group from billing_services s where s.id = l.service_id),'standard') = r.grp;
    get diagnostics k = row_count; n := n + k;
    perform invoice_total(did);
  end loop;
  perform set_config('safetybiz.billing_fn','off',true);
  return n;
end $$;

-- Approve: checks, freezes the bill-to and Safetybiz details, applies VAT and gives the next invoice number.
create or replace function public.approve_invoice(iid uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare inv invoices; bs billing_settings; c clients; a billing_accounts; le legal_entities; n int; terms int;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  select * into inv from invoices where id = iid for update;
  if inv.id is null or inv.status <> 'draft' then raise exception 'Only a draft can be approved'; end if;
  if not exists (select 1 from billing_lines where invoice_id = iid and status = 'in_draft') then raise exception 'Add at least one line'; end if;
  select * into bs from billing_settings for update;
  if coalesce(bs.legal_name,'') = '' or coalesce(bs.address,'') = '' or coalesce(bs.bank_sort_code,'') = '' or coalesce(bs.bank_account_no,'') = '' then
    raise exception 'Fill in Safetybiz''s invoice details (name, address and bank details) under Billing → Settings first';
  end if;
  if bs.vat_registered and coalesce(bs.vat_number,'') = '' then raise exception 'Enter the VAT number under Billing → Settings'; end if;
  select * into c from clients where id = inv.client_id;
  select * into a from billing_accounts where client_id = inv.client_id;
  select * into le from legal_entities where client_id = inv.client_id order by created_at limit 1;
  terms := coalesce(a.payment_terms_days, bs.payment_terms_days);
  n := bs.next_number;
  update billing_settings set next_number = next_number + 1, updated_at = now() where id;
  perform set_config('safetybiz.billing_fn','on',true);
  update invoices set vat_rate = case when bs.vat_registered then bs.vat_rate else 0 end where id = iid;
  perform invoice_total(iid);
  update invoices set status = 'approved', number = bs.number_prefix || lpad(n::text, 5, '0'),
    issue_date = current_date, due_date = current_date + terms,
    bill_to_name = coalesce(nullif(a.billing_name,''), le.name, c.name),
    bill_to_address = coalesce(nullif(a.billing_address,''), le.registered_address, c.registered_address, c.address),
    bill_to_email = coalesce(nullif(a.billing_email,''), c.contact_email),
    po_number = coalesce(po_number, a.po_number),
    seller = to_jsonb(bs) - 'id' - 'next_number' - 'updated_at' - 'email_message',
    approved_by = auth.uid(), approved_at = now(), updated_at = now()
  where id = iid returning * into inv;
  perform set_config('safetybiz.billing_fn','off',true);
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'invoice_approved', jsonb_build_object('invoice', iid, 'number', inv.number, 'total', inv.total));
  return inv;
end $$;

-- Cancel an approved invoice that has no payments (the number is kept, never reused). A credit note is Phase 2.
create or replace function public.cancel_invoice(iid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'A reason is required'; end if;
  if exists (select 1 from invoice_payments where invoice_id = iid and removed_at is null) then raise exception 'This invoice has payments: remove them first'; end if;
  perform set_config('safetybiz.billing_fn','on',true);
  update invoices set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(reason), updated_at = now() where id = iid and status = 'approved';
  if not found then raise exception 'Only an approved invoice can be cancelled (a draft can just be emptied)'; end if;
  -- its work goes back for review so it can be billed again correctly
  update billing_lines set invoice_id = null, status = 'needs_review', review_reason = 'Invoice cancelled: ' || trim(reason) where invoice_id = iid;
  perform set_config('safetybiz.billing_fn','off',true);
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'invoice_cancelled', jsonb_build_object('invoice', iid, 'reason', reason));
end $$;

-- Called after the invoice email has gone (by the send-invoice function, as the signed-in user)
create or replace function public.mark_invoice_sent(iid uuid, sent_to text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  perform set_config('safetybiz.billing_fn','on',true);
  update invoices set sent_at = now(), sent_to = mark_invoice_sent.sent_to, send_count = send_count + 1, updated_at = now() where id = iid and status = 'approved';
  if not found then raise exception 'Only an approved invoice can be sent'; end if;
  perform set_config('safetybiz.billing_fn','off',true);
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'invoice_sent', jsonb_build_object('invoice', iid, 'to', sent_to));
end $$;

-- Record a payment matched in Xero
create or replace function public.record_invoice_payment(iid uuid, amount numeric, paid_on date, xero_ref text, note text default null, method text default 'Bank transfer')
returns public.invoice_payments
language plpgsql security definer set search_path = public as $$
declare inv invoices; paid numeric; p invoice_payments;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  select * into inv from invoices where id = iid for update;
  if inv.status is distinct from 'approved' then raise exception 'Payments can only be recorded on an approved invoice'; end if;
  if coalesce(trim(xero_ref),'') = '' then raise exception 'Enter the Xero payment reference'; end if;
  if amount is null or amount <= 0 then raise exception 'Enter the amount paid'; end if;
  if paid_on is null or paid_on > current_date then raise exception 'Enter the date the payment was received (not in the future)'; end if;
  select coalesce(sum(x.amount),0) into paid from invoice_payments x where x.invoice_id = iid and x.removed_at is null;
  if paid + amount > inv.total then raise exception 'That is more than the £% still outstanding', inv.total - paid; end if;
  if exists (select 1 from invoice_payments x where x.invoice_id = iid and lower(x.xero_ref) = lower(trim(record_invoice_payment.xero_ref)) and x.removed_at is null) then
    raise exception 'That Xero reference is already recorded on this invoice';
  end if;
  insert into invoice_payments (invoice_id, amount, paid_on, xero_ref, note, method) values (iid, amount, paid_on, trim(xero_ref), nullif(trim(note),''), coalesce(nullif(trim(method),''),'Bank transfer')) returning * into p;
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'invoice_payment', jsonb_build_object('invoice', iid, 'number', inv.number, 'amount', amount, 'xero_ref', xero_ref));
  return p;
end $$;

-- A wrongly recorded payment is removed with a reason (kept on file, not deleted)
create or replace function public.remove_invoice_payment(pid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'A reason is required'; end if;
  update invoice_payments set removed_at = now(), removed_by = auth.uid(), remove_reason = trim(reason) where id = pid and removed_at is null and source = 'manual';
  if not found then raise exception 'Payment not found'; end if;
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'invoice_payment_removed', jsonb_build_object('payment', pid, 'reason', reason));
end $$;

-- Invoices with what has been paid and what is outstanding
create or replace view public.invoices_v with (security_invoker = true) as
  select i.*, c.name as client_name, coalesce(p.paid,0)::numeric(12,2) as paid, (i.total - coalesce(p.paid,0))::numeric(12,2) as balance, p.last_paid_on,
    case when i.status <> 'approved' then i.status
         when i.total - coalesce(p.paid,0) <= 0 then 'paid'
         when i.due_date < current_date then 'overdue'
         when coalesce(p.paid,0) > 0 then 'part_paid'
         else 'outstanding' end as state
  from invoices i join clients c on c.id = i.client_id
  left join (select invoice_id, sum(amount) paid, max(paid_on) last_paid_on from invoice_payments where removed_at is null group by 1) p on p.invoice_id = i.id;

-- Approved invoices can't be edited except through the functions above
create or replace function public.trg_invoice_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Approved invoices cannot be deleted; cancel instead'; end if;
    return old;
  end if;
  if old.status <> 'draft' and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'An approved invoice cannot be changed';
  end if;
  if old.status = 'draft' and new.status <> 'draft' and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'Use Approve to approve an invoice';
  end if;
  return new;
end $$;
drop trigger if exists invoice_guard on public.invoices;
create trigger invoice_guard before update or delete on public.invoices for each row execute function public.trg_invoice_guard();

create or replace function public.trg_billing_settings_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.next_number < old.next_number and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'The next invoice number can only go up';
  end if;
  return new;
end $$;
drop trigger if exists billing_settings_guard on public.billing_settings;
create trigger billing_settings_guard before update on public.billing_settings for each row execute function public.trg_billing_settings_guard();

-- Security: billing users only. Company admins, managers and staff see nothing.
revoke all on public.billing_settings, public.billing_accounts, public.billing_services, public.rate_cards, public.invoices, public.invoice_payments, public.billing_lines, public.invoices_v from anon;
-- Table access for signed-in users (row-level security below decides what each one sees)
grant select, insert, update, delete on public.billing_accounts, public.billing_services, public.rate_cards, public.billing_lines to authenticated;
grant select, update on public.billing_settings to authenticated;
grant select, update, delete on public.invoices to authenticated;
grant select on public.invoice_payments, public.invoices_v to authenticated;
grant all on public.billing_accounts, public.billing_services, public.rate_cards, public.billing_lines, public.billing_settings, public.invoices, public.invoice_payments, public.invoices_v to service_role;
alter table public.billing_settings enable row level security;
alter table public.billing_accounts enable row level security;
alter table public.billing_services enable row level security;
alter table public.rate_cards enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.billing_lines enable row level security;
create policy bill_set_r on public.billing_settings for select to authenticated using (is_billing());
create policy bill_set_u on public.billing_settings for update to authenticated using (is_super()) with check (is_super());
create policy bill_acc on public.billing_accounts for all to authenticated using (is_billing()) with check (is_billing());
create policy bill_svc on public.billing_services for all to authenticated using (is_billing()) with check (is_billing());
create policy bill_rate on public.rate_cards for all to authenticated using (is_billing()) with check (is_billing());
create policy bill_inv_r on public.invoices for select to authenticated using (is_billing());
create policy bill_inv_u on public.invoices for update to authenticated using (is_billing() and status = 'draft') with check (is_billing() and status = 'draft');
create policy bill_inv_d on public.invoices for delete to authenticated using (is_billing() and status = 'draft');
create policy bill_pay_r on public.invoice_payments for select to authenticated using (is_billing());
create policy bill_line on public.billing_lines for all to authenticated using (is_billing()) with check (is_billing());

revoke execute on function public.is_billing(), public.agreed_rate(uuid,uuid,date), public.build_billing_drafts(), public.approve_invoice(uuid),
  public.cancel_invoice(uuid,text), public.mark_invoice_sent(uuid,text), public.record_invoice_payment(uuid,numeric,date,text,text,text),
  public.remove_invoice_payment(uuid,text), public.invoice_total(uuid) from public, anon;
grant execute on function public.is_billing(), public.agreed_rate(uuid,uuid,date), public.build_billing_drafts(), public.approve_invoice(uuid),
  public.cancel_invoice(uuid,text), public.mark_invoice_sent(uuid,text), public.record_invoice_payment(uuid,numeric,date,text,text,text),
  public.remove_invoice_payment(uuid,text) to authenticated;
-- trigger functions are never called directly
revoke execute on function public.trg_job_to_billing(), public.trg_job_billing_delete(), public.trg_job_billing_deleted(),
  public.trg_rate_fill(), public.trg_billing_line_total() from public, anon, authenticated;

-- Existing work: every certificate already issued before billing went live becomes a line
-- flagged for review ("may already be invoiced"). Safetybiz either confirms it
-- (it then goes into a draft) or marks it "Already billed" so it is never billed twice.
insert into public.billing_lines (client_id, site_id, service_id, source, service_job_id, completed_on, qty,
                                  unit_rate, rate_card_id, status, review_reason, created_by)
select j.client_id, j.site_id, s.id, 'job', j.id, coalesce(j.visit_date, j.issued_at::date), 1,
       null, null, 'needs_review', 'Completed before billing started: check whether it is already invoiced (Zoho or Xero)', j.created_by
from public.service_jobs j left join public.billing_services s on s.job_type = j.type
where j.status = 'Issued' and not exists (select 1 from public.billing_lines b where b.service_job_id = j.id);


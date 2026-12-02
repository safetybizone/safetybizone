-- Migration 019: edit an approved invoice.
-- "Edit invoice" puts an approved invoice back to draft with the same number, issue date and due date (only while it
-- has no payments recorded). Lines can then be changed, added or taken out, and "Approve again" re-locks it with the
-- same number: no new number is used. Each edit is logged in admin_log with its reason.

create or replace function public.reopen_invoice(iid uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  if coalesce(trim(reason),'') = '' then raise exception 'A reason is required'; end if;
  select * into inv from invoices where id = iid for update;
  if inv.status is distinct from 'approved' then raise exception 'Only an approved invoice can be edited'; end if;
  if exists (select 1 from invoice_payments where invoice_id = iid and removed_at is null) then
    raise exception 'This invoice has payments recorded: remove them first, or cancel the invoice';
  end if;
  if exists (select 1 from invoices where client_id = inv.client_id and work_date = inv.work_date and invoice_group = inv.invoice_group and status = 'draft') then
    raise exception 'There is already a draft for this organisation and day: approve or empty it first';
  end if;
  perform set_config('safetybiz.billing_fn','on',true);
  update invoices set status = 'draft', approved_by = null, approved_at = null, updated_at = now() where id = iid;
  perform invoice_total(iid);
  perform set_config('safetybiz.billing_fn','off',true);
  insert into admin_log(user_id, action, detail) values (auth.uid(), 'invoice_reopened', jsonb_build_object('invoice', iid, 'number', inv.number, 'total', inv.total, 'reason', trim(reason)));
end $$;
revoke execute on function public.reopen_invoice(uuid,text) from public, anon;
grant execute on function public.reopen_invoice(uuid,text) to authenticated;

-- Approve: an invoice being edited keeps its number and dates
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
  if inv.number is null then
    n := bs.next_number;
    update billing_settings set next_number = next_number + 1, updated_at = now() where id;
  end if;
  perform set_config('safetybiz.billing_fn','on',true);
  update invoices set vat_rate = case when bs.vat_registered then bs.vat_rate else 0 end where id = iid;
  perform invoice_total(iid);
  update invoices set status = 'approved', number = coalesce(inv.number, bs.number_prefix || lpad(n::text, 5, '0')),
    issue_date = coalesce(inv.issue_date, current_date), due_date = coalesce(inv.due_date, current_date + terms),
    bill_to_name = coalesce(nullif(a.billing_name,''), le.name, c.name),
    bill_to_address = coalesce(nullif(a.billing_address,''), le.registered_address, c.registered_address, c.address),
    bill_to_email = coalesce(nullif(a.billing_email,''), c.contact_email),
    po_number = coalesce(po_number, a.po_number),
    seller = to_jsonb(bs) - 'id' - 'next_number' - 'updated_at' - 'email_message',
    approved_by = auth.uid(), approved_at = now(), updated_at = now()
  where id = iid returning * into inv;
  perform set_config('safetybiz.billing_fn','off',true);
  insert into admin_log(user_id, action, detail) values (auth.uid(), case when n is null then 'invoice_reapproved' else 'invoice_approved' end, jsonb_build_object('invoice', iid, 'number', inv.number, 'total', inv.total));
  return inv;
end $$;


-- Guard: number and dates only change through Approve; a numbered draft can't be deleted
create or replace function public.trg_invoice_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Approved invoices cannot be deleted; cancel instead'; end if;
    if old.number is not null then raise exception 'This invoice already has a number: approve it again, or cancel it'; end if;
    return old;
  end if;
  if old.status <> 'draft' and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'An approved invoice cannot be changed';
  end if;
  if (new.number is distinct from old.number or new.issue_date is distinct from old.issue_date or new.due_date is distinct from old.due_date)
     and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'The invoice number and dates are set by Approve';
  end if;
  if old.status = 'draft' and new.status <> 'draft' and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'Use Approve to approve an invoice';
  end if;
  return new;
end $$;

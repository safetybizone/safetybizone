-- Migration 020: discounts on invoices.
-- A discount is a line on a draft invoice using the built-in "Discount" service (hidden from rate cards and pickers),
-- with a minus charge. Only a discount may be minus, and an invoice can't be approved with a total below zero.

insert into public.billing_services (code, name, unit, kind, active) values ('discount', 'Discount', 'discount', 'service', false)
on conflict (code) do nothing;

create or replace function public.trg_billing_line_guard() returns trigger
language plpgsql set search_path = public as $$
declare st text;
begin
  select status into st from invoices where id = coalesce(old.invoice_id, new.invoice_id);
  if st in ('approved','cancelled') and current_setting('safetybiz.billing_fn', true) is distinct from 'on' then
    raise exception 'This line is on an approved invoice and cannot change';
  end if;
  if tg_op <> 'DELETE' and new.unit_rate is not null then
    if new.unit_rate < 0 and new.service_id is distinct from (select id from billing_services where code = 'discount') then
      raise exception 'Only a discount can have a minus charge';
    end if;
    if new.unit_rate > 0 and new.service_id = (select id from billing_services where code = 'discount') then
      raise exception 'A discount is a minus amount';
    end if;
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

create or replace function public.approve_invoice(iid uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare inv invoices; bs billing_settings; c clients; a billing_accounts; le legal_entities; n int; terms int;
begin
  if not is_billing() then raise exception 'Not allowed'; end if;
  select * into inv from invoices where id = iid for update;
  if inv.id is null or inv.status <> 'draft' then raise exception 'Only a draft can be approved'; end if;
  if not exists (select 1 from billing_lines where invoice_id = iid and status = 'in_draft') then raise exception 'Add at least one line'; end if;
  if (select coalesce(sum(amount),0) from billing_lines where invoice_id = iid and status = 'in_draft') < 0 then
    raise exception 'The discount is more than the invoice: reduce it';
  end if;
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

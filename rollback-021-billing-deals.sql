-- Rollback 021: remove deals (deal lines already on invoices stay as plain discount lines)
drop function if exists public.apply_deal(uuid,uuid);
drop index if exists public.billing_lines_one_deal_per_site;
alter table public.billing_lines drop column if exists deal_id;
drop table if exists public.billing_deal_services;
drop table if exists public.billing_deals;
drop function if exists public.trg_deal_guard();

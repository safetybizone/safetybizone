-- Safetybiz One — undo migration 026 (Safetybiz AI). Removes the AI tables (and the question log) and functions.
drop function if exists public.ai_overview(int);
drop function if exists public.ai_client(uuid);
drop function if exists public.ai_items(int, uuid, boolean);
drop function if exists public.ai_find_clients(text);
drop function if exists public.ai_month_spend();
drop function if exists public.ai_guard();
drop table if exists public.ai_summaries;
drop table if exists public.ai_log;
drop table if exists public.ai_settings;
alter table public.compliance_doc_types drop column if exists service_code;

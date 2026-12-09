-- Undo migration 024 (job templates and the monthly fire safety check). Refuses if monthly check jobs exist.
do $$ begin
  if exists (select 1 from public.service_jobs where type = 'mfc') then raise exception 'Monthly fire safety check jobs exist: remove them first'; end if;
end $$;
drop function if exists public.jt_new_draft(uuid), public.jt_copy(uuid, text, text, text, text), public.jt_submit(uuid, text),
  public.jt_review(uuid, boolean, jsonb, text, text, text, text, text, text), public.jt_record_review(uuid, jsonb, text, text, text, text, text),
  public.jt_set_active(uuid, boolean), public.jt_need_super();
drop table if exists public.job_template_versions;
drop function if exists public.jtv_guard();
drop table if exists public.job_templates;
drop function if exists public.job_template_touch();
alter table public.service_jobs drop constraint if exists service_jobs_type_check;
alter table public.service_jobs add constraint service_jobs_type_check check (type in ('fra','fa','el','ext','pat'));
delete from public.billing_services where code = 'mfc' and not exists (select 1 from public.billing_lines l where l.service_id = billing_services.id) and not exists (select 1 from public.rate_cards r where r.service_id = billing_services.id);
delete from public.compliance_doc_types t where name = 'Monthly fire safety check' and not exists (select 1 from public.site_documents d where d.doc_type_id = t.id);

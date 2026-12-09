-- Safetybiz One migration 024: job templates for Safetybiz service jobs (9 Dec 2026).
-- A job template is a version of one of the service forms (fire risk assessment, fire alarm, emergency lighting,
-- extinguishers, PAT, monthly fire safety check) with its own questions, e.g. "Fire risk assessment – care home" or
-- "Fire extinguisher commissioning". Each service also has a standard template (is_standard): the form new jobs use
-- by default, editable by Safetybiz; other templates add their sections to it. Engineers pick a template when they start a service job; the job keeps a copy
-- of the template's questions, so editing a template never changes a job already started or a certificate issued.
--  * Safetybiz administrators read templates; only superadmins add, change or retire them. Clients never see them.
--  * New service: monthly fire safety check ('mfc'), certificate due again after one month, filed in the
--    Compliance centre as "Monthly fire safety check" (only shown for sites that have one) and billed as a visit.
-- Run once; safe to run again.

create table if not exists public.job_templates (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  service text not null check (service in ('fra','fa','el','ext','pat','mfc')),
  name text not null,
  description text,
  title text,                         -- certificate title, e.g. 'Fire Extinguisher Commissioning Certificate'
  std_long text,                      -- the standards sentence on the certificate (optional)
  visit_type text,                    -- visit type preset on new jobs
  months int check (months between 1 and 60),  -- next due after this many months (optional)
  preset jsonb not null default '{}'::jsonb,   -- answers filled in on new jobs, e.g. {"use":"Care home"}
  fields jsonb not null default '[]'::jsonb,   -- extra details: [{k, l, t?, o?}]
  groups jsonb not null default '[]'::jsonb,   -- question sections: [{t, items: [[ref, text]]}]
  replace_groups boolean not null default false, -- true: use only these sections; false: add them after the standard ones
  is_standard boolean not null default false,  -- the service's standard form (one per service): its details and sections are the whole form
  version int not null default 1,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.job_templates add column if not exists is_standard boolean not null default false;
create unique index if not exists job_templates_one_standard on public.job_templates (service) where is_standard;
alter table public.job_templates enable row level security;
drop policy if exists jt_admin_read on public.job_templates;
create policy jt_admin_read on public.job_templates for select to authenticated using (public.is_admin());
drop policy if exists jt_super on public.job_templates;
create policy jt_super on public.job_templates for all to authenticated using (public.is_super()) with check (public.is_super());
revoke all on public.job_templates from anon;
grant select, insert, update, delete on public.job_templates to authenticated;

create or replace function public.job_template_touch() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists job_template_touch on public.job_templates;
create trigger job_template_touch before update on public.job_templates for each row execute function public.job_template_touch();

-- Monthly fire safety check: a new service job type.
alter table public.service_jobs drop constraint if exists service_jobs_type_check;
alter table public.service_jobs add constraint service_jobs_type_check check (type in ('fra','fa','el','ext','pat','mfc'));
insert into public.billing_services (code, name, unit, job_type) values ('mfc', 'Monthly fire safety check', 'visit', 'mfc')
on conflict (code) do nothing;
insert into public.compliance_doc_types (name, category, validity_months, sort, description, default_applies)
select 'Monthly fire safety check', 'Fire', 1, 55, 'Monthly check of the fire alarm, emergency lighting, extinguishers, fire doors and escape routes by Safetybiz.', false
where not exists (select 1 from public.compliance_doc_types where name = 'Monthly fire safety check');

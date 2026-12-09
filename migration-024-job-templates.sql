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

-- ---------- Versions, technical review and publication ----------
-- Every job template has numbered versions. A version is a Draft (editable), then Awaiting review, then Published
-- (live: new jobs use it) and later Superseded. Each version keeps its own full content and its review record:
-- the standards and guidance (with editions) it was checked against, review scope, evidence, reviewer and competence.
-- job_templates holds a copy of the live (published) version, which is what the job picker reads. Jobs keep a copy of
-- the version they started with (service_jobs.data.tpl), so publishing a new version never changes them.
-- Only superadmins change templates, and only through the functions below; nobody edits a published version.
alter table public.job_templates add column if not exists doc_type text;            -- Compliance centre document type to file under (default: the service's)
alter table public.job_templates add column if not exists published_version int;    -- null: never published, so not in the job picker
alter table public.job_templates add column if not exists published_version_id uuid;
alter table public.job_templates add column if not exists copied_from uuid references public.job_templates(id) on delete set null;

create table if not exists public.job_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.job_templates(id) on delete cascade,
  version int not null,
  status text not null default 'Draft' check (status in ('Draft','Awaiting review','Published','Superseded')),
  -- content (the same fields as job_templates)
  name text not null, description text, title text, std_long text, visit_type text,
  months int check (months between 1 and 60),
  preset jsonb not null default '{}'::jsonb, fields jsonb not null default '[]'::jsonb, groups jsonb not null default '[]'::jsonb,
  replace_groups boolean not null default false, doc_type text,
  -- review record
  change_note text,
  standards jsonb not null default '[]'::jsonb,   -- ["PAS 79-1:2020", ...] with editions
  guidance text, review_scope text, evidence text, reviewer_name text, reviewer_competence text, review_note text,
  submitted_by uuid, submitted_at timestamptz, reviewed_by uuid, reviewed_at timestamptz, published_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (template_id, version)
);
create index if not exists job_template_versions_tpl on public.job_template_versions (template_id);
alter table public.job_template_versions enable row level security;
drop policy if exists jtv_admin_read on public.job_template_versions;
create policy jtv_admin_read on public.job_template_versions for select to authenticated using (public.is_admin());
drop policy if exists jtv_super_edit on public.job_template_versions;
create policy jtv_super_edit on public.job_template_versions for update to authenticated using (public.is_super() and status = 'Draft') with check (public.is_super());
drop policy if exists jtv_super_del on public.job_template_versions;
create policy jtv_super_del on public.job_template_versions for delete to authenticated using (public.is_super() and status = 'Draft');
revoke all on public.job_template_versions from anon;
grant select, update, delete on public.job_template_versions to authenticated;

-- Templates themselves are now changed only through the functions below.
drop policy if exists jt_super on public.job_templates;
revoke insert, update, delete on public.job_templates from authenticated;

-- Only a draft can be edited, and the status only moves through the functions below.
create or replace function public.jtv_guard() returns trigger
language plpgsql set search_path = public as $$
declare via boolean := current_user not in ('authenticated', 'anon'); -- the jt_* functions run as their owner; app users can only edit drafts
begin
  if tg_op = 'DELETE' then
    if old.status <> 'Draft' and not via then raise exception 'Only a draft version can be deleted'; end if;
    return old;
  end if;
  if not via then
    if old.status <> 'Draft' then raise exception 'Version % is %: only a draft can be changed', old.version, lower(old.status); end if;
    if new.status is distinct from old.status or new.version <> old.version or new.template_id <> old.template_id
       or new.reviewed_at is distinct from old.reviewed_at or new.reviewer_name is distinct from old.reviewer_name
       or new.published_at is distinct from old.published_at or new.submitted_at is distinct from old.submitted_at then
      raise exception 'Submit the draft for technical review to change its status';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists jtv_guard on public.job_template_versions;
create trigger jtv_guard before update or delete on public.job_template_versions for each row execute function public.jtv_guard();

create or replace function public.jt_need_super() returns void
language plpgsql set search_path = public as $$
begin
  if not public.is_super() then raise exception 'Only Safetybiz superadmins can change job templates'; end if;
end $$;

-- Start a new draft version from the latest version.
create or replace function public.jt_new_draft(p_template uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.job_template_versions; nid uuid;
begin
  perform public.jt_need_super();
  if exists (select 1 from job_template_versions where template_id = p_template and status in ('Draft','Awaiting review')) then
    raise exception 'This template already has a version in draft or awaiting review';
  end if;
  select * into v from job_template_versions where template_id = p_template order by version desc limit 1;
  if v.id is null then raise exception 'Template not found'; end if;
  insert into job_template_versions (template_id, version, status, name, description, title, std_long, visit_type, months, preset, fields, groups, replace_groups, doc_type, standards, guidance)
  values (p_template, v.version + 1, 'Draft', v.name, v.description, v.title, v.std_long, v.visit_type, v.months, v.preset, v.fields, v.groups, v.replace_groups, v.doc_type, v.standards, v.guidance)
  returning id into nid;
  return nid;
end $$;

-- Copy a template (its live version, or its latest if never published) to a new template, as a version 1 draft.
create or replace function public.jt_copy(p_source uuid, p_name text, p_description text default null, p_title text default null, p_doc_type text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.job_templates; v public.job_template_versions; tid uuid;
begin
  perform public.jt_need_super();
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name for the new template'; end if;
  select * into s from job_templates where id = p_source;
  if s.id is null then raise exception 'Template not found'; end if;
  select * into v from job_template_versions where template_id = p_source order by (status = 'Published') desc, version desc limit 1;
  if v.id is null then raise exception 'This template has no versions to copy'; end if;
  insert into job_templates (service, name, description, title, std_long, visit_type, months, preset, fields, groups, replace_groups, is_standard, doc_type, version, active, sort, copied_from, published_version)
  values (s.service, trim(p_name), coalesce(p_description, v.description), coalesce(nullif(trim(p_title), ''), v.title), v.std_long, v.visit_type, v.months, v.preset, v.fields, v.groups,
          v.replace_groups or s.is_standard, false, coalesce(nullif(trim(p_doc_type), ''), v.doc_type), 1, true, s.sort + 1, p_source, null)
  returning id into tid;
  insert into job_template_versions (template_id, version, status, name, description, title, std_long, visit_type, months, preset, fields, groups, replace_groups, doc_type, standards, guidance, change_note)
  select tid, 1, 'Draft', t.name, t.description, t.title, t.std_long, t.visit_type, t.months, t.preset, t.fields, t.groups, t.replace_groups, t.doc_type, v.standards, v.guidance,
         'Copied from ' || v.name || ' v' || v.version
  from job_templates t where t.id = tid;
  return tid;
end $$;

-- Send a draft to technical review. It is locked from here.
create or replace function public.jt_submit(p_version uuid, p_change_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_template_versions;
begin
  perform public.jt_need_super();
  select * into v from job_template_versions where id = p_version for update;
  if v.id is null or v.status <> 'Draft' then raise exception 'Only a draft can be sent for technical review'; end if;
  if jsonb_array_length(v.groups) = 0 then raise exception 'Add at least one section of questions'; end if;
  update job_template_versions set status = 'Awaiting review', submitted_by = auth.uid(), submitted_at = now(), review_note = null,
    change_note = coalesce(nullif(trim(p_change_note), ''), change_note) where id = p_version;
end $$;

-- Technical review: approve and publish (new jobs use it from now on), or send back to draft with a note.
create or replace function public.jt_review(p_version uuid, p_approve boolean, p_standards jsonb default '[]', p_guidance text default null,
  p_scope text default null, p_evidence text default null, p_reviewer text default null, p_competence text default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_template_versions;
begin
  perform public.jt_need_super();
  select * into v from job_template_versions where id = p_version for update;
  if v.id is null or v.status <> 'Awaiting review' then raise exception 'This version is not awaiting technical review'; end if;
  if not p_approve then
    update job_template_versions set status = 'Draft', review_note = nullif(trim(p_note), ''), submitted_at = null, submitted_by = null where id = p_version;
    return;
  end if;
  if jsonb_typeof(p_standards) <> 'array' or jsonb_array_length(p_standards) = 0 then raise exception 'Record the standards and editions checked against'; end if;
  if coalesce(trim(p_scope), '') = '' or coalesce(trim(p_evidence), '') = '' or coalesce(trim(p_reviewer), '') = '' or coalesce(trim(p_competence), '') = '' then
    raise exception 'Record the review scope, evidence, reviewer and competence';
  end if;
  update job_template_versions set status = 'Superseded' where template_id = v.template_id and status = 'Published';
  update job_template_versions set status = 'Published', standards = p_standards, guidance = nullif(trim(p_guidance), ''), review_scope = trim(p_scope),
    evidence = trim(p_evidence), reviewer_name = trim(p_reviewer), reviewer_competence = trim(p_competence), review_note = nullif(trim(p_note), ''),
    reviewed_by = auth.uid(), reviewed_at = now(), published_at = now() where id = p_version;
  update job_templates set name = v.name, description = v.description, title = v.title, std_long = v.std_long, visit_type = v.visit_type, months = v.months,
    preset = v.preset, fields = v.fields, groups = v.groups, replace_groups = v.replace_groups, doc_type = v.doc_type,
    version = v.version, published_version = v.version, published_version_id = v.id where id = v.template_id;
end $$;

-- Add the review record to a version published before reviews were recorded (the forms already in use).
create or replace function public.jt_record_review(p_version uuid, p_standards jsonb, p_guidance text, p_scope text, p_evidence text, p_reviewer text, p_competence text) returns void
language plpgsql security definer set search_path = public as $$
declare v public.job_template_versions;
begin
  perform public.jt_need_super();
  select * into v from job_template_versions where id = p_version for update;
  if v.id is null or v.status not in ('Published','Superseded') or v.reviewer_name is not null then raise exception 'This version already has a review record'; end if;
  if jsonb_typeof(p_standards) <> 'array' or jsonb_array_length(p_standards) = 0 or coalesce(trim(p_reviewer), '') = '' then raise exception 'Record the standards and the reviewer'; end if;
  update job_template_versions set standards = p_standards, guidance = nullif(trim(p_guidance), ''), review_scope = nullif(trim(p_scope), ''), evidence = nullif(trim(p_evidence), ''),
    reviewer_name = trim(p_reviewer), reviewer_competence = nullif(trim(p_competence), ''), reviewed_by = auth.uid(), reviewed_at = now() where id = p_version;
end $$;

-- Retire a template (hidden from the job picker) or bring it back. Standard forms can't be retired.
create or replace function public.jt_set_active(p_template uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.jt_need_super();
  if not p_active and exists (select 1 from job_templates where id = p_template and is_standard) then raise exception 'The standard form for a service can''t be retired'; end if;
  update job_templates set active = p_active where id = p_template;
end $$;

revoke all on function public.jt_new_draft(uuid), public.jt_copy(uuid, text, text, text, text), public.jt_submit(uuid, text),
  public.jt_review(uuid, boolean, jsonb, text, text, text, text, text, text), public.jt_record_review(uuid, jsonb, text, text, text, text, text),
  public.jt_set_active(uuid, boolean) from public, anon;
grant execute on function public.jt_new_draft(uuid), public.jt_copy(uuid, text, text, text, text), public.jt_submit(uuid, text),
  public.jt_review(uuid, boolean, jsonb, text, text, text, text, text, text), public.jt_record_review(uuid, jsonb, text, text, text, text, text),
  public.jt_set_active(uuid, boolean) to authenticated;

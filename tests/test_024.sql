-- Checks for migration 024 (job templates, monthly fire safety check). Run on the local test copy after data-024; rolled back.
begin;
create temp table r (n serial, name text, ok boolean);
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, true); perform set_config('request.jwt.claim.role', 'authenticated', true); end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;  -- superadmin
insert into r(name, ok) select 'superadmin sees the 6 standard and 2 starter job templates', count(*) = 8 and count(*) filter (where is_standard) = 6 from job_templates;
insert into r(name, ok) select 'forms in use start published, new ones awaiting review', (select count(*) from job_template_versions where status = 'Published') = 5 and (select count(*) from job_template_versions where status = 'Awaiting review') = 3;
insert into r(name, ok) select 'only published templates have a live version', (select count(*) from job_templates where published_version is not null) = 5 and not exists (select 1 from job_templates where code = 'FRA-CARE' and published_version is not null);
do $$ begin
  begin insert into job_templates (code, service, name) values ('T-X', 'fra', 'Direct insert'); insert into r(name, ok) values ('templates are not written directly, even by a superadmin', false);
  exception when insufficient_privilege then insert into r(name, ok) values ('templates are not written directly, even by a superadmin', true); end;
end $$;
-- copy, edit the draft, submit, send back, resubmit, approve
create temp table ids (k text, id uuid); grant all on ids to authenticated;
insert into ids select 'hmo', public.jt_copy((select id from job_templates where code = 'STD-FRA'), 'FRA – HMO', null, 'Fire Risk Assessment – HMO', null);
insert into r(name, ok) select 'copy is a new template with a v1 draft holding the whole form', exists (select 1 from job_template_versions v join ids on ids.id = v.template_id where v.version = 1 and v.status = 'Draft' and jsonb_array_length(v.groups) = 18) and (select copied_from is not null and published_version is null and replace_groups from job_templates where id = (select id from ids where k = 'hmo'));
update job_template_versions set groups = groups || '[{"t":"HMO","items":[["H1","Each letting has a fire door"]]}]'::jsonb where template_id = (select id from ids where k = 'hmo');
insert into r(name, ok) select 'superadmin edits a draft', (select jsonb_array_length(groups) from job_template_versions where template_id = (select id from ids where k = 'hmo')) = 19;
do $$ begin
  begin update job_template_versions set status = 'Published' where template_id = (select id from ids where k = 'hmo'); insert into r(name, ok) values ('status cannot be set directly', false);
  exception when raise_exception then insert into r(name, ok) values ('status cannot be set directly', true); end;
end $$;
select public.jt_submit((select v.id from job_template_versions v join ids on ids.id = v.template_id), 'HMO version');
do $$ begin
  begin update job_template_versions set name = 'changed' where template_id = (select id from ids where k = 'hmo');
    insert into r(name, ok) select 'a version awaiting review cannot be edited', not exists (select 1 from job_template_versions where name = 'changed');
  exception when raise_exception then insert into r(name, ok) values ('a version awaiting review cannot be edited', true); end;
end $$;
do $$ begin
  begin perform public.jt_review((select v.id from job_template_versions v join ids on ids.id = v.template_id), true, '[]'); insert into r(name, ok) values ('approval needs the review record', false);
  exception when raise_exception then insert into r(name, ok) values ('approval needs the review record', true); end;
end $$;
select public.jt_review((select v.id from job_template_versions v join ids on ids.id = v.template_id), false, p_note => 'Add a question on fire doors');
insert into r(name, ok) select 'send back returns the version to draft with a note', exists (select 1 from job_template_versions v join ids on ids.id = v.template_id where v.status = 'Draft' and v.review_note like 'Add a question%');
select public.jt_submit((select v.id from job_template_versions v join ids on ids.id = v.template_id));
select public.jt_review((select v.id from job_template_versions v join ids on ids.id = v.template_id), true, '["PAS 79-1:2020"]', null, 'Whole form and client document', 'Checked', 'Clare Wilson', 'IFE Member');
insert into r(name, ok) select 'approval publishes the version to the template', (select published_version = 1 and jsonb_array_length(groups) = 19 and published_version_id is not null from job_templates where id = (select id from ids where k = 'hmo'));
insert into ids select 'v2', public.jt_new_draft((select id from ids where k = 'hmo'));
do $$ begin
  begin perform public.jt_new_draft((select id from ids where k = 'hmo')); insert into r(name, ok) values ('only one draft at a time', false);
  exception when raise_exception then insert into r(name, ok) values ('only one draft at a time', true); end;
end $$;
select public.jt_submit((select id from ids where k = 'v2'));
select public.jt_review((select id from ids where k = 'v2'), true, '["PAS 79-1:2020"]', null, 'Changed sections only', 'Checked', 'Clare Wilson', 'IFE Member');
insert into r(name, ok) select 'publishing v2 supersedes v1', (select string_agg(version || status, ',' order by version) from job_template_versions where template_id = (select id from ids where k = 'hmo')) = '1Superseded,2Published' and (select published_version from job_templates where id = (select id from ids where k = 'hmo')) = 2;
do $$ begin
  begin delete from job_template_versions where template_id = (select id from ids where k = 'hmo') and version = 1; 
    insert into r(name, ok) select 'published versions cannot be deleted', exists (select 1 from job_template_versions where template_id = (select id from ids where k = 'hmo') and version = 1);
  exception when raise_exception then insert into r(name, ok) values ('published versions cannot be deleted', true); end;
end $$;
select public.jt_record_review((select v.id from job_template_versions v join job_templates t on t.id = v.template_id where t.code = 'STD-FA'), '["BS 5839-1:2025"]', null, 'Whole form', 'Checked', 'Clare Wilson', 'FIA');
insert into r(name, ok) select 'a review record is added to a form already in use', exists (select 1 from job_template_versions v join job_templates t on t.id = v.template_id where t.code = 'STD-FA' and v.reviewer_name = 'Clare Wilson' and v.standards ? 'BS 5839-1:2025');
do $$ begin
  begin perform public.jt_set_active((select id from job_templates where code = 'STD-FRA'), false); insert into r(name, ok) values ('standard forms cannot be retired', false);
  exception when raise_exception then insert into r(name, ok) values ('standard forms cannot be retired', true); end;
end $$;
insert into service_jobs (site_id, client_id, type, cert_no, status, visit_date, interval_months, data)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'mfc', 'SB-MFC-TEST', 'Draft', current_date, 1, '{"visit_type":"Monthly visit","f":{},"ans":{},"reg":[],"r":{},"fx":[],"summary":""}');
insert into r(name, ok) select 'a monthly fire safety check job can be created', exists (select 1 from service_jobs where cert_no = 'SB-MFC-TEST');
reset role;
do $$ begin
  begin insert into job_templates (code, service, name, is_standard) values ('T-STD2', 'fra', 'Second standard', true);
    insert into r(name, ok) values ('only one standard template per service', false);
  exception when unique_violation then insert into r(name, ok) values ('only one standard template per service', true); end;
end $$;
insert into r(name, ok) select 'monthly check is a billing service', exists (select 1 from billing_services where code = 'mfc' and job_type = 'mfc');
insert into r(name, ok) select 'monthly check document type does not apply by default', exists (select 1 from compliance_doc_types where name = 'Monthly fire safety check' and validity_months = 1 and not default_applies);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); set local role authenticated;  -- Safetybiz admin
insert into r(name, ok) select 'Safetybiz admin reads job templates and versions', (select count(*) from job_templates) = 9 and (select count(*) from job_template_versions) = 10;
update job_template_versions set name = 'hacked' where status = 'Draft';
insert into r(name, ok) select 'Safetybiz admin cannot edit a draft', not exists (select 1 from job_template_versions where name = 'hacked');
do $$ begin
  begin perform public.jt_new_draft((select id from job_templates where code = 'STD-FRA')); insert into r(name, ok) values ('Safetybiz admin cannot start a version', false);
  exception when raise_exception then insert into r(name, ok) values ('Safetybiz admin cannot start a version', true); end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); set local role authenticated;  -- org admin
insert into r(name, ok) select 'organisation admin cannot see job templates or versions', not exists (select 1 from job_templates) and not exists (select 1 from job_template_versions);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5'); set local role authenticated;  -- manager
insert into r(name, ok) select 'manager cannot see job templates', not exists (select 1 from job_templates);
reset role;
do $$ begin
  begin insert into service_jobs (site_id, client_id, type, cert_no, status, visit_date, interval_months, data) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'xyz', 'X', 'Draft', current_date, 1, '{}');
    insert into r(name, ok) values ('unknown job types still refused', false);
  exception when check_violation then insert into r(name, ok) values ('unknown job types still refused', true); end;
end $$;
select n, case when ok then 'PASS' else 'FAIL' end, name from r order by n;
select count(*) filter (where ok) || ' / ' || count(*) || ' passed' from r;
rollback;

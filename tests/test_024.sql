-- Checks for migration 024 (job templates, monthly fire safety check). Run on the local test copy after data-024; rolled back.
begin;
create temp table r (n serial, name text, ok boolean);
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, true); perform set_config('request.jwt.claim.role', 'authenticated', true); end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;  -- superadmin
insert into r(name, ok) select 'superadmin sees the 6 standard and 2 starter job templates', count(*) = 8 and count(*) filter (where is_standard) = 6 from job_templates;
insert into job_templates (code, service, name, groups) values ('T-HMO', 'fra', 'FRA – HMO', '[{"t":"HMO","items":[["H1","Test"]]}]');
insert into r(name, ok) select 'superadmin adds a job template', exists (select 1 from job_templates where code = 'T-HMO');
update job_templates set version = version + 1 where code = 'T-HMO';
insert into r(name, ok) select 'touch trigger sets updated_by', (select updated_by from job_templates where code = 'T-HMO') = '00000000-0000-0000-0000-0000000000a1';
insert into service_jobs (site_id, client_id, type, cert_no, status, visit_date, interval_months, data)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'mfc', 'SB-MFC-TEST', 'Draft', current_date, 1, '{"visit_type":"Monthly visit","f":{},"ans":{},"reg":[],"r":{},"fx":[],"summary":""}');
insert into r(name, ok) select 'a monthly fire safety check job can be created', exists (select 1 from service_jobs where cert_no = 'SB-MFC-TEST');
do $$ begin
  begin insert into job_templates (code, service, name, is_standard) values ('T-STD2', 'fra', 'Second standard', true);
    insert into r(name, ok) values ('only one standard template per service', false);
  exception when unique_violation then insert into r(name, ok) values ('only one standard template per service', true); end;
end $$;
reset role;
insert into r(name, ok) select 'monthly check is a billing service', exists (select 1 from billing_services where code = 'mfc' and job_type = 'mfc');
insert into r(name, ok) select 'monthly check document type does not apply by default', exists (select 1 from compliance_doc_types where name = 'Monthly fire safety check' and validity_months = 1 and not default_applies);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); set local role authenticated;  -- Safetybiz admin
insert into r(name, ok) select 'Safetybiz admin reads job templates', count(*) = 9 from job_templates;
update job_templates set name = 'hacked' where code = 'FRA-CARE';
insert into r(name, ok) select 'Safetybiz admin cannot edit', not exists (select 1 from job_templates where name = 'hacked');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); set local role authenticated;  -- org admin
insert into r(name, ok) select 'organisation admin cannot see job templates', not exists (select 1 from job_templates);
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

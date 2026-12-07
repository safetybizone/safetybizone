-- Checks for migration 023 (Template library). Run on the local test copy after data-023 and the local seed; rolled back.
begin;
create temp table r (n serial, name text, ok boolean);
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, true); perform set_config('request.jwt.claim.role', 'authenticated', true); end $$;
-- a template only for Construction, and one for organisation administrators only
insert into library_templates (code, title, area, kind, sectors, content) values ('T-CON', 'Scaffold check', 'Health and safety', 'Checklist', '{Construction}', '{"kind":"tick","items":["x"]}');
insert into library_templates (code, title, area, kind, sectors, audience, content) values ('T-ADM', 'Board report', 'Health and safety', 'Form', '{General}', 'admins', '{}');
insert into library_templates (code, title, area, kind, sectors, active, content) values ('T-OLD', 'Retired one', 'Fire safety', 'Form', '{General}', false, '{}');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;  -- superadmin
insert into r(name, ok) select 'superadmin sees all, retired too', count(*) = (select count(*) from library_templates) and bool_or(code = 'T-OLD') from library_templates;
update library_templates set version = version + 1, change_note = 'test' where code = 'FS01';
insert into r(name, ok) select 'superadmin can publish a new version', (select version from library_templates where code = 'FS01') = 2;
insert into r(name, ok) select 'touch trigger sets updated_by', (select updated_by from library_templates where code = 'FS01') = '00000000-0000-0000-0000-0000000000a1';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2'); set local role authenticated;  -- Safetybiz admin (not super)
insert into r(name, ok) select 'Safetybiz admin sees all', count(*) = 48 from library_templates;
update library_templates set title = 'hacked' where code = 'FS02';
insert into r(name, ok) select 'Safetybiz admin cannot edit', not exists (select 1 from library_templates where title = 'hacked');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); set local role authenticated;  -- ZK org admin (catering)
insert into r(name, ok) select 'org admin sees General + catering food templates', count(*) filter (where area = 'Food safety') = 17 and count(*) filter (where code = 'FA01') = 1 from library_templates;
insert into r(name, ok) select 'org admin does not see other sectors', not exists (select 1 from library_templates where code = 'T-CON');
insert into r(name, ok) select 'org admin does not see retired', not exists (select 1 from library_templates where code = 'T-OLD');
insert into r(name, ok) select 'org admin sees admins-only template', exists (select 1 from library_templates where code = 'T-ADM');
update library_templates set title = 'hacked' where code = 'FS02';
insert into r(name, ok) select 'org admin cannot edit', not exists (select 1 from library_templates where title = 'hacked');
reset role;
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a4', true);
  set local role authenticated;
  begin insert into library_templates (title, area, kind) values ('mine', 'Fire safety', 'Form'); exception when others then null; end;
  reset role;
end $$;
insert into r(name, ok) select 'org admin cannot add', not exists (select 1 from library_templates where title = 'mine');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5'); set local role authenticated;  -- ZK manager
insert into r(name, ok) select 'manager sees General + catering', count(*) filter (where area = 'Food safety') = 17 and count(*) filter (where code = 'FS01') = 1 from library_templates;
insert into r(name, ok) select 'manager does not see admins-only', not exists (select 1 from library_templates where code = 'T-ADM');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6'); set local role authenticated;  -- ZK staff
insert into r(name, ok) select 'staff see nothing', not exists (select 1 from library_templates);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a7'); set local role authenticated;  -- Koottaan (construction)
insert into r(name, ok) select 'construction org sees its sector template, no food', exists (select 1 from library_templates where code = 'T-CON') and not exists (select 1 from library_templates where area = 'Food safety');
reset role;
select n, case when ok then 'PASS' else 'FAIL' end, name from r order by n;
select count(*) filter (where ok) || ' / ' || count(*) || ' passed' from r;
rollback;

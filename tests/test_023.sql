-- Database rules for the food safety plan builder (migration 023 (brand plans)). Run on the test copy only.
-- psql -v ON_ERROR_STOP=1 -f tests/test_023.sql   (everything is rolled back at the end)
begin;
create temp table t_res(n serial, name text, ok boolean, detail text);
grant all on t_res, t_res_n_seq to authenticated;
create or replace function pg_temp.who(u uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u::text, true), set_config('request.jwt.claim.role','authenticated', true); $$;
create or replace function pg_temp.ok(name text, cond boolean, detail text default '') returns void language sql as $$
  insert into t_res(name, ok, detail) values (name, coalesce(cond,false), detail); $$;
-- Runs a statement and records whether it raised an error (expect_fail) or not
create or replace function pg_temp.try(name text, stmt text, expect_fail boolean) returns void language plpgsql as $$
declare n int; begin
  execute stmt; get diagnostics n = row_count;
  -- an UPDATE/DELETE hidden by RLS touches 0 rows; count that as refused
  if stmt ~* '^\s*(update|delete)' and n = 0 then
    insert into t_res(name, ok, detail) values (name, expect_fail, '0 rows'); return; end if;
  insert into t_res(name, ok, detail) values (name, not expect_fail, 'ran');
exception when others then
  insert into t_res(name, ok, detail) values (name, expect_fail, sqlerrm);
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Extra people: another organisation's admin, a manager with no sites, a staff member
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000e1','owner@koottaan.test'),
 ('00000000-0000-0000-0000-0000000000e2','mgr@zkgroup.test'),('00000000-0000-0000-0000-0000000000e3','staff@zkgroup.test');
update profiles set role='client_admin', client_id='00000000-0000-0000-0000-0000000000c2', full_name='Kay Other' where id='00000000-0000-0000-0000-0000000000e1';
update profiles set role='manager', client_id='00000000-0000-0000-0000-0000000000c1', full_name='Max Manager' where id='00000000-0000-0000-0000-0000000000e2';
update profiles set role='staff', client_id='00000000-0000-0000-0000-0000000000c1', full_name='Sol Staff' where id='00000000-0000-0000-0000-0000000000e3';

\set P '''00000000-0000-0000-0000-00000000f001'''
\set ADMIN '00000000-0000-0000-0000-0000000000a2'
\set CA '00000000-0000-0000-0000-0000000000a4'
\set OTHER '00000000-0000-0000-0000-0000000000e1'
\set MGR '00000000-0000-0000-0000-0000000000e2'
\set STAFF '00000000-0000-0000-0000-0000000000e3'


update profiles set unit_id='00000000-0000-0000-0000-0000000000d1' where id='00000000-0000-0000-0000-0000000000e2';  -- manager of the GDK brand
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000e4','exeter@zkgroup.test');
update profiles set role='manager', client_id='00000000-0000-0000-0000-0000000000c1', full_name='Exeter Manager' where id='00000000-0000-0000-0000-0000000000e4';
\set M2 '00000000-0000-0000-0000-0000000000e4'
set role authenticated;
select pg_temp.who(:'ADMIN');
select pg_temp.try('admin creates a brand plan', $q$insert into food_plans(id,client_id,brand_id,title,template_key) values ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000d1','GDK plan','catering')$q$, false);
select pg_temp.try('working copy saved', $q$insert into food_plan_drafts(plan_id,content) values ('00000000-0000-0000-0000-00000000f001','{"a":1}')$q$, false);
select pg_temp.try('brand from another organisation refused', $q$insert into food_plans(client_id,brand_id,title) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000d2','Bad')$q$, true);
select pg_temp.try('a plan needs a site or a brand', $q$insert into food_plans(client_id,title) values ('00000000-0000-0000-0000-0000000000c1','None')$q$, true);
select pg_temp.try('not both a site and a brand', $q$insert into food_plans(client_id,site_id,brand_id,title) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000d1','Both')$q$, true);
select pg_temp.try('admin locks v1 of the brand plan', $q$select food_lock_version('00000000-0000-0000-0000-00000000f001','First issue')$q$, false);
select pg_temp.ok('version records the brand', (select brand_id = '00000000-0000-0000-0000-0000000000d1' and site_id is null from food_plan_versions where plan_id=:P));
select pg_temp.try('brand cannot change after versions', $q$update food_plans set brand_id=null, site_id='00000000-0000-0000-0000-0000000000b1' where id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.who(:'CA');
select pg_temp.ok('client admin sees the brand plan', (select count(*)=1 from food_plans where id=:P));
select pg_temp.try('client admin signs the brand plan', $q$select food_sign_version('00000000-0000-0000-0000-00000000f001',1,'Zia Khan','Director','data:image/png;base64,AAAA','I approve')$q$, false);
select pg_temp.who(:'MGR');
select pg_temp.ok('manager of a brand site sees the plan', (select count(*)=1 from food_plans where id=:P));
select pg_temp.ok('and its versions and sign-off', (select count(*)=1 from food_plan_versions where plan_id=:P) and (select count(*)=1 from food_plan_signoffs where plan_id=:P));
select pg_temp.ok('but not the working copy', (select count(*)=0 from food_plan_drafts where plan_id=:P));
select pg_temp.who(:'M2');
select pg_temp.ok('manager of a site outside the brand sees nothing', (select count(*)=0 from food_plans where id=:P) and (select count(*)=0 from food_plan_versions where plan_id=:P));
select pg_temp.who(:'OTHER');
select pg_temp.ok('other organisation sees nothing', (select count(*)=0 from food_plans where id=:P));
select pg_temp.who(:'STAFF');
select pg_temp.ok('staff see nothing', (select count(*)=0 from food_plan_versions where plan_id=:P));

reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t_res order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t_res;
rollback;

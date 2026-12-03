-- Database rules for the food safety plan builder (migration 022). Run on the test copy only.
-- psql -v ON_ERROR_STOP=1 -f tests/test_022.sql   (everything is rolled back at the end)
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

set role authenticated;

-- Safetybiz admin builds a plan
select pg_temp.who(:'ADMIN');
select pg_temp.try('admin creates plan', $q$insert into food_plans(id,client_id,site_id,title,template_key) values ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','Test plan','catering')$q$, false);
select pg_temp.try('admin saves working copy', $q$insert into food_plan_drafts(plan_id,content) values ('00000000-0000-0000-0000-00000000f001','{"business":{"name":"Test"}}')$q$, false);
select pg_temp.try('site from another organisation refused', $q$insert into food_plans(client_id,site_id,title) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b3','Bad')$q$, true);
select pg_temp.try('admin cannot set version numbers directly', $q$update food_plans set locked_version=5 where id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('lock needs a reason', $q$select food_lock_version('00000000-0000-0000-0000-00000000f001','x')$q$, true);
select pg_temp.try('admin locks v1', $q$select food_lock_version('00000000-0000-0000-0000-00000000f001','First issue')$q$, false);
select pg_temp.ok('v1 exists', (select count(*)=1 from food_plan_versions where plan_id=:P and version=1));
select pg_temp.try('versions cannot be edited', $q$update food_plan_versions set reason='changed' where plan_id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('versions cannot be inserted directly', $q$insert into food_plan_versions(plan_id,client_id,site_id,version,snapshot,reason) values ('00000000-0000-0000-0000-00000000f001','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1',9,'{}','Sneaky')$q$, true);
select pg_temp.try('plan with versions cannot be deleted', $q$delete from food_plans where id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('plan cannot move site after versions', $q$update food_plans set site_id='00000000-0000-0000-0000-0000000000b2' where id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('Safetybiz admin cannot sign', $q$select food_sign_version('00000000-0000-0000-0000-00000000f001',1,'Sam','Admin','data:image/png;base64,AAAA','I approve')$q$, true);

-- Organisation administrator
select pg_temp.who(:'CA');
select pg_temp.ok('client admin sees the plan', (select count(*)=1 from food_plans where id=:P));
select pg_temp.ok('client admin sees v1', (select count(*)=1 from food_plan_versions where plan_id=:P));
select pg_temp.ok('client admin cannot read working copy', (select count(*)=0 from food_plan_drafts where plan_id=:P));
select pg_temp.try('client admin cannot edit working copy', $q$update food_plan_drafts set content='{}' where plan_id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('client admin cannot edit plan', $q$update food_plans set title='Mine' where id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('client admin cannot lock', $q$select food_lock_version('00000000-0000-0000-0000-00000000f001','My change')$q$, true);
select pg_temp.try('client admin cannot restore', $q$select food_restore_version('00000000-0000-0000-0000-00000000f001',1)$q$, true);
select pg_temp.try('client admin cannot create plan', $q$insert into food_plans(client_id,site_id,title) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','Own')$q$, true);
select pg_temp.try('client admin signs v1', $q$select food_sign_version('00000000-0000-0000-0000-00000000f001',1,'Zia Khan','Director','data:image/png;base64,AAAA','I approve this plan')$q$, false);
select pg_temp.ok('plan now in force at v1', (select published_version=1 and status='Active' from food_plans where id=:P));
select pg_temp.try('second sign-off of v1 refused', $q$select food_sign_version('00000000-0000-0000-0000-00000000f001',1,'Zia Khan','Director','data:image/png;base64,AAAA','Again')$q$, true);
select pg_temp.try('sign-off cannot be deleted', $q$delete from food_plan_signoffs where plan_id='00000000-0000-0000-0000-00000000f001'$q$, true);
select pg_temp.try('signing a version that does not exist refused', $q$select food_sign_version('00000000-0000-0000-0000-00000000f001',7,'Zia','Director','data:image/png;base64,AAAA','Yes')$q$, true);

-- Another organisation's administrator
select pg_temp.who(:'OTHER');
select pg_temp.ok('other organisation cannot see the plan', (select count(*)=0 from food_plans where id=:P));
select pg_temp.ok('other organisation cannot see versions', (select count(*)=0 from food_plan_versions where plan_id=:P));
select pg_temp.ok('other organisation cannot see sign-offs', (select count(*)=0 from food_plan_signoffs where plan_id=:P));

-- Manager with no sites, and staff
select pg_temp.who(:'MGR');
select pg_temp.ok('manager without the site sees nothing', (select count(*)=0 from food_plan_versions where plan_id=:P));
select pg_temp.try('manager cannot sign', $q$select food_sign_version('00000000-0000-0000-0000-00000000f001',1,'Max','Mgr','data:image/png;base64,AAAA','Yes')$q$, true);
select pg_temp.who(:'STAFF');
select pg_temp.ok('staff see no plans', (select count(*)=0 from food_plans where id=:P));
select pg_temp.ok('staff see no versions', (select count(*)=0 from food_plan_versions where plan_id=:P));

-- Safetybiz: v2 and restore
select pg_temp.who(:'ADMIN');
select pg_temp.try('admin locks v2', $q$select food_lock_version('00000000-0000-0000-0000-00000000f001','Added cooling step')$q$, false);
select pg_temp.ok('v1 still in force until signed', (select published_version=1 and locked_version=2 from food_plans where id=:P));
select pg_temp.try('admin restores v1 into working copy', $q$select food_restore_version('00000000-0000-0000-0000-00000000f001',1)$q$, false);
select pg_temp.ok('restore leaves versions untouched', (select count(*)=2 from food_plan_versions where plan_id=:P));
select pg_temp.ok('admin can read the log', (select count(*)>0 from food_plan_log where plan_id=:P));

reset role;
select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t_res order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t_res;
rollback;

-- Safetybiz AI (migration 026): who can read what. Run on the local test copy after seed_026.sql; everything is rolled back.
begin;
create temp table r (n serial, ok boolean, what text);
grant all on r to authenticated; grant all on sequence r_n_seq to authenticated;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true); end $$;
create or replace function pg_temp.fails(sql text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return true; end $$;
grant execute on function pg_temp.fails(text) to authenticated;

-- superadmin (Clare)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
insert into r(ok, what) select count(*) = 10, 'superadmin sees the 10 attention items' from ai_items(60);
insert into r(ok, what) select count(*) > 10, 'missing certificates are added when asked' from ai_items(60, null, true);
insert into r(ok, what) select bool_and(client = 'Koottaan Ltd'), 'one organisation only' from ai_items(60, '00000000-0000-0000-0000-0000000000c2');
insert into r(ok, what) select rate = 60 and job_type = 'el' and unit = 'visit', 'expired emergency lighting priced from the ZK rate card'
  from ai_items(60) where item = 'Emergency lighting test certificate';
insert into r(ok, what) select service_code is null, 'gas safety is not a Safetybiz service' from ai_items(60) where item = 'Gas safety certificate';
insert into r(ok, what) select count(*) = 1, 'a site with no published risk assessment is listed' from ai_items(60) where status = 'None';
insert into r(ok, what) select count(*) = 1, 'overdue action listed' from ai_items(60) where kind = 'action';
insert into r(ok, what) select count(*) = 1, 'food hygiene 2 listed' from ai_items(60) where kind = 'food hygiene';
insert into r(ok, what) select count(*) = 0, 'nothing due beyond the horizon at 7 days but the expired one' from ai_items(7) where kind = 'certificate' and status <> 'Expired';
insert into r(ok, what) select (ai_client('00000000-0000-0000-0000-0000000000c1')->'client'->>'name') = 'ZK Group', 'client snapshot';
insert into r(ok, what) select jsonb_array_length(ai_client('00000000-0000-0000-0000-0000000000c1')->'sites') = 3, 'snapshot has 3 sites';
insert into r(ok, what) select jsonb_array_length(ai_client('00000000-0000-0000-0000-0000000000c1')->'rate_card') = 4, 'snapshot has the 4-line rate card';
insert into r(ok, what) select count(*) = 2, 'overview has both organisations' from ai_overview();
insert into r(ok, what) select count(*) = 1, 'find by name' from ai_find_clients('zk');
insert into r(ok, what) select ai_month_spend() = 0, 'no spend yet';
insert into r(ok, what) select pg_temp.fails($$insert into ai_log(kind, question) values ('ask', 'x')$$), 'superadmin cannot write the log';
insert into r(ok, what) select pg_temp.fails($$insert into ai_summaries(client_id, body) values ('00000000-0000-0000-0000-0000000000c1', 'x')$$), 'superadmin cannot write summaries directly';
update ai_settings set monthly_cap = 50; 
insert into r(ok, what) select monthly_cap = 50, 'superadmin changes the cap' from ai_settings;
insert into r(ok, what) select pg_temp.fails($$update ai_settings set model = 'x'$$), 'model is not changeable from the app';
reset role;

-- the function writes through the service role
insert into ai_log(kind, question, cost_gbp, user_id) values ('ask', 'test', 1.25, '00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
insert into r(ok, what) select ai_month_spend() = 1.25, 'spend this month adds up';
insert into r(ok, what) select pg_temp.fails($$delete from ai_log$$) or (select count(*) from ai_log) = 1, 'log cannot be deleted';
insert into r(ok, what) select pg_temp.fails($$update ai_log set cost_gbp = 0$$) or (select sum(cost_gbp) from ai_log) = 1.25, 'log cannot be changed';
reset role;

-- everyone else is refused
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');  -- Safetybiz administrator, not super
set local role authenticated;
insert into r(ok, what) select pg_temp.fails('select * from ai_items(60)'), 'administrator refused (items)';
insert into r(ok, what) select pg_temp.fails($$select ai_client('00000000-0000-0000-0000-0000000000c1')$$), 'administrator refused (client)';
insert into r(ok, what) select count(*) = 0, 'administrator cannot read the log' from ai_log;
insert into r(ok, what) select count(*) = 0, 'administrator cannot read settings' from ai_settings;
insert into r(ok, what) select ai_month_spend() = 0, 'administrator gets no spend figure';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');  -- company administrator
set local role authenticated;
insert into r(ok, what) select pg_temp.fails('select * from ai_items(60)'), 'company administrator refused';
insert into r(ok, what) select pg_temp.fails('select * from ai_overview()'), 'company administrator refused (overview)';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');  -- manager
set local role authenticated;
insert into r(ok, what) select pg_temp.fails('select * from ai_find_clients()'), 'manager refused';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');  -- staff
set local role authenticated;
insert into r(ok, what) select pg_temp.fails('select * from ai_items(60)'), 'staff refused';
reset role;

select n, case when ok then 'PASS' else 'FAIL' end as result, what from r order by n;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' as total from r;
rollback;

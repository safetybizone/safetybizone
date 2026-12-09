-- Checks for migration 025 (risk assessment templates, COSHH, Substance register).
-- Run on the local test copy after all migrations and tests/seed_025.sql; everything is rolled back.
begin;
create temp table r (n serial, name text, ok boolean);
grant all on r to authenticated; grant usage on sequence r_n_seq to authenticated;
create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, true); perform set_config('request.jwt.claim.role', 'authenticated', true); end $$;
-- try something as the current user; true when it raised an error
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
grant execute on function pg_temp.fails(text) to authenticated;

-- ids: super a1, admin a2, ZK company admin a4, ZK manager a5 (Crawley b1, Brighton b2), ZK staff a6 (Crawley), Koottaan manager a7 (Leeds b3)
-- organisations c1 (ZK), c2 (Koottaan); brand GDK d1 = Crawley + Brighton; Exeter b4 not in the brand.

-- ---------- Safetybiz builds and publishes a template ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;
insert into assessments (id, ref, title, is_template, kind, client_id, status) values ('00000000-0000-0000-0000-0000000000f1', 'TPL-1', 'Hand tools', true, 'ra', null, 'Draft');
insert into r(name, ok) select 'superadmin creates a Safetybiz template (no organisation, no site)', exists (select 1 from assessments where id = '00000000-0000-0000-0000-0000000000f1' and client_id is null and site_id is null and is_template);
insert into r(name, ok) select 'publishing needs at least one hazard', pg_temp.fails($q$select publish_ra_template('00000000-0000-0000-0000-0000000000f1')$q$);
insert into assessment_hazards (id, assessment_id, title) values ('00000000-0000-0000-0000-000000000f11', '00000000-0000-0000-0000-0000000000f1', 'Cuts from knives'), ('00000000-0000-0000-0000-000000000f12', '00000000-0000-0000-0000-0000000000f1', 'Box cutters');
insert into assessment_controls (id, assessment_id, assessment_hazard_id, title) values ('00000000-0000-0000-0000-000000000c11', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000f11', 'Knife block'),
  ('00000000-0000-0000-0000-000000000c12', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000f11', 'Cut-resistant glove'), ('00000000-0000-0000-0000-000000000c13', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000f12', 'Retractable blades');
insert into r(name, ok) select 'issuing before publishing is refused', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'org', 'required')$q$);
insert into r(name, ok) select 'publish v1', publish_ra_template('00000000-0000-0000-0000-0000000000f1', 'First version') = 1;
insert into r(name, ok) select 'v1 snapshot has the hazards and controls', jsonb_array_length((select snapshot->'hazards' from ra_template_versions where template_id = '00000000-0000-0000-0000-0000000000f1' and version = 1)) = 2;
insert into r(name, ok) select 'a template is never published to staff', pg_temp.fails($q$select publish_assessment('00000000-0000-0000-0000-0000000000f1', null, null)$q$);
-- required at the GDK brand, and again at Crawley (overlap), and available to the whole organisation
select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'brand', 'required', '00000000-0000-0000-0000-0000000000d1', '{}', current_date + 30);
select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'sites', 'required', null, '{00000000-0000-0000-0000-0000000000b1}', current_date + 10);
select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'org', 'available');
insert into r(name, ok) select 'one obligation per site however many issues overlap', count(*) = 2 and count(distinct site_id) = 2 from ra_obligations() where template_id = '00000000-0000-0000-0000-0000000000f1';
insert into r(name, ok) select 'overlapping issues: earliest due date wins', (select due_date from ra_obligations() where template_id = '00000000-0000-0000-0000-0000000000f1' and site_id = '00000000-0000-0000-0000-0000000000b1') = current_date + 10;
insert into r(name, ok) select 'a brand issue cannot use another organisation''s brand', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c2', 'brand', 'required', '00000000-0000-0000-0000-0000000000d1')$q$);
insert into r(name, ok) select 'selected sites must belong to the organisation', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'sites', 'required', null, '{00000000-0000-0000-0000-0000000000b3}')$q$);
-- a second template, not issued to anyone
insert into assessments (id, ref, title, is_template, kind, status) values ('00000000-0000-0000-0000-0000000000f2', 'TPL-2', 'COSHH cleaning', true, 'coshh', 'Draft');
insert into assessment_hazards (assessment_id, title) values ('00000000-0000-0000-0000-0000000000f2', 'Oven cleaner');
select publish_ra_template('00000000-0000-0000-0000-0000000000f2');
reset role;
-- Exeter joins the GDK brand later: it now has the obligation too.
insert into site_brands(site_id, brand_id) values ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000d1');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;
insert into r(name, ok) select 'a site joining the brand later gets the obligation', exists (select 1 from ra_obligations() where template_id = '00000000-0000-0000-0000-0000000000f1' and site_id = '00000000-0000-0000-0000-0000000000b4');
reset role;

-- ---------- company administrator ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); set local role authenticated;
insert into r(name, ok) select 'company admin reads versions issued to them', exists (select 1 from ra_template_versions where template_id = '00000000-0000-0000-0000-0000000000f1');
insert into r(name, ok) select 'company admin does not read templates not issued to them', not exists (select 1 from ra_template_versions where template_id = '00000000-0000-0000-0000-0000000000f2');
insert into r(name, ok) select 'company admin cannot read a Safetybiz working copy', not exists (select 1 from assessments where id = '00000000-0000-0000-0000-0000000000f1');
update assessments set title = 'hacked' where id = '00000000-0000-0000-0000-0000000000f1';
insert into r(name, ok) select 'company admin cannot publish a Safetybiz template', pg_temp.fails($q$select publish_ra_template('00000000-0000-0000-0000-0000000000f1', 'x')$q$);
insert into r(name, ok) select 'company admin cannot create a Safetybiz template', pg_temp.fails($q$insert into assessments (ref, title, is_template, client_id) values ('TPL-X', 'x', true, null)$q$);
insert into r(name, ok) select 'company admin sees obligations for their organisation (3 sites)', count(*) = 3 from ra_obligations() where template_id = '00000000-0000-0000-0000-0000000000f1';
insert into r(name, ok) select 'company admin can make an issued Safetybiz template required at their sites', not pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'sites', 'required', null, '{00000000-0000-0000-0000-0000000000b2}')$q$);
insert into r(name, ok) select '... but not a Safetybiz template that isn''t issued to them', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', 'org', 'required')$q$);
insert into r(name, ok) select '... and not to another organisation', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c2', 'org', 'required')$q$);
insert into r(name, ok) select 'company admin cannot withdraw an issue Safetybiz made', pg_temp.fails($q$select withdraw_ra_issue((select id from ra_template_issues where scope = 'brand' limit 1))$q$);
-- their own template
insert into assessments (id, ref, title, is_template, kind, client_id, status) values ('00000000-0000-0000-0000-0000000000f3', 'TPL-3', 'Late-night trading', true, 'ra', '00000000-0000-0000-0000-0000000000c1', 'Draft');
insert into assessment_hazards (id, assessment_id, title) values ('00000000-0000-0000-0000-000000000f31', '00000000-0000-0000-0000-0000000000f3', 'Violence and aggression');
insert into r(name, ok) select 'company admin publishes their own template', publish_ra_template('00000000-0000-0000-0000-0000000000f3') = 1;
insert into r(name, ok) select 'and issues it within their organisation', not pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c1', 'org', 'required')$q$);
insert into r(name, ok) select 'their template does not appear in the site risk assessments (no site)', (select site_id is null and is_template from assessments where id = '00000000-0000-0000-0000-0000000000f3');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;
insert into r(name, ok) select 'company admin did not change the Safetybiz template', (select title from assessments where id = '00000000-0000-0000-0000-0000000000f1') = 'Hand tools';
insert into r(name, ok) select 'an organisation''s own template is only issued within it', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c2', 'org', 'required')$q$);
reset role;

-- ---------- site manager ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5'); set local role authenticated;
insert into r(name, ok) select 'manager sees obligations only at their own sites', count(*) = 2 and bool_and(site_id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2')) from ra_obligations() where template_id = '00000000-0000-0000-0000-0000000000f1';
insert into assessments (id, ref, title, site_id, client_id, template_id, template_version, status) values ('00000000-0000-0000-0000-0000000000e9', 'RA-T1', 'Hand tools', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 1, 'Draft');
insert into assessment_controls (assessment_id, title, tpl_item_id, confirmed) values ('00000000-0000-0000-0000-0000000000e9', 'Knife block', '00000000-0000-0000-0000-000000000c11', false);
insert into r(name, ok) select 'manager starts the Crawley assessment from the template', exists (select 1 from assessments where id = '00000000-0000-0000-0000-0000000000e9' and template_id is not null);
insert into r(name, ok) select 'a second live assessment from the same template at the same site is refused', pg_temp.fails($q$insert into assessments (ref, title, site_id, client_id, template_id) values ('RA-T2', 'dup', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1')$q$);
insert into r(name, ok) select 'a template not issued to the site is refused', pg_temp.fails($q$insert into assessments (ref, title, site_id, client_id, template_id) values ('RA-T3', 'x', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2')$q$);
insert into r(name, ok) select 'manager reads the template versions issued to their organisation', exists (select 1 from ra_template_versions where template_id = '00000000-0000-0000-0000-0000000000f1');
insert into r(name, ok) select 'manager cannot read template working copies', not exists (select 1 from assessments where is_template);
insert into r(name, ok) select 'manager cannot publish a template', pg_temp.fails($q$select publish_ra_template('00000000-0000-0000-0000-0000000000f3', 'x')$q$);
insert into r(name, ok) select 'manager cannot issue templates', pg_temp.fails($q$select issue_ra_template('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'org', 'required')$q$);
-- not applicable
insert into ra_na_requests (template_id, site_id, client_id, reason) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c1', 'No hand tools used at Brighton');
insert into r(name, ok) select 'manager asks for not applicable at their site', exists (select 1 from ra_na_requests where site_id = '00000000-0000-0000-0000-0000000000b2' and status = 'Requested' and requested_name = 'Maya Manager');
insert into r(name, ok) select 'only one open request per site and template', pg_temp.fails($q$insert into ra_na_requests (template_id, site_id, client_id, reason) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c1', 'again please')$q$);
insert into r(name, ok) select 'not applicable only for a required template', pg_temp.fails($q$insert into ra_na_requests (template_id, site_id, client_id, reason) values ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c1', 'not needed here')$q$);
insert into r(name, ok) select 'not applicable only at the manager''s own sites', pg_temp.fails($q$insert into ra_na_requests (template_id, site_id, client_id, reason) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000c1', 'not my site at all')$q$);
insert into r(name, ok) select 'the manager cannot agree it', pg_temp.fails($q$select decide_ra_na((select id from ra_na_requests limit 1), true)$q$);
insert into r(name, ok) select 'requests cannot be edited directly', pg_temp.fails($q$update ra_na_requests set status = 'Agreed'$q$);
-- substances
insert into substances (id, client_id, name, supplier) values ('00000000-0000-0000-0000-0000000005b1', '00000000-0000-0000-0000-0000000000c1', 'Kleen Oven Pro 5L', 'Brakes');
insert into substance_sds (substance_id, revision, issued_on, uploaded_by) values ('00000000-0000-0000-0000-0000000005b1', '4', '2019-03-12', '00000000-0000-0000-0000-0000000000a5');
insert into r(name, ok) select 'manager adds a substance and its SDS', exists (select 1 from substance_sds where substance_id = '00000000-0000-0000-0000-0000000005b1');
insert into r(name, ok) select 'SDS revisions cannot be changed', pg_temp.fails($q$update substance_sds set revision = '5'$q$);
insert into r(name, ok) select 'SDS revisions cannot be deleted', pg_temp.fails($q$delete from substance_sds$q$);
insert into r(name, ok) select 'a substance for another organisation is refused', pg_temp.fails($q$insert into substances (client_id, name) values ('00000000-0000-0000-0000-0000000000c2', 'Bleach')$q$);
update assessment_hazards set substance_id = '00000000-0000-0000-0000-0000000005b1', coshh = '{"used_for":"ovens","routes":["Skin"]}' where false;
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4'); set local role authenticated;
select decide_ra_na((select id from ra_na_requests limit 1), true);
insert into r(name, ok) select 'company admin agrees not applicable', (select status from ra_na_requests limit 1) = 'Agreed';
insert into r(name, ok) select 'declining needs a reason', pg_temp.fails($q$select decide_ra_na((select id from ra_na_requests limit 1), false)$q$);
reset role;

-- ---------- staff and the other organisation ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6'); set local role authenticated;
insert into r(name, ok) select 'staff read their organisation''s substances', exists (select 1 from substances where id = '00000000-0000-0000-0000-0000000005b1');
insert into r(name, ok) select 'staff cannot add substances', pg_temp.fails($q$insert into substances (client_id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Bleach')$q$);
insert into r(name, ok) select 'staff have no obligations to manage', not exists (select 1 from ra_obligations());
insert into r(name, ok) select 'staff cannot ask for not applicable', pg_temp.fails($q$insert into ra_na_requests (template_id, site_id, client_id, reason) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'staff asking')$q$);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a7'); set local role authenticated;
insert into r(name, ok) select 'another organisation sees none of it', not exists (select 1 from substances) and not exists (select 1 from ra_template_versions) and not exists (select 1 from ra_template_issues) and not exists (select 1 from ra_obligations()) and not exists (select 1 from ra_na_requests);
reset role;

-- ---------- a new template version ----------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1'); set local role authenticated;
update assessment_controls set title = 'Knife block or magnetic rack' where id = '00000000-0000-0000-0000-000000000c11';
insert into r(name, ok) select 'a new version needs a note on what changed', pg_temp.fails($q$select publish_ra_template('00000000-0000-0000-0000-0000000000f1')$q$);
insert into r(name, ok) select 'publish v2', publish_ra_template('00000000-0000-0000-0000-0000000000f1', 'Wording of the knife control') = 2;
insert into r(name, ok) select 'v1 is superseded, v2 published', (select string_agg(status, ',' order by version) from ra_template_versions where template_id = '00000000-0000-0000-0000-0000000000f1') = 'Superseded,Published';
insert into r(name, ok) select 'the site still follows v1 until it reviews', (select template_version from assessments where id = '00000000-0000-0000-0000-0000000000e9') = 1;
select retire_ra_template('00000000-0000-0000-0000-0000000000f1', true);
insert into r(name, ok) select 'a retired template is no longer required', not exists (select 1 from ra_obligations() where template_id = '00000000-0000-0000-0000-0000000000f1');
insert into r(name, ok) select '... and site assessments are kept', exists (select 1 from assessments where id = '00000000-0000-0000-0000-0000000000e9');
reset role;

do $$ begin
  raise notice '%', (select string_agg(format('%s %s', case when ok then 'PASS' else 'FAIL' end, name), E'\n' order by n) from r);
  raise notice '% of % passed', (select count(*) from r where ok), (select count(*) from r);
end $$;
rollback;

-- Local test copy only: people, sites and a brand for the risk assessment template and COSHH tests.
\i /mnt/project-files/invoicing/tests/seed_local.sql
insert into portal_invites(id,email,role,client_id,full_name) values ('00000000-0000-0000-0000-0000000000e1','manager@zkgroup.test','manager','00000000-0000-0000-0000-0000000000c1','Maya Manager');
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a5','manager@zkgroup.test');
insert into site_managers(site_id,invite_id) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000e1'),('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000e1');
insert into portal_invites(id,email,role,client_id,site_id,full_name) values ('00000000-0000-0000-0000-0000000000e2','staff@zkgroup.test','staff','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','Sam Staff');
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a6','staff@zkgroup.test');
-- a manager at the other organisation
insert into portal_invites(id,email,role,client_id,full_name) values ('00000000-0000-0000-0000-0000000000e3','manager@koottaan.test','manager','00000000-0000-0000-0000-0000000000c2','Kim Koottaan');
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a7','manager@koottaan.test');
insert into site_managers(site_id,invite_id) values ('00000000-0000-0000-0000-0000000000b3','00000000-0000-0000-0000-0000000000e3');
-- brand GDK: Crawley and Brighton (Exeter is not in it)
insert into org_units(id,client_id,kind,name) values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000c1','brand','GDK');
insert into site_brands(site_id,brand_id) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000d1'),('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000d1');
update profiles set full_name = 'Maya Manager' where id = '00000000-0000-0000-0000-0000000000a5';
update profiles set full_name = 'Sam Staff' where id = '00000000-0000-0000-0000-0000000000a6';

-- Sectors used by the Template library checks (test_023, e2e_library).
update public.clients set sectors = '{"Restaurants, takeaways, pubs and catering"}' where id = '00000000-0000-0000-0000-0000000000c1';
update public.clients set sectors = '{Construction}' where id = '00000000-0000-0000-0000-0000000000c2';

-- Local test copy only: demo data for Safetybiz AI (test_026.sql, e2e_ai.js).
\i /mnt/project-files/risk-in-compliance/seed_ra.sql
-- Certificates at different stages (uploaded records; the issued service jobs above file their own).
insert into site_documents(client_id, site_id, doc_type_id, issue_date, expiry_date, provider, file_path)
select s.client_id, s.id, t.id, v.issued, v.expires, v.provider, 'x/' || v.n || '.pdf'
  from (values
   ('00000000-0000-0000-0000-0000000000b1'::uuid, 'Emergency lighting test certificate', current_date - 370, current_date - 5, 'Other contractor', 1),
   ('00000000-0000-0000-0000-0000000000b2', 'Fire extinguisher service', current_date - 340, current_date + 25, 'Other contractor', 2),
   ('00000000-0000-0000-0000-0000000000b4', 'Gas safety certificate', current_date - 330, current_date + 35, 'GasCo', 3),
   ('00000000-0000-0000-0000-0000000000b3', 'Fire extinguisher service', current_date - 320, current_date + 45, 'Other contractor', 4),
   ('00000000-0000-0000-0000-0000000000b3', 'Lift thorough examination (LOLER)', current_date - 150, current_date + 30, 'LiftCo', 5),
   ('00000000-0000-0000-0000-0000000000b2', 'Fire risk assessment', current_date - 100, current_date + 265, 'Safetybiz', 6)
  ) v(site, typ, issued, expires, provider, n)
  join sites s on s.id = v.site join compliance_doc_types t on t.name = v.typ;
update sites set fhrs_id = '999', fhrs = '{"rating":"2","ratingDate":"2026-10-01","name":"GDK Exeter"}' where id = '00000000-0000-0000-0000-0000000000b4';

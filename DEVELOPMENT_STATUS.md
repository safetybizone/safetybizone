# Safetybiz One — development status

Updated 27 Nov 2026. Live: https://safetybizone.netlify.app/ · Repo: safetybizone/safetybizone (main) · Supabase: golucvydrewisoclwstq

## Architecture
- Tests (local):
  - database: `test_011.sql` (63 checks), `test_012.sql` (16), `test_013.sql` (26), `test_014.sql` (32); all rolled back
  - browser: `e2e_relA.py` (36 checks: every role, passwords, invitations, mobile), `e2e_r2.py` (22), `e2e_orgdel.py` (11), `e2e_certdel.py` (9), `e2e_struct.py`, `e2e_ch.py`, `e2e_perm.py`; all re-runnable
  - the local mock (`proxy.js`) also fakes password sign-in, password reset, email links and the `invite-user` function (it records them in `/tmp/auth_log.json`)
  - test-copy-only clean-up: `cleanup_dup_units.sql`
- Static ES-module app, no build step, hosted on Netlify from GitHub `main`.
  - `core.js`: Supabase client, shared UI helpers, data cache `D`
  - `main.js`: routing by role
  - `admin.js`: Safetybiz admins and company admins (builder)
  - `portal.js`: managers and staff
  - `compliance.js`: Compliance centre and food hygiene
  - `services.js`: service jobs and certificates, forms in `FORMS`
  - `pdf.js`: PDFs
  - `photos.js`: photos
- Supabase Postgres with row-level security on every table. The browser is never trusted.
  - Helper functions: `is_admin`, `is_super`, `is_client_admin`, `my_client_id`, `mgr_client`, `mgr_site`, `mgr_unit`, `my_sectors`, `company_has_admin`
- Edge functions:
  - `fsa`: food hygiene ratings
  - `companies-house`: key held in the secret `CH_API_KEY`, admin only
  - `invite-user` (Release A, live): emails an invitation (new account) or a sign-in link (existing account); the database decides who may invite whom
- Roles:
  - superadmin
  - Safetybiz admin
  - company admin (`client_admin`)
  - manager (`manager`): site manager (sites assigned directly) and/or brand / region / area manager
  - staff
  - Rules follow the Permission master sheet (https://claude.ai/artifact/4bUoEvqfccqAhBCVnQzBKj).
- Local test copy:
  - stack in `/home/claude/localtest`: Postgres :5433, PostgREST :3000, proxy :8787
  - start it with `up.sh`; rebuild the database with `reset.sh`
  - e2e scripts: `e2e_*.py`

## Database changes (migrations, all applied live)
| No. | Adds |
| --- | --- |
| 002 | Hazard sections, approval |
| 003 | Compliance centre: doc types, site documents, file store |
| 004 | Superadmins, company admins building their own RAs |
| 005 | Food hygiene rating and history |
| 006 | Brand → Region → Area (`org_units`), managers, brand masters |
| 007 | Service jobs and certificates |
| 008 | Photos on RA controls and actions |
| 009 | Sectors, people permissions |
| 010 | Companies House fields on `clients` |
| 011 | Releases 1+2 (live 27 Nov): `legal_entities`; `org_units_unique_name`; `guard_site_delete`; `assessments.brand_id` + `mgr_ra()`; site fields (`trading_name`, `legal_entity_id`, `business_activity`, `contact_email`, `status`, `archived_at`, `region_id`); **`site_brands`** (several brands per site); `site_doc_types` + `compliance_doc_types.default_applies`; head office trigger removed; org-wide masters; `guard_master`. `sites.unit_id` is no longer used by the app (it mirrors `region_id`). Data step: `data-011-head-offices.sql` |
| 012 | Certificate delete (live 27 Nov): `admin_log`; `delete_certificate(kind, id, reason)` (superadmin only); issued certificates are deletable only through it; uploaded certificates can no longer be deleted directly by admins |
| 013 | Release A (live 27 Nov): test organisations (`clients.is_test`, superadmin only) and `delete_organisation(id, name, reason)` (superadmin only, test organisations only, logged in `admin_log`) |
| 014 | Release A (live 27 Nov): sites created by Safetybiz only; `site_managers` (several managers per site, several sites per manager); status `Pending setup` (sites open when a manager is assigned, return to pending when the last goes); `mgr_site`/`mgr_ra` include direct site managers; a manager's brand/region/area is optional. Existing sites without a manager become Pending setup (records untouched). Rollback: `rollback-release-a.sql` (rehearsed: restores the 7 functions exactly) |

## Completed (latest first)
- 12 Dec: **Safetybiz AI, Phase 1** (screens approved by Dharan 12 Dec; not live yet). Superadmins only. New menu item Safetybiz AI: Ask (plain-English questions; answers with tables, links to sites and organisations, and Start job buttons for Safetybiz services, priced from each organisation's rate card), Usage and settings (questions and cost this month, monthly cap in pounds, on/off, activity log). Each organisation's Overview gets an AI compliance summary (Green/Amber/Red, where the legal risk is, what Safetybiz can offer; kept until refreshed), with Draft email and Copy for meeting notes. Edge function `ai-assistant` calls Claude Opus 5.5 (adaptive thinking, medium effort, server-side refusal fallback) with four read-only tools that call `ai_find_clients`, `ai_items`, `ai_overview` and `ai_client` as the signed-in user (row-level security applies; anyone not superadmin is refused). The API key stays in the function. Every request is written to `ai_log` (tokens, cost in GBP, records read) by the service role; the assistant pauses at the monthly cap. `compliance_doc_types.service_code` links document types to the billing service that renews them. Migration 026 (rollback 026), code `ai.js`, tests `tests/test_026.sql` (31 checks, fresh seed), `tests/e2e_ai.js` (35 checks, against a local stand-in for Claude). Not built yet: drafting templates with AI (screen 3, Phase 2), quotes in Billing, access for administrators and clients.
- 9 Dec: **Risk assessment templates and COSHH** (sections 2 and 3 of the templates spec; screens approved by Dharan; not live yet). Template library gets a Risk assessment templates tab. Safetybiz builds templates (and company administrators build their own) in the existing RA editor; each publish makes a numbered version with a change note. A template is issued to an organisation, a brand or selected sites as Available to use or Required; company administrators can make an available Safetybiz template required for their own sites. Required gives one obligation per site (no duplicates from overlapping issues; new brand sites pick it up). Managers start from the template (each template control must be confirmed for the site before locking or publishing) or from scratch, or ask for Not applicable with a reason, which the company administrator agrees or declines. A new template version shows Template updated: review with a word-level list of changes; applying it keeps the site's own controls, answers and actions, and staff keep seeing the published version until the revised one is published. COSHH is an RA type with a substance per hazard, linked to the organisation's Substance register (exact product, supplier, dated SDS revisions, flagged when missing or over 3 years old). Compliance centre shows required assessment status and outstanding actions as separate panels. Migration 025, code `ratpl.js`, tests `tests/test_025.sql` (57 checks), `tests/e2e_ratpl.js` (38 checks), seed `tests/seed_025.sql`.
- 9 Dec: **Job templates** built and tested locally (not live yet). Template library now has two tabs for Safetybiz: Job templates (default) and Shop check templates (the 45 daily check documents, unchanged; the only tab organisations and managers see). A job template is a version of a service form (FRA, fire alarm, emergency lighting, extinguishers, PAT, monthly check) with its own certificate title, visit type, next-due period, extra details and question sections (added to the standard ones, or replacing them). Engineers pick one in New service job or from the library (Start a job); the job keeps a copy, so editing a template never changes a started job or an issued certificate. Starter templates: Fire risk assessment – care home (4 extra sections, 28 questions, care home details), Fire extinguisher commissioning (17 commissioning checks). New service: **Monthly fire safety check** (`mfc`, 19 checks, due monthly, billed as a visit, filed in the Compliance centre as "Monthly fire safety check", which only shows at sites that have one). The six standard service forms are themselves editable templates ("(standard)", one per service, from `library/standard_forms.json`): new jobs use them by default, other templates add their sections to them, and a section can show on some visit types only ("(only on: Annual)"). Only superadmins edit job templates. Migration 024, data-024, tests `tests/test_024.sql` (12 checks) and `tests/e2e_jobs.js` (18 checks).
- 9 Dec: **Job template versions, technical review and previews** (section 1 of the job templates spec; screens approved by Dharan; not live yet). Every job template has numbered versions in `job_template_versions`: Draft → Awaiting review → Published → Superseded. New jobs use the published version; a job keeps a copy of the version it started with (`data.tpl`, with `version` and `vid`), so later versions never change it. Each version records its change note, standards and editions, other guidance, review scope, evidence, reviewer and competence. Superadmins copy a template (complete form, own v1 draft, own history; e.g. FRA → care home FRA), edit drafts in a section editor (`#/templates/job/<id>/edit`), submit for technical review, then approve and publish or send back with a note. Templates change only through the `jt_*` functions (copy, new draft, submit, review, record review, retire); a guard trigger stops edits to anything but a draft. Template page `#/templates/job/<id>` shows the live version, its review record and version history with jobs per version. Previews: the engineer's job screen and the client's certificate PDF (sample data, DRAFT). The New service job picker lists published templates only, grouped by service (extinguisher servicing and commissioning are separate options); superadmins see unpublished ones greyed. The five forms already in use start Published v1 (review record added in the app); care home FRA, extinguisher commissioning and the monthly check start Awaiting technical review. A template can file under its own Compliance centre document type (`doc_type`). Code: `jobtpl.js`. Tests: `tests/test_024.sql` (26 checks), `tests/e2e_jobs.js` (25 checks), `tests/e2e_issue.js`.

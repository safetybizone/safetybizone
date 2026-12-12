# Safetybiz One

The Safetybiz risk assessment platform and client portal.

- **Safetybiz administrators** onboard clients (head office and sites), build risk assessments from the Safetybiz topic library and the hazard and control registers, rate risk on a 5×5 matrix, raise actions, run audits, publish to the client portal and keep every record.
- **Superadmins** (Safetybiz) can also add and remove administrators, delete clients and edit the topic library.
- **Company administrators** are linked to one client company. They build, edit and publish that company's risk assessments, add sites and staff, keep certificates, collect sign-offs (online or in person on a tablet) and export the acknowledgement record. They never see another company.
- **Regional and area managers** are linked to a brand, region or area of one company and see only the sites beneath it. They create and edit risk assessments for their own sites (on a phone too), lock a version and sign it off, publish it to their staff, close and raise actions, upload certificates, record sign-offs and add staff.
- **Client staff** see the assessments for their site, read them and sign. Their home page lists what they need to do.
- **Brand masters**: one assessment written for a brand, copied to its sites and updated from the master later (each site keeps its own answers and additions).
- **Service certificates**: Safetybiz engineers complete fire risk assessments, fire alarm, emergency lighting, extinguisher and PAT forms on site, sign, and issue a Safetybiz certificate PDF. It is filed in the site's Compliance centre automatically and every defect becomes an action.
- **Food hygiene**: each site can be linked to its Food Standards Agency listing to show the live rating.
- PDF export of full risk assessments (laid out like the familiar printed format) and of sign-off records with signatures.

Security is enforced by the database itself (Postgres row-level security), not by the browser: a client can never read another client's data, drafts, registers or internal history, and sign-offs, audits and the activity log cannot be edited or deleted by anyone through the app.

## What's in the box

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css`, `*.js`, `*.png` | The web app. Plain static files: no build step. (`supabase.js`, `jspdf*.js` are bundled libraries.) |
| `config.js` | Your Supabase URL and public key go here. |
| `schema.sql`, `hardening.sql` | Database tables, security rules, triggers and functions. |
| `migration-002-hazard-sections.sql` | Hazard sections: controls, risk score, people affected and actions per hazard; summary and signed approval. |
| `migration-003-compliance-centre.sql` | Compliance centre: certificate types, site documents and the private `compliance` file store. |
| `migration-004-roles-and-copy.sql` | Superadmins, and company administrators who build their own company's assessments. |
| `migration-005-food-hygiene.sql` | Live Food Standards Agency hygiene rating on each site profile, with rating history. |
| `migration-006-structure.sql` | Brand → Region → Area structure, regional and area managers, and brand master assessments. |
| `migration-007-service-jobs.sql` | Service jobs and certificates (fire risk assessment, fire alarm, emergency lighting, extinguishers, PAT); defects become site actions. |
| `migration-008-ra-photos.sql` | Photos on risk assessment controls and actions. |
| `migration-009-permissions.sql` | Company sectors and who-can-do-what, as in the Permission master sheet. |
| `migration-010-companies-house.sql` | Companies House fields on each company (superseded by legal entities in 011). |
| `migration-011-entities-and-sites.sql` | Legal entities, site details and status (archive), several brands per site, optional regions, certificate types per site, organisation-wide masters, no automatic head office. |
| `migration-012-certificate-delete.sql` | Superadmin-only certificate delete with a reason, recorded in `admin_log`. |
| `migration-013-organisation-delete.sql` | Test organisations: a superadmin can mark one as test and delete it, with its records and files, logged in `admin_log`. |
| `migration-014-site-managers.sql` | Sites created by Safetybiz only; site managers; Pending setup status. |
| `migration-015-field-fixes.sql` | Published or signed risk assessments keep their organisation and site; business types (mapped to topic library sectors) on sites. |
| `migration-016-manager-ras.sql` | Managers create and edit risk assessments for their own sites; locked versions (frozen, not shown to staff until published); manager sign-off of a locked version, separate from staff acknowledgements. |
| `migration-023-template-library.sql`, `data-023-template-library.sql` | Template library (separate from the Topic library): 45 Safetybiz starter documents for health and safety, fire safety and food safety (fire risk assessment, fire alarm and emergency lighting service records, checks, logs, forms, policies, SOPs). Only superadmins change it; organisation admins and managers print and download. Rollback: `rollback-023-template-library.sql`. Starter data is built by `library/build_starter.py`. |
| `migration-024-job-templates.sql`, `data-024-job-templates.sql` | Job templates for Safetybiz service jobs (Template library, Safetybiz only): versions of the service forms with their own questions, picked when starting a job (first: fire risk assessment – care home, fire extinguisher commissioning). Each template has versions (draft, awaiting technical review, published, superseded) with a review record per version; superadmins change them through the `jt_*` functions (`jobtpl.js`). Adds the monthly fire safety check service. Rollback: `rollback-024-job-templates.sql`. Starter data: `library/build_jobs.py`. |
| `migration-025-ra-templates.sql` | Risk assessment templates and COSHH (Template library, Risk assessment templates tab): a template is an `assessments` row with `is_template`, kind `ra` or `coshh`, versions in `ra_template_versions`, issued to an organisation, brand or selected sites as Available or Required (`ra_template_issues`, `issue_ra_template`). Required means one assessment per site (`ra_obligations()`, unique per template and site, sites joining a brand included). Not applicable requests (`ra_na_requests`, agreed by the company administrator). Organisation Substance register (`substances`, `substance_sds` with dated SDS revisions). Code: `ratpl.js`. No rollback file: undoing it needs the old `sync_assessment_client` and `ra_snapshot` restored from migration 016/011. |
| `migration-026-ai-assistant.sql`, `ai.js`, `functions/ai-assistant/index.ts` | **Safetybiz AI** (superadmins only): Ask Safetybiz AI (questions about every client's certificates, risk assessment reviews, actions, food hygiene and rate cards, with Start job buttons), an AI compliance summary on each organisation's Overview, and Usage and settings (monthly spending cap, on/off, activity log). Claude reads the portal only through read-only `ai_*` database functions run as the signed-in superadmin; it cannot change records or send anything. Every question is logged in `ai_log` with its cost. Deploy the `ai-assistant` edge function (JWT verification on) and add the secret `ANTHROPIC_API_KEY` (an Anthropic API key from console.anthropic.com; billed separately from claude.ai). Optional secret `AI_USD_GBP` (dollar-to-pound rate for cost estimates, default 0.79). Rollback: `rollback-026-ai-assistant.sql`. Tests: `tests/test_026.sql`, `tests/e2e_ai.js`. |
| `rollback-release-a.sql` | Undoes migrations 013 and 014 (Release A). |
| `backup-011.sql`, `rollback-011.sql`, `data-011-head-offices.sql` | Snapshot before 011, its rollback, and the one-off head office clean-up. |
| `DEVELOPMENT_STATUS.md` | Current architecture, decisions and outstanding work. |
| `functions/fsa/index.ts` | Edge function `fsa` that looks up food hygiene ratings (deploy with JWT verification on). |
| `functions/companies-house/index.ts` | Edge function `companies-house` (Companies House lookups; needs the secret `CH_API_KEY`). |
| `functions/ai-assistant/index.ts` | Edge function `ai-assistant` (Safetybiz AI; superadmins only; needs the secret `ANTHROPIC_API_KEY`). |
| `functions/invite-user/index.ts` | Edge function `invite-user` (invitation or sign-in link email to a person the caller may manage). |
| `email-templates/` | Branded Supabase email templates (Invite, Magic link, Reset password) and `build.py` that generates them. Paste each into Supabase → Authentication → Emails → Templates. Their links open the app's Continue page, so email scanners can't use up one-time links. |
| `seed.sql` | The Safetybiz starter library: 184 topics, 70 hazards, 317 controls. |
| `topic-library.csv`, `registers.csv` | The library as spreadsheets, for review. |

## Set up (about 20 minutes)

### 1. Create the Supabase project
1. Sign up at [supabase.com](https://supabase.com) and create a new project (choose the London region for UK data).
2. Open **SQL Editor → New query**, paste the whole of `schema.sql` and press **Run**. If Supabase warns about tables without Row Level Security, choose **Run without RLS**: the script switches it on for every table further down.
3. New query: paste `hardening.sql` and **Run**. Then do the same with `migration-002-hazard-sections.sql`, `migration-003-compliance-centre.sql`, `migration-004-roles-and-copy.sql`, `migration-005-food-hygiene.sql`, `migration-006-structure.sql`, `migration-007-service-jobs.sql`, `migration-008-ra-photos.sql`, `migration-009-permissions.sql`, `migration-010-companies-house.sql`, `migration-011-entities-and-sites.sql`, `migration-012-certificate-delete.sql`, `migration-013-organisation-delete.sql`, `migration-014-site-managers.sql`, `migration-015-field-fixes.sql` and `migration-016-manager-ras.sql`, in that order. Deploy the edge functions in `functions/fsa`, `functions/companies-house` and `functions/invite-user`, set up SMTP for emails (Authentication → Emails) and paste the templates from `email-templates/`, and add your Companies House API key as the secret `CH_API_KEY`.
4. New query again: paste `seed.sql` and **Run** to load the Safetybiz library.
5. Add yourself as the first administrator (new query, change the email and name):
   ```sql
   insert into public.portal_invites (email, role, full_name)
   values ('you@safetybiz.co.uk', 'admin', 'Your Name');
   ```
   Only emails listed as invites get access. The first administrator becomes the superadmin when `migration-004-roles-and-copy.sql` runs (or run it after you have signed in once). You add everyone else from inside the app.

### 2. Configure sign-in
In Supabase: **Authentication → URL Configuration**
- **Site URL**: the address where you'll host the app, e.g. `https://portal.safetybiz.co.uk`
- **Redirect URLs**: add the same address (and `http://localhost:8080` if you'll test locally).

Supabase's built-in email sender is limited to a few emails an hour, which is fine for testing. Before inviting clients, set up your own email sender under **Authentication → Emails → SMTP settings** (for example Resend, Postmark, SendGrid or your Microsoft 365 / Google Workspace mail). You can also brand the sign-in email under **Email Templates**.

### 3. Connect the app
Supabase → **Project Settings → API**. Copy the **Project URL** and the **anon public** key into `config.js`. The anon key is designed to be public; the database rules protect the data. Never put the `service_role` key in the app.

### 4. Host it
Any static host works. All three of these are free at this size and redeploy automatically when the code in GitHub changes:
- **Netlify**: Add new site → Import from GitHub → pick the repository → publish directory `/` → Deploy.
- **Vercel**: New project → import the repository → Framework "Other" → Deploy.
- **GitHub Pages**: repository Settings → Pages → Deploy from branch `main`, folder `/`.

Then point a domain such as `portal.safetybiz.co.uk` at it from the host's domain settings, and update the Site URL in step 2 to match.

### 5. First run
1. Open the site, enter your email and click the link you receive.
2. **Clients and sites → Onboard client**: company, head office, other sites, and their manager's email.
3. **Risk assessments → Create**: choose the client site and start from a topic in the library.
4. Tailor hazards, controls and the rating, then **Publish and sign-offs → Publish**.
5. Send the client manager the portal address. They sign in with their email, add their staff, and everyone signs.

## Working locally
Serve the folder with any static server, for example `npx serve .` or `python3 -m http.server 8080`, and open `http://localhost:8080`. It talks to your Supabase project.

## How things fit together
- **Topic library → assessment.** A topic copies its description, people exposed, hazards, controls and ratings into a new client assessment. The copy is independent: editing the library later doesn't change existing assessments.
- **Publishing.** Clients only ever see a frozen, published version. Publishing again creates a new version, and staff are asked to sign again. Action status on published assessments is live.
- **Sign-offs.** Each sign-off stores the name, job title, drawn signature, version, time (set by the server) and method (own account or in person). An assessment with sign-offs can't be deleted; archive it instead.
- **History.** Every change, publication, sign-off and portal view is written to the activity log by the database.

## Backups
Supabase's paid plans include daily backups. On the free plan, export regularly from **Database → Backups** or with `pg_dump`.

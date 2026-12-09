-- Safetybiz One — migration 025: risk assessment templates, COSHH and the Substance register (safe to re-run).
--
-- Templates
--   A template's working copy is an `assessments` row with is_template = true, so it is edited in the same
--   risk assessment editor. client_id is null for a Safetybiz template, or the organisation that owns it.
--   Publishing freezes the working copy as the next version in `ra_template_versions` (what sites read).
--   Only Safetybiz administrators change Safetybiz templates; company administrators change their own.
-- Issues
--   `ra_template_issues`: a template issued to an organisation, one brand or chosen sites, as Available to use
--   or Required. ra_obligations() works out one required assessment per open site, including sites that join
--   the brand later, and never two for the same site and template however many issues overlap.
-- Site assessments
--   assessments.template_id / template_version: which template and version a site's assessment follows.
--   One live (not archived) assessment per site and template. Template items carry tpl_item_id, and template
--   controls start unconfirmed until the site marks them In place, Not in place (Planned) or N/A.
--   `ra_na_requests`: a site asks for a required template to be not applicable; the company administrator
--   (or Safetybiz) agrees or declines.
-- COSHH
--   assessments.kind = 'coshh'. A COSHH assessment's hazards are substances: assessment_hazards.substance_id
--   links to the organisation's `substances` register and `coshh` holds use, exposure and amount.
--   `substance_sds` keeps every dated safety data sheet revision (files in the private `compliance` store).

-- ---------- assessments: kind, templates ----------
alter table public.assessments add column if not exists kind text not null default 'ra';
alter table public.assessments drop constraint if exists assessments_kind_ok;
alter table public.assessments add constraint assessments_kind_ok check (kind in ('ra', 'coshh'));
alter table public.assessments add column if not exists is_template boolean not null default false;
alter table public.assessments add column if not exists template_id uuid references public.assessments(id) on delete set null;
alter table public.assessments add column if not exists template_version int;
alter table public.assessments add column if not exists review_months int;
alter table public.assessments alter column client_id drop not null;
alter table public.assessments drop constraint if exists assessments_client_needed;
alter table public.assessments add constraint assessments_client_needed check (is_template or client_id is not null);
alter table public.assessments drop constraint if exists assessments_site_or_master;
alter table public.assessments add constraint assessments_site_or_master check (is_master or is_template or site_id is not null);
alter table public.assessments drop constraint if exists assessments_template_shape;
alter table public.assessments add constraint assessments_template_shape check (not is_template or (not is_master and site_id is null and template_id is null));
create index if not exists idx_ra_template on public.assessments(template_id);
-- One live assessment per site and template.
create unique index if not exists ra_one_per_site_template on public.assessments(template_id, site_id)
  where template_id is not null and not is_template and status <> 'Archived';

alter table public.assessment_hazards  add column if not exists tpl_item_id uuid;
alter table public.assessment_controls add column if not exists tpl_item_id uuid;
alter table public.assessment_controls add column if not exists confirmed boolean not null default true;

-- Templates have no site: they keep the organisation they were created for (or none for Safetybiz).
create or replace function public.sync_assessment_client() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_template then
    new.site_id := null; new.is_master := false; new.brand_id := null; new.unit_id := null; new.master_id := null; new.template_id := null;
    if new.client_id is null and not public.is_admin() then raise exception 'Only Safetybiz creates Safetybiz templates'; end if;
    return new;
  end if;
  if new.is_master then
    new.site_id := null;
    if new.unit_id is not null then
      select client_id into new.client_id from public.org_units where id = new.unit_id and kind = 'brand';
      if new.client_id is null then raise exception 'A master is for a brand or for the whole organisation'; end if;
    elsif new.client_id is null or not exists (select 1 from public.clients where id = new.client_id) then
      raise exception 'Choose the organisation for this master assessment';
    end if;
    new.brand_id := new.unit_id;
  else
    select client_id into new.client_id from public.sites where id = new.site_id;
    if new.client_id is null then raise exception 'Unknown site'; end if;
    -- a site copy takes its brand from its master (an organisation-wide master has none)
    new.brand_id := (select m.brand_id from public.assessments m where m.id = new.master_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_sync_client on public.assessments;
create trigger trg_sync_client before insert or update of site_id, client_id, unit_id, is_master, master_id, is_template on public.assessments
  for each row execute function public.sync_assessment_client();

-- A template is never published to staff through the risk assessment route, and never turns into a site assessment.
create or replace function public.guard_template_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'published_assessments' then
    if exists (select 1 from public.assessments where id = new.assessment_id and is_template) then
      raise exception 'A template is published from the Template library, not to staff';
    end if;
  elsif tg_op = 'UPDATE' and old.is_template is distinct from new.is_template then
    raise exception 'A template can''t become a site assessment (or the other way round)';
  end if;
  return new;
end $$;
revoke execute on function public.guard_template_row() from public, anon, authenticated;
drop trigger if exists trg_guard_template on public.published_assessments;
create trigger trg_guard_template before insert on public.published_assessments for each row execute function public.guard_template_row();
drop trigger if exists trg_guard_template on public.assessments;
create trigger trg_guard_template before update on public.assessments for each row execute function public.guard_template_row();

-- ---------- Substance register ----------
create table if not exists public.substances (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null check (length(trim(name)) > 1),          -- exact product name as on the label
  supplier text, manufacturer text, product_code text,
  uses text, form text, hazard_statements text, pictograms text[] not null default '{}', wel text, notes text,
  status text not null default 'Active' check (status in ('Active', 'Discontinued')),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists idx_substances_client on public.substances(client_id);
create unique index if not exists substances_unique_name on public.substances(client_id, lower(name), lower(coalesce(supplier, '')));
alter table public.substances enable row level security;

create table if not exists public.substance_sds (
  id uuid primary key default gen_random_uuid(),
  substance_id uuid not null references public.substances(id) on delete cascade,
  revision text, issued_on date,
  file_path text, file_name text,
  uploaded_by uuid default auth.uid(), uploaded_at timestamptz not null default now()
);
create index if not exists idx_sds_substance on public.substance_sds(substance_id);
alter table public.substance_sds enable row level security;

alter table public.assessment_hazards add column if not exists substance_id uuid references public.substances(id) on delete set null;
alter table public.assessment_hazards add column if not exists coshh jsonb not null default '{}'::jsonb;

-- Who belongs to an organisation: its company administrators, managers and staff.
create or replace function public.my_org() returns uuid
language sql stable security definer set search_path = public as $$
  select client_id from public.profiles where id = auth.uid() and role in ('client_admin', 'manager', 'staff');
$$;
-- Who may add and change an organisation's substances: Safetybiz, its company administrators and its managers.
create or replace function public.can_edit_substances(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.my_role() in ('client_admin', 'manager') and public.my_org() = cid);
$$;

drop policy if exists sub_read on public.substances;
create policy sub_read on public.substances for select to authenticated using (public.is_admin() or client_id = public.my_org());
drop policy if exists sub_insert on public.substances;
create policy sub_insert on public.substances for insert to authenticated with check (public.can_edit_substances(client_id));
drop policy if exists sub_update on public.substances;
create policy sub_update on public.substances for update to authenticated using (public.can_edit_substances(client_id)) with check (public.can_edit_substances(client_id));
drop policy if exists sub_delete on public.substances;
create policy sub_delete on public.substances for delete to authenticated using (
  public.can_edit_substances(client_id) and not exists (select 1 from public.assessment_hazards h where h.substance_id = substances.id)
  and not exists (select 1 from public.substance_sds d where d.substance_id = substances.id));

drop policy if exists sds_read on public.substance_sds;
create policy sds_read on public.substance_sds for select to authenticated using (
  exists (select 1 from public.substances s where s.id = substance_id and (public.is_admin() or s.client_id = public.my_org())));
drop policy if exists sds_insert on public.substance_sds;
create policy sds_insert on public.substance_sds for insert to authenticated with check (
  uploaded_by = auth.uid() and exists (select 1 from public.substances s where s.id = substance_id and public.can_edit_substances(s.client_id)));
-- No update or delete: every SDS revision is kept.
revoke update, delete, truncate on public.substance_sds from authenticated, anon;

create or replace function public.touch_substance() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_touch_substance on public.substances;
create trigger trg_touch_substance before update on public.substances for each row execute function public.touch_substance();

-- SDS files: <client id>/sds/<substance id>/<file>, readable by the organisation's people, added by those who edit substances.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute 'drop policy if exists sds_read on storage.objects';
    execute 'drop policy if exists sds_insert on storage.objects';
    execute $p$create policy sds_read on storage.objects for select to authenticated using (
      bucket_id = 'compliance' and (storage.foldername(name))[2] = 'sds' and (public.is_admin() or (storage.foldername(name))[1] = public.my_org()::text))$p$;
    execute $p$create policy sds_insert on storage.objects for insert to authenticated with check (
      bucket_id = 'compliance' and (storage.foldername(name))[2] = 'sds' and public.can_edit_substances(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- The frozen copy of an assessment: as before, plus the kind, template link and per-item template and COSHH fields.
create or replace function public.ra_snapshot(aid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'assessment', to_jsonb(a) - 'created_by' - 'published_version' - 'locked_version',
    'client', (select jsonb_build_object('name', c.name, 'address', c.address) from public.clients c where c.id = a.client_id),
    'site', (select jsonb_build_object('name', st.name, 'address', st.address) from public.sites st where st.id = a.site_id),
    'hazards', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'title', h.title, 'category', h.category, 'description', h.description,
        'risk_l', h.risk_l, 'risk_s', h.risk_s, 'people_affected', h.people_affected, 'tpl_item_id', h.tpl_item_id,
        'substance_id', h.substance_id, 'coshh', h.coshh,
        'substance', (select jsonb_build_object('name', s.name, 'supplier', s.supplier, 'hazard_statements', s.hazard_statements, 'pictograms', s.pictograms, 'wel', s.wel,
                       'sds', (select jsonb_build_object('revision', d.revision, 'issued_on', d.issued_on) from public.substance_sds d where d.substance_id = s.id order by d.issued_on desc nulls last, d.uploaded_at desc limit 1))
                      from public.substances s where s.id = h.substance_id),
        'controls', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'type', c.type, 'state', c.state, 'photos', c.photos, 'tpl_item_id', c.tpl_item_id)
                              order by c.sort, c.created_at) from public.assessment_controls c where c.assessment_hazard_id = h.id), '[]'::jsonb))
        order by h.sort, h.created_at)
      from public.assessment_hazards h where h.assessment_id = aid), '[]'::jsonb),
    'controls', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'type', c.type, 'state', c.state, 'photos', c.photos, 'tpl_item_id', c.tpl_item_id)
                       order by c.sort, c.created_at)
      from public.assessment_controls c where c.assessment_id = aid and c.assessment_hazard_id is null), '[]'::jsonb))
  from public.assessments a where a.id = aid;
$$;
revoke execute on function public.ra_snapshot(uuid) from public, anon, authenticated;

-- ---------- Template versions ----------
create table if not exists public.ra_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.assessments(id) on delete restrict,
  owner_client_id uuid references public.clients(id) on delete cascade,   -- null: a Safetybiz template
  kind text not null default 'ra',
  version int not null,
  title text not null,
  description text,
  review_months int,
  snapshot jsonb not null,
  change_note text,
  status text not null default 'Published' check (status in ('Published', 'Superseded', 'Retired')),
  published_by uuid default auth.uid(), published_at timestamptz not null default now(),
  unique (template_id, version)
);
create index if not exists idx_rtv_template on public.ra_template_versions(template_id);
alter table public.ra_template_versions enable row level security;

-- ---------- Issues ----------
create table if not exists public.ra_template_issues (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.assessments(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete cascade,
  scope text not null check (scope in ('org', 'brand', 'sites')),
  brand_id uuid references public.org_units(id) on delete cascade,
  site_ids uuid[] not null default '{}',
  mode text not null check (mode in ('available', 'required')),
  due_date date,
  note text,
  issued_by uuid default auth.uid(), issued_at timestamptz not null default now(),
  withdrawn_by uuid, withdrawn_at timestamptz,
  check ((scope = 'brand') = (brand_id is not null)),
  check (scope <> 'sites' or cardinality(site_ids) > 0)
);
create index if not exists idx_rti_template on public.ra_template_issues(template_id);
create index if not exists idx_rti_client on public.ra_template_issues(client_id);
alter table public.ra_template_issues enable row level security;

-- Who owns a template (null: Safetybiz).
create or replace function public.tpl_owner(tid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select client_id from public.assessments where id = tid and is_template; $$;
-- May the signed-in person change this template (its working copy, versions)?
create or replace function public.can_edit_tpl(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.assessments a where a.id = tid and a.is_template
                 and (public.is_admin() or (public.is_client_admin() and a.client_id = public.my_client_id())));
$$;
-- Is this template issued (not withdrawn) to the organisation?
create or replace function public.tpl_issued_to(tid uuid, cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ra_template_issues i where i.template_id = tid and i.client_id = cid and i.withdrawn_at is null);
$$;

-- Versions: Safetybiz reads all; an organisation reads its own templates and those issued to it.
drop policy if exists rtv_read on public.ra_template_versions;
create policy rtv_read on public.ra_template_versions for select to authenticated using (
  public.is_admin() or (public.my_org() is not null and (owner_client_id = public.my_org() or public.tpl_issued_to(template_id, public.my_org()))));
revoke insert, update, delete, truncate on public.ra_template_versions from authenticated, anon;

drop policy if exists rti_read on public.ra_template_issues;
create policy rti_read on public.ra_template_issues for select to authenticated using (public.is_admin() or client_id = public.my_org());
revoke insert, update, delete, truncate on public.ra_template_issues from authenticated, anon;

-- Publish a template: freeze the working copy as the next version.
create or replace function public.publish_ra_template(tid uuid, note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare a public.assessments; v int;
begin
  if not public.can_edit_tpl(tid) then raise exception 'Not allowed to publish this template'; end if;
  select * into a from public.assessments where id = tid for update;
  if length(trim(coalesce(a.title, ''))) < 2 then raise exception 'Give the template a name first'; end if;
  if not exists (select 1 from public.assessment_hazards where assessment_id = tid) then raise exception 'Add at least one hazard (or substance) first'; end if;
  select coalesce(max(version), 0) + 1 into v from public.ra_template_versions where template_id = tid;
  if v > 1 and length(trim(coalesce(note, ''))) < 3 then raise exception 'Say what changed in this version'; end if;
  update public.ra_template_versions set status = 'Superseded' where template_id = tid and status = 'Published';
  insert into public.ra_template_versions (template_id, owner_client_id, kind, version, title, description, review_months, snapshot, change_note)
  values (tid, a.client_id, a.kind, v, a.title, a.description, a.review_months, public.ra_snapshot(tid), nullif(trim(coalesce(note, '')), ''));
  update public.assessments set published_version = v, status = 'Active' where id = tid;
  perform public.write_log(tid, 'Published template version ' || v || coalesce(': ' || nullif(trim(note), ''), ''));
  return v;
end $$;

-- Retire (or bring back) a template: no new issues or new site assessments; existing ones are kept.
create or replace function public.retire_ra_template(tid uuid, retire boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_tpl(tid) then raise exception 'Not allowed to change this template'; end if;
  update public.ra_template_versions set status = case when retire then 'Retired' when version = (select max(version) from public.ra_template_versions where template_id = tid) then 'Published' else 'Superseded' end
   where template_id = tid;
  update public.assessments set status = case when retire then 'Archived' else 'Active' end where id = tid;
  perform public.write_log(tid, case when retire then 'Template retired' else 'Template brought back' end);
end $$;

-- Issue a template. Safetybiz issues any template to any organisation. A company administrator issues to their own
-- organisation: their own templates, and Safetybiz templates already issued to them (e.g. make one Required at a brand).
create or replace function public.issue_ra_template(tid uuid, cid uuid, scope text, mode text, brand uuid default null,
  sites uuid[] default '{}', due date default null, note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare own uuid; new_id uuid;
begin
  if not exists (select 1 from public.assessments where id = tid and is_template) then raise exception 'Template not found'; end if;
  if not exists (select 1 from public.ra_template_versions where template_id = tid and status = 'Published') then raise exception 'Publish the template before issuing it'; end if;
  own := public.tpl_owner(tid);
  if not (public.is_admin()
          or (public.is_client_admin() and cid = public.my_client_id() and ((own is not null and own = cid) or (own is null and public.tpl_issued_to(tid, cid))))) then
    raise exception 'Not allowed to issue this template to that organisation';
  end if;
  if own is not null and own <> cid then raise exception 'An organisation''s own template is only issued within that organisation'; end if;
  if scope = 'brand' and not exists (select 1 from public.org_units u where u.id = brand and u.client_id = cid and u.kind = 'brand') then raise exception 'Choose one of the organisation''s brands'; end if;
  if scope = 'sites' and exists (select 1 from unnest(coalesce(sites, '{}')) x where not exists (select 1 from public.sites s where s.id = x and s.client_id = cid)) then
    raise exception 'Choose the organisation''s own sites';
  end if;
  insert into public.ra_template_issues (template_id, client_id, scope, brand_id, site_ids, mode, due_date, note, issued_by)
  values (tid, cid, scope, case when scope = 'brand' then brand end, case when scope = 'sites' then coalesce(sites, '{}') else '{}' end, mode, due, nullif(trim(coalesce(note, '')), ''), auth.uid())
  returning ra_template_issues.id into new_id;
  perform public.write_log(tid, 'Issued to ' || (select name from public.clients where clients.id = cid) || ' (' || scope || ', ' || mode || ')');
  return new_id;
end $$;

create or replace function public.withdraw_ra_issue(iid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i public.ra_template_issues;
begin
  select * into i from public.ra_template_issues where id = iid;
  if i.id is null then raise exception 'Not found'; end if;
  -- Safetybiz withdraws any issue; a company administrator withdraws issues they made in their own organisation.
  if not (public.is_admin() or (public.is_client_admin() and i.client_id = public.my_client_id()
          and exists (select 1 from public.profiles p where p.id = i.issued_by and p.role <> 'admin'))) then
    raise exception 'Not allowed to withdraw this issue';
  end if;
  update public.ra_template_issues set withdrawn_at = now(), withdrawn_by = auth.uid() where id = iid and withdrawn_at is null;
  perform public.write_log(i.template_id, 'Issue withdrawn');
end $$;

-- The sites a (not withdrawn) issue covers: open sites only; brands include sites added to the brand later.
create or replace function public.issue_sites(i public.ra_template_issues) returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from public.sites s
   where s.client_id = i.client_id and coalesce(s.status, 'Open') <> 'Archived'
     and (i.scope = 'org'
          or (i.scope = 'brand' and exists (select 1 from public.site_brands b where b.site_id = s.id and b.brand_id = i.brand_id))
          or (i.scope = 'sites' and s.id = any (i.site_ids)));
$$;
revoke execute on function public.issue_sites(public.ra_template_issues) from public, anon;

-- Required assessments: one row per template and site, however many issues overlap (earliest due date wins).
-- Limited to what the signed-in person may see: Safetybiz all, company administrators their organisation,
-- managers their own sites.
create or replace function public.ra_obligations() returns table (template_id uuid, site_id uuid, client_id uuid, due_date date, issue_ids uuid[])
language sql stable security definer set search_path = public as $$
  select i.template_id, s.sid, i.client_id, min(i.due_date), array_agg(i.id order by i.issued_at)
    from public.ra_template_issues i cross join lateral public.issue_sites(i) as s(sid)
   where i.withdrawn_at is null and i.mode = 'required'
     and exists (select 1 from public.ra_template_versions v where v.template_id = i.template_id and v.status = 'Published')
     and (public.is_admin() or (public.is_client_admin() and i.client_id = public.my_client_id())
          or (public.my_role() = 'manager' and public.mgr_site(s.sid)))
   group by i.template_id, s.sid, i.client_id;
$$;
-- Templates available to use at a site: not-withdrawn issues of any mode (plus the organisation's own published templates).
create or replace function public.ra_available() returns table (template_id uuid, site_id uuid, client_id uuid, mode text)
language sql stable security definer set search_path = public as $$
  select i.template_id, s.sid, i.client_id, max(i.mode)
    from public.ra_template_issues i cross join lateral public.issue_sites(i) as s(sid)
   where i.withdrawn_at is null
     and (public.is_admin() or (public.is_client_admin() and i.client_id = public.my_client_id())
          or (public.my_role() = 'manager' and public.mgr_site(s.sid)))
   group by i.template_id, s.sid, i.client_id;
$$;

-- A site assessment that follows a template must use a template the site can use (issued to it, or the organisation's own).
create or replace function public.check_site_template() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_template or new.template_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.template_id is not distinct from old.template_id and new.site_id is not distinct from old.site_id then return new; end if;
  if not exists (select 1 from public.assessments t where t.id = new.template_id and t.is_template
                 and (coalesce(t.client_id = (select client_id from public.sites where id = new.site_id), false) or exists (select 1 from public.ra_template_issues i cross join lateral public.issue_sites(i) as s(sid)
                       where i.template_id = t.id and i.withdrawn_at is null and s.sid = new.site_id))) then
    raise exception 'That template isn''t issued to this site';
  end if;
  return new;
end $$;
revoke execute on function public.check_site_template() from public, anon, authenticated;
drop trigger if exists trg_check_site_template on public.assessments;
create trigger trg_check_site_template before insert or update of template_id, site_id on public.assessments
  for each row execute function public.check_site_template();

-- ---------- Not applicable requests ----------
create table if not exists public.ra_na_requests (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.assessments(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  reason text not null check (length(trim(reason)) > 4),
  status text not null default 'Requested' check (status in ('Requested', 'Agreed', 'Declined', 'Withdrawn')),
  requested_by uuid not null default auth.uid(), requested_name text, requested_at timestamptz not null default now(),
  decided_by uuid, decided_name text, decided_at timestamptz, decision_note text
);
create index if not exists idx_na_site on public.ra_na_requests(site_id);
create unique index if not exists ra_na_one_open on public.ra_na_requests(template_id, site_id) where status in ('Requested', 'Agreed');
alter table public.ra_na_requests enable row level security;

create or replace function public.prepare_na() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select client_id into new.client_id from public.sites where id = new.site_id;
  if not (public.is_admin() or (public.is_client_admin() and new.client_id = public.my_client_id()) or (public.my_role() = 'manager' and public.mgr_site(new.site_id))) then
    raise exception 'Only a manager of this site or the company administrator can ask for this';
  end if;
  if not exists (select 1 from public.ra_obligations() o where o.template_id = new.template_id and o.site_id = new.site_id) then
    raise exception 'This assessment isn''t required at this site';
  end if;
  new.requested_by := auth.uid(); new.requested_at := now(); new.status := 'Requested';
  new.requested_name := (select full_name from public.profiles where id = auth.uid());
  new.decided_by := null; new.decided_at := null; new.decided_name := null; new.decision_note := null;
  return new;
end $$;
revoke execute on function public.prepare_na() from public, anon, authenticated;
drop trigger if exists trg_prepare_na on public.ra_na_requests;
create trigger trg_prepare_na before insert on public.ra_na_requests for each row execute function public.prepare_na();

drop policy if exists na_read on public.ra_na_requests;
create policy na_read on public.ra_na_requests for select to authenticated using (
  public.is_admin() or (public.is_client_admin() and client_id = public.my_client_id()) or (public.my_role() = 'manager' and public.mgr_site(site_id)));
drop policy if exists na_insert on public.ra_na_requests;
create policy na_insert on public.ra_na_requests for insert to authenticated with check (true);  -- checked by prepare_na()
revoke update, delete, truncate on public.ra_na_requests from authenticated, anon;

-- Agree or decline (company administrator of the organisation, or Safetybiz); the requester can withdraw.
create or replace function public.decide_ra_na(rid uuid, agree boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.ra_na_requests;
begin
  select * into r from public.ra_na_requests where id = rid for update;
  if r.id is null or r.status <> 'Requested' then raise exception 'This request has already been decided'; end if;
  if not (public.is_admin() or (public.is_client_admin() and r.client_id = public.my_client_id())) then raise exception 'Only the company administrator can decide this'; end if;
  if not agree and length(trim(coalesce(note, ''))) < 3 then raise exception 'Say why it is still needed'; end if;
  update public.ra_na_requests set status = case when agree then 'Agreed' else 'Declined' end, decided_by = auth.uid(), decided_at = now(),
    decided_name = (select full_name from public.profiles where id = auth.uid()), decision_note = nullif(trim(coalesce(note, '')), '') where id = rid;
end $$;
create or replace function public.withdraw_ra_na(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ra_na_requests set status = 'Withdrawn', decided_at = now(), decided_by = auth.uid()
   where id = rid and status in ('Requested', 'Agreed')
     and (requested_by = auth.uid() or public.is_admin() or (public.is_client_admin() and client_id = public.my_client_id()));
  if not found then raise exception 'Not allowed to withdraw this request'; end if;
end $$;

-- ---------- grants ----------
revoke execute on function public.my_org(), public.can_edit_substances(uuid), public.tpl_owner(uuid), public.can_edit_tpl(uuid), public.tpl_issued_to(uuid, uuid),
  public.publish_ra_template(uuid, text), public.retire_ra_template(uuid, boolean), public.issue_ra_template(uuid, uuid, text, text, uuid, uuid[], date, text),
  public.withdraw_ra_issue(uuid), public.ra_obligations(), public.ra_available(), public.decide_ra_na(uuid, boolean, text), public.withdraw_ra_na(uuid) from public, anon;
grant execute on function public.my_org(), public.can_edit_substances(uuid), public.tpl_owner(uuid), public.can_edit_tpl(uuid), public.tpl_issued_to(uuid, uuid),
  public.publish_ra_template(uuid, text), public.retire_ra_template(uuid, boolean), public.issue_ra_template(uuid, uuid, text, text, uuid, uuid[], date, text),
  public.withdraw_ra_issue(uuid), public.ra_obligations(), public.ra_available(), public.decide_ra_na(uuid, boolean, text), public.withdraw_ra_na(uuid) to authenticated;
grant select, insert, update, delete on public.substances to authenticated;
grant select, insert on public.substance_sds, public.ra_na_requests to authenticated;
grant select on public.ra_template_versions, public.ra_template_issues to authenticated;

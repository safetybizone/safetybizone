-- Release B2 (field testing): managers build risk assessments; locked versions; manager sign-off.
-- 1. Every manager can create and edit risk assessments for the sites they look after (no extra tick).
--    Masters stay Safetybiz-only (guard_master); staff only read and sign.
-- 2. A version can be locked (frozen) without showing it to staff. Publishing shows a version to staff.
--    assessments.published_version stays "the latest version staff can see"; assessments.locked_version is the latest frozen one.
-- 3. Manager sign-off of a locked version, kept apart from staff acknowledgements. It can't be edited or deleted.
-- 4. Signed-out (anon) access removed from internal functions.

-- Helper: may the signed-in person edit this risk assessment? -------------------------------------------
create or replace function public.mgr_edits(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'manager' and public.mgr_ra(aid);
$$;
-- The manager's editable risk assessments, worked out once per query (row-level rules use "in (select ...)").
create or replace function public.my_edit_ras() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.id from public.assessments a where public.my_role() = 'manager' and public.mgr_ra(a.id);
$$;
create or replace function public.can_edit_ra(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.company_owns(aid) or public.mgr_edits(aid);
$$;

-- 1. Managers: assessments, hazards, controls, actions, audits, history -----------------------------------
drop policy if exists mgr_read on public.assessments;
create policy mgr_read on public.assessments for select to authenticated using (id in (select public.my_edit_ras()));
drop policy if exists mgr_insert on public.assessments;
create policy mgr_insert on public.assessments for insert to authenticated with check (
  public.my_role() = 'manager' and not is_master and site_id is not null and public.mgr_site(site_id) and client_id = public.mgr_client());
drop policy if exists mgr_update on public.assessments;
create policy mgr_update on public.assessments for update to authenticated using (id in (select public.my_edit_ras()))
  with check (public.my_role() = 'manager' and not is_master and site_id is not null and public.mgr_site(site_id));
-- Only a never-locked, never-published draft can be deleted by a manager (signed ones are also protected by the foreign key).
drop policy if exists mgr_delete on public.assessments;
create policy mgr_delete on public.assessments for delete to authenticated using (
  id in (select public.my_edit_ras()) and coalesce(published_version, 0) = 0);

drop policy if exists mgr_all on public.assessment_hazards;
create policy mgr_all on public.assessment_hazards for all to authenticated using (assessment_id in (select public.my_edit_ras())) with check (assessment_id in (select public.my_edit_ras()));
drop policy if exists mgr_all on public.assessment_controls;
create policy mgr_all on public.assessment_controls for all to authenticated using (assessment_id in (select public.my_edit_ras())) with check (assessment_id in (select public.my_edit_ras()));
drop policy if exists mgr_draft on public.actions;
create policy mgr_draft on public.actions for all to authenticated
  using (assessment_id is not null and assessment_id in (select public.my_edit_ras())) with check (assessment_id is not null and assessment_id in (select public.my_edit_ras()));
drop policy if exists mgr_read on public.audits;
create policy mgr_read on public.audits for select to authenticated using (assessment_id in (select public.my_edit_ras()));
drop policy if exists mgr_insert on public.audits;
create policy mgr_insert on public.audits for insert to authenticated with check (assessment_id in (select public.my_edit_ras()));
drop policy if exists mgr_read on public.activity_log;
create policy mgr_read on public.activity_log for select to authenticated using (assessment_id is not null and assessment_id in (select public.my_edit_ras()));

-- Registers and the topic library: managers read (to pick from), never change.
drop policy if exists mgr_read on public.hazard_register;
create policy mgr_read on public.hazard_register for select to authenticated using (public.my_role() = 'manager');
drop policy if exists mgr_read on public.control_register;
create policy mgr_read on public.control_register for select to authenticated using (public.my_role() = 'manager');
drop policy if exists mgr_read on public.hazard_register_controls;
create policy mgr_read on public.hazard_register_controls for select to authenticated using (public.my_role() = 'manager');
drop policy if exists mgr_read on public.topic_library;
create policy mgr_read on public.topic_library for select to authenticated using (
  public.my_role() = 'manager' and active and (sector = 'General' or sector = any (coalesce((select c.sectors from public.clients c where c.id = public.mgr_client()), '{}'::text[]))));
drop policy if exists mgr_read on public.topic_hazards;
create policy mgr_read on public.topic_hazards for select to authenticated using (public.my_role() = 'manager' and exists (select 1 from public.topic_library t where t.id = topic_id));
drop policy if exists mgr_read on public.topic_controls;
create policy mgr_read on public.topic_controls for select to authenticated using (public.my_role() = 'manager' and exists (select 1 from public.topic_library t where t.id = topic_id));

-- 2. Locked versions --------------------------------------------------------------------------------------
alter table public.published_assessments add column if not exists released_at timestamptz;
update public.published_assessments set released_at = published_at where released_at is null;
alter table public.assessments add column if not exists locked_version int not null default 0;
update public.assessments set locked_version = published_version where locked_version < published_version;

-- Staff and the portal see released versions only; people who edit the assessment also see locked ones.
drop policy if exists client_read on public.published_assessments;
create policy client_read on public.published_assessments for select to authenticated using (released_at is not null and public.client_can_see(assessment_id));
drop policy if exists editor_read on public.published_assessments;
create policy editor_read on public.published_assessments for select to authenticated using (public.company_owns(assessment_id) or assessment_id in (select public.my_edit_ras()));

-- The frozen copy of an assessment (same content as before).
create or replace function public.ra_snapshot(aid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'assessment', to_jsonb(a) - 'created_by' - 'published_version' - 'locked_version',
    'client', (select jsonb_build_object('name', c.name, 'address', c.address) from public.clients c where c.id = a.client_id),
    'site', (select jsonb_build_object('name', st.name, 'address', st.address) from public.sites st where st.id = a.site_id),
    'hazards', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'title', h.title, 'category', h.category, 'description', h.description,
        'risk_l', h.risk_l, 'risk_s', h.risk_s, 'people_affected', h.people_affected,
        'controls', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'type', c.type, 'state', c.state, 'photos', c.photos)
                              order by c.sort, c.created_at) from public.assessment_controls c where c.assessment_hazard_id = h.id), '[]'::jsonb))
        order by h.sort, h.created_at)
      from public.assessment_hazards h where h.assessment_id = aid), '[]'::jsonb),
    'controls', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'type', c.type, 'state', c.state, 'photos', c.photos)
                       order by c.sort, c.created_at)
      from public.assessment_controls c where c.assessment_id = aid and c.assessment_hazard_id is null), '[]'::jsonb))
  from public.assessments a where a.id = aid;
$$;

-- Lock: freeze the working copy as the next version. Staff don't see it until it is published.
create or replace function public.lock_assessment(aid uuid, note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare a public.assessments; v int;
begin
  if not public.can_edit_ra(aid) then raise exception 'Not allowed to lock this assessment'; end if;
  select * into a from public.assessments where id = aid for update;
  if a.id is null then raise exception 'Assessment not found'; end if;
  if a.is_master then raise exception 'A master is published through its site copies'; end if;
  v := greatest(a.locked_version, a.published_version) + 1;
  insert into public.published_assessments (assessment_id, client_id, site_id, version, note, snapshot, released_at)
  values (aid, a.client_id, a.site_id, v, note, public.ra_snapshot(aid), null);
  update public.assessments set locked_version = v where id = aid;
  perform public.write_log(aid, 'Locked version ' || v || ' for sign-off' || coalesce(': ' || nullif(note, ''), ''));
  return v;
end $$;

-- Publish: show a version to staff. With no version given, the working copy is frozen and published in one step (as before).
-- With a version given, that locked version is published as it was locked.
drop function if exists public.publish_assessment(uuid, text);
create or replace function public.publish_assessment(aid uuid, note text default null, ver int default null) returns int
language plpgsql security definer set search_path = public as $$
declare a public.assessments; v int;
begin
  if not public.can_edit_ra(aid) then raise exception 'Not allowed to publish this assessment'; end if;
  select * into a from public.assessments where id = aid for update;
  if a.id is null then raise exception 'Assessment not found'; end if;
  if a.is_master then raise exception 'A brand master is published through its site copies'; end if;
  if ver is null then
    v := greatest(a.locked_version, a.published_version) + 1;
    insert into public.published_assessments (assessment_id, client_id, site_id, version, note, snapshot, released_at)
    values (aid, a.client_id, a.site_id, v, note, public.ra_snapshot(aid), now());
    update public.assessments set locked_version = v, published_version = v where id = aid;
  else
    if ver <= a.published_version then raise exception 'Version % is already published or older than the published version', ver; end if;
    update public.published_assessments set released_at = now(), note = coalesce(nullif(publish_assessment.note, ''), published_assessments.note)
     where assessment_id = aid and version = ver and released_at is null;
    if not found then raise exception 'Version % is not a locked version of this assessment', ver; end if;
    v := ver;
    update public.assessments set published_version = v where id = aid;
  end if;
  perform public.write_log(aid, 'Published version ' || v || ' to the client portal' || coalesce(': ' || nullif(publish_assessment.note, ''), ''));
  return v;
end $$;

-- 3. Manager sign-off of a locked version ------------------------------------------------------------------
create table if not exists public.manager_signoffs (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete restrict,
  version int not null,
  user_id uuid not null,
  site_id uuid references public.sites(id) on delete set null,
  full_name text not null check (length(trim(full_name)) > 1),
  job_title text,
  signature text not null check (signature like 'data:image/%' and length(signature) < 300000),
  statement text,
  signed_at timestamptz not null default now(),
  unique (assessment_id, version, user_id)
);
alter table public.manager_signoffs enable row level security;

create or replace function public.prepare_mgr_signoff() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := public.my_role();
begin
  if not ((r = 'client_admin' and public.company_owns(new.assessment_id)) or (r = 'manager' and public.mgr_ra(new.assessment_id))) then
    raise exception 'Only a manager of this site or the company administrator can sign off this assessment';
  end if;
  if not exists (select 1 from public.published_assessments p where p.assessment_id = new.assessment_id and p.version = new.version) then
    raise exception 'Lock a version before signing it off: a draft is never signed';
  end if;
  new.user_id := auth.uid();
  new.signed_at := now();
  new.site_id := (select site_id from public.assessments where id = new.assessment_id);
  perform public.write_log(new.assessment_id, 'Manager sign-off of version ' || new.version || ' by ' || new.full_name);
  return new;
end $$;
drop trigger if exists trg_prepare_mgr_signoff on public.manager_signoffs;
create trigger trg_prepare_mgr_signoff before insert on public.manager_signoffs for each row execute function public.prepare_mgr_signoff();

drop policy if exists ms_insert on public.manager_signoffs;
create policy ms_insert on public.manager_signoffs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists ms_read on public.manager_signoffs;
create policy ms_read on public.manager_signoffs for select to authenticated using (
  public.is_admin() or public.company_owns(assessment_id) or assessment_id in (select public.my_edit_ras()));
-- No update or delete policy: nobody can change or remove a sign-off through the app.
revoke all on public.manager_signoffs from public, anon;
revoke update, delete, truncate on public.manager_signoffs from authenticated;
grant select, insert on public.manager_signoffs to authenticated;

-- 4. Signed-out access ------------------------------------------------------------------------------------
revoke execute on function public.guard_ra_reassign() from public, anon, authenticated;
revoke execute on function public.prepare_mgr_signoff() from public, anon, authenticated;
revoke execute on function public.mgr_direct(uuid) from public, anon;
revoke execute on function public.my_invite_id() from public, anon;
revoke execute on function public.mgr_edits(uuid) from public, anon;
revoke execute on function public.my_edit_ras() from public, anon;
revoke execute on function public.can_edit_ra(uuid) from public, anon;
revoke execute on function public.ra_snapshot(uuid) from public, anon, authenticated;
revoke execute on function public.lock_assessment(uuid, text) from public, anon;
revoke execute on function public.publish_assessment(uuid, text, int) from public, anon;
grant execute on function public.mgr_direct(uuid), public.my_invite_id(), public.mgr_edits(uuid), public.my_edit_ras(), public.can_edit_ra(uuid),
  public.lock_assessment(uuid, text), public.publish_assessment(uuid, text, int) to authenticated;

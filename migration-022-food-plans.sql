-- Food safety management system and HACCP plans (scope agreed 3 Dec 2026).
-- Only Safetybiz (admins and superadmins) builds and edits plans. The organisation administrator signs off a locked
-- version, which makes it the plan in force. Site managers of the plan's site can read published versions.
-- Staff acknowledgement is not used. Checklists are printed on paper (no digital records).
--
-- food_templates      starting libraries (steps, hazards, controls, flows, policies, checklists), e.g. "catering"
-- food_plans          one row per plan (site, status, version numbers, review date); readable by the client once a version exists
-- food_plan_drafts    the working copy of each plan, as a JSON document; Safetybiz only
-- food_plan_versions  frozen copies (locked with a reason for change); the signed one is the plan in force
-- food_plan_signoffs  organisation administrator sign-off of a version (append-only)
-- food_plan_log       who did what (created, edited, locked, signed, restored, archived)

create table if not exists public.food_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  depth text not null default 'catering',
  content jsonb not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.food_plans (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete restrict,
  site_id uuid not null references public.sites(id) on delete restrict,
  title text not null default 'Food safety management system and HACCP plan',
  template_key text,
  status text not null default 'Draft' check (status in ('Draft', 'Active', 'Archived')),
  locked_version int not null default 0,     -- latest frozen version
  published_version int not null default 0,  -- version in force (signed off by the organisation administrator)
  review_date date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create index if not exists food_plans_site on public.food_plans (site_id);
create index if not exists food_plans_client on public.food_plans (client_id);

create table if not exists public.food_plan_drafts (
  plan_id uuid primary key references public.food_plans(id) on delete cascade,
  content jsonb not null default '{}',
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

create table if not exists public.food_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.food_plans(id) on delete restrict,
  client_id uuid not null,
  site_id uuid not null,
  version int not null,
  snapshot jsonb not null,
  reason text not null check (length(trim(reason)) > 2),
  restored_from int,
  review_date date,
  locked_by uuid,
  locked_by_name text,
  locked_at timestamptz not null default now(),
  published_at timestamptz,
  unique (plan_id, version)
);

create table if not exists public.food_plan_signoffs (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.food_plans(id) on delete restrict,
  version int not null,
  client_id uuid not null,
  user_id uuid not null,
  full_name text not null check (length(trim(full_name)) > 1),
  job_title text,
  signature text not null check (signature like 'data:image/%' and length(signature) < 300000),
  statement text not null,
  signed_at timestamptz not null default now(),
  unique (plan_id, version)
);

create table if not exists public.food_plan_log (
  id bigint generated always as identity primary key,
  plan_id uuid not null,
  user_id uuid default auth.uid(),
  user_name text,
  what text not null,
  at timestamptz not null default now()
);
create index if not exists food_plan_log_plan on public.food_plan_log (plan_id, at desc);

-- Helpers ------------------------------------------------------------------------------------------------
create or replace function public.food_my_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), email) from public.profiles where id = auth.uid();
$$;
-- May the signed-in person read published versions of plans at this site?
create or replace function public.food_reader(cid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.is_client_admin() and public.my_client_id() = cid)
      or (public.my_role() = 'manager' and public.mgr_site(sid));
$$;

-- Plans: Safetybiz only (read and write). Clients never see the working copy.
create or replace function public.food_plan_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.sites s where s.id = new.site_id and s.client_id = new.client_id) then
    raise exception 'The site does not belong to this organisation';
  end if;
  if tg_op = 'UPDATE' then
    if new.client_id <> old.client_id or new.site_id <> old.site_id then
      if old.locked_version > 0 then raise exception 'A plan that has versions keeps its organisation and site'; end if;
    end if;
    -- version numbers and the plan in force only change through the functions below
    if (new.locked_version <> old.locked_version or new.published_version <> old.published_version) and coalesce(current_setting('food.fn', true), '') <> '1' then
      raise exception 'Versions are changed with Lock and Sign off only';
    end if;
    new.updated_by := auth.uid();
    new.updated_at := now();
  else
    new.locked_version := 0; new.published_version := 0; new.created_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists trg_food_plan_guard on public.food_plans;
create trigger trg_food_plan_guard before insert or update on public.food_plans for each row execute function public.food_plan_guard();

create or replace function public.food_draft_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid(); new.updated_at := now();
  update public.food_plans set updated_at = now(), updated_by = auth.uid() where id = new.plan_id;
  return new;
end $$;
drop trigger if exists trg_food_draft_touch on public.food_plan_drafts;
create trigger trg_food_draft_touch before insert or update on public.food_plan_drafts for each row execute function public.food_draft_touch();

alter table public.food_templates enable row level security;
alter table public.food_plan_drafts enable row level security;
alter table public.food_plans enable row level security;
alter table public.food_plan_versions enable row level security;
alter table public.food_plan_signoffs enable row level security;
alter table public.food_plan_log enable row level security;

drop policy if exists ft_read on public.food_templates;
create policy ft_read on public.food_templates for select to authenticated using (public.is_admin());
drop policy if exists ft_super on public.food_templates;
create policy ft_super on public.food_templates for all to authenticated using (public.is_super()) with check (public.is_super());

drop policy if exists fp_admin on public.food_plans;
create policy fp_admin on public.food_plans for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- Readers see the plan record (title, site, versions, review date); the working copy is in food_plan_drafts (Safetybiz only).
drop policy if exists fp_read on public.food_plans;
create policy fp_read on public.food_plans for select to authenticated using (public.food_reader(client_id, site_id) and published_version + locked_version > 0);
-- No delete for anyone once a version exists; a draft with no versions can be deleted by Safetybiz.
create or replace function public.food_plan_nodelete() returns trigger
language plpgsql as $$ begin if old.locked_version > 0 then raise exception 'A plan with versions cannot be deleted: archive it instead'; end if; return old; end $$;
drop trigger if exists trg_food_plan_nodelete on public.food_plans;
create trigger trg_food_plan_nodelete before delete on public.food_plans for each row execute function public.food_plan_nodelete();


drop policy if exists fd_admin on public.food_plan_drafts;
create policy fd_admin on public.food_plan_drafts for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists fv_read on public.food_plan_versions;
create policy fv_read on public.food_plan_versions for select to authenticated using (public.food_reader(client_id, site_id));
drop policy if exists fs_read on public.food_plan_signoffs;
create policy fs_read on public.food_plan_signoffs for select to authenticated using (
  public.is_admin() or (public.is_client_admin() and public.my_client_id() = client_id)
  or (public.my_role() = 'manager' and exists (select 1 from public.food_plans p where p.id = plan_id and public.mgr_site(p.site_id))));
drop policy if exists fl_read on public.food_plan_log;
create policy fl_read on public.food_plan_log for select to authenticated using (public.is_admin());
drop policy if exists fl_insert on public.food_plan_log;
create policy fl_insert on public.food_plan_log for insert to authenticated with check (public.is_admin() and user_id = auth.uid());

revoke all on public.food_plan_versions, public.food_plan_signoffs from public, anon;
revoke insert, update, delete, truncate on public.food_plan_versions, public.food_plan_signoffs from authenticated;
grant select on public.food_plan_versions, public.food_plan_signoffs to authenticated;
revoke update, delete, truncate on public.food_plan_log from authenticated;
grant select, insert on public.food_plan_log to authenticated;
revoke all on public.food_templates, public.food_plans, public.food_plan_drafts, public.food_plan_log from anon;
grant select, insert, update, delete on public.food_templates, public.food_plans, public.food_plan_drafts to authenticated;

-- Lock: freeze the working copy as the next version (Safetybiz only). The reason for change is required.
create or replace function public.food_lock_version(pid uuid, why text) returns int
language plpgsql security definer set search_path = public as $$
declare p public.food_plans; c jsonb; v int;
begin
  if not public.is_admin() then raise exception 'Only Safetybiz can lock a version'; end if;
  if coalesce(length(trim(why)), 0) < 3 then raise exception 'Give the reason for this version'; end if;
  select * into p from public.food_plans where id = pid for update;
  if p.id is null then raise exception 'Plan not found'; end if;
  if p.status = 'Archived' then raise exception 'This plan is archived'; end if;
  select content into c from public.food_plan_drafts where plan_id = pid;
  if c is null or c = '{}'::jsonb then raise exception 'The plan is empty'; end if;
  v := p.locked_version + 1;
  insert into public.food_plan_versions (plan_id, client_id, site_id, version, snapshot, reason, review_date, locked_by, locked_by_name, restored_from)
    values (pid, p.client_id, p.site_id, v, c - '_restored_from', trim(why), p.review_date, auth.uid(), public.food_my_name(), nullif((c ->> '_restored_from'), '')::int);
  update public.food_plan_drafts set content = content - '_restored_from' where plan_id = pid;
  perform set_config('food.fn', '1', true);
  update public.food_plans set locked_version = v where id = pid;
  perform set_config('food.fn', '', true);
  insert into public.food_plan_log (plan_id, user_id, user_name, what) values (pid, auth.uid(), public.food_my_name(), 'Locked version ' || v || ': ' || trim(why));
  return v;
end $$;

-- Sign off: the organisation administrator signs a locked version; it becomes the plan in force.
create or replace function public.food_sign_version(pid uuid, ver int, p_name text, p_job text, p_signature text, p_statement text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.food_plans;
begin
  select * into p from public.food_plans where id = pid for update;
  if p.id is null then raise exception 'Plan not found'; end if;
  if not (public.is_client_admin() and public.my_client_id() = p.client_id) then
    raise exception 'Only the organisation administrator can sign off this plan';
  end if;
  if not exists (select 1 from public.food_plan_versions where plan_id = pid and version = ver) then raise exception 'Version % has not been locked', ver; end if;
  if ver < p.published_version then raise exception 'A newer version is already in force'; end if;
  insert into public.food_plan_signoffs (plan_id, version, client_id, user_id, full_name, job_title, signature, statement)
    values (pid, ver, p.client_id, auth.uid(), trim(p_name), nullif(trim(p_job), ''), p_signature, p_statement);
  update public.food_plan_versions set published_at = now() where plan_id = pid and version = ver;
  perform set_config('food.fn', '1', true);
  update public.food_plans set published_version = ver, status = 'Active' where id = pid;
  perform set_config('food.fn', '', true);
  insert into public.food_plan_log (plan_id, user_id, user_name, what) values (pid, auth.uid(), trim(p_name), 'Signed off version ' || ver || ' (now in force)');
end $$;

-- Restore: copy an old version into the working copy (Safetybiz only). It becomes the next version when locked.
create or replace function public.food_restore_version(pid uuid, ver int) returns void
language plpgsql security definer set search_path = public as $$
declare snap jsonb;
begin
  if not public.is_admin() then raise exception 'Only Safetybiz can restore a version'; end if;
  select snapshot into snap from public.food_plan_versions where plan_id = pid and version = ver;
  if snap is null then raise exception 'Version % not found', ver; end if;
  update public.food_plan_drafts set content = snap || jsonb_build_object('_restored_from', ver) where plan_id = pid;
  insert into public.food_plan_log (plan_id, user_id, user_name, what) values (pid, auth.uid(), public.food_my_name(), 'Working copy restored from version ' || ver);
end $$;

revoke execute on function public.food_plan_guard(), public.food_plan_nodelete(), public.food_draft_touch() from public, anon, authenticated;
revoke execute on function public.food_my_name(), public.food_reader(uuid, uuid), public.food_lock_version(uuid, text),
  public.food_sign_version(uuid, int, text, text, text, text), public.food_restore_version(uuid, int) from public, anon;
grant execute on function public.food_my_name(), public.food_reader(uuid, uuid), public.food_lock_version(uuid, text),
  public.food_sign_version(uuid, int, text, text, text, text), public.food_restore_version(uuid, int) to authenticated;

-- Compliance centre: a document type for the food safety plan (uploaded copies, e.g. a plan made before the builder).
insert into public.compliance_doc_types (name, category, validity_months, default_applies)
select 'Food safety management system and HACCP plan', 'Food safety', 12, false
where not exists (select 1 from public.compliance_doc_types where name = 'Food safety management system and HACCP plan');

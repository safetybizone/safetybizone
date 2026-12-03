-- Food safety plans for a brand (3 Dec 2026). A plan is either for one site, or for a brand: a brand plan covers every
-- site linked to that brand (site_brands), including sites added to the brand later. Exactly one of site_id / brand_id is set.

alter table public.food_plans alter column site_id drop not null;
alter table public.food_plans add column if not exists brand_id uuid references public.org_units(id) on delete restrict;
alter table public.food_plans drop constraint if exists food_plans_site_or_brand;
alter table public.food_plans add constraint food_plans_site_or_brand check ((site_id is null) <> (brand_id is null));
create index if not exists food_plans_brand on public.food_plans (brand_id);

alter table public.food_plan_versions alter column site_id drop not null;
alter table public.food_plan_versions add column if not exists brand_id uuid;

-- Does the signed-in manager look after this site, or any site of this brand?
create or replace function public.food_mgr(sid uuid, bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'manager' and (
    (sid is not null and public.mgr_site(sid))
    or (bid is not null and exists (select 1 from public.site_brands b where b.brand_id = bid and public.mgr_site(b.site_id))));
$$;
create or replace function public.food_reader(cid uuid, sid uuid, bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.is_client_admin() and public.my_client_id() = cid)
      or public.food_mgr(sid, bid);
$$;

create or replace function public.food_plan_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.site_id is not null and not exists (select 1 from public.sites s where s.id = new.site_id and s.client_id = new.client_id) then
    raise exception 'The site does not belong to this organisation';
  end if;
  if new.brand_id is not null and not exists (select 1 from public.org_units u where u.id = new.brand_id and u.client_id = new.client_id and u.kind = 'brand') then
    raise exception 'The brand does not belong to this organisation';
  end if;
  if tg_op = 'UPDATE' then
    if new.client_id <> old.client_id or new.site_id is distinct from old.site_id or new.brand_id is distinct from old.brand_id then
      if old.locked_version > 0 then raise exception 'A plan that has versions keeps its organisation, site and brand'; end if;
    end if;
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

drop policy if exists fp_read on public.food_plans;
create policy fp_read on public.food_plans for select to authenticated using (public.food_reader(client_id, site_id, brand_id) and published_version + locked_version > 0);
drop policy if exists fv_read on public.food_plan_versions;
create policy fv_read on public.food_plan_versions for select to authenticated using (public.food_reader(client_id, site_id, brand_id));
drop policy if exists fs_read on public.food_plan_signoffs;
create policy fs_read on public.food_plan_signoffs for select to authenticated using (
  public.is_admin() or (public.is_client_admin() and public.my_client_id() = client_id)
  or exists (select 1 from public.food_plans p where p.id = plan_id and public.food_mgr(p.site_id, p.brand_id)));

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
  insert into public.food_plan_versions (plan_id, client_id, site_id, brand_id, version, snapshot, reason, review_date, locked_by, locked_by_name, restored_from)
    values (pid, p.client_id, p.site_id, p.brand_id, v, c - '_restored_from', trim(why), p.review_date, auth.uid(), public.food_my_name(), nullif((c ->> '_restored_from'), '')::int);
  update public.food_plan_drafts set content = content - '_restored_from' where plan_id = pid;
  perform set_config('food.fn', '1', true);
  update public.food_plans set locked_version = v where id = pid;
  perform set_config('food.fn', '', true);
  insert into public.food_plan_log (plan_id, user_id, user_name, what) values (pid, auth.uid(), public.food_my_name(), 'Locked version ' || v || ': ' || trim(why));
  return v;
end $$;

drop function if exists public.food_reader(uuid, uuid);
revoke execute on function public.food_mgr(uuid, uuid), public.food_reader(uuid, uuid, uuid) from public, anon;
grant execute on function public.food_mgr(uuid, uuid), public.food_reader(uuid, uuid, uuid) to authenticated;

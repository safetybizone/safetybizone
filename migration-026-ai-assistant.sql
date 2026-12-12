-- Safetybiz One — migration 026: Safetybiz AI (Phase 1: Ask Safetybiz AI and the AI client summary). Safe to re-run.
--
-- Superadmins only. The edge function "ai-assistant" answers questions with Claude. Everything it reads comes
-- from the read-only ai_* functions below, which run as the signed-in superadmin (row-level security applies)
-- and refuse anyone else. Claude never writes to the database: the function records each question in ai_log
-- and keeps the latest client summary in ai_summaries, both through the service role.
--   ai_settings   : on/off, monthly spending cap (GBP) and model. Superadmins read and change it.
--   ai_log        : every question, who asked, how many records were read, tokens and cost. Nobody can edit
--                   or delete it through the app (like admin_log).
--   ai_summaries  : the latest AI compliance summary per organisation.
--   compliance_doc_types.service_code : which Safetybiz billing service renews a document type (e.g. the fire
--                   alarm service certificate is renewed by the 'fa' service), so expiring items can be priced
--                   from the organisation's rate card.
-- Rollback: rollback-026-ai-assistant.sql

-- ---------- which Safetybiz service renews each document type ----------
alter table public.compliance_doc_types add column if not exists service_code text;
update public.compliance_doc_types t set service_code = v.code
  from (values ('Fire risk assessment', 'fra'), ('Fire alarm service certificate', 'fa'), ('Fire extinguisher service', 'ext'),
               ('Emergency lighting test certificate', 'el'), ('Portable appliance testing (PAT)', 'pat'),
               ('Monthly fire safety check', 'mfc')) v(name, code)
 where t.name = v.name and t.service_code is null;

-- ---------- settings ----------
create table if not exists public.ai_settings (
  id          boolean primary key default true check (id),
  enabled     boolean not null default true,
  monthly_cap numeric(10,2) not null default 75 check (monthly_cap >= 0),   -- GBP; the assistant pauses at the cap
  model       text not null default 'claude-opus-5-5',
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
insert into public.ai_settings (id) values (true) on conflict do nothing;
alter table public.ai_settings enable row level security;
drop policy if exists super_read on public.ai_settings;
drop policy if exists super_write on public.ai_settings;
create policy super_read on public.ai_settings for select to authenticated using (public.is_super());
create policy super_write on public.ai_settings for update to authenticated using (public.is_super()) with check (public.is_super());
revoke all on public.ai_settings from anon, authenticated;
grant select, update (enabled, monthly_cap, updated_at, updated_by) on public.ai_settings to authenticated;

-- ---------- activity log ----------
create table if not exists public.ai_log (
  id            uuid primary key default gen_random_uuid(),
  at            timestamptz not null default now(),
  user_id       uuid,
  email         text,
  kind          text not null check (kind in ('ask', 'summary')),
  client_id     uuid references public.clients(id) on delete set null,
  question      text not null,
  answer        text,
  records       int not null default 0,
  model         text,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  cost_gbp      numeric(10,4) not null default 0,
  ok            boolean not null default true,
  error         text
);
create index if not exists ai_log_at on public.ai_log(at desc);
alter table public.ai_log enable row level security;
drop policy if exists super_read on public.ai_log;
create policy super_read on public.ai_log for select to authenticated using (public.is_super());
revoke all on public.ai_log from anon, authenticated;
grant select on public.ai_log to authenticated;            -- written only by the ai-assistant function (service role)

-- ---------- latest summary per organisation ----------
create table if not exists public.ai_summaries (
  client_id  uuid primary key references public.clients(id) on delete cascade,
  body       text not null,
  written_at timestamptz not null default now(),
  written_by uuid,
  records    int not null default 0
);
alter table public.ai_summaries enable row level security;
drop policy if exists super_read on public.ai_summaries;
create policy super_read on public.ai_summaries for select to authenticated using (public.is_super());
revoke all on public.ai_summaries from anon, authenticated;
grant select on public.ai_summaries to authenticated;      -- written only by the ai-assistant function (service role)

-- Spend so far this calendar month (UK time), for the cap.
create or replace function public.ai_month_spend() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_gbp), 0) from ai_log
   where public.is_super() and at >= date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London';
$$;

-- ---------- read-only data for the assistant (run as the caller, superadmins only) ----------
create or replace function public.ai_guard() returns void
language plpgsql stable set search_path = public as $$
begin
  if not public.is_super() then raise exception 'Safetybiz AI is for superadmins only' using errcode = '42501'; end if;
end $$;

-- Organisations by name (or all, when q is empty), with their open site count.
create or replace function public.ai_find_clients(q text default '')
returns table (client_id uuid, client text, sites int, is_test boolean)
language plpgsql stable security invoker set search_path = public as $$
begin
  perform ai_guard();
  return query
    select c.id, c.name, (select count(*)::int from sites s where s.client_id = c.id and coalesce(s.status, 'Open') <> 'Archived'), coalesce(c.is_test, false)
      from clients c
     where coalesce(trim(q), '') = '' or c.name ilike '%' || trim(q) || '%'
     order by c.name limit 50;
end $$;

-- Everything that needs attention: certificates expired or due within p_days (and missing ones when asked),
-- risk assessment reviews due or overdue, sites with no risk assessment, overdue actions, food hygiene 2 or
-- below. Each row says which Safetybiz service would put it right and the organisation's agreed rate for it.
create or replace function public.ai_items(p_days int default 60, p_client uuid default null, p_missing boolean default false)
returns table (client_id uuid, client text, site_id uuid, site text, kind text, item text, status text, due date,
               service_code text, service text, job_type text, rate numeric, unit text)
language plpgsql stable security invoker set search_path = public as $$
declare horizon date := current_date + greatest(coalesce(p_days, 60), 0);
begin
  perform ai_guard();
  return query
  with s as (
    select x.id, x.name, x.client_id, c.name as cname, x.fhrs, x.fhrs_id
      from sites x join clients c on c.id = x.client_id
     where coalesce(x.status, 'Open') <> 'Archived' and (p_client is null or x.client_id = p_client)
  ),
  cur as (   -- the current document of each type at each site (the latest one recorded)
    select distinct on (d.site_id, d.doc_type_id) d.* from site_documents d join s on s.id = d.site_id
     order by d.site_id, d.doc_type_id, d.created_at desc
  ),
  docs as (
    select s.client_id, s.cname, s.id as sid, s.name as sname, 'certificate'::text as kind, t.name as item,
           case when d.id is null or (d.file_path is null and d.issue_date is null) then 'Missing'
                when d.expiry_date < current_date then 'Expired' else 'Due soon' end as st,
           d.expiry_date as due, t.service_code as code
      from s cross join compliance_doc_types t
      left join cur d on d.site_id = s.id and d.doc_type_id = t.id
     where t.active and (t.default_applies is not false or d.id is not null) and not coalesce(d.not_applicable, false)
       and ( (d.expiry_date is not null and d.expiry_date <= horizon and (d.file_path is not null or d.issue_date is not null))
          or (p_missing and (d.id is null or (d.file_path is null and d.issue_date is null))) )
  ),
  ras as (
    select s.client_id, s.cname, s.id, s.name, 'risk assessment', a.title,
           case when a.review_date < current_date then 'Review overdue' else 'Review due soon' end, a.review_date, 'ra'
      from assessments a join s on s.id = a.site_id
     where not a.is_master and not a.is_template and a.status <> 'Archived' and a.published_version > 0
       and a.review_date is not null and a.review_date <= horizon
    union all
    select s.client_id, s.cname, s.id, s.name, 'risk assessment', 'No risk assessments published to staff', 'None', null::date, 'ra'
      from s where not exists (select 1 from assessments a where a.site_id = s.id and not a.is_master and not a.is_template
                                  and a.status <> 'Archived' and a.published_version > 0)
  ),
  acts as (
    select s.client_id, s.cname, s.id, s.name, 'action', x.title, 'Overdue (' || x.priority || ')', x.due_date, null::text
      from actions x
      left join assessments a on a.id = x.assessment_id
      join s on s.id = coalesce(a.site_id, x.site_id)
     where x.status <> 'Done' and x.due_date < current_date and (a.id is null or a.status <> 'Archived')
  ),
  food as (
    select s.client_id, s.cname, s.id, s.name, 'food hygiene', 'Food hygiene rating ' || (s.fhrs->>'rating'), 'Low rating',
           nullif(s.fhrs->>'ratingDate', '')::date, null::text
      from s where s.fhrs_id is not null and (s.fhrs->>'rating') in ('0', '1', '2')
  ),
  allr as (select * from docs union all select * from ras union all select * from acts union all select * from food)
  select r.client_id, r.cname, r.sid, r.sname, r.kind, r.item, r.st, r.due, r.code, b.name, b.job_type,
         coalesce((public.agreed_rate(r.client_id, b.id, current_date)).rate, b.default_price), b.unit
    from allr r left join billing_services b on b.code = r.code and b.active
   order by r.cname, r.sname, r.due nulls last, r.kind, r.item;
end $$;

-- One organisation in full, for the AI summary: details, sites, every item above (missing included),
-- open actions, the rate card and the last service visits.
create or replace function public.ai_client(p_client uuid)
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare c clients; out jsonb;
begin
  perform ai_guard();
  select * into c from clients where id = p_client;
  if c.id is null then return null; end if;
  select jsonb_build_object(
    'today', current_date,
    'client', jsonb_build_object('id', c.id, 'name', c.name, 'contact', c.contact_name, 'sectors', to_jsonb(c.sectors), 'is_test', c.is_test),
    'sites', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'status', coalesce(s.status, 'Open'), 'address', s.address,
                         'food_hygiene', case when s.fhrs_id is null then 'not linked' else s.fhrs->>'rating' end) order by s.name)
                       from sites s where s.client_id = c.id and coalesce(s.status, 'Open') <> 'Archived'), '[]'),
    'items', coalesce((select jsonb_agg(to_jsonb(i)) from public.ai_items(60, c.id, true) i), '[]'),
    'open_actions', coalesce((select jsonb_agg(jsonb_build_object('title', x.title, 'site', st.name, 'due', x.due_date, 'priority', x.priority, 'status', x.status) order by x.due_date nulls last)
                       from actions x left join assessments a on a.id = x.assessment_id join sites st on st.id = coalesce(a.site_id, x.site_id)
                      where st.client_id = c.id and x.status <> 'Done' and (a.id is null or a.status <> 'Archived')), '[]'),
    'rate_card', coalesce((select jsonb_agg(jsonb_build_object('service', b.name, 'code', b.code, 'rate', (public.agreed_rate(c.id, b.id, current_date)).rate, 'per', b.unit) order by b.name)
                       from billing_services b where b.active and (public.agreed_rate(c.id, b.id, current_date)).id is not null), '[]'),
    'recent_service_visits', coalesce((select jsonb_agg(jsonb_build_object('site', st.name, 'type', j.type, 'visit', j.visit_date, 'outcome', j.outcome, 'next_due', j.next_due) order by j.visit_date desc)
                       from (select * from service_jobs where client_id = c.id and status = 'Issued' order by visit_date desc limit 10) j join sites st on st.id = j.site_id), '[]')
  ) into out;
  return out;
end $$;

-- Totals per organisation, to compare clients.
create or replace function public.ai_overview(p_days int default 60)
returns table (client_id uuid, client text, sites int, expired int, due_soon int, ra_reviews int, sites_without_ra int,
               overdue_actions int, low_food_hygiene int, renewal_value numeric)
language plpgsql stable security invoker set search_path = public as $$
begin
  perform ai_guard();
  return query
    select c.id, c.name,
           (select count(*)::int from sites s where s.client_id = c.id and coalesce(s.status, 'Open') <> 'Archived'),
           count(*) filter (where i.kind = 'certificate' and i.status = 'Expired')::int,
           count(*) filter (where i.kind = 'certificate' and i.status = 'Due soon')::int,
           count(*) filter (where i.kind = 'risk assessment' and i.status <> 'None')::int,
           count(*) filter (where i.kind = 'risk assessment' and i.status = 'None')::int,
           count(*) filter (where i.kind = 'action')::int,
           count(*) filter (where i.kind = 'food hygiene')::int,
           coalesce(sum(i.rate) filter (where i.kind = 'certificate' and i.job_type is not null), 0)
      from clients c left join public.ai_items(p_days, null, false) i on i.client_id = c.id
     group by c.id, c.name order by c.name;
end $$;

revoke execute on function public.ai_guard(), public.ai_find_clients(text), public.ai_items(int, uuid, boolean),
  public.ai_client(uuid), public.ai_overview(int), public.ai_month_spend() from public, anon;
grant execute on function public.ai_guard(), public.ai_find_clients(text), public.ai_items(int, uuid, boolean),
  public.ai_client(uuid), public.ai_overview(int), public.ai_month_spend() to authenticated;

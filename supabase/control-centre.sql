-- SocialTush Phase 2: the superadmin Control Centre. Run after accounts.sql. Safe to run again.
--  1  tool settings (on/off, maintenance, who may use a tool) and the rules the website reads
--  2  anonymous counters: tool use, page speed and page errors (no address, no visitor is stored)
--  3  service checks every 5 minutes
--  4  reports for the Control Centre (only the service role can call them)
--  5  scheduled jobs: run now, pause, resume
--  6  backups: what was saved, when, and whether it was checked
--  7  one administrator only
-- Undo: supabase/control-centre-undo.sql

-- ------------------------------------------------------------------ 1. tool settings
create table if not exists public.tool_settings (
  tool_id      text primary key references public.tools (id) on delete cascade,
  enabled      boolean not null default true,
  maintenance  boolean not null default false,
  visible      boolean not null default true,
  access       text not null default 'free' check (access in ('free', 'account', 'plan')),
  plan_ids     uuid[] not null default '{}',
  daily_limit  integer check (daily_limit between 1 and 100000),
  display_name text check (char_length(display_name) between 2 and 60),
  message      text check (char_length(message) <= 300),
  updated_at   timestamptz not null default now(),
  check (daily_limit is null or access <> 'free')       -- a limit needs to know who is asking
);
alter table public.tool_settings enable row level security;
revoke all on public.tool_settings from anon, authenticated;

-- only tools that differ from "on, free, visible" are listed, so the answer is normally empty
create or replace function public.st_tool_rules() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(s.tool_id, jsonb_strip_nulls(jsonb_build_object(
    'off', nullif(not s.enabled, false), 'maintenance', nullif(s.maintenance, false), 'hidden', nullif(not s.visible, false),
    'access', nullif(s.access, 'free'), 'name', s.display_name, 'was', case when s.display_name is not null then t.name end, 'message', nullif(s.message, '')))), '{}'::jsonb)
  from public.tool_settings s join public.tools t on t.id = s.tool_id
  where not s.enabled or s.maintenance or not s.visible or s.access <> 'free' or s.display_name is not null or nullif(s.message, '') is not null;
$$;

-- may this person use the tool now? null = yes, otherwise the reason
create or replace function public.st_tool_why(p_tool text, p_user uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare s public.tool_settings;
begin
  select * into s from public.tool_settings where tool_id = p_tool;
  if not found then return null; end if;
  if not s.enabled then return 'off'; end if;
  if s.maintenance then return 'maintenance'; end if;
  if s.access = 'free' then return null; end if;
  if p_user is null then return 'login'; end if;
  if s.access = 'plan' and not exists (select 1 from public.subscriptions x where x.user_id = p_user and public.st_sub_state(x) = 'active'
       and (cardinality(s.plan_ids) = 0 or x.plan_id = any (s.plan_ids))) then return 'plan'; end if;
  if s.daily_limit is not null and (select coalesce(sum(n), 0) from public.tool_usage where user_id = p_user and tool_id = p_tool and day = (now() at time zone 'UTC')::date) >= s.daily_limit then return 'limit'; end if;
  return null;
end $$;
create or replace function public.st_tool_access(p_tool text) returns jsonb
language sql stable security definer set search_path = public as $$ select jsonb_build_object('why', public.st_tool_why(p_tool, auth.uid())); $$;

-- a switched-off tool adds nothing new; reports that were saved before stay where they are
create or replace function public.st_tool_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_tool text := coalesce(tg_argv[0], to_jsonb(new) ->> 'tool_id'); v_user uuid := nullif(to_jsonb(new) ->> 'user_id', '')::uuid; w text;
begin
  w := public.st_tool_why(v_tool, v_user);
  if w = 'limit' and tg_argv[0] is null then return new; end if;                 -- the run that reached the limit may still be saved
  if w is not null then
    raise exception '%', case w when 'off' then 'This tool is switched off at the moment.' when 'maintenance' then 'This tool is being worked on. Please try again later.'
      when 'login' then 'Please log in to use this tool.' when 'plan' then 'This tool is part of a paid plan.' else 'You have reached today''s limit for this tool.' end using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists st_tool_guard on public.tool_runs;
create trigger st_tool_guard before insert on public.tool_runs for each row execute function public.st_tool_guard();
drop trigger if exists st_tool_guard on public.seo_monitors;
create trigger st_tool_guard before insert on public.seo_monitors for each row execute function public.st_tool_guard('seo-monitor');
do $$ begin
  if to_regclass('public.speedtest_results') is not null then
    drop trigger if exists st_tool_guard on public.speedtest_results;
    create trigger st_tool_guard before insert on public.speedtest_results for each row execute function public.st_tool_guard('speed-test');
  end if;
end $$;

-- ------------------------------------------------------------------ 2. anonymous counters
create table if not exists public.tool_daily (
  day     date not null,
  tool_id text not null references public.tools (id) on delete cascade,
  ok      integer not null default 0,
  failed  integer not null default 0,
  primary key (day, tool_id)
);
create table if not exists public.page_daily (
  day   date not null,
  page  text not null check (page ~ '^/[a-z0-9/_-]{0,120}$'),
  n     integer not null default 0,             -- measured visits
  load_ms bigint not null default 0,            -- total, divide by n
  first_ms bigint not null default 0,           -- time to the first byte, total
  slow  integer not null default 0,             -- took more than 4 seconds
  primary key (day, page)
);
create table if not exists public.app_errors (
  day     date not null,
  page    text not null,
  message text not null check (char_length(message) <= 200),
  n       integer not null default 1,
  last_at timestamptz not null default now(),
  primary key (day, page, message)
);
-- stops one visitor from filling the counters. The address is hashed with a secret that is thrown away every day.
create table if not exists public.signal_salt (day date primary key, salt text not null);
create table if not exists public.signal_guard (day date not null, who text not null, n integer not null default 1, primary key (day, who));
alter table public.tool_daily enable row level security;
alter table public.page_daily enable row level security;
alter table public.app_errors enable row level security;
alter table public.signal_salt enable row level security;
alter table public.signal_guard enable row level security;
revoke all on public.tool_daily, public.page_daily, public.app_errors, public.signal_salt, public.signal_guard from anon, authenticated;

create or replace function public.st_signal(p_kind text, p_page text, p_a integer default null, p_b integer default null, p_text text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare d date := (now() at time zone 'UTC')::date; v_salt text; v_who text; v_n integer; hd json; v_page text := left(lower(coalesce(p_page, '')), 120);
begin
  if p_kind not in ('tool', 'page', 'error') or v_page !~ '^/?[a-z0-9/_-]{0,119}$' then return; end if;
  begin hd := nullif(current_setting('request.headers', true), '')::json; exception when others then hd := null; end;
  select salt into v_salt from public.signal_salt where day = d;
  if not found then
    insert into public.signal_salt values (d, encode(gen_random_bytes(18), 'hex')) on conflict do nothing;
    delete from public.signal_salt where day < d; delete from public.signal_guard where day < d;
    select salt into v_salt from public.signal_salt where day = d;
  end if;
  v_who := p_kind || ':' || left(encode(digest(v_salt || coalesce(hd ->> 'cf-connecting-ip', split_part(hd ->> 'x-forwarded-for', ',', 1), ''), 'sha256'), 'hex'), 24);
  insert into public.signal_guard (day, who) values (d, v_who) on conflict (day, who) do update set n = public.signal_guard.n + 1 returning n into v_n;
  if v_n > (case p_kind when 'tool' then 300 when 'page' then 200 else 30 end) then return; end if;
  if p_kind = 'tool' then
    insert into public.tool_daily (day, tool_id, ok, failed)
      select d, t.id, case when p_a = 0 then 0 else 1 end, case when p_a = 0 then 1 else 0 end from public.tools t where t.id = ltrim(v_page, '/')
      on conflict (day, tool_id) do update set ok = public.tool_daily.ok + excluded.ok, failed = public.tool_daily.failed + excluded.failed;
  elsif p_kind = 'page' and p_a between 1 and 120000 and p_b between 0 and 120000 then
    if left(v_page, 1) <> '/' then return; end if;
    if not exists (select 1 from public.page_daily where day = d and page = v_page) and (select count(*) from public.page_daily where day = d) >= 600 then return; end if;
    insert into public.page_daily (day, page, n, load_ms, first_ms, slow) values (d, v_page, 1, p_a, p_b, (p_a > 4000)::int)
      on conflict (day, page) do update set n = public.page_daily.n + 1, load_ms = public.page_daily.load_ms + excluded.load_ms, first_ms = public.page_daily.first_ms + excluded.first_ms, slow = public.page_daily.slow + excluded.slow;
  elsif p_kind = 'error' and nullif(trim(p_text), '') is not null then
    if (select count(*) from public.app_errors where day = d) >= 300 then return; end if;
    insert into public.app_errors (day, page, message)
      values (d, v_page, left(regexp_replace(regexp_replace(p_text, '[^\s@]+@[^\s@]+', '[email]', 'g'), '\?[^\s)]*', '', 'g'), 200))
      on conflict (day, page, message) do update set n = public.app_errors.n + 1, last_at = now();
  end if;
end $$;

-- ------------------------------------------------------------------ 3. service checks
create table if not exists public.health_targets (
  id text primary key check (id ~ '^[a-z-]{2,30}$'), name text not null, url text not null check (url ~ '^https://'),
  ok_codes integer[] not null default '{200}', active boolean not null default true, sort integer not null default 0
);
insert into public.health_targets (id, name, url, ok_codes, sort) values
  ('website', 'Website', 'https://socialtush.com/', '{200}', 1),
  ('admin-api', 'Accounts and admin server', 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/admin-api', '{401,405}', 2),
  ('portal', 'Customer dashboard server', 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/portal', '{401,405}', 3),
  ('billing', 'Billing callbacks', 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/billing', '{200,400,401,405}', 4),
  ('seo-data', 'SEO data server', 'https://wputilityhub.net/st-seo/data.php?mode=status', '{200}', 5),
  ('seo-api', 'Public SEO API and MCP', 'https://wputilityhub.net/st-seo/api.php', '{200}', 6)
on conflict (id) do update set name = excluded.name, url = excluded.url, ok_codes = excluded.ok_codes, sort = excluded.sort;
create table if not exists public.health_checks (
  id bigint generated always as identity primary key, target text not null references public.health_targets (id) on delete cascade,
  request_id bigint, asked_at timestamptz not null default now(), ok boolean, status integer, ms integer, error text
);
create index if not exists health_checks_idx on public.health_checks (target, asked_at desc);
create index if not exists health_checks_open_idx on public.health_checks (request_id) where ok is null;
alter table public.health_targets enable row level security;
alter table public.health_checks enable row level security;
revoke all on public.health_targets, public.health_checks from anon, authenticated;

create or replace function public.st_health_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.health_checks c set ok = coalesce(r.status_code = any (t.ok_codes), false), status = r.status_code,
      ms = least(60000, greatest(0, extract(epoch from r.created - c.asked_at) * 1000))::int, error = left(r.error_msg, 160)
    from net._http_response r, public.health_targets t where c.ok is null and r.id = c.request_id and t.id = c.target;
  update public.health_checks set ok = false, error = 'No answer' where ok is null and asked_at < now() - interval '4 minutes';
  insert into public.health_checks (target, request_id) select id, net.http_get(url := url, timeout_milliseconds := 20000) from public.health_targets where active;
  delete from public.health_checks where asked_at < now() - interval '35 days';
end $$;
create or replace function public.st_control_tidy() returns void language sql security definer set search_path = public as $$
  delete from public.page_daily where day < current_date - 400; delete from public.app_errors where day < current_date - 60;
$$;

-- ------------------------------------------------------------------ 4. reports
create or replace function public.st_admin_overview(p_from timestamptz, p_to timestamptz) returns json
language sql stable security definer set search_path = public as $$
  with cust as (select p.* from public.profiles p where not exists (select 1 from public.admin_roles r where r.user_id = p.id)),
  live as (select s.*, pl.billing_period, pl.period_count from public.subscriptions s left join public.plans pl on pl.id = s.plan_id where public.st_sub_state(s) = 'active'),
  paid as (select distinct user_id from live where user_id is not null and not complimentary and price * (1 - coalesce(discount_pct, 0) / 100) > 0),
  prev as (select p_from - (p_to - p_from) as a, p_from as b),
  uses as (select day, tool_id, sum(ok) ok, sum(failed) failed from public.tool_daily where day between p_from::date and p_to::date group by 1, 2)
  select json_build_object(
    'free_accounts', (select count(*) from cust where status = 'active' and id not in (select user_id from paid)),
    'paid_accounts', (select count(*) from cust where id in (select user_id from paid)),
    'pending_subs', (select count(*) from public.subscriptions s where public.st_sub_state(s) = 'pending'),
    'mrr', coalesce((select json_object_agg(currency, amt) from (select currency, round(sum(price * (1 - coalesce(discount_pct, 0) / 100) / (coalesce(period_count, 1) * case billing_period when 'year' then 12 else 1 end)), 2) amt
        from live where not complimentary and billing_period in ('month', 'year') group by currency) x), '{}'::json),
    'refunds', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from public.refunds where created_at between p_from and p_to group by currency) x), '{}'::json),
    'previous', json_build_object(
      'customers', (select count(*) from cust, prev where created_at >= prev.a and created_at < prev.b),
      'revenue', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from public.payments, prev where status = 'succeeded' and paid_at >= prev.a and paid_at < prev.b group by currency) x), '{}'::json),
      'tool_runs', (select coalesce(sum(ok + failed), 0) from public.tool_daily, prev where day >= prev.a::date and day < prev.b::date)),
    'tool_runs', (select coalesce(sum(ok + failed), 0) from uses), 'tool_failed', (select coalesce(sum(failed), 0) from uses),
    'tool_since', (select min(day) from public.tool_daily),
    'tool_signed_in', (select coalesce(sum(n), 0) from public.tool_usage where day between p_from::date and p_to::date),
    'top_tools', coalesce((select json_agg(x) from (select u.tool_id id, coalesce(s.display_name, t.name) as name, t.category, sum(u.ok + u.failed)::int n from uses u join public.tools t on t.id = u.tool_id left join public.tool_settings s on s.tool_id = t.id group by 1, 2, 3 order by 4 desc, 1 limit 8) x), '[]'::json),
    'plans', coalesce((select json_agg(x) from (select plan_name as name, count(*)::int n from live group by 1 order by 2 desc limit 7) x), '[]'::json),
    'page', (select json_build_object('n', coalesce(sum(n), 0), 'load', round(sum(load_ms)::numeric / nullif(sum(n), 0)), 'first', round(sum(first_ms)::numeric / nullif(sum(n), 0)), 'slow', coalesce(sum(slow), 0), 'since', (select min(day) from public.page_daily)) from public.page_daily where day between p_from::date and p_to::date),
    'errors', (select coalesce(sum(n), 0) from public.app_errors where day between p_from::date and p_to::date),
    'uptime', (select json_build_object('checks', count(*) filter (where ok is not null), 'ok', count(*) filter (where ok), 'since', min(asked_at)) from public.health_checks where target = 'website' and asked_at between p_from and p_to),
    'server_requests', (select json_build_object('site_checks', (select count(*) from public.health_checks where asked_at between p_from and p_to), 'callbacks', (select count(*) from public.billing_events where received_at between p_from and p_to))),
    'daily', coalesce((select json_agg(json_build_object('day', d::date, 'tools', (select coalesce(sum(ok + failed), 0) from uses where day = d::date), 'views', (select coalesce(sum(n), 0) from public.page_daily where day = d::date)) order by d)
        from generate_series(date_trunc('day', p_from), date_trunc('day', p_to), interval '1 day') d), '[]'::json),
    'payments', coalesce((select json_agg(x) from (select id, user_id, customer_email, amount, currency, method, status, paid_at from public.payments order by coalesce(paid_at, created_at) desc limit 8) x), '[]'::json));
$$;

create or replace function public.st_admin_activity(p_limit integer default 20) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x), '[]'::json) from (select * from (
    (select created_at at, 'customer' kind, 'New customer' title, coalesce(nullif(full_name, ''), email) detail, '#/client/' || id link from public.profiles p where not exists (select 1 from public.admin_roles r where r.user_id = p.id) order by created_at desc limit 20)
    union all (select l.created_at, 'login', 'Logged in', p.email, '#/client/' || p.id from public.login_events l join public.profiles p on p.id = l.user_id order by l.created_at desc limit 20)
    union all (select coalesce(paid_at, created_at), 'payment', 'Payment ' || status, customer_email || ' · ' || amount || ' ' || currency, '#/payments' from public.payments order by created_at desc limit 20)
    union all (select created_at, 'request', 'New ' || kind, ref || ' · ' || coalesce(service, ''), '#/requests' from public.inquiries order by created_at desc limit 20)
    union all (select created_at, 'ticket', 'Support ticket', ref || ' · ' || subject, '#/tickets' from public.tickets order by created_at desc limit 20)
    union all (select created_at, 'admin', action, coalesce(target_email, target_id, ''), '#/audit' from public.admin_audit_log order by created_at desc limit 20)) a
    order by at desc limit least(50, greatest(1, p_limit))) x;
$$;

create or replace function public.st_admin_tools(p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.sort, x.name), '[]'::json) from (
    select t.id, t.name, t.category, t.keeps, t.sort, coalesce(s.enabled, true) enabled, coalesce(s.maintenance, false) maintenance, coalesce(s.visible, true) visible, coalesce(s.access, 'free') access,
      coalesce(s.plan_ids, '{}') plan_ids, s.daily_limit, s.display_name, s.message, s.updated_at,
      coalesce(d.ok, 0) ok, coalesce(d.failed, 0) failed, coalesce(u.n, 0) signed_in, coalesce(u.people, 0) people, pg.load, coalesce(e.n, 0) errors
    from public.tools t left join public.tool_settings s on s.tool_id = t.id
    left join (select tool_id, sum(ok)::int ok, sum(failed)::int failed from public.tool_daily where day between p_from and p_to group by 1) d on d.tool_id = t.id
    left join (select tool_id, sum(n)::int n, count(distinct user_id)::int people from public.tool_usage where day between p_from and p_to group by 1) u on u.tool_id = t.id
    left join (select page, round(sum(load_ms)::numeric / nullif(sum(n), 0))::int load from public.page_daily where day between p_from and p_to group by 1) pg on pg.page = '/' || t.id
    left join (select page, sum(n)::int n from public.app_errors where day between p_from and p_to group by 1) e on e.page = '/' || t.id) x;
$$;
create or replace function public.st_admin_tool(p_id text, p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'daily', (select json_agg(json_build_object('day', d::date, 'ok', coalesce(t.ok, 0), 'failed', coalesce(t.failed, 0), 'load', case when p.n > 0 then round(p.load_ms::numeric / p.n) end, 'views', coalesce(p.n, 0)) order by d)
      from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d left join public.tool_daily t on t.day = d::date and t.tool_id = p_id left join public.page_daily p on p.day = d::date and p.page = '/' || p_id),
    'errors', coalesce((select json_agg(x) from (select message, sum(n)::int n, max(last_at) last_at from public.app_errors where page = '/' || p_id and day between p_from and p_to group by 1 order by 3 desc limit 20) x), '[]'::json),
    'saved', (select count(*) from public.tool_runs where tool_id = p_id),
    'customers', coalesce((select json_agg(x) from (select u.user_id, p.email, sum(u.n)::int n, max(u.last_at) last_at from public.tool_usage u join public.profiles p on p.id = u.user_id where u.tool_id = p_id and u.day between p_from and p_to group by 1, 2 order by 3 desc limit 10) x), '[]'::json),
    'history', coalesce((select json_agg(x) from (select created_at, old_value, new_value from public.admin_audit_log where target_type = 'tool' and target_id = p_id order by created_at desc limit 10) x), '[]'::json));
$$;
create or replace function public.st_admin_tool_save(p_actor uuid, p_id text, p_data jsonb, p_ip text, p_ua text) returns json
language plpgsql security definer set search_path = public as $$
declare o public.tool_settings; n public.tool_settings; v_plans uuid[];
begin
  if not exists (select 1 from public.tools where id = p_id) then raise exception 'Tool not found.' using errcode = 'P0002'; end if;
  insert into public.tool_settings (tool_id) values (p_id) on conflict do nothing;
  select * into o from public.tool_settings where tool_id = p_id for update;
  v_plans := case when p_data ? 'plan_ids' then array(select jsonb_array_elements_text(p_data -> 'plan_ids')::uuid) else o.plan_ids end;
  if exists (select 1 from unnest(v_plans) x where not exists (select 1 from public.plans where id = x)) then raise exception 'One of the chosen plans does not exist.' using errcode = '22023'; end if;
  update public.tool_settings set enabled = coalesce((p_data ->> 'enabled')::boolean, enabled), maintenance = coalesce((p_data ->> 'maintenance')::boolean, maintenance), visible = coalesce((p_data ->> 'visible')::boolean, visible),
    access = coalesce(p_data ->> 'access', access), plan_ids = v_plans,
    daily_limit = case when p_data ? 'daily_limit' then nullif(p_data ->> 'daily_limit', '')::int else daily_limit end,
    display_name = case when p_data ? 'display_name' then nullif(trim(p_data ->> 'display_name'), '') else display_name end,
    message = case when p_data ? 'message' then nullif(trim(p_data ->> 'message'), '') else message end, updated_at = now()
  where tool_id = p_id returning * into n;
  if to_jsonb(o) - 'updated_at' = to_jsonb(n) - 'updated_at' then return json_build_object('unchanged', true); end if;
  perform public.st_audit(p_actor, 'tool.update', 'tool', p_id, to_jsonb(o) - 'updated_at' - 'tool_id', to_jsonb(n) - 'updated_at' - 'tool_id', p_ip, p_ua);
  return to_json(n);
end $$;

-- what the customer page shows on top of st_admin_client
create or replace function public.st_admin_client_more(p_id uuid) returns json
language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'tools', coalesce((select json_agg(x) from (select u.tool_id id, t.name, sum(u.n)::int n, max(u.last_at) last_at from public.tool_usage u join public.tools t on t.id = u.tool_id where u.user_id = p_id group by 1, 2 order by 4 desc limit 15) x), '[]'::json),
    'tool_total', (select coalesce(sum(n), 0) from public.tool_usage where user_id = p_id),
    'saved', coalesce((select json_agg(x) from (select r.id, r.tool_id, t.name, r.label, r.status, r.created_at, coalesce(octet_length(r.result::text), 0) bytes from public.tool_runs r join public.tools t on t.id = r.tool_id where r.user_id = p_id order by r.created_at desc limit 20) x), '[]'::json),
    'saved_total', (select count(*) from public.tool_runs where user_id = p_id),
    'limits', public.st_limits(p_id),
    'files', (select json_build_object('n', count(*), 'bytes', coalesce(sum(size_bytes), 0)) from public.portal_files where user_id = p_id),
    'invoices', coalesce((select json_agg(x) from (select id, number, status, total, currency, amount_paid, issued_at, due_date from public.invoices where user_id = p_id and status <> 'draft' order by created_at desc limit 15) x), '[]'::json),
    'tickets', coalesce((select json_agg(x) from (select id, ref, subject, status, updated_at from public.tickets where user_id = p_id order by updated_at desc limit 10) x), '[]'::json),
    'sessions', coalesce((select json_agg(x) from (select id, created_at, coalesce(refreshed_at, updated_at, created_at) seen_at, host(ip) ip, left(user_agent, 200) user_agent, aal::text from auth.sessions where user_id = p_id and (not_after is null or not_after > now()) order by 3 desc limit 20) x), '[]'::json),
    'factors', coalesce((select json_agg(x) from (select id, factor_type::text, status::text, friendly_name from auth.mfa_factors where user_id = p_id) x), '[]'::json));
$$;

create or replace function public.st_admin_search(p_q text) returns json
language sql stable security definer set search_path = public as $$
  with q as (select '%' || replace(replace(replace(left(trim(p_q), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%' as k)
  select coalesce(json_agg(x), '[]'::json) from (
    (select 'Customer' kind, coalesce(nullif(full_name, ''), email) title, email detail, '#/client/' || id link from public.profiles, q where email ilike k or full_name ilike k or phone ilike k or id::text ilike k order by created_at desc limit 6)
    union all (select 'Payment', coalesce(reference, id::text), customer_email || ' · ' || amount || ' ' || currency || ' · ' || status, '#/payments' from public.payments, q where reference ilike k or customer_email ilike k or id::text ilike k order by created_at desc limit 5)
    union all (select 'Invoice', number, status || ' · ' || total || ' ' || currency, '#/invoices' from public.invoices, q where number ilike k order by created_at desc limit 5)
    union all (select 'Ticket', ref, subject, '#/tickets' from public.tickets, q where ref ilike k or subject ilike k order by created_at desc limit 5)
    union all (select 'Request', ref, name || ' · ' || coalesce(service, kind), '#/requests' from public.inquiries, q where ref ilike k or email ilike k or name ilike k order by created_at desc limit 5)
    union all (select 'Tool', name, category, '#/tool/' || id from public.tools, q where name ilike k or id ilike k order by sort limit 6)) x;
$$;

create or replace function public.st_admin_reconcile() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'paid_without_payment', coalesce((select json_agg(x) from (select id, invoice_number, customer_email, amount, currency, paid_at from public.billing_invoices where status = 'paid' and payment_id is null order by paid_at desc limit 50) x), '[]'::json),
    'waiting', coalesce((select json_agg(x) from (select id, invoice_number, customer_email, amount, currency, status, expires_at, created_at from public.billing_invoices where status in ('awaiting', 'detected', 'underpaid') order by created_at desc limit 50) x), '[]'::json),
    'double_reference', coalesce((select json_agg(x) from (select reference, count(*)::int n, sum(amount) total from public.payments where status = 'succeeded' and reference is not null group by 1 having count(*) > 1 limit 50) x), '[]'::json),
    'subs_unpaid', coalesce((select json_agg(x) from (select id, user_id, customer_email, plan_name, price, currency, created_at from public.subscriptions s where public.st_sub_state(s) = 'pending' order by created_at desc limit 50) x), '[]'::json),
    'events', coalesce((select json_agg(x) from (select event_id, event_type, order_id, result, received_at from public.billing_events order by received_at desc limit 25) x), '[]'::json),
    'totals', coalesce((select json_agg(x) from (select status, currency, count(*)::int n, sum(amount) total from public.payments group by 1, 2 order by 1, 2) x), '[]'::json),
    'refunds', coalesce((select json_agg(x) from (select r.id, r.amount, r.currency, r.method, r.reference, r.reason, r.created_at, p.customer_email from public.refunds r left join public.payments p on p.id = r.payment_id order by r.created_at desc limit 50) x), '[]'::json));
$$;

create or replace function public.st_admin_system() returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare v_slow json := '[]'; begin
  begin
    execute $q$ select coalesce(json_agg(x), '[]') from (select left(regexp_replace(query, '\s+', ' ', 'g'), 140) query, calls, round(mean_exec_time::numeric, 1) avg_ms, round(max_exec_time::numeric) max_ms
      from pg_stat_statements where calls > 5 and dbid = (select oid from pg_database where datname = current_database()) and query !~* '^\s*(create|alter|grant|revoke|set|begin|commit|with pgrst|do\M)' and query ~* 'public\.|st_' order by mean_exec_time desc limit 8) x $q$ into v_slow;
  exception when others then v_slow := null; end;
  return json_build_object(
    'db', json_build_object('bytes', pg_database_size(current_database()), 'version', current_setting('server_version'), 'started_at', pg_postmaster_start_time(),
      'connections', (select count(*) from pg_stat_activity where datname = current_database()), 'max_connections', current_setting('max_connections')::int,
      'cache_hit', (select round(100.0 * sum(blks_hit) / nullif(sum(blks_hit) + sum(blks_read), 0), 1) from pg_stat_database where datname = current_database()),
      'no_rls', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity)),
    'tables', coalesce((select json_agg(x) from (select relname as name, pg_total_relation_size(relid) bytes, n_live_tup live from pg_stat_user_tables where schemaname = 'public' order by 2 desc limit 12) x), '[]'::json),
    'slow', v_slow,
    'services', coalesce((select json_agg(x) from (select t.id, t.name, t.active, l.ok, l.status, l.ms, l.error, l.asked_at,
        (select round(100.0 * count(*) filter (where ok) / nullif(count(*) filter (where ok is not null), 0), 2) from public.health_checks c where c.target = t.id and c.asked_at > now() - interval '24 hours') up_24h,
        (select round(100.0 * count(*) filter (where ok) / nullif(count(*) filter (where ok is not null), 0), 2) from public.health_checks c where c.target = t.id and c.asked_at > now() - interval '30 days') up_30d,
        (select round(avg(ms)) from public.health_checks c where c.target = t.id and c.ok and c.asked_at > now() - interval '24 hours') avg_ms,
        (select json_agg(y order by y.asked_at) from (select asked_at, ok, ms from public.health_checks c where c.target = t.id and ok is not null order by asked_at desc limit 48) y) recent
      from public.health_targets t left join lateral (select * from public.health_checks c where c.target = t.id and ok is not null order by asked_at desc limit 1) l on true order by t.sort) x), '[]'::json),
    'errors', coalesce((select json_agg(x) from (select page, message, sum(n)::int n, max(last_at) last_at from public.app_errors where day > current_date - 7 group by 1, 2 order by 4 desc limit 25) x), '[]'::json),
    'pages', coalesce((select json_agg(x) from (select page, sum(n)::int n, round(sum(load_ms)::numeric / sum(n))::int load, round(sum(first_ms)::numeric / sum(n))::int first, sum(slow)::int slow from public.page_daily where day > current_date - 7 group by 1 order by 2 desc limit 25) x), '[]'::json));
end $$;

create or replace function public.st_admin_storage() returns json
language sql stable security definer set search_path = public, storage as $$
  select json_build_object(
    'buckets', coalesce((select json_agg(x) from (select b.id, b.public, b.file_size_limit, count(o.id)::int n, coalesce(sum((o.metadata ->> 'size')::bigint), 0) bytes, max(o.created_at) last_at from storage.buckets b left join storage.objects o on o.bucket_id = b.id group by 1, 2, 3 order by 5 desc) x), '[]'::json),
    'db_bytes', pg_database_size(current_database()),
    'customers', coalesce((select json_agg(x) from (select f.user_id, p.email, count(*)::int n, sum(f.size_bytes)::bigint bytes, max(f.created_at) last_at from public.portal_files f left join public.profiles p on p.id = f.user_id group by 1, 2 order by 4 desc nulls last limit 15) x), '[]'::json),
    'recent', coalesce((select json_agg(x) from (select f.id, f.file_name, f.mime, f.size_bytes, f.uploader_role, f.scope, f.created_at, p.email from public.portal_files f left join public.profiles p on p.id = f.user_id order by f.created_at desc limit 15) x), '[]'::json),
    'saved', (select json_build_object('n', count(*), 'bytes', coalesce(sum(octet_length(result::text)), 0)) from public.tool_runs));
$$;
-- conversions and the AI studio report for themselves; both tables exist only when those parts were installed
create or replace function public.st_admin_engines(p_from timestamptz, p_to timestamptz) returns json
language plpgsql stable security definer set search_path = public as $$
declare c json; f json; a json; m json; begin
  if to_regclass('public.converter_events') is not null then
    execute 'select json_build_object(''n'', count(*), ''ok'', count(*) filter (where ok), ''avg_ms'', round(avg(ms) filter (where ok))) from public.converter_events where created_at between $1 and $2' into c using p_from, p_to;
    execute 'select coalesce(json_agg(x), ''[]'') from (select from_fmt, to_fmt, count(*)::int n, count(*) filter (where not ok)::int failed, round(avg(ms)) avg_ms, (array_agg(error order by created_at desc) filter (where error is not null))[1] last_error from public.converter_events where created_at between $1 and $2 group by 1, 2 order by 3 desc limit 20) x' into f using p_from, p_to;
  end if;
  if to_regclass('public.adstudio_events') is not null then
    execute 'select coalesce(json_agg(x), ''[]'') from (select feature, count(*)::int n, count(*) filter (where not ok)::int failed, round(avg(ms) filter (where ok)) avg_ms, (array_agg(error order by created_at desc) filter (where error is not null))[1] last_error, max(created_at) last_at from public.adstudio_events where created_at between $1 and $2 group by 1 order by 2 desc) x' into a using p_from, p_to;
    execute 'select coalesce(json_agg(x), ''[]'') from (select coalesce(model, ''none'') model, coalesce(device, ''none'') device, count(*)::int n from public.adstudio_events where created_at between $1 and $2 group by 1, 2 order by 3 desc limit 12) x' into m using p_from, p_to;
  end if;
  return json_build_object('converter', c, 'formats', f, 'adstudio', a, 'models', m,
    'config', case when to_regclass('public.adstudio_config') is not null then (select json_build_object('enabled', enabled, 'models', settings -> 'models', 'limits', settings -> 'limits', 'image_generation', settings -> 'image_generation', 'updated_at', updated_at) from public.adstudio_config where id = 1) end);
end $$;

create or replace function public.st_admin_security(p_actor uuid) returns json
language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'factors', coalesce((select json_agg(x) from (select id, factor_type::text, status::text, friendly_name from auth.mfa_factors where user_id = p_actor and status = 'verified') x), '[]'::json),
    'sessions', coalesce((select json_agg(x) from (select id, created_at, coalesce(refreshed_at, updated_at, created_at) seen_at, host(ip) ip, left(user_agent, 200) user_agent, aal::text from auth.sessions where user_id = p_actor and (not_after is null or not_after > now()) order by 3 desc limit 30) x), '[]'::json),
    'logins', coalesce((select json_agg(x) from (select created_at, ip, left(user_agent, 200) user_agent from public.login_events where user_id = p_actor order by created_at desc limit 30) x), '[]'::json),
    'denied', coalesce((select json_agg(x) from (select created_at, action, actor_email, ip, left(user_agent, 200) user_agent, detail, result from public.admin_audit_log where result <> 'success' order by created_at desc limit 30) x), '[]'::json),
    'denied_30d', (select count(*) from public.admin_audit_log where result = 'denied' and created_at > now() - interval '30 days'),
    'all_sessions', (select count(*) from auth.sessions where not_after is null or not_after > now()),
    'customers_2fa', (select count(distinct user_id) from auth.mfa_factors where status = 'verified'),
    'owners', coalesce((select json_agg(x) from (select r.user_id, r.role, r.granted_at, p.email, p.full_name from public.admin_roles r left join public.profiles p on p.id = r.user_id) x), '[]'::json),
    'no_rls', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity));
$$;
create or replace function public.st_admin_session_end(p_actor uuid, p_user uuid, p_session uuid, p_ip text, p_ua text) returns integer
language plpgsql security definer set search_path = public, auth as $$
declare n integer;
begin
  delete from auth.sessions where user_id = p_user and (p_session is null or id = p_session);
  get diagnostics n = row_count;
  if n > 0 then perform public.st_audit(p_actor, 'session.end', 'client', p_user::text, jsonb_build_object('sessions', n), null, p_ip, p_ua); end if;
  return n;
end $$;
create or replace function public.st_admin_email() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'd30', (select json_build_object('sent', coalesce(sum(email_sent), 0), 'failed', coalesce(sum(email_failed), 0)) from public.notifications where created_at > now() - interval '30 days'),
    'failures', coalesce((select json_agg(x) from (select n.id, n.title, n.created_at, n.email_failed, left(n.email_error, 200) error, p.email from public.notifications n left join public.profiles p on p.id = n.user_id where n.email_status = 'failed' or n.email_failed > 0 order by n.created_at desc limit 25) x), '[]'::json),
    'daily', coalesce((select json_agg(json_build_object('day', d::date, 'sent', (select coalesce(sum(email_sent), 0) from public.notifications where created_at::date = d::date), 'failed', (select coalesce(sum(email_failed), 0) from public.notifications where created_at::date = d::date)) order by d) from generate_series(current_date - 29, current_date, interval '1 day') d), '[]'::json));
$$;
create or replace function public.st_admin_plan_delete(p_actor uuid, p_id uuid, p_ip text, p_ua text) returns json
language plpgsql security definer set search_path = public as $$
declare p public.plans;
begin
  select * into p from public.plans where id = p_id for update;
  if not found then raise exception 'Plan not found.' using errcode = 'P0002'; end if;
  if exists (select 1 from public.subscriptions where plan_id = p_id) then raise exception 'Customers have or had this plan, so it is part of your records. Switch it off instead.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.tool_settings where p_id = any (plan_ids)) then raise exception 'A tool is limited to this plan. Change that tool first.' using errcode = 'P0001'; end if;
  delete from public.plans where id = p_id;
  perform public.st_audit(p_actor, 'plan.delete', 'plan', p_id::text, to_jsonb(p), null, p_ip, p_ua);
  return json_build_object('deleted', true);
end $$;

-- ------------------------------------------------------------------ 5. scheduled jobs
create or replace function public.st_admin_jobs() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'jobs', coalesce((select json_agg(x) from (select j.jobid id, j.jobname as name, j.schedule, j.active, l.status, l.start_time, round(extract(epoch from l.end_time - l.start_time)::numeric * 1000) ms, left(l.return_message, 200) message,
        (select count(*) from cron.job_run_details r where r.jobid = j.jobid and r.start_time > now() - interval '24 hours')::int runs_24h,
        (select count(*) from cron.job_run_details r where r.jobid = j.jobid and r.status = 'failed' and r.start_time > now() - interval '24 hours')::int failed_24h
      from cron.job j left join lateral (select * from cron.job_run_details r where r.jobid = j.jobid order by r.start_time desc nulls last limit 1) l on true order by j.jobname) x), '[]'::json),
    'failed', coalesce((select json_agg(x) from (select j.jobname as name, r.start_time, left(r.return_message, 300) message from cron.job_run_details r join cron.job j on j.jobid = r.jobid where r.status = 'failed' order by r.start_time desc limit 20) x), '[]'::json),
    'calls', coalesce((select json_agg(x) from (select id, status_code, created, left(error_msg, 160) error from net._http_response order by id desc limit 15) x), '[]'::json));
$$;
create or replace function public.st_admin_job(p_actor uuid, p_name text, p_op text, p_ip text, p_ua text) returns json
language plpgsql security definer set search_path = public as $$
declare j record; begin
  select * into j from cron.job where jobname = p_name and jobname like 'st-%';
  if not found then raise exception 'Job not found.' using errcode = 'P0002'; end if;
  if p_op = 'run' then execute j.command;                                        -- the stored command, never text from the request
  elsif p_op in ('pause', 'resume') then perform cron.alter_job(job_id := j.jobid, active := p_op = 'resume');
  else raise exception 'Unknown job action.' using errcode = '22023'; end if;
  perform public.st_audit(p_actor, 'job.' || p_op, 'job', p_name, jsonb_build_object('active', j.active), jsonb_build_object('active', case p_op when 'pause' then false when 'resume' then true else j.active end), p_ip, p_ua);
  return json_build_object('done', true);
end $$;

-- ------------------------------------------------------------------ 6. backups (the files are in the private storage bucket "backups")
create table if not exists public.backups (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), kind text not null check (kind in ('manual', 'scheduled')),
  status text not null default 'running' check (status in ('running', 'done', 'failed')), path text, bytes bigint, sha256 text, tables jsonb, total_rows bigint, error text,
  verified_at timestamptz, verify_result text
);
create table if not exists public.backup_tokens (token_hash text primary key, created_at timestamptz not null default now());
alter table public.backups enable row level security;
alter table public.backup_tokens enable row level security;
revoke all on public.backups, public.backup_tokens from anon, authenticated;
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do update set public = false;

-- secrets and short-lived working data are left out on purpose
create or replace function public.st_backup_tables() returns json
language sql stable security definer set search_path = public as $$
  select json_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('billing_config', 'checkout_codes', 'signal_salt', 'signal_guard', 'backup_tokens', 'backups', 'health_checks', 'speedtest_health', 'site_status_checks');
$$;
create or replace function public.st_backup_rows(p_table text, p_offset integer, p_limit integer) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json; k text; begin
  if p_table = 'auth.users' then                                                  -- who the accounts belong to; passwords are never copied
    select coalesce(json_agg(x), '[]') into r from (select id, email, phone, email_confirmed_at, created_at, last_sign_in_at, raw_user_meta_data from auth.users order by id offset p_offset limit p_limit) x; return r;
  end if;
  if not (public.st_backup_tables()::jsonb ? p_table) then raise exception 'Unknown table.' using errcode = '22023'; end if;
  select string_agg(quote_ident(a.attname), ', ') into k from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indrelid = ('public.' || quote_ident(p_table))::regclass and i.indisprimary;
  execute format('select coalesce(json_agg(x), ''[]'') from (select * from public.%I order by %s offset $1 limit $2) x', p_table, coalesce(k, 'ctid')) into r using p_offset, p_limit;
  return r;
end $$;
-- the daily backup proves itself with a one-time code instead of a stored password
create or replace function public.st_backup_ask() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare t text := encode(gen_random_bytes(24), 'hex');
begin
  delete from public.backup_tokens where created_at < now() - interval '1 hour';
  insert into public.backup_tokens values (encode(digest(t, 'sha256'), 'hex'));
  perform net.http_post(url := 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/admin-api', headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('action', 'backup.scheduled', 'token', t), timeout_milliseconds := 60000);
end $$;
create or replace function public.st_backup_token_use(p_token text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from public.backup_tokens where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and created_at > now() - interval '10 minutes';
  return found;
end $$;
create or replace function public.st_admin_backups() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('rows', coalesce((select json_agg(x) from (select * from public.backups order by created_at desc limit 60) x), '[]'::json),
    'job', (select json_build_object('active', active, 'schedule', schedule) from cron.job where jobname = 'st-backup'));
$$;

-- ------------------------------------------------------------------ 7. one administrator only
create or replace function public.st_admin_role_set(p_actor uuid, p_id uuid, p_role text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  select role into v_old from public.admin_roles where user_id = p_id;
  if v_old = 'superadmin' then raise exception 'The superadmin role cannot be changed.' using errcode = '42501'; end if;
  if p_role is distinct from 'none' then raise exception 'SocialTush has one administrator, the owner. Other accounts cannot be given admin access.' using errcode = '42501'; end if;
  delete from public.admin_roles where user_id = p_id;
  perform public.st_audit(p_actor, 'role.revoke', 'client', p_id::text, jsonb_build_object('role', v_old), jsonb_build_object('role', null), p_ip, p_ua);
  return json_build_object('user_id', p_id, 'role', null);
end $$;

insert into public.platform_settings (key, value, is_public) values ('email_texts', '{}', false), ('message_templates', '[]', false) on conflict (key) do nothing;

-- ------------------------------------------------------------------ who may call what
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('st_tool_why', 'st_tool_guard', 'st_health_tick', 'st_control_tidy', 'st_admin_overview', 'st_admin_activity', 'st_admin_tools', 'st_admin_tool', 'st_admin_tool_save', 'st_admin_client_more', 'st_admin_search', 'st_admin_reconcile',
      'st_admin_system', 'st_admin_storage', 'st_admin_engines', 'st_admin_security', 'st_admin_session_end', 'st_admin_email', 'st_admin_plan_delete', 'st_admin_jobs', 'st_admin_job', 'st_backup_tables', 'st_backup_rows', 'st_backup_ask',
      'st_backup_token_use', 'st_admin_backups', 'st_admin_role_set', 'st_tool_rules', 'st_tool_access', 'st_signal') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to %s', f.s, case when f.proname in ('st_tool_rules', 'st_tool_access', 'st_signal') then 'anon, authenticated, service_role' else 'service_role' end);
  end loop;
end $$;
grant all on public.tool_settings, public.tool_daily, public.page_daily, public.app_errors, public.health_targets, public.health_checks, public.backups to service_role;

select cron.unschedule(jobid) from cron.job where jobname in ('st-health', 'st-backup', 'st-control-tidy');
select cron.schedule('st-health', '*/5 * * * *', 'select public.st_health_tick()');
select cron.schedule('st-backup', '40 2 * * *', 'select public.st_backup_ask()');
select cron.schedule('st-control-tidy', '50 2 * * *', 'select public.st_control_tidy()');

-- a suspension notice must reach the person it is about (until now only active accounts were emailed)
create or replace function public.st_admin_notify_recipients(p_batch uuid)
returns table (notification_id uuid, user_id uuid, email text, full_name text)
language sql stable security definer set search_path = public, auth as $$
  select n.id, p.id, u.email, p.full_name
  from public.notifications n
  join public.profiles p on (n.user_id = p.id) or (n.user_id is null and n.audience = 'all')
  join auth.users u on u.id = p.id
  where n.batch_id = p_batch and u.email_confirmed_at is not null and (p.status = 'active' or (p.status = 'suspended' and n.user_id = p.id and n.kind = 'suspension'));
$$;

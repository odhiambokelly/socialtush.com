-- =====================================================================================
-- SocialTush customer accounts: settings, tool history, usage and limits, folders, websites,
-- self-service plans, sessions, two-step login and account notifications.
-- Only adds to the existing structure. Safe to run again. Nothing existing is deleted.
-- Needs: admin.sql, portal-*.sql, dashboard.sql, monitoring.sql, billing-cron.sql (all live).
-- =====================================================================================
begin;

-- ------------------------------------------------------------------ 1. settings per customer
create table if not exists public.account_settings (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  avatar            text check (avatar is null or (char_length(avatar) <= 80000 and avatar ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$')),
  save_history      boolean not null default true,
  notify            jsonb not null default '{}'::jsonb check (jsonb_typeof(notify) = 'object' and pg_column_size(notify) <= 1024),
  terms_accepted_at timestamptz,
  terms_version     text check (terms_version is null or char_length(terms_version) <= 20),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
insert into public.account_settings (user_id) select id from auth.users on conflict do nothing;

-- new accounts: settings row, country and the accepted terms. A problem here never blocks a registration.
create or replace function public.st_account_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.account_settings (user_id, terms_accepted_at, terms_version)
  values (new.id, case when new.raw_user_meta_data ->> 'terms' = 'yes' then now() end, left(new.raw_user_meta_data ->> 'terms_version', 20))
  on conflict (user_id) do nothing;
  update public.profiles set country = nullif(left(trim(new.raw_user_meta_data ->> 'country'), 60), '')
  where id = new.id and country is null and nullif(trim(new.raw_user_meta_data ->> 'country'), '') is not null;
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.st_account_new() from public, anon, authenticated;
drop trigger if exists st_zz_account_new on auth.users;      -- runs after st_sync_profile (alphabetical order)
create trigger st_zz_account_new after insert on auth.users for each row execute function public.st_account_new();

create or replace function public.st_wants(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select notify ->> p_key from public.account_settings where user_id = p_user), 'true') <> 'false';
$$;
revoke all on function public.st_wants(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 2. one check for every account rule
-- An access token stays readable for up to an hour after a device is signed out. Asking here whether the session still
-- exists makes "sign out this device" immediate, and a customer who turned on two-step login needs both steps.
create or replace function public.st_session_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_sid text := auth.jwt() ->> 'session_id'; v_uid uuid := auth.uid();
begin
  if v_uid is null or v_sid is null then return true; end if;            -- logged-out pages and server calls
  if not exists (select 1 from auth.sessions s where s.id = v_sid::uuid and s.user_id = v_uid) then return false; end if;
  return coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified');
end $$;
revoke all on function public.st_session_ok() from public;
grant execute on function public.st_session_ok() to anon, authenticated, service_role;

create or replace function public.st_is_active(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'active' from public.profiles where id = uid), true)
     and (uid is distinct from auth.uid() or public.st_session_ok());
$$;

create or replace function public.st_need_user() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please log in.' using errcode = '42501'; end if;
  if not public.st_is_active() then raise exception 'Please log in again.' using errcode = '42501'; end if;
  return auth.uid();
end $$;
revoke all on function public.st_need_user() from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. plans and limits
alter table public.plans add column if not exists limits jsonb not null default '{}'::jsonb;
insert into public.platform_settings (key, value, is_public) values
  ('free_limits', '{"saved_results": 200, "folders": 10, "websites": 5}', true) on conflict (key) do nothing;
alter table public.subscriptions add column if not exists pending_payment boolean not null default false;
alter table public.subscriptions add column if not exists replaces_id uuid references public.subscriptions (id) on delete set null;
alter table public.subscriptions add column if not exists self_service boolean not null default false;

-- a plan that was chosen but not paid yet is neither active nor expired in the Control Centre figures
create or replace function public.st_sub_state(s public.subscriptions) returns text
language sql stable as $$
  select case
    when s.status = 'cancelled' then 'cancelled'
    when s.status = 'suspended' then 'suspended'
    when s.pending_payment then 'pending'
    when s.current_period_end is not null and s.current_period_end < now() and s.cancel_at_period_end then 'cancelled'
    when s.current_period_end is not null and s.current_period_end < now() then 'expired'
    else 'active' end;
$$;

-- same rules as before (supabase/admin.sql), and unpaid choices get their invoice too
create or replace function public.st_billing_due(p_limit integer default 25)
returns setof uuid language sql stable security definer set search_path = public as $$
  select s.id from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.auto_invoice and not s.complimentary and s.price > 0 and s.currency = 'USD' and s.user_id is not null
    and public.st_sub_state(s) in ('active', 'expired', 'pending') and not s.cancel_at_period_end and p.billing_period <> 'one_time'
    and s.current_period_end between now() - interval '7 days' and now() + interval '3 days'
    and public.st_is_active(s.user_id)
    and not exists (select 1 from public.billing_invoices b where b.subscription_id = s.id
                    and ((b.status in ('awaiting', 'detected') and (b.expires_at is null or b.expires_at > now()))
                         or (b.status = 'paid' and b.period_start >= s.current_period_end - interval '1 day')
                         or b.created_at > now() - interval '20 hours'))
  order by s.current_period_end limit least(greatest(coalesce(p_limit, 25), 1), 100);
$$;

-- the plan a customer has right now: never one that is still waiting for its first payment
create or replace function public.st_current_sub(p_user uuid) returns public.subscriptions
language sql stable security definer set search_path = public as $$
  select s.* from public.subscriptions s
  where s.user_id = p_user and not s.pending_payment and public.st_sub_state(s) = 'active'
  order by s.price desc, s.created_at desc limit 1;
$$;
revoke all on function public.st_current_sub(uuid) from public, anon, authenticated;

create or replace function public.st_limits(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('monitors', coalesce((public.st_setting('max_monitors'))::text::integer, 5))
    || coalesce((select value from public.platform_settings where key = 'free_limits'), '{}'::jsonb)
    || coalesce((select p.limits from public.plans p where p.id = (public.st_current_sub(p_user)).plan_id), '{}'::jsonb);
$$;
revoke all on function public.st_limits(uuid) from public, anon, authenticated;

-- the existing page-monitor cap now follows the customer's plan
create or replace function public.st_monitor_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap integer;
begin
  if tg_table_name = 'seo_monitors' then
    cap := coalesce((public.st_limits(new.user_id) ->> 'monitors')::integer, 5);
    if (select count(*) from public.seo_monitors where user_id = new.user_id) >= cap then
      raise exception 'You can monitor up to % pages. Delete one to add another.', cap using errcode = 'P0001';
    end if;
    return new;
  end if;
  delete from public.seo_monitor_events where monitor_id = new.monitor_id and id not in
    (select id from public.seo_monitor_events where monitor_id = new.monitor_id order by created_at desc limit 60);
  return null;
end $$;

-- ------------------------------------------------------------------ 4. tools, usage and saved results
create table if not exists public.tools (
  id        text primary key check (id ~ '^[a-z0-9-]{2,60}$'),
  name      text not null,
  category  text not null check (category in ('seo', 'checks', 'onpage', 'links', 'content', 'ai', 'files', 'everyday', 'business')),
  keeps     text not null check (keeps in ('none', 'meta', 'result')),
  sort      integer not null default 0
);
insert into public.tools (id, name, category, keeps, sort) values
-- tools:start
  ('seo', 'SEO tools: backlinks, rankings, explorer', 'seo', 'meta', 1),
  ('seo-checker', 'SEO Checker', 'seo', 'result', 2),
  ('seo-monitor', 'Page monitor', 'seo', 'meta', 3),
  ('seo-checklist', 'SEO Checklist', 'seo', 'meta', 4),
  ('website-status-checker', 'Website Status Checker', 'checks', 'result', 5),
  ('ssl-checker', 'SSL Certificate Checker', 'checks', 'result', 6),
  ('domain-age-checker', 'Domain Age & Availability', 'checks', 'result', 7),
  ('page-speed-test', 'Page Speed Test', 'checks', 'result', 8),
  ('mobile-seo-test', 'Mobile SEO Test', 'checks', 'result', 9),
  ('favicon-checker', 'Favicon Checker', 'checks', 'result', 10),
  ('ssl-certificate-generator', 'Free SSL Certificate Generator', 'checks', 'meta', 11),
  ('meta-tag-checker', 'Meta Tag Checker', 'onpage', 'result', 12),
  ('heading-structure-analyzer', 'Heading Structure Analyzer', 'onpage', 'result', 13),
  ('canonical-checker', 'Canonical Tag Checker', 'onpage', 'result', 14),
  ('hreflang-checker', 'Hreflang Checker', 'onpage', 'result', 15),
  ('robots-txt-tester', 'Robots.txt Tester', 'onpage', 'result', 16),
  ('sitemap-generator', 'XML Sitemap Generator', 'onpage', 'result', 17),
  ('sitemap-validator', 'XML Sitemap Validator', 'onpage', 'result', 18),
  ('schema-generator', 'Schema Markup Generator', 'onpage', 'result', 19),
  ('schema-validator', 'Schema Markup Validator', 'onpage', 'result', 20),
  ('open-graph-checker', 'Open Graph Checker', 'onpage', 'result', 21),
  ('image-seo-checker', 'Image SEO Checker', 'onpage', 'result', 22),
  ('link-analyzer', 'Link Analyzer', 'links', 'result', 23),
  ('url-link-extract', 'URL Link Extract', 'links', 'result', 24),
  ('url-extractor', 'URL & Sitemap Extractor', 'links', 'result', 25),
  ('bulk-url-status-checker', 'Bulk URL Status Checker', 'links', 'result', 26),
  ('redirect-checker', 'Redirect Checker', 'links', 'result', 27),
  ('url-shortener', 'URL Shortener', 'links', 'result', 28),
  ('utm-builder', 'UTM Link Builder', 'links', 'result', 29),
  ('keyword-density-checker', 'Keyword Density Checker', 'content', 'result', 30),
  ('keyword-clustering-tool', 'Keyword Clustering Tool', 'content', 'result', 31),
  ('keyword-combination-generator', 'Keyword Combination Generator', 'content', 'result', 32),
  ('readability-checker', 'Readability Checker', 'content', 'result', 33),
  ('content-similarity-checker', 'Content Similarity Checker', 'content', 'result', 34),
  ('youtube-seo-generator', 'YouTube SEO Generator', 'content', 'result', 35),
  ('ai-ad-generator', 'AI Ad Studio', 'ai', 'result', 36),
  ('ai-humanizer', 'AI Humanizer & Summarizer', 'ai', 'result', 37),
  ('ai-image-upscaler', 'AI Image Upscaler', 'ai', 'meta', 38),
  ('ai-background-remover', 'AI Background Remover', 'ai', 'meta', 39),
  ('image-compressor', 'Image Compressor', 'files', 'meta', 40),
  ('file-compressor', 'File Compressor', 'files', 'meta', 41),
  ('image-resizer', 'Image Resizer & Cropper', 'files', 'meta', 42),
  ('file-converter', 'File Converter', 'files', 'meta', 43),
  ('pdf-tools', 'PDF Tools', 'files', 'meta', 44),
  ('qr-code-generator', 'QR Code Generator', 'files', 'meta', 45),
  ('speed-test', 'Internet Speed Test', 'everyday', 'result', 46),
  ('ip-checker', 'IP Checker', 'everyday', 'none', 47),
  ('email-checker', 'Email Checker', 'everyday', 'none', 48),
  ('password-generator', 'Password Generator', 'everyday', 'none', 49),
  ('word-counter', 'Word Counter', 'everyday', 'none', 50),
  ('json-formatter', 'JSON Formatter', 'everyday', 'none', 51),
  ('html-viewer', 'HTML Viewer', 'everyday', 'none', 52),
  ('code-minifier', 'HTML/CSS/JS Minifier', 'everyday', 'none', 53),
  ('base64-encoder-decoder', 'Base64 Encoder/Decoder', 'everyday', 'none', 54),
  ('url-encoder-decoder', 'URL Encoder/Decoder', 'everyday', 'none', 55),
  ('color-picker', 'Color Picker & Gradients', 'everyday', 'none', 56)
-- tools:end
on conflict (id) do update set name = excluded.name, category = excluded.category, keeps = excluded.keeps, sort = excluded.sort;

create table if not exists public.tool_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  tool_id text not null references public.tools (id) on delete cascade,
  day     date not null default (now() at time zone 'UTC')::date,
  n       integer not null default 1 check (n > 0),
  last_at timestamptz not null default now(),
  primary key (user_id, day, tool_id)
);
create index if not exists tool_usage_tool_idx on public.tool_usage (tool_id);

create table if not exists public.folders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table if not exists public.tool_runs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  tool_id    text not null references public.tools (id) on delete cascade,
  created_at timestamptz not null default now(),
  status     text not null default 'completed' check (status in ('completed', 'failed')),
  label      text check (label is null or char_length(label) <= 200),
  path       text check (path is null or (char_length(path) <= 600 and path ~ '^/[a-z0-9]')),
  result     jsonb check (result is null or octet_length(result::text) <= 40000),
  folder_id  uuid,
  foreign key (folder_id, user_id) references public.folders (id, user_id) on delete set null (folder_id)   -- only the customer's own folder
);
create index if not exists tool_runs_user_idx on public.tool_runs (user_id, created_at desc);
create index if not exists tool_runs_tool_idx on public.tool_runs (user_id, tool_id, created_at desc);
create index if not exists tool_runs_folder_idx on public.tool_runs (folder_id, user_id) where folder_id is not null;
create index if not exists tool_runs_tool_fk_idx on public.tool_runs (tool_id);

-- the only way to add history. What may be kept is decided by the tool list above, not by the page that calls it.
create or replace function public.st_tool_record(p_tool text, p_label text default null, p_path text default null, p_result jsonb default null, p_status text default 'completed')
returns json language plpgsql security definer set search_path = public as $$
declare u uuid := public.st_need_user(); t public.tools; v_keep boolean; lim jsonb; v_id uuid; v_why text; v_cap integer; v_at integer; v_month integer;
        v_day date := (now() at time zone 'UTC')::date;
begin
  select * into t from public.tools where id = p_tool;
  if not found then raise exception 'Unknown tool.' using errcode = '22023'; end if;
  insert into public.account_settings (user_id) values (u) on conflict do nothing;
  select save_history into v_keep from public.account_settings where user_id = u for update;      -- one at a time per customer, so limits are exact
  if (select coalesce(sum(n), 0) from public.tool_usage where user_id = u and day = v_day) >= 2000 then
    return json_build_object('counted', false, 'saved', false, 'why', 'rate');
  end if;
  if p_status = 'completed' then
    insert into public.tool_usage (user_id, tool_id, day) values (u, t.id, v_day)
    on conflict (user_id, day, tool_id) do update set n = public.tool_usage.n + 1, last_at = now();
  end if;
  if not v_keep then return json_build_object('counted', true, 'saved', false, 'why', 'off'); end if;
  lim := public.st_limits(u);
  v_cap := (lim ->> 'saved_results')::integer;
  if v_cap is not null and (select count(*) from public.tool_runs where user_id = u) >= v_cap then v_why := 'saved_results'; v_at := v_cap; end if;
  v_cap := (lim -> 'tools' ->> t.id)::integer;                                                   -- saved results a month for this one tool
  if v_why is null and v_cap is not null then
    select count(*) into v_month from public.tool_runs where user_id = u and tool_id = t.id and created_at >= date_trunc('month', now());
    if v_month >= v_cap then v_why := 'tool'; v_at := v_cap; end if;
  end if;
  if v_why is not null then return json_build_object('counted', true, 'saved', false, 'why', v_why, 'limit', v_at); end if;
  insert into public.tool_runs (user_id, tool_id, status, label, path, result)
  values (u, t.id, case when p_status = 'failed' then 'failed' else 'completed' end,
          case when t.keeps = 'none' then null else nullif(left(trim(p_label), 200), '') end,
          case when t.keeps = 'result' and p_path ~ '^/[a-z0-9]' then left(p_path, 600) else '/' || t.id end,
          case when t.keeps = 'result' and p_result is not null and octet_length(p_result::text) <= 40000 then p_result end)
  returning id into v_id;
  return json_build_object('counted', true, 'saved', true, 'id', v_id);
end $$;

-- ------------------------------------------------------------------ 5. websites
create table if not exists public.websites (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  host         text not null check (char_length(host) between 4 and 253 and host ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$'),
  name         text check (name is null or char_length(name) <= 80),
  created_at   timestamptz not null default now(),
  verify_token text not null default replace(gen_random_uuid()::text, '-', ''),
  verified_at  timestamptz,
  verified_by  text check (verified_by is null or verified_by in ('file', 'tag', 'dns')),
  checks       jsonb,                                  -- the running ownership check (request numbers), not readable by customers
  unique (user_id, host)
);

create or replace function public.st_own_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cap integer; v_n integer; v_key text := tg_table_name;
begin
  perform 1 from public.account_settings where user_id = new.user_id for update;
  v_cap := (public.st_limits(new.user_id) ->> v_key)::integer;
  execute format('select count(*) from public.%I where user_id = $1', v_key) into v_n using new.user_id;
  if v_cap is not null and v_n >= v_cap then
    raise exception 'Your plan includes up to % %. Remove one or upgrade to add more.', v_cap, v_key using errcode = 'P0001', hint = 'limit';
  end if;
  return new;
end $$;
revoke all on function public.st_own_limits() from public, anon, authenticated;
drop trigger if exists st_website_cap on public.websites;
create trigger st_website_cap before insert on public.websites for each row execute function public.st_own_limits();
drop trigger if exists st_folder_cap on public.folders;
create trigger st_folder_cap before insert on public.folders for each row execute function public.st_own_limits();

-- Ownership: our page fetcher (which refuses private addresses) and Google's public DNS are asked; the customer's browser is never trusted.
create or replace function public.st_website_verify(p_id uuid) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.st_need_user(); w public.websites; v_h jsonb := '{"Origin": "https://socialtush.com"}'; v_base text := 'https://wputilityhub.net/st-seo/fetch.php';
begin
  select * into w from public.websites where id = p_id and user_id = u for update;
  if not found then raise exception 'Website not found.' using errcode = 'P0002'; end if;
  if w.verified_at is not null then return json_build_object('verified', true, 'by', w.verified_by); end if;
  if w.checks is not null and (w.checks ->> 'at')::timestamptz > now() - interval '10 seconds' then return json_build_object('started', true); end if;
  update public.websites set checks = jsonb_build_object('at', now(),
    'file', net.http_get(url := v_base, params := jsonb_build_object('mode', 'page', 'url', 'https://' || w.host || '/socialtush-verify.txt'), headers := v_h, timeout_milliseconds := 20000),
    'tag',  net.http_get(url := v_base, params := jsonb_build_object('mode', 'page', 'url', 'https://' || w.host || '/'), headers := v_h, timeout_milliseconds := 20000),
    'dns',  net.http_get(url := 'https://dns.google/resolve', params := jsonb_build_object('name', w.host, 'type', 'TXT'), headers := '{}'::jsonb, timeout_milliseconds := 10000))
  where id = w.id;
  return json_build_object('started', true);
end $$;

create or replace function public.st_website_verify_result(p_id uuid) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.st_need_user(); w public.websites; k text; r record; j jsonb; v_left integer := 0; v_by text; v_host text; v_seen jsonb := '{}';
begin
  select * into w from public.websites where id = p_id and user_id = u for update;
  if not found then raise exception 'Website not found.' using errcode = 'P0002'; end if;
  if w.verified_at is not null then return json_build_object('verified', true, 'by', w.verified_by); end if;
  if w.checks is null then return json_build_object('verified', false, 'waiting', false); end if;
  foreach k in array array['file', 'tag', 'dns'] loop
    select * into r from net._http_response where id = (w.checks ->> k)::bigint;
    if not found then v_left := v_left + 1; continue; end if;
    begin j := r.content::jsonb; exception when others then j := null; end;
    v_seen := v_seen || jsonb_build_object(k, coalesce((j ->> 'status'), 'no answer'));
    if j is null then continue; end if;
    if k = 'dns' then
      if exists (select 1 from jsonb_array_elements(coalesce(j -> 'Answer', '[]'::jsonb)) a where trim(both '"' from a ->> 'data') = 'socialtush-verify=' || w.verify_token) then v_by := 'dns'; end if;
    else
      -- the answer must come from this very website (with or without www), not from a page it forwards to
      v_host := regexp_replace(lower(substring(coalesce(j ->> 'finalUrl', '') from '^https?://([^/:?#]+)')), '^www\.', '');
      if v_host = regexp_replace(w.host, '^www\.', '') and (j ->> 'status') = '200' then
        if k = 'file' and trim(both E' \r\n\t\ufeff' from coalesce(j ->> 'body', '')) = 'socialtush-verify=' || w.verify_token then v_by := coalesce(v_by, 'file'); end if;
        if k = 'tag' and coalesce(j ->> 'body', '') ~* ('<meta[^>]+name=["'']socialtush-verify["''][^>]+content=["'']' || w.verify_token || '["'']') then v_by := coalesce(v_by, 'tag'); end if;
      end if;
    end if;
  end loop;
  if v_by is not null then
    update public.websites set verified_at = now(), verified_by = v_by, checks = null where id = w.id;
    perform public.st_audit(u, 'website.verified', 'client', u::text, null, jsonb_build_object('host', w.host, 'by', v_by), null, null);
    return json_build_object('verified', true, 'by', v_by);
  end if;
  return json_build_object('verified', false, 'waiting', v_left > 0 and (w.checks ->> 'at')::timestamptz > now() - interval '40 seconds', 'seen', v_seen);
end $$;

-- ------------------------------------------------------------------ 6. self-service plans (paid through the existing JamesInvoicing billing)
-- A new plan starts as "waiting for payment" and gives nothing until the verified payment arrives (st_billing_paid).
create or replace function public.st_plan_month(p public.plans) returns numeric
language sql immutable as $$ select p.price / (p.period_count * case p.billing_period when 'year' then 12 else 1 end); $$;
revoke all on function public.st_plan_month(public.plans) from public, anon, authenticated;

create or replace function public.st_plan_choose(p_plan uuid) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.st_need_user(); p public.plans; cur public.subscriptions; curp public.plans; s public.subscriptions; v_mail text; v_down boolean := false; v_start timestamptz := now();
begin
  perform 1 from public.account_settings where user_id = u for update;
  select email into v_mail from auth.users where id = u and email_confirmed_at is not null;
  if v_mail is null then raise exception 'Confirm your email address first.' using errcode = '22023'; end if;
  select * into p from public.plans where id = p_plan and active;
  if not found then raise exception 'This plan is not available.' using errcode = 'P0002'; end if;
  if p.price <= 0 or p.currency <> 'USD' or p.billing_period = 'one_time' then raise exception 'Contact support to start this plan.' using errcode = '22023'; end if;
  if (select count(*) from public.subscriptions where user_id = u and self_service and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You changed plans several times today. Try again tomorrow or contact support.' using errcode = '22023';
  end if;
  cur := public.st_current_sub(u);
  if cur.id is not null then
    if cur.plan_id = p.id then raise exception 'You already have this plan.' using errcode = '22023'; end if;
    if cur.complimentary then raise exception 'Your plan was set up by SocialTush. Contact support to change it.' using errcode = '22023'; end if;
    select * into curp from public.plans where id = cur.plan_id;
    v_down := curp.id is not null and public.st_plan_month(p) < public.st_plan_month(curp) and cur.current_period_end is not null;
  end if;
  update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Another plan was chosen', updated_at = now()
  where user_id = u and pending_payment and status <> 'cancelled';
  if v_down then                                                          -- the cheaper plan starts when the paid period is over
    v_start := cur.current_period_end;
    update public.subscriptions set cancel_at_period_end = true, updated_at = now() where id = cur.id;
  end if;
  insert into public.subscriptions (user_id, customer_email, plan_id, plan_name, price, currency, started_at, current_period_end, pending_payment, replaces_id, self_service, created_by)
  values (u, v_mail, p.id, p.name, p.price, p.currency, v_start, v_start, true, cur.id, true, u) returning * into s;
  insert into public.subscription_events (subscription_id, user_id, action, old_value, new_value, actor_id)
  values (s.id, u, case when cur.id is null then 'chosen' when v_down then 'downgrade_chosen' else 'upgrade_chosen' end, case when cur.id is not null then jsonb_build_object('plan', cur.plan_name) end, jsonb_build_object('plan', p.name, 'starts', v_start), u);
  perform public.st_audit(u, 'subscription.choose', 'client', u::text, null, jsonb_build_object('subscription_id', s.id, 'plan', p.name, 'price', p.price), null, null);
  if not v_down then perform public.st_billing_kick(); end if;            -- asks the billing function for the payment link now, not at the next hourly run
  return json_build_object('id', s.id, 'plan', p.name, 'starts', v_start, 'downgrade', v_down);
end $$;

create or replace function public.st_billing_kick() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(url := 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/billing', headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "run"}'::jsonb, timeout_milliseconds := 30000);
exception when others then null;                                          -- the hourly run makes the link instead
end $$;
revoke all on function public.st_billing_kick() from public, anon, authenticated;

create or replace function public.st_plan_cancel(p_sub uuid, p_resume boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.st_need_user(); s public.subscriptions;
begin
  select * into s from public.subscriptions where id = p_sub and user_id = u for update;
  if not found then raise exception 'Subscription not found.' using errcode = 'P0002'; end if;
  if s.pending_payment and not p_resume then
    update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Cancelled by the customer before payment', updated_at = now() where id = s.id returning * into s;
  elsif public.st_sub_state(s) <> 'active' or s.pending_payment then
    raise exception 'This plan is not active.' using errcode = '22023';
  else
    update public.subscriptions set cancel_at_period_end = not p_resume, updated_at = now(),
      cancelled_at = case when p_resume then null else now() end, cancel_reason = case when p_resume then null else 'Cancelled by the customer' end
    where id = s.id returning * into s;
    if p_resume then                                                      -- keeping the plan also drops a cheaper plan that was waiting
      update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = 'The earlier plan was kept', updated_at = now() where user_id = u and pending_payment and status <> 'cancelled';
    end if;
  end if;
  insert into public.subscription_events (subscription_id, user_id, action, new_value, actor_id) values (s.id, u, case when p_resume then 'resumed' else 'cancelled_by_customer' end, jsonb_build_object('ends', s.current_period_end), u);
  perform public.st_audit(u, case when p_resume then 'subscription.resume' else 'subscription.cancel' end, 'client', u::text, null, jsonb_build_object('subscription_id', s.id, 'plan', s.plan_name, 'ends', s.current_period_end), null, null);
  if not p_resume then
    perform public.st_portal_notify(u, 'renewal', 'Your plan was cancelled: ' || s.plan_name, case when s.status = 'cancelled' then 'The plan you chose was cancelled before payment. Nothing was charged.'
      else 'Your plan stays active until ' || coalesce(to_char(s.current_period_end, 'FMDD FMMonth YYYY'), 'the end of the period') || '. It will not renew. You can keep it at any time before that day.' end, '/portal/#/plan', s.status <> 'cancelled');
  end if;
  return json_build_object('status', s.status, 'ends', s.current_period_end, 'cancel_at_period_end', s.cancel_at_period_end);
end $$;

-- renewals: as before, with one addition for plans that customers choose themselves (their first period must be a full one)
create or replace function public.st_billing_next(p_sub uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare s public.subscriptions; p public.plans; v_start timestamptz; v_end timestamptz; v_amount numeric;
begin
  select * into s from public.subscriptions where id = p_sub;
  if not found then raise exception 'Subscription not found.' using errcode = 'P0002'; end if;
  if s.user_id is null then raise exception 'This subscription is not linked to an account.' using errcode = '22023'; end if;
  if s.complimentary or s.price <= 0 then raise exception 'Complimentary subscriptions are not invoiced.' using errcode = '22023'; end if;
  if s.currency <> 'USD' then raise exception 'JamesInvoicing invoices are in USD. Change this plan to USD to invoice it.' using errcode = '22023'; end if;
  if public.st_sub_state(s) in ('cancelled', 'suspended') or s.cancel_at_period_end then
    raise exception 'This subscription is cancelled, suspended or set to end, so it is not invoiced.' using errcode = '22023';
  end if;
  select * into p from public.plans where id = s.plan_id;
  v_start := case when s.current_period_end is null or s.current_period_end < now() then now() else s.current_period_end end;
  -- a subscription that has not been paid yet for its first period is invoiced for that period
  if not exists (select 1 from public.payments x where x.subscription_id = s.id and x.status = 'succeeded') and s.started_at > now() - interval '45 days' then
    v_start := s.started_at;
  end if;
  v_end := public.st_period_end(v_start, coalesce(p.billing_period, 'month'), coalesce(p.period_count, 1));
  if v_start = s.started_at and s.current_period_end > s.started_at then v_end := s.current_period_end; end if;
  v_amount := round(s.price * (1 - s.discount_pct / 100), 2);
  if v_amount <= 0 then raise exception 'The discounted price is zero, so there is nothing to invoice.' using errcode = '22023'; end if;
  return json_build_object('subscription_id', s.id, 'user_id', s.user_id, 'customer_email', s.customer_email,
    'customer_name', (select full_name from public.profiles where id = s.user_id), 'plan_name', s.plan_name,
    'amount', v_amount, 'currency', s.currency, 'period_start', v_start, 'period_end', v_end,
    'order_id', 'ST-' || upper(left(replace(s.id::text, '-', ''), 10)) || '-' || to_char(v_start at time zone 'UTC', 'YYYYMMDD') || '-' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MI'),
    'open_invoice', (select json_build_object('id', b.id, 'pay_url', b.pay_url, 'expires_at', b.expires_at) from public.billing_invoices b
                     where b.subscription_id = s.id and b.status in ('awaiting', 'detected') and b.period_start = v_start and (b.expires_at is null or b.expires_at > now())
                     order by b.created_at desc limit 1));
end $$;

-- a verified payment switches the chosen plan on, and ends the one it replaces
create or replace function public.st_plan_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.subscriptions; v_first boolean;
begin
  if new.subscription_id is null or new.status <> 'succeeded' or (tg_op = 'UPDATE' and old.status = 'succeeded') then return new; end if;
  select * into s from public.subscriptions where id = new.subscription_id for update;
  if not found then return new; end if;
  v_first := s.pending_payment;
  if v_first then
    update public.subscriptions set pending_payment = false, cancelled_at = null, cancel_reason = null, updated_at = now() where id = s.id;
    if s.replaces_id is not null and s.started_at <= now() then
      update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Replaced by ' || s.plan_name, updated_at = now() where id = s.replaces_id and user_id = s.user_id and status <> 'cancelled';
    end if;
  end if;
  if s.user_id is not null then                                           -- in the dashboard only: the receipt is already emailed
    perform public.st_portal_notify(s.user_id, case when v_first then 'activation' else 'payment' end,
      case when v_first then 'Your plan is active: ' || s.plan_name else 'Payment received: ' || s.plan_name end,
      'We received ' || new.amount || ' ' || new.currency || '. Your receipt is under My documents.', '/portal/#/plan', false);
  end if;
  return new;
end $$;
revoke all on function public.st_plan_paid() from public, anon, authenticated;
drop trigger if exists st_plan_paid on public.payments;
create trigger st_plan_paid after insert or update of status on public.payments for each row execute function public.st_plan_paid();

-- limits of a plan, and the free limits: set in the Control Centre by admins only
create or replace function public.st_limits_valid(l jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(l) is distinct from 'object' then return false; end if;
  for k, v in select * from jsonb_each(l) loop
    if k = 'tools' then
      if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_each(v) e where jsonb_typeof(e.value) <> 'number' or e.value::text !~ '^\d{1,6}$') then return false; end if;
    elsif k not in ('saved_results', 'folders', 'websites', 'monitors') or v::text !~ '^\d{1,6}$' then return false; end if;
  end loop;
  return true;
end $$;
revoke all on function public.st_limits_valid(jsonb) from public, anon, authenticated;
create or replace function public.st_limits_set(p_plan uuid, p_limits jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.st_need_user(); v_old jsonb;
begin
  if coalesce(public.st_role(u), '') <> 'superadmin' then raise exception 'Only the superadmin can change limits.' using errcode = '42501'; end if;
  if not public.st_limits_valid(p_limits) then raise exception 'Use whole numbers for the limits.' using errcode = '22023'; end if;
  if p_plan is null then
    select value into v_old from public.platform_settings where key = 'free_limits';
    update public.platform_settings set value = p_limits, updated_at = now(), updated_by = u where key = 'free_limits';
  else
    select limits into v_old from public.plans where id = p_plan;
    if not found then raise exception 'Plan not found.' using errcode = 'P0002'; end if;
    update public.plans set limits = p_limits, updated_at = now() where id = p_plan;
  end if;
  perform public.st_audit(u, 'limits.update', 'plan', coalesce(p_plan::text, 'free'), v_old, p_limits, null, null);
  return p_limits;
end $$;

-- ------------------------------------------------------------------ 7. signed-in devices
create or replace function public.st_my_sessions() returns json
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public.st_need_user();
begin
  return (select coalesce(json_agg(json_build_object('id', s.id, 'created_at', s.created_at, 'last_at', coalesce(s.refreshed_at, s.updated_at::timestamp, s.created_at::timestamp), 'ip', host(s.ip), 'user_agent', left(s.user_agent, 300),
      'two_step', s.aal::text = 'aal2', 'current', s.id::text = auth.jwt() ->> 'session_id') order by (s.id::text = auth.jwt() ->> 'session_id') desc, s.created_at desc), '[]'::json)
    from auth.sessions s where s.user_id = u and coalesce(s.user_agent, '') not like 'Deno%' and (s.not_after is null or s.not_after > now()));
end $$;
create or replace function public.st_session_end(p_id uuid) returns json          -- null = every other device
language plpgsql security definer set search_path = '' as $$
declare u uuid := public.st_need_user(); v_n integer; v_me text := auth.jwt() ->> 'session_id';
begin
  delete from auth.sessions s where s.user_id = u and case when p_id is null then s.id::text is distinct from v_me else s.id = p_id end;
  get diagnostics v_n = row_count;
  if v_n > 0 then perform public.st_audit(u, 'security.session_end', 'client', u::text, null, jsonb_build_object('devices', v_n), null, null); end if;
  return json_build_object('ended', v_n);
end $$;

-- a security notice after the customer changed something themselves; the server checks that it really happened
create or replace function public.st_security_notice(p_what text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); v_on boolean; v_title text;
begin
  if u is null then raise exception 'Please log in.' using errcode = '42501'; end if;
  v_on := exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified');
  v_title := case when p_what = 'password_reset' then 'Your SocialTush password was reset' when p_what = 'two_step_on' and v_on then 'Two-step login is on' when p_what = 'two_step_off' and not v_on then 'Two-step login was turned off' end;
  if v_title is null or (select count(*) from public.notifications where user_id = u and kind = 'security' and title = v_title and created_at > now() - interval '1 day') >= 3 then return; end if;
  perform public.st_portal_notify(u, 'security', v_title, 'This was done on ' || to_char(now() at time zone 'UTC', 'FMDD Mon YYYY HH24:MI') || ' UTC.' || E'\n\nIf it was not you, reset your password at https://socialtush.com/forgot-password and contact support@socialtush.com.', '/portal/#/security', true);
  perform public.st_audit(u, 'security.' || p_what, 'client', u::text, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ 8. notifications (all written by the server)
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'info', 'announcement', 'renewal', 'payment', 'suspension', 'activation', 'maintenance',
  'request', 'quotation', 'invoice', 'project', 'deliverable', 'revision', 'ticket', 'affiliate', 'security', 'report', 'ranking', 'monitor'));

create or replace function public.st_notify_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_txt text; v_n integer; k text; r record; v_old jsonb; a jsonb; b jsonb;
begin
  if tg_table_name = 'login_events' then                                   -- a browser this account has not used before
    if coalesce(new.user_agent, '') not like 'Deno%'                          -- the server checking a password, not a person
       and exists (select 1 from public.login_events where user_id = new.user_id and id <> new.id)
       and not exists (select 1 from public.login_events where user_id = new.user_id and id <> new.id and user_agent is not distinct from new.user_agent) then
      perform public.st_portal_notify(new.user_id, 'security', 'New sign-in to your SocialTush account',
        'Your account was signed in to from a browser we have not seen before.' || E'\n\nWhen: ' || to_char(new.created_at at time zone 'UTC', 'FMDD Mon YYYY HH24:MI') || ' UTC' || coalesce(E'\nIP address: ' || new.ip, '') || coalesce(E'\nBrowser: ' || left(new.user_agent, 160), '')
        || E'\n\nIf this was you, there is nothing to do. If not, change your password and sign out the other devices.', '/portal/#/security', public.st_wants(new.user_id, 'email_signin'));
    end if;
  elsif tg_table_name = 'seo_monitor_events' then                          -- the alert email itself is sent by the monitor
    if new.kind = 'change' and public.st_wants(new.user_id, 'monitors') then
      select coalesce(nullif(label, ''), url) into v_txt from public.seo_monitors where id = new.monitor_id;
      perform public.st_portal_notify(new.user_id, 'monitor', left('Change found on ' || coalesce(v_txt, 'a page you monitor'), 140),
        coalesce((select string_agg('• ' || (c ->> 'label'), E'\n') from jsonb_array_elements(new.changes) c), ''), '/portal/#/websites', false);
    end if;
  elsif tg_table_name = 'seo_audits' then
    if public.st_wants(new.user_id, 'reports') and new.created_at > now() - interval '1 hour' then
      perform public.st_portal_notify(new.user_id, 'report', left('SEO report saved: ' || new.site, 140), 'Score ' || new.score || ' of 100 from ' || new.pages || case when new.pages = 1 then ' page' else ' pages' end || '. Errors: ' || new.errors || ', warnings: ' || new.warnings || '.', '/portal/#/workspace/reports', false);
    end if;
  elsif tg_table_name = 'seo_saved' then                                   -- keyword positions: compare the newest check of each keyword with the one before it
    if new.kind <> 'ranks' or not public.st_wants(new.user_id, 'ranks') or new.data is not distinct from old.data then return new; end if;
    v_old := old.data; v_n := 0;
    for r in select e.key as site, e.value as v from jsonb_each(new.data) e loop
      v_txt := ''; v_n := 0;
      for k, a in select * from jsonb_each(coalesce(r.v -> 'kw', '{}'::jsonb)) loop
        b := v_old -> r.site -> 'kw' -> k;
        if jsonb_typeof(a) <> 'array' or jsonb_typeof(b) is distinct from 'array' or jsonb_array_length(a) <= jsonb_array_length(b) or jsonb_array_length(b) = 0 then continue; end if;
        if (a -> -1 ->> 's') is distinct from (b -> -1 ->> 's') or (a -> -1 ->> 'p') is not distinct from (b -> -1 ->> 'p') then continue; end if;
        v_n := v_n + 1;
        if v_n <= 8 then v_txt := v_txt || '• ' || left(k, 80) || ': ' || coalesce(b -> -1 ->> 'p', 'not found') || ' → ' || coalesce(a -> -1 ->> 'p', 'not found') || E'\n'; end if;
      end loop;
      if v_n > 0 then
        perform public.st_portal_notify(new.user_id, 'ranking', left(v_n || ' keyword position' || case when v_n = 1 then '' else 's' end || ' changed for ' || coalesce(r.v ->> 'domain', 'your website'), 140), v_txt || case when v_n > 8 then '… and ' || (v_n - 8) || ' more' else '' end, '/seo#ranks', false);
      end if;
    end loop;
  end if;
  return new;
exception when others then
  return new;                                                              -- a notice never stops the work itself
end $$;
revoke all on function public.st_notify_event() from public, anon, authenticated;
drop trigger if exists st_notify_login on public.login_events;
create trigger st_notify_login after insert on public.login_events for each row execute function public.st_notify_event();
drop trigger if exists st_notify_monitor on public.seo_monitor_events;
create trigger st_notify_monitor after insert on public.seo_monitor_events for each row execute function public.st_notify_event();
drop trigger if exists st_notify_report on public.seo_audits;
create trigger st_notify_report after insert on public.seo_audits for each row execute function public.st_notify_event();
drop trigger if exists st_notify_ranks on public.seo_saved;
create trigger st_notify_ranks after update of data on public.seo_saved for each row execute function public.st_notify_event();

-- once a day: plan reminders, plans that were never paid, and old counters
create or replace function public.st_account_daily() returns json
language plpgsql security definer set search_path = public as $$
declare s public.subscriptions; v_soon integer := 0; v_over integer := 0; v_drop integer;
begin
  for s in select * from public.subscriptions x where x.user_id is not null and not x.pending_payment and x.status = 'active' and x.current_period_end between now() and now() + interval '3 days'
      and not exists (select 1 from public.subscription_events e where e.subscription_id = x.id and e.action = 'reminder' and e.created_at > now() - interval '5 days') loop
    perform public.st_portal_notify(s.user_id, 'renewal', case when s.cancel_at_period_end or s.complimentary then 'Your plan ends soon: ' else 'Your plan renews soon: ' end || s.plan_name,
      'Your current period ends on ' || to_char(s.current_period_end, 'FMDD FMMonth YYYY') || '. ' || case when s.cancel_at_period_end or s.complimentary then 'After that your account continues on the free plan and your saved work stays.' else 'Pay the renewal invoice in your dashboard to keep it.' end,
      '/portal/#/plan', public.st_wants(s.user_id, 'email_renewal'));
    insert into public.subscription_events (subscription_id, user_id, action) values (s.id, s.user_id, 'reminder'); v_soon := v_soon + 1;
  end loop;
  for s in select * from public.subscriptions x where x.user_id is not null and not x.pending_payment and x.status = 'active' and x.current_period_end between now() - interval '3 days' and now()
      and not exists (select 1 from public.subscription_events e where e.subscription_id = x.id and e.action = 'expired_notice' and e.created_at > now() - interval '5 days') loop
    perform public.st_portal_notify(s.user_id, 'renewal', 'Your plan has ended: ' || s.plan_name, 'Your account is now on the free plan. Everything you saved is still there. You can start a plan again at any time.', '/portal/#/plan', public.st_wants(s.user_id, 'email_renewal'));
    insert into public.subscription_events (subscription_id, user_id, action) values (s.id, s.user_id, 'expired_notice'); v_over := v_over + 1;
  end loop;
  update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Not paid', updated_at = now() where pending_payment and status <> 'cancelled' and started_at < now() - interval '3 days';
  get diagnostics v_drop = row_count;
  delete from public.tool_usage where day < (now() - interval '400 days')::date;
  return json_build_object('reminders', v_soon, 'ended', v_over, 'unpaid_closed', v_drop);
end $$;
revoke all on function public.st_account_daily() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'st-account-daily';
select cron.schedule('st-account-daily', '23 6 * * *', 'select public.st_account_daily();');

-- ------------------------------------------------------------------ 9. everything the dashboard's first page shows, in one call
create or replace function public.st_my_dashboard() returns json
language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.st_need_user(); cur public.subscriptions := public.st_current_sub(u); nxt public.subscriptions;
begin
  select * into nxt from public.subscriptions where user_id = u and pending_payment and status <> 'cancelled' order by created_at desc limit 1;
  return json_build_object(
    'profile', (select json_build_object('email', p.email, 'full_name', p.full_name, 'country', p.country, 'status', p.status, 'created_at', p.created_at, 'role', public.st_role(u)) from public.profiles p where p.id = u),
    'settings', (select json_build_object('avatar', a.avatar, 'save_history', a.save_history, 'notify', a.notify, 'terms_accepted_at', a.terms_accepted_at) from public.account_settings a where a.user_id = u),
    'plan', case when cur.id is not null then json_build_object('id', cur.id, 'plan_id', cur.plan_id, 'name', cur.plan_name, 'price', cur.price, 'currency', cur.currency, 'ends', cur.current_period_end, 'cancel_at_period_end', cur.cancel_at_period_end, 'complimentary', cur.complimentary, 'started_at', cur.started_at) end,
    'next_plan', case when nxt.id is not null then json_build_object('id', nxt.id, 'plan_id', nxt.plan_id, 'name', nxt.plan_name, 'price', nxt.price, 'currency', nxt.currency, 'starts', nxt.started_at,
       'invoice', (select json_build_object('pay_url', b.pay_url, 'amount', b.amount, 'currency', b.currency, 'status', b.status, 'expires_at', b.expires_at) from public.billing_invoices b where b.subscription_id = nxt.id and b.status in ('awaiting', 'detected', 'underpaid') order by b.created_at desc limit 1)) end,
    'limits', public.st_limits(u),
    'used', json_build_object('saved_results', (select count(*) from public.tool_runs where user_id = u), 'folders', (select count(*) from public.folders where user_id = u), 'websites', (select count(*) from public.websites where user_id = u), 'monitors', (select count(*) from public.seo_monitors where user_id = u)),
    'usage', json_build_object('total', (select coalesce(sum(n), 0) from public.tool_usage where user_id = u), 'month', (select coalesce(sum(n), 0) from public.tool_usage where user_id = u and day >= date_trunc('month', now() at time zone 'UTC')::date), 'tools', (select count(distinct tool_id) from public.tool_usage where user_id = u)),
    'days', (select json_agg(json_build_object('day', d::date, 'n', coalesce((select sum(n) from public.tool_usage t where t.user_id = u and t.day = d::date), 0)) order by d) from generate_series((now() at time zone 'UTC')::date - 29, (now() at time zone 'UTC')::date, interval '1 day') d),
    'top', (select coalesce(json_agg(x), '[]') from (select tool_id as id, sum(n) as n, max(last_at) as last_at from public.tool_usage where user_id = u group by 1 order by 2 desc, 3 desc limit 60) x),
    'recent', (select coalesce(json_agg(x), '[]') from (select id, tool_id, label, status, created_at, path, result is not null as has_result from public.tool_runs where user_id = u order by created_at desc limit 8) x),
    'audits', (select count(*) from public.seo_audits where user_id = u), 'keyword_lists', (select count(*) from public.seo_keyword_lists where user_id = u));
end $$;

-- ------------------------------------------------------------------ 10. who may do what
do $$ declare t text; begin
  foreach t in array array['account_settings', 'tools', 'tool_usage', 'folders', 'tool_runs', 'websites'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    if t <> 'tools' then
      execute format('drop policy if exists "Own rows" on public.%I', t);
      execute format('create policy "Own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
      execute format('drop policy if exists "Active accounts only" on public.%I', t);
      execute format('create policy "Active accounts only" on public.%I as restrictive for all to authenticated using ((select public.st_is_active())) with check ((select public.st_is_active()))', t);
    end if;
  end loop;
end $$;
drop policy if exists "Everyone reads the tool list" on public.tools;
create policy "Everyone reads the tool list" on public.tools for select to anon, authenticated using (true);
grant select on public.tools to anon, authenticated;
grant select on public.account_settings, public.tool_usage to authenticated;
grant update (avatar, save_history, notify) on public.account_settings to authenticated;
grant select, delete on public.folders, public.tool_runs to authenticated;
grant insert (name), update (name) on public.folders to authenticated;
grant update (folder_id, label) on public.tool_runs to authenticated;
grant select (id, user_id, host, name, created_at, verify_token, verified_at, verified_by), delete on public.websites to authenticated;
grant insert (host, name), update (name) on public.websites to authenticated;

do $$ declare f text; begin
  foreach f in array array['st_tool_record(text,text,text,jsonb,text)', 'st_website_verify(uuid)', 'st_website_verify_result(uuid)', 'st_plan_choose(uuid)', 'st_plan_cancel(uuid,boolean)',
                           'st_limits_set(uuid,jsonb)', 'st_my_sessions()', 'st_session_end(uuid)', 'st_my_dashboard()', 'st_security_notice(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';

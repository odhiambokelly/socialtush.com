-- SocialTush Internet Speed Test: storage, sharing, history, statistics, settings and maintenance.
-- Run in Supabase -> SQL Editor (safe to run again). Requires admin.sql (admin_roles, platform_settings, st_audit).
--
-- Privacy design
--  * No full IP address is stored. ip_hash is an HMAC of (daily key, IP) made by the Edge Function, used only for
--    rate limiting, and erased after 48 hours by st_speed_maintain().
--  * ISP / ASN / country / region / city are looked up server-side from the request IP (approximate, city level).
--  * Results are deleted after the retention period set in Control Centre (default 180 days).
--  * Shared links only show provider / location when the visitor ticks those boxes.

create table if not exists public.speedtest_results (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique,
  edit_key_hash   text not null,
  share_token     text unique,
  share_isp       boolean not null default false,
  share_location  boolean not null default false,
  shared_at       timestamptz,
  user_id         uuid references auth.users (id) on delete cascade,
  status          text not null default 'running' check (status in ('running', 'completed', 'failed', 'cancelled', 'abandoned')),
  error_code      text,
  error_detail    text,
  created_at      timestamptz not null default now(),
  finished_at     timestamptz,
  -- measurements (null = not measured)
  download_bps    double precision check (download_bps is null or download_bps between 0 and 1e11),
  upload_bps      double precision check (upload_bps is null or upload_bps between 0 and 1e11),
  latency_ms      double precision check (latency_ms is null or latency_ms between 0 and 60000),
  jitter_ms       double precision check (jitter_ms is null or jitter_ms between 0 and 60000),
  loaded_down_ms  double precision check (loaded_down_ms is null or loaded_down_ms between 0 and 60000),
  loaded_up_ms    double precision check (loaded_up_ms is null or loaded_up_ms between 0 and 60000),
  packet_loss     double precision check (packet_loss is null or packet_loss between 0 and 1),
  classification  text check (classification is null or classification in ('low', 'medium', 'fast')),
  quality         text check (quality is null or quality in ('excellent', 'good', 'fair', 'poor')),
  bytes_down      bigint check (bytes_down is null or bytes_down between 0 and 1e11),
  bytes_up        bigint check (bytes_up is null or bytes_up between 0 and 1e11),
  duration_ms     integer check (duration_ms is null or duration_ms between 0 and 3600000),
  samples         jsonb,
  data_saver      boolean not null default false,
  -- test server (as reported by the measurement network, e.g. Cloudflare NBO)
  server_id       text,
  server_name     text,
  server_city     text,
  server_country  text,
  distance_km     double precision,
  -- network (server-side lookup, approximate)
  isp             text,
  org             text,
  asn             text,
  country_code    text,
  country         text,
  region          text,
  city            text,
  timezone        text,
  ip_version      smallint check (ip_version is null or ip_version in (4, 6)),
  conn_type       text,
  vpn             boolean,
  browser         text,
  device          text check (device is null or device in ('mobile', 'tablet', 'desktop')),
  ip_hash         text
);
create index if not exists speedtest_results_created on public.speedtest_results (created_at desc);
create index if not exists speedtest_results_user on public.speedtest_results (user_id, created_at desc) where user_id is not null;
create index if not exists speedtest_results_iphash on public.speedtest_results (ip_hash, created_at) where ip_hash is not null;
alter table public.speedtest_results enable row level security;
revoke all on public.speedtest_results from anon, authenticated;

create table if not exists public.speedtest_health (
  id          bigint generated always as identity primary key,
  checked_at  timestamptz not null default now(),
  server_id   text not null,
  ok          boolean not null,
  status      integer,
  rtt_ms      double precision,
  colo        text,
  error       text
);
create index if not exists speedtest_health_at on public.speedtest_health (checked_at desc);
alter table public.speedtest_health enable row level security;
revoke all on public.speedtest_health from anon, authenticated;

-- default settings row (thresholds etc. are validated again by speedtest-core.js config())
insert into public.platform_settings (key, value, is_public)
values ('speedtest_config', jsonb_build_object(
  'thresholds', jsonb_build_object('medium_from_mbps', 5, 'fast_from_mbps', 25),
  'headroom_pct', 70, 'retention_days', 180, 'data_saver_default', false,
  'rate_hour', 20, 'rate_day', 60,
  'streams', jsonb_build_object(
    'p480', jsonb_build_object('min', 1, 'rec', 2.5), 'p720', jsonb_build_object('min', 3, 'rec', 5),
    'p1080', jsonb_build_object('min', 5, 'rec', 8), 'p4k', jsonb_build_object('min', 15, 'rec', 25)),
  'servers', jsonb_build_array(jsonb_build_object('id', 'cloudflare', 'name', 'Cloudflare global network',
    'download_url', 'https://speed.cloudflare.com/__down', 'upload_url', 'https://speed.cloudflare.com/__up',
    'meta_url', 'https://speed.cloudflare.com/meta', 'locations_url', 'https://speed.cloudflare.com/locations', 'enabled', true))
), true)
on conflict (key) do nothing;

-- ------------------------------------------------------------------ helpers
create or replace function public.st_speed_cfg()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.platform_settings where key = 'speedtest_config'), '{}'::jsonb);
$$;

create or replace function public.st_speed_num(p jsonb, k text, lo double precision, hi double precision)
returns double precision language plpgsql immutable as $$
declare v double precision;
begin
  if p is null or jsonb_typeof(p -> k) <> 'number' then return null; end if;
  v := (p ->> k)::double precision;
  if v is null or v <> v or v < lo or v > hi then return null; end if;   -- v <> v catches NaN
  return v;
end $$;

create or replace function public.st_speed_txt(p jsonb, k text, n integer)
returns text language sql immutable as $$
  select nullif(left(regexp_replace(coalesce(p ->> k, ''), '[\x00-\x1f<>]', '', 'g'), n), '');
$$;

-- ------------------------------------------------------------------ public flow (called by the Edge Function only)
-- start a test: rate limit + create a running row. p_net is the server-side network lookup.
create or replace function public.st_speed_begin(p_ip_hash text, p_user uuid, p_key_hash text, p_data jsonb, p_net jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare c jsonb := public.st_speed_cfg(); v_hour int; v_day int; v_ref text; v_id uuid;
begin
  if p_key_hash is null or length(p_key_hash) <> 64 then raise exception 'Invalid request.' using errcode = '22023'; end if;
  if p_ip_hash is not null then
    select count(*) filter (where created_at > now() - interval '1 hour'), count(*) into v_hour, v_day
      from public.speedtest_results where ip_hash = p_ip_hash and created_at > now() - interval '24 hours';
    if v_hour >= coalesce((c ->> 'rate_hour')::int, 20) or v_day >= coalesce((c ->> 'rate_day')::int, 60) then
      raise exception 'You have run many speed tests in a short time. Please wait a while before testing again.' using errcode = 'P0429';
    end if;
  end if;
  -- reference like ST-SPD-261223-7KQ2M (unambiguous characters)
  loop
    v_ref := 'ST-SPD-' || to_char(now() at time zone 'utc', 'YYMMDD') || '-' ||
      (select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, 5));
    exit when not exists (select 1 from public.speedtest_results where ref = v_ref);
  end loop;
  insert into public.speedtest_results (ref, edit_key_hash, user_id, status, ip_hash, data_saver, server_id, browser, device,
      isp, org, asn, country_code, country, region, city, timezone, ip_version, conn_type, vpn)
  values (v_ref, p_key_hash, p_user, 'running', p_ip_hash, coalesce((p_data ->> 'data_saver')::boolean, false),
      public.st_speed_txt(p_data, 'server_id', 40), public.st_speed_txt(p_data, 'browser', 40),
      case when p_data ->> 'device' in ('mobile', 'tablet', 'desktop') then p_data ->> 'device' end,
      public.st_speed_txt(p_net, 'isp', 120), public.st_speed_txt(p_net, 'org', 120), public.st_speed_txt(p_net, 'asn', 20),
      upper(public.st_speed_txt(p_net, 'country_code', 2)), public.st_speed_txt(p_net, 'country', 80), public.st_speed_txt(p_net, 'region', 80),
      public.st_speed_txt(p_net, 'city', 80), public.st_speed_txt(p_net, 'timezone', 60),
      case when p_net ->> 'ip_version' in ('4', '6') then (p_net ->> 'ip_version')::smallint end,
      public.st_speed_txt(p_net, 'conn_type', 40), case when jsonb_typeof(p_net -> 'vpn') = 'boolean' then (p_net ->> 'vpn')::boolean end)
  returning id into v_id;
  return json_build_object('id', v_id, 'ref', v_ref);
end $$;

-- finish (completed / failed / cancelled). Only the browser that started the test holds the key.
create or replace function public.st_speed_finish(p_id uuid, p_key_hash text, p_data jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare r public.speedtest_results; v_status text := p_data ->> 'status'; v_samples jsonb := p_data -> 'samples'; v_cfg jsonb := public.st_speed_cfg();
  v_down double precision; v_class text; v_mid double precision; v_fast double precision;
begin
  select * into r from public.speedtest_results where id = p_id for update;
  if r.id is null or r.edit_key_hash <> p_key_hash then raise exception 'Test not found.' using errcode = 'P0404'; end if;
  if r.status <> 'running' then raise exception 'This test has already been saved.' using errcode = 'P0409'; end if;
  if v_status not in ('completed', 'failed', 'cancelled') then raise exception 'Invalid status.' using errcode = '22023'; end if;
  -- samples: keep a bounded chart series only
  if v_samples is not null and (jsonb_typeof(v_samples) <> 'object' or length(v_samples::text) > 40000) then v_samples := null; end if;
  v_down := public.st_speed_num(p_data, 'download_bps', 0, 1e11);
  if v_status = 'completed' and v_down is null then raise exception 'A completed test needs a download measurement.' using errcode = '22023'; end if;
  v_mid := coalesce((v_cfg #>> '{thresholds,medium_from_mbps}')::double precision, 5) * 1e6;
  v_fast := coalesce((v_cfg #>> '{thresholds,fast_from_mbps}')::double precision, 25) * 1e6;
  v_class := case when v_down is null then null when v_down < v_mid then 'low' when v_down < v_fast then 'medium' else 'fast' end;  -- class is computed here, not trusted from the browser
  update public.speedtest_results set
    status = v_status, finished_at = now(),
    error_code = case when v_status = 'failed' then coalesce(public.st_speed_txt(p_data, 'error_code', 40), 'unknown') end,
    error_detail = case when v_status in ('failed', 'cancelled') then public.st_speed_txt(p_data, 'error_detail', 200) end,
    download_bps = v_down,
    upload_bps = public.st_speed_num(p_data, 'upload_bps', 0, 1e11),
    latency_ms = public.st_speed_num(p_data, 'latency_ms', 0, 60000),
    jitter_ms = public.st_speed_num(p_data, 'jitter_ms', 0, 60000),
    loaded_down_ms = public.st_speed_num(p_data, 'loaded_down_ms', 0, 60000),
    loaded_up_ms = public.st_speed_num(p_data, 'loaded_up_ms', 0, 60000),
    packet_loss = public.st_speed_num(p_data, 'packet_loss', 0, 1),
    classification = v_class,
    quality = case when v_status = 'completed' and p_data ->> 'quality' in ('excellent', 'good', 'fair', 'poor') then p_data ->> 'quality' end,
    bytes_down = public.st_speed_num(p_data, 'bytes_down', 0, 1e11)::bigint,
    bytes_up = public.st_speed_num(p_data, 'bytes_up', 0, 1e11)::bigint,
    duration_ms = public.st_speed_num(p_data, 'duration_ms', 0, 3600000)::int,
    samples = v_samples,
    server_id = coalesce(public.st_speed_txt(p_data, 'server_id', 40), r.server_id),
    server_name = public.st_speed_txt(p_data, 'server_name', 80),
    server_city = public.st_speed_txt(p_data, 'server_city', 80),
    server_country = upper(public.st_speed_txt(p_data, 'server_country', 2)),
    distance_km = public.st_speed_num(p_data, 'distance_km', 0, 25000)
  where id = p_id;
  return json_build_object('id', p_id, 'ref', r.ref, 'status', v_status, 'classification', v_class);
end $$;

-- create (or update) the public share link for a completed test
create or replace function public.st_speed_share(p_id uuid, p_key_hash text, p_isp boolean, p_location boolean)
returns json language plpgsql security definer set search_path = public as $$
declare r public.speedtest_results; v_token text;
begin
  select * into r from public.speedtest_results where id = p_id for update;
  if r.id is null or r.edit_key_hash <> p_key_hash then raise exception 'Test not found.' using errcode = 'P0404'; end if;
  if r.status <> 'completed' then raise exception 'Only completed tests can be shared.' using errcode = 'P0409'; end if;
  v_token := coalesce(r.share_token, (select string_agg(substr('23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 54)::int, 1), '') from generate_series(1, 12)));
  update public.speedtest_results set share_token = v_token, share_isp = coalesce(p_isp, false), share_location = coalesce(p_location, false), shared_at = coalesce(shared_at, now())
    where id = p_id;
  return json_build_object('token', v_token, 'ref', r.ref, 'share_isp', coalesce(p_isp, false), 'share_location', coalesce(p_location, false));
end $$;

-- what a shared link shows: never the IP, never the hash, provider/location only if allowed
create or replace function public.st_speed_shared(p_token text)
returns json language plpgsql stable security definer set search_path = public as $$
declare r public.speedtest_results;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9]{12}$' then raise exception 'Result not found.' using errcode = 'P0404'; end if;
  select * into r from public.speedtest_results where share_token = p_token and status = 'completed';
  if r.id is null then raise exception 'Result not found.' using errcode = 'P0404'; end if;
  return json_build_object('ref', r.ref, 'created_at', r.created_at, 'finished_at', r.finished_at,
    'download_bps', r.download_bps, 'upload_bps', r.upload_bps, 'latency_ms', r.latency_ms, 'jitter_ms', r.jitter_ms,
    'loaded_down_ms', r.loaded_down_ms, 'loaded_up_ms', r.loaded_up_ms, 'packet_loss', r.packet_loss,
    'classification', r.classification, 'quality', r.quality, 'samples', r.samples, 'duration_ms', r.duration_ms, 'data_saver', r.data_saver,
    'server_name', r.server_name, 'server_city', r.server_city, 'server_country', r.server_country,
    'isp', case when r.share_isp then r.isp end, 'asn', case when r.share_isp then r.asn end,
    'country_code', case when r.share_location then r.country_code end, 'country', case when r.share_location then r.country end,
    'region', case when r.share_location then r.region end, 'city', case when r.share_location then r.city end,
    'share_isp', r.share_isp, 'share_location', r.share_location);
end $$;

-- ------------------------------------------------------------------ history (registered clients)
create or replace function public.st_speed_history(p_user uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'ref', ref, 'created_at', created_at, 'download_bps', download_bps, 'upload_bps', upload_bps,
      'latency_ms', latency_ms, 'jitter_ms', jitter_ms, 'loaded_down_ms', loaded_down_ms, 'loaded_up_ms', loaded_up_ms, 'packet_loss', packet_loss,
      'classification', classification, 'quality', quality, 'isp', isp, 'asn', asn, 'city', city, 'country_code', country_code, 'server_city', server_city,
      'share_token', share_token) order by created_at desc), '[]')
  from (select * from public.speedtest_results where user_id = p_user and status = 'completed' order by created_at desc limit 200) t;
$$;

create or replace function public.st_speed_history_delete(p_user uuid, p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_user is null then raise exception 'Please log in.' using errcode = 'P0401'; end if;
  delete from public.speedtest_results where user_id = p_user and (p_id is null or id = p_id);
  get diagnostics n = row_count;
  if p_id is not null and n = 0 then raise exception 'Test not found.' using errcode = 'P0404'; end if;
  return json_build_object('deleted', n);
end $$;

-- ------------------------------------------------------------------ server health
create or replace function public.st_speed_health_due(p_minutes int)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.speedtest_health where checked_at > now() - make_interval(mins => greatest(1, p_minutes)));
$$;
create or replace function public.st_speed_health_add(p_server text, p_ok boolean, p_status int, p_rtt double precision, p_colo text, p_error text)
returns void language sql security definer set search_path = public as $$
  insert into public.speedtest_health (server_id, ok, status, rtt_ms, colo, error) values (left(p_server, 40), p_ok, p_status, p_rtt, left(p_colo, 10), left(p_error, 200));
$$;

-- ------------------------------------------------------------------ maintenance (pg_cron, hourly)
create or replace function public.st_speed_maintain()
returns json language plpgsql security definer set search_path = public as $$
declare d int := greatest(7, coalesce((public.st_speed_cfg() ->> 'retention_days')::int, 180)); n_old int; n_hash int; n_stale int;
begin
  delete from public.speedtest_results where created_at < now() - make_interval(days => d); get diagnostics n_old = row_count;
  update public.speedtest_results set ip_hash = null where ip_hash is not null and created_at < now() - interval '48 hours'; get diagnostics n_hash = row_count;
  update public.speedtest_results set status = 'abandoned', finished_at = now() where status = 'running' and created_at < now() - interval '15 minutes'; get diagnostics n_stale = row_count;
  delete from public.speedtest_health where checked_at < now() - interval '30 days';
  return json_build_object('deleted', n_old, 'hashes_cleared', n_hash, 'abandoned', n_stale, 'retention_days', d);
end $$;

-- ------------------------------------------------------------------ superadmin
create or replace function public.st_speed_stats(p_from timestamptz, p_to timestamptz)
returns json language sql stable security definer set search_path = public as $$
  with t as (select * from public.speedtest_results where created_at >= p_from and created_at < p_to),
       c as (select * from t where status = 'completed'),
       k as (select 3 as min_group)   -- groups smaller than this are folded into "Other" so nobody can be singled out
  select json_build_object(
    'range', json_build_object('from', p_from, 'to', p_to),
    'totals', (select json_build_object('started', count(*), 'completed', count(*) filter (where status = 'completed'),
        'failed', count(*) filter (where status = 'failed'), 'cancelled', count(*) filter (where status = 'cancelled'),
        'abandoned', count(*) filter (where status = 'abandoned'), 'running', count(*) filter (where status = 'running'),
        'registered', count(*) filter (where user_id is not null), 'shared', count(*) filter (where share_token is not null),
        'data_saver', count(*) filter (where data_saver)) from t),
    'medians', (select json_build_object('download_bps', percentile_cont(0.5) within group (order by download_bps),
        'upload_bps', percentile_cont(0.5) within group (order by upload_bps), 'latency_ms', percentile_cont(0.5) within group (order by latency_ms),
        'jitter_ms', percentile_cont(0.5) within group (order by jitter_ms),
        'bloat_ms', percentile_cont(0.5) within group (order by greatest(coalesce(loaded_down_ms, 0), coalesce(loaded_up_ms, 0)) - latency_ms)) from c),
    'classes', (select json_object_agg(classification, n) from (select classification, count(*) n from c group by 1) x),
    'quality', (select json_object_agg(quality, n) from (select quality, count(*) n from c where quality is not null group by 1) x),
    'download_buckets', (select json_agg(json_build_object('label', label, 'n', n) order by o) from (
        select b.o, b.label, count(c.id) n from (values (1, '< 1', 0, 1), (2, '1–5', 1, 5), (3, '5–10', 5, 10), (4, '10–25', 10, 25), (5, '25–50', 25, 50),
          (6, '50–100', 50, 100), (7, '100–300', 100, 300), (8, '300–1000', 300, 1000), (9, '1000+', 1000, 1e9)) b(o, label, lo, hi)
        left join c on c.download_bps / 1e6 >= b.lo and c.download_bps / 1e6 < b.hi group by b.o, b.label) x),
    'upload_buckets', (select json_agg(json_build_object('label', label, 'n', n) order by o) from (
        select b.o, b.label, count(c.id) n from (values (1, '< 1', 0, 1), (2, '1–5', 1, 5), (3, '5–10', 5, 10), (4, '10–25', 10, 25), (5, '25–50', 25, 50),
          (6, '50–100', 50, 100), (7, '100+', 100, 1e9)) b(o, label, lo, hi)
        left join c on c.upload_bps / 1e6 >= b.lo and c.upload_bps / 1e6 < b.hi group by b.o, b.label) x),
    'latency_buckets', (select json_agg(json_build_object('label', label, 'n', n) order by o) from (
        select b.o, b.label, count(c.id) n from (values (1, '< 20 ms', 0, 20), (2, '20–50', 20, 50), (3, '50–100', 50, 100), (4, '100–200', 100, 200), (5, '200+', 200, 1e9)) b(o, label, lo, hi)
        left join c on c.latency_ms >= b.lo and c.latency_ms < b.hi group by b.o, b.label) x),
    'isps', (select coalesce(json_agg(json_build_object('isp', g, 'tests', n, 'median_down_bps', md, 'median_up_bps', mu, 'median_latency_ms', ml) order by n desc), '[]') from (
        select g, count(*) n, percentile_cont(0.5) within group (order by download_bps) md, percentile_cont(0.5) within group (order by upload_bps) mu,
          percentile_cont(0.5) within group (order by latency_ms) ml
        from (select c.*, case when count(*) over (partition by coalesce(c.isp, 'Provider unavailable')) >= (select min_group from k)
                then coalesce(c.isp, 'Provider unavailable') else 'Other providers' end g from c) z group by g) x),
    'countries', (select coalesce(json_agg(json_build_object('country_code', cc, 'country', g, 'tests', n, 'median_down_bps', md) order by n desc), '[]') from (
        select g, max(cc) cc, count(*) n, percentile_cont(0.5) within group (order by download_bps) md
        from (select c.*, case when count(*) over (partition by coalesce(c.country, 'Unknown')) >= (select min_group from k) then coalesce(c.country, 'Unknown') else 'Other countries' end g,
                case when count(*) over (partition by coalesce(c.country, 'Unknown')) >= (select min_group from k) then c.country_code end cc from c) z group by g) x),
    'errors', (select coalesce(json_agg(json_build_object('code', error_code, 'n', n) order by n desc), '[]') from (select error_code, count(*) n from t where status = 'failed' group by 1) x),
    'daily', (select coalesce(json_agg(json_build_object('day', d, 'started', s, 'completed', cpl, 'median_down_bps', md) order by d), '[]') from (
        select date_trunc('day', created_at)::date d, count(*) s, count(*) filter (where status = 'completed') cpl,
          percentile_cont(0.5) within group (order by download_bps) filter (where status = 'completed') md from t group by 1) x),
    'devices', (select json_object_agg(coalesce(device, 'unknown'), n) from (select device, count(*) n from t group by 1) x),
    'ip_versions', (select json_object_agg(coalesce('IPv' || ip_version, 'unknown'), n) from (select ip_version, count(*) n from c group by 1) x),
    'vpn', (select json_object_agg(coalesce(vpn::text, 'unknown'), n) from (select vpn, count(*) n from c group by 1) x),
    'resources', json_build_object('rows_total', (select count(*) from public.speedtest_results),
        'table_bytes', pg_total_relation_size('public.speedtest_results'),
        'bytes_down', (select coalesce(sum(bytes_down), 0) from t), 'bytes_up', (select coalesce(sum(bytes_up), 0) from t),
        'avg_duration_ms', (select avg(duration_ms) from c), 'api_calls_est', (select count(*) * 2 + count(*) filter (where share_token is not null) from t)),
    'health', (select coalesce(json_agg(json_build_object('at', checked_at, 'server', server_id, 'ok', ok, 'status', status, 'rtt_ms', rtt_ms, 'colo', colo, 'error', error) order by checked_at desc), '[]')
        from (select * from public.speedtest_health order by checked_at desc limit 48) h),
    'health_24h', (select json_build_object('checks', count(*), 'ok', count(*) filter (where ok), 'avg_rtt_ms', avg(rtt_ms) filter (where ok))
        from public.speedtest_health where checked_at > now() - interval '24 hours'),
    'config', public.st_speed_cfg()
  );
$$;

-- anonymised CSV rows: day only, no IP hash, no user, no share token, groups not identifying a person
create or replace function public.st_speed_export(p_from timestamptz, p_to timestamptz)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('date', to_char(created_at at time zone 'utc', 'YYYY-MM-DD'), 'status', status, 'error_code', error_code,
      'download_mbps', round((download_bps / 1e6)::numeric, 2), 'upload_mbps', round((upload_bps / 1e6)::numeric, 2),
      'ping_ms', round(latency_ms::numeric, 1), 'jitter_ms', round(jitter_ms::numeric, 1), 'loaded_down_ms', round(loaded_down_ms::numeric, 1),
      'loaded_up_ms', round(loaded_up_ms::numeric, 1), 'packet_loss_pct', round((packet_loss * 100)::numeric, 2), 'classification', classification, 'quality', quality,
      'isp', isp, 'asn', asn, 'country', country_code, 'ip_version', ip_version, 'device', device, 'server', server_city, 'data_saver', data_saver)
      order by created_at), '[]')
  from public.speedtest_results where created_at >= p_from and created_at < p_to;
$$;

create or replace function public.st_speed_settings_set(p_actor uuid, p_value jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old jsonb := public.st_speed_cfg(); v_new jsonb;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'object' or length(p_value::text) > 20000 then raise exception 'Invalid settings.' using errcode = '22023'; end if;
  v_new := v_old || p_value;
  insert into public.platform_settings (key, value, is_public, updated_at, updated_by) values ('speedtest_config', v_new, true, now(), p_actor)
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = p_actor;
  perform public.st_audit(p_actor, 'speedtest.settings', 'setting', 'speedtest_config', v_old, v_new, p_ip, p_ua);
  return json_build_object('config', v_new);
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'st\_speed\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- hourly maintenance: retention, erase rate-limit hashes after 48 h, close abandoned tests
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname in ('st-speed-maintain', 'st-speed-health');
select cron.schedule('st-speed-maintain', '41 * * * *', $job$ select public.st_speed_maintain(); $job$);
-- test server health probe every 10 minutes (the Edge Function throttles itself to one probe per 5 minutes)
select cron.schedule('st-speed-health', '3-59/10 * * * *', $job$
  select net.http_post(url := 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/speedtest',
    headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "health"}'::jsonb, timeout_milliseconds := 20000);
$job$);

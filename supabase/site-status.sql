-- SocialTush Website Status Checker: public history of which websites are online or offline (26 Dec 2026).
--  * Every check a visitor runs is recorded (domain name only, never the path) together with our server's own check of it,
--    and the latest results are shown to every visitor ("Recently checked").
--  * A list of popular websites is checked every 10 minutes by the site-status Edge Function ("Popular websites right now").
-- Browsers cannot read or write these tables; everything goes through the Edge Function. Run in Supabase -> SQL Editor.

create table if not exists public.site_status_checks (
  id          bigserial primary key,
  host        text not null check (char_length(host) between 3 and 253),
  source      text not null check (source in ('visitor', 'scan')),
  ok          boolean not null,
  code        int,
  ms          int,
  error       text check (error is null or char_length(error) <= 60),
  world_up    int,
  world_total int,
  ip_hash     text,
  checked_at  timestamptz not null default now()
);
create index if not exists site_status_checks_host_idx on public.site_status_checks (host, checked_at desc);
create index if not exists site_status_checks_src_idx on public.site_status_checks (source, checked_at desc);
create index if not exists site_status_checks_ip_idx on public.site_status_checks (ip_hash, checked_at desc) where ip_hash is not null;

create table if not exists public.site_status_watch (
  host   text primary key,
  label  text not null,
  sort   int not null default 100,
  active boolean not null default true
);
-- domains an administrator removed from the public list (they are still checked, just not shown under "Recently checked")
create table if not exists public.site_status_hidden (host text primary key, hidden_at timestamptz not null default now());

alter table public.site_status_checks enable row level security;
alter table public.site_status_watch enable row level security;
alter table public.site_status_hidden enable row level security;
revoke all on public.site_status_checks, public.site_status_watch, public.site_status_hidden from public, anon, authenticated;
grant select, insert, update, delete on public.site_status_checks, public.site_status_watch, public.site_status_hidden to service_role;
grant usage, select on sequence public.site_status_checks_id_seq to service_role;

insert into public.site_status_watch (host, label, sort) values
  ('google.com', 'Google', 1), ('youtube.com', 'YouTube', 2), ('facebook.com', 'Facebook', 3), ('instagram.com', 'Instagram', 4),
  ('whatsapp.com', 'WhatsApp', 5), ('x.com', 'X (Twitter)', 6), ('tiktok.com', 'TikTok', 7), ('chatgpt.com', 'ChatGPT', 8),
  ('claude.ai', 'Claude', 9), ('wikipedia.org', 'Wikipedia', 10), ('amazon.com', 'Amazon', 11), ('netflix.com', 'Netflix', 12),
  ('github.com', 'GitHub', 13), ('linkedin.com', 'LinkedIn', 14), ('reddit.com', 'Reddit', 15), ('microsoft.com', 'Microsoft', 16),
  ('apple.com', 'Apple', 17), ('cloudflare.com', 'Cloudflare', 18), ('zoom.us', 'Zoom', 19), ('paypal.com', 'PayPal', 20),
  ('safaricom.co.ke', 'Safaricom', 21), ('nation.africa', 'Nation Africa', 22), ('telegram.org', 'Telegram', 23), ('socialtush.com', 'SocialTush', 24)
on conflict (host) do nothing;

-- the last check of a host by our server in the last p_seconds (reused instead of checking again)
create or replace function public.st_ss_recent(p_host text, p_seconds int)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('ok', ok, 'code', code, 'ms', ms, 'error', error, 'checked_at', checked_at)
  from public.site_status_checks where host = p_host and checked_at > now() - make_interval(secs => p_seconds)
  order by checked_at desc limit 1;
$$;

-- record one check. Visitors: at most 30 recorded checks per connection per hour (the rest are checked but not listed).
create or replace function public.st_ss_record(p_host text, p_source text, p_ok boolean, p_code int, p_ms int, p_error text,
  p_world_up int, p_world_total int, p_ip_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_host !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$' then raise exception 'Invalid host.' using errcode = '22023'; end if;
  if p_source = 'visitor' and p_ip_hash is not null
     and (select count(*) from public.site_status_checks where ip_hash = p_ip_hash and checked_at > now() - interval '1 hour') >= 30 then
    return false;
  end if;
  if p_world_total is not null and (p_world_total < 1 or p_world_total > 40 or p_world_up < 0 or p_world_up > p_world_total) then
    p_world_up := null; p_world_total := null;
  end if;
  insert into public.site_status_checks (host, source, ok, code, ms, error, world_up, world_total, ip_hash)
  values (p_host, p_source, p_ok, p_code, least(greatest(p_ms, 0), 60000), left(p_error, 60), p_world_up, p_world_total, p_ip_hash);
  if random() < 0.02 then
    delete from public.site_status_checks where checked_at < now() - interval '30 days';
    update public.site_status_checks set ip_hash = null where ip_hash is not null and checked_at < now() - interval '2 days';
  end if;
  return true;
end $$;

-- when the popular list was last scanned (the function scans at most every 8 minutes)
create or replace function public.st_ss_last_scan()
returns timestamptz language sql stable security definer set search_path = public as $$
  select max(checked_at) from public.site_status_checks where source = 'scan';
$$;

create or replace function public.st_ss_watch()
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(host order by sort), '[]'::json) from public.site_status_watch where active;
$$;

-- what every visitor sees
create or replace function public.st_ss_board()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'popular', (
      select coalesce(json_agg(x order by x.sort), '[]'::json) from (
        select w.host, w.label, w.sort, l.ok, l.code, l.ms, l.error, l.checked_at,
          (select round(100.0 * count(*) filter (where c.ok) / nullif(count(*), 0), 1) from public.site_status_checks c
             where c.host = w.host and c.checked_at > now() - interval '24 hours') as uptime_24h,
          (select coalesce(json_agg(h.ok order by h.checked_at), '[]'::json) from (
             select c.ok, c.checked_at from public.site_status_checks c where c.host = w.host and c.checked_at > now() - interval '24 hours'
             order by c.checked_at desc limit 30) h) as history
        from public.site_status_watch w
        left join lateral (select * from public.site_status_checks c where c.host = w.host order by c.checked_at desc limit 1) l on true
        where w.active) x),
    'recent', (
      select coalesce(json_agg(r order by r.checked_at desc), '[]'::json) from (select * from (
        select distinct on (c.host) c.host, c.ok, c.code, c.ms, c.error, c.world_up, c.world_total, c.checked_at,
          (select count(*) from public.site_status_checks c2 where c2.host = c.host and c2.source = 'visitor' and c2.checked_at > now() - interval '7 days') as checks_7d
        from public.site_status_checks c
        where c.source = 'visitor' and c.checked_at > now() - interval '7 days'
          and not exists (select 1 from public.site_status_hidden hd where hd.host = c.host)
        order by c.host, c.checked_at desc) d
      order by d.checked_at desc limit 24) r),
    'stats', (
      select json_build_object('checks_24h', count(*), 'offline_24h', count(distinct host) filter (where not ok))
      from public.site_status_checks where source = 'visitor' and checked_at > now() - interval '24 hours'),
    'generated_at', now());
$$;

revoke all on function public.st_ss_recent(text, int), public.st_ss_record(text, text, boolean, int, int, text, int, int, text),
  public.st_ss_last_scan(), public.st_ss_watch(), public.st_ss_board() from public, anon, authenticated;
grant execute on function public.st_ss_recent(text, int), public.st_ss_record(text, text, boolean, int, int, text, int, int, text),
  public.st_ss_last_scan(), public.st_ss_watch(), public.st_ss_board() to service_role;

-- popular websites: checked every 10 minutes
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'st-site-status-scan';
select cron.schedule('st-site-status-scan', '*/10 * * * *', $job$
  select net.http_post(url := 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/site-status',
    headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"action": "scan"}'::jsonb, timeout_milliseconds := 30000);
$job$);

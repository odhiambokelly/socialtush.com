-- SocialTush file converter: anonymous usage statistics.
-- Run this once in Supabase (Dashboard -> SQL Editor -> New query -> paste -> Run).
-- Then add yourself as an administrator (see the last statement) and open /admin/converter-stats.
--
-- Privacy: only the format pair, success/failure, duration, a size range and a short error text are stored.
-- No file names, no file contents, no IP addresses, no user ids.

create table if not exists public.converter_events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  from_fmt    text not null check (from_fmt ~ '^[a-z0-9]{1,8}$'),
  to_fmt      text not null check (to_fmt ~ '^[a-z0-9-]{1,12}$'),
  ok          boolean not null,
  ms          integer check (ms >= 0 and ms < 86400000),
  size_bucket text check (size_bucket in ('<1MB', '1-10MB', '10-100MB', '>100MB')),
  error       text check (char_length(error) <= 120)
);
create index if not exists converter_events_created_idx on public.converter_events (created_at desc);

alter table public.converter_events enable row level security;

-- Anyone (the public converter page) may add an event; nobody may read, change or delete rows directly.
drop policy if exists "Anyone can log a conversion" on public.converter_events;
create policy "Anyone can log a conversion" on public.converter_events
  for insert to anon, authenticated with check (true);
grant insert on public.converter_events to anon, authenticated;

-- Administrators: signed-in users listed here can see the statistics.
create table if not exists public.converter_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.converter_admins enable row level security;   -- no policies: not readable from the browser

-- Aggregated statistics for administrators only.
create or replace function public.converter_stats(days integer default 7)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(days, 3650)));
  result json;
begin
  if not exists (select 1 from public.converter_admins a where a.user_id = auth.uid()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select json_build_object(
    'total',    (select count(*) from converter_events where created_at >= since),
    'ok',       (select count(*) from converter_events where created_at >= since and ok),
    'failed',   (select count(*) from converter_events where created_at >= since and not ok),
    'routes',   (select coalesce(json_agg(r), '[]') from (
                   select from_fmt, to_fmt, count(*) as n, count(*) filter (where ok) as ok,
                          round(avg(ms) filter (where ok)) as avg_ms
                   from converter_events where created_at >= since
                   group by from_fmt, to_fmt order by n desc limit 100) r),
    'errors',   (select coalesce(json_agg(r), '[]') from (
                   select from_fmt, to_fmt, error, count(*) as n
                   from converter_events where created_at >= since and not ok
                   group by from_fmt, to_fmt, error order by n desc limit 50) r),
    'sizes',    (select coalesce(json_agg(r), '[]') from (
                   select size_bucket, count(*) as n from converter_events where created_at >= since group by size_bucket order by n desc) r),
    'per_day',  (select coalesce(json_agg(r), '[]') from (
                   select date_trunc('day', created_at)::date as day, count(*) as n, count(*) filter (where ok) as ok
                   from converter_events where created_at >= since group by 1 order by 1) r)
  ) into result;
  return result;
end;
$$;
revoke all on function public.converter_stats(integer) from public, anon;
grant execute on function public.converter_stats(integer) to authenticated;

-- Make yourself an administrator: replace the e-mail address with the one you log in with on socialtush.com.
-- insert into public.converter_admins (user_id) select id from auth.users where email = 'YOUR-LOGIN-EMAIL@example.com';

-- Newer Supabase projects do not grant new tables to the service role automatically.
grant select, insert, update, delete on public.converter_events, public.converter_admins to service_role;

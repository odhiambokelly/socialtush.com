-- SocialTush website monitoring.
-- Run once in Supabase -> SQL Editor -> New query -> paste -> Run. Safe to run again.
-- Needs the "seo-monitor" Edge Function (supabase/functions/seo-monitor/index.ts) deployed first.
--
-- Users can only see their own monitors and can only change url, label, frequency and paused.
-- Everything the checker writes (snapshot, run times, errors) is written by the Edge Function
-- with the service role, so users cannot fake results or skip the daily/weekly interval.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ---------- monitors ----------
create table if not exists public.seo_monitors (
  id            bigint generated always as identity primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  url           text not null check (char_length(url) between 10 and 2048 and url ~* '^https?://[a-z0-9.-]+(:[0-9]+)?(/[^[:space:]]*)?$'),
  label         text check (label is null or char_length(label) <= 80),
  frequency     text not null default 'daily' check (frequency in ('daily', 'weekly')),
  paused        boolean not null default false,
  next_run_at   timestamptz not null default now(),
  last_run_at   timestamptz,
  last_ok_at    timestamptz,
  last_error    text check (last_error is null or char_length(last_error) <= 300),
  last_email_at timestamptz,
  snapshot      jsonb check (snapshot is null or pg_column_size(snapshot) <= 16384),
  unique (user_id, url)
);
create index if not exists seo_monitors_due_idx on public.seo_monitors (next_run_at) where not paused;

-- ---------- what changed, run by run ----------
create table if not exists public.seo_monitor_events (
  id          bigint generated always as identity primary key,
  monitor_id  bigint not null references public.seo_monitors (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  kind        text not null check (kind in ('baseline', 'change', 'test')),
  changes     jsonb not null default '[]'::jsonb check (pg_column_size(changes) <= 16384),
  emailed     boolean not null default false
);
create index if not exists seo_monitor_events_idx on public.seo_monitor_events (monitor_id, created_at desc);

-- ---------- Row Level Security ----------
alter table public.seo_monitors enable row level security;
alter table public.seo_monitor_events enable row level security;

drop policy if exists "Own monitors: read"   on public.seo_monitors;
drop policy if exists "Own monitors: add"    on public.seo_monitors;
drop policy if exists "Own monitors: change" on public.seo_monitors;
drop policy if exists "Own monitors: delete" on public.seo_monitors;
create policy "Own monitors: read"   on public.seo_monitors for select to authenticated using (user_id = (select auth.uid()));
create policy "Own monitors: add"    on public.seo_monitors for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Own monitors: change" on public.seo_monitors for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own monitors: delete" on public.seo_monitors for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Own monitor events: read" on public.seo_monitor_events;
create policy "Own monitor events: read" on public.seo_monitor_events for select to authenticated using (user_id = (select auth.uid()));

-- column-level grants: users may only write url/label/frequency (insert) and label/frequency/paused (update)
revoke all on public.seo_monitors, public.seo_monitor_events from anon, authenticated;
grant select on public.seo_monitors, public.seo_monitor_events to authenticated;
grant insert (url, label, frequency) on public.seo_monitors to authenticated;
grant update (label, frequency, paused) on public.seo_monitors to authenticated;
grant delete on public.seo_monitors to authenticated;

-- ---------- at most 5 monitors per user; keep the last 60 events per monitor ----------
create or replace function public.st_monitor_limits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'seo_monitors' then
    if (select count(*) from public.seo_monitors where user_id = new.user_id) >= 5 then
      raise exception 'You can monitor up to 5 pages. Delete one to add another.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  delete from public.seo_monitor_events where monitor_id = new.monitor_id and id not in
    (select id from public.seo_monitor_events where monitor_id = new.monitor_id order by created_at desc limit 60);
  return null;
end $$;
revoke execute on function public.st_monitor_limits() from public, anon, authenticated;

drop trigger if exists st_monitor_cap on public.seo_monitors;
create trigger st_monitor_cap before insert on public.seo_monitors for each row execute function public.st_monitor_limits();
drop trigger if exists st_monitor_events_trim on public.seo_monitor_events;
create trigger st_monitor_events_trim after insert on public.seo_monitor_events for each row execute function public.st_monitor_limits();

-- ---------- the checker claims due monitors (service role only) ----------
-- Moves next_run_at forward inside the same statement, so two runs never check the same monitor.
create or replace function public.st_claim_due_monitors(max_rows integer default 15)
returns setof public.seo_monitors
language sql security definer set search_path = public as $$
  with due as (
    select id from public.seo_monitors
    where not paused and next_run_at <= now()
    order by next_run_at
    limit least(greatest(coalesce(max_rows, 15), 1), 25)
    for update skip locked
  )
  update public.seo_monitors m
     set next_run_at = now() + case when m.frequency = 'weekly' then interval '7 days' else interval '1 day' end,
         last_run_at = now()
    from due
   where m.id = due.id
  returning m.*;
$$;
revoke execute on function public.st_claim_due_monitors(integer) from public, anon, authenticated;
grant execute on function public.st_claim_due_monitors(integer) to service_role;

-- ---------- run the checker every 10 minutes ----------
-- It only checks monitors that are due (daily or weekly), at most 15 per run.
select cron.unschedule(jobid) from cron.job where jobname = 'st-seo-monitor';
select cron.schedule('st-seo-monitor', '*/10 * * * *', $job$
  select net.http_post(
    url := 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/seo-monitor',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "run"}'::jsonb,
    timeout_milliseconds := 10000
  );
$job$);

-- The seo-monitor Edge Function uses the service role. Newer Supabase projects do not grant new tables to it automatically.
grant select, insert, update, delete on public.seo_monitors, public.seo_monitor_events to service_role;

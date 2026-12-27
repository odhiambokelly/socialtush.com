-- SocialTush AI Ad Studio: configuration, versioned platform rules and anonymous usage counters.
-- Run once in Supabase (Dashboard -> SQL Editor -> New query -> paste -> Run). Safe to run again.
--
-- Privacy: no business information, ad text, file or URL is stored. usage events hold only the feature used,
-- success/failure, duration, model name, device class (gpu/cpu) and a short error text.

create table if not exists public.adstudio_config (
  id          smallint primary key default 1 check (id = 1),
  enabled     boolean not null default true,
  settings    jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
insert into public.adstudio_config (id, settings) values (1, jsonb_build_object(
  'models', jsonb_build_object(
    'gpu', jsonb_build_object('id', 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', 'file', 'qwen2.5-1.5b-instruct-q4_k_m.gguf', 'label', 'Qwen2.5 1.5B Instruct', 'mb', 1117),
    'cpu', jsonb_build_object('id', 'bartowski/Qwen2.5-0.5B-Instruct-GGUF', 'file', 'Qwen2.5-0.5B-Instruct-Q4_0.gguf', 'label', 'Qwen2.5 0.5B Instruct (light)', 'mb', 353),
    'quality', jsonb_build_object('id', 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', 'file', 'qwen2.5-1.5b-instruct-q4_k_m.gguf', 'label', 'Qwen2.5 1.5B Instruct', 'mb', 1117)),
  'image_generation', false,
  'limits', jsonb_build_object('max_platforms', 12, 'max_description', 3000, 'max_calendar_days', 90, 'analyses_per_hour', 20),
  'languages', jsonb_build_array('English', 'Swahili', 'French', 'Spanish', 'Portuguese', 'Arabic', 'German'),
  'platforms', jsonb_build_array('facebook','instagram','google','tiktok','youtube','linkedin','x','pinterest','snapchat','threads','whatsapp','telegram')
)) on conflict (id) do nothing;

-- Versioned rule sets: the newest active row overrides the rules built into the page.
create table if not exists public.adstudio_rules (
  version     text primary key check (version ~ '^[0-9A-Za-z.\-]{3,30}$'),
  rules       jsonb not null,
  notes       text check (char_length(notes) <= 2000),
  active      boolean not null default false,
  created_at  timestamptz not null default now(),
  created_by  uuid
);

create table if not exists public.adstudio_events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  feature     text not null check (feature ~ '^[a-z_]{2,30}$'),
  ok          boolean not null,
  ms          integer check (ms >= 0 and ms < 3600000),
  model       text check (char_length(model) <= 80),
  device      text check (device in ('gpu', 'cpu', 'server', 'none')),
  error       text check (char_length(error) <= 160)
);
create index if not exists adstudio_events_created_idx on public.adstudio_events (created_at desc);

alter table public.adstudio_config enable row level security;
alter table public.adstudio_rules  enable row level security;
alter table public.adstudio_events enable row level security;
-- No browser policies: everything goes through the adstudio Edge Function with the service role.
grant select, insert, update, delete on public.adstudio_config, public.adstudio_rules, public.adstudio_events to service_role;
grant usage, select on sequence public.adstudio_events_id_seq to service_role;

-- Statistics for the admin page (called by the Edge Function after it has checked the caller's role).
create or replace function public.st_adstudio_stats(p_days integer default 7)
returns json language sql security definer set search_path = public as $$
  with e as (select * from adstudio_events where created_at >= now() - make_interval(days => greatest(1, least(p_days, 365))))
  select json_build_object(
    'days', p_days,
    'total', (select count(*) from e),
    'ok', (select count(*) from e where ok),
    'failed', (select count(*) from e where not ok),
    'features', (select coalesce(json_agg(r order by r.n desc), '[]') from (select feature, count(*) n, count(*) filter (where ok) ok, round(avg(ms) filter (where ok)) avg_ms from e group by feature) r),
    'devices', (select coalesce(json_agg(r), '[]') from (select device, model, count(*) n, round(avg(ms) filter (where ok)) avg_ms from e group by device, model order by 3 desc) r),
    'errors', (select coalesce(json_agg(r), '[]') from (select feature, error, count(*) n, max(created_at) last_at from e where not ok group by feature, error order by n desc limit 50) r),
    'per_day', (select coalesce(json_agg(r order by r.day), '[]') from (select date_trunc('day', created_at)::date as day, count(*) n, count(*) filter (where not ok) failed from e group by 1) r),
    'last_hour', (select count(*) from adstudio_events where created_at >= now() - interval '1 hour'),
    'table_mb', round(pg_total_relation_size('public.adstudio_events') / 1048576.0, 2)
  );
$$;
revoke all on function public.st_adstudio_stats(integer) from public, anon, authenticated;
grant execute on function public.st_adstudio_stats(integer) to service_role;

-- Keep 180 days of anonymous counters.
create or replace function public.st_adstudio_prune() returns void language sql security definer set search_path = public as $$
  delete from adstudio_events where created_at < now() - interval '180 days';
$$;
grant execute on function public.st_adstudio_prune() to service_role;

-- 2026-12-26: models moved from ONNX (needed ~4x their size in memory) to official GGUF files run with llama.cpp.
update public.adstudio_config set settings = jsonb_set(settings, '{models}', jsonb_build_object(
    'gpu', jsonb_build_object('id', 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', 'file', 'qwen2.5-1.5b-instruct-q4_k_m.gguf', 'label', 'Qwen2.5 1.5B Instruct', 'mb', 1117),
    'cpu', jsonb_build_object('id', 'bartowski/Qwen2.5-0.5B-Instruct-GGUF', 'file', 'Qwen2.5-0.5B-Instruct-Q4_0.gguf', 'label', 'Qwen2.5 0.5B Instruct (light)', 'mb', 353),
    'quality', jsonb_build_object('id', 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', 'file', 'qwen2.5-1.5b-instruct-q4_k_m.gguf', 'label', 'Qwen2.5 1.5B Instruct', 'mb', 1117)))
where id = 1 and settings->'models'->'cpu'->>'id' like 'onnx-community/%';

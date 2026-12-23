-- SocialTush dashboard: saved SEO audits and keyword lists for each logged-in user.
-- Run once in Supabase -> SQL Editor -> New query -> paste -> Run. Safe to run again.
-- Every user can only see, add and delete their OWN rows (Row Level Security).

-- ---------- SEO audits (a short summary of each audit, not the full crawl) ----------
create table if not exists public.seo_audits (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  site       text not null check (char_length(site) between 3 and 253),
  url        text not null check (char_length(url) <= 2048),
  score      smallint not null check (score between 0 and 100),
  pages      integer not null default 0 check (pages >= 0),
  errors     integer not null default 0 check (errors >= 0),
  warnings   integer not null default 0 check (warnings >= 0),
  notices    integer not null default 0 check (notices >= 0),
  summary    jsonb not null default '{}'::jsonb check (pg_column_size(summary) <= 65536)
);
create index if not exists seo_audits_user_site_idx on public.seo_audits (user_id, site, created_at desc);

-- ---------- saved keyword research lists ----------
create table if not exists public.seo_keyword_lists (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  seed       text not null check (char_length(seed) between 1 and 80),
  country    text check (country is null or char_length(country) <= 2),
  language   text check (language is null or char_length(language) <= 5),
  total      integer not null default 0 check (total >= 0),
  keywords   jsonb not null default '[]'::jsonb check (pg_column_size(keywords) <= 131072)
);
create index if not exists seo_keyword_lists_user_idx on public.seo_keyword_lists (user_id, created_at desc);

-- ---------- Row Level Security: owner only ----------
alter table public.seo_audits enable row level security;
alter table public.seo_keyword_lists enable row level security;

drop policy if exists "Own audits: read"   on public.seo_audits;
drop policy if exists "Own audits: add"    on public.seo_audits;
drop policy if exists "Own audits: delete" on public.seo_audits;
create policy "Own audits: read"   on public.seo_audits for select to authenticated using (user_id = (select auth.uid()));
create policy "Own audits: add"    on public.seo_audits for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Own audits: delete" on public.seo_audits for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Own keyword lists: read"   on public.seo_keyword_lists;
drop policy if exists "Own keyword lists: add"    on public.seo_keyword_lists;
drop policy if exists "Own keyword lists: delete" on public.seo_keyword_lists;
create policy "Own keyword lists: read"   on public.seo_keyword_lists for select to authenticated using (user_id = (select auth.uid()));
create policy "Own keyword lists: add"    on public.seo_keyword_lists for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Own keyword lists: delete" on public.seo_keyword_lists for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.seo_audits, public.seo_keyword_lists from anon, authenticated;
grant select, insert, delete on public.seo_audits, public.seo_keyword_lists to authenticated;

-- ---------- keep storage small: 300 audits and 50 keyword lists per user ----------
create or replace function public.st_trim_user_rows() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'seo_audits' then
    delete from public.seo_audits where user_id = new.user_id and id not in
      (select id from public.seo_audits where user_id = new.user_id order by created_at desc limit 300);
  else
    delete from public.seo_keyword_lists where user_id = new.user_id and id not in
      (select id from public.seo_keyword_lists where user_id = new.user_id order by created_at desc limit 50);
  end if;
  return null;
end $$;
revoke all on function public.st_trim_user_rows() from public, anon, authenticated;

drop trigger if exists st_trim_audits on public.seo_audits;
create trigger st_trim_audits after insert on public.seo_audits for each row execute function public.st_trim_user_rows();
drop trigger if exists st_trim_keywords on public.seo_keyword_lists;
create trigger st_trim_keywords after insert on public.seo_keyword_lists for each row execute function public.st_trim_user_rows();

-- Newer Supabase projects do not grant new tables to the service role automatically.
grant select, insert, update, delete on public.seo_audits, public.seo_keyword_lists to service_role;

-- SocialTush /seo: each logged-in person's own saved SEO work
-- (saved keywords, rank tracking, AI answer checks and portfolios), one row per kind.
-- Run once in Supabase -> SQL Editor -> New query -> paste -> Run. Safe to run again. It changes no existing table.

create table if not exists public.seo_saved (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('favs', 'ranks', 'aichecks', 'folios')),
  data       jsonb not null check (octet_length(data::text) <= 4000000),
  rev        bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

-- the database, not the browser, counts versions and sets the time
create or replace function public.st_seo_saved_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.rev := old.rev + 1; else new.rev := 1; end if;
  return new;
end $$;
revoke all on function public.st_seo_saved_stamp() from public, anon, authenticated;
drop trigger if exists st_seo_saved_stamp on public.seo_saved;
create trigger st_seo_saved_stamp before insert or update on public.seo_saved for each row execute function public.st_seo_saved_stamp();

-- owner only
alter table public.seo_saved enable row level security;
drop policy if exists "Own SEO work: read"   on public.seo_saved;
drop policy if exists "Own SEO work: add"    on public.seo_saved;
drop policy if exists "Own SEO work: change" on public.seo_saved;
create policy "Own SEO work: read"   on public.seo_saved for select to authenticated using (user_id = (select auth.uid()));
create policy "Own SEO work: add"    on public.seo_saved for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Own SEO work: change" on public.seo_saved for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- suspended accounts lose access, as on the other tables
do $$ begin
  if to_regprocedure('public.st_is_active(uuid)') is not null then
    drop policy if exists "Active accounts only" on public.seo_saved;
    create policy "Active accounts only" on public.seo_saved as restrictive for all to authenticated using (public.st_is_active()) with check (public.st_is_active());
  end if;
end $$;

revoke all on public.seo_saved from anon, authenticated;
grant select on public.seo_saved to authenticated;
grant insert (kind, data) on public.seo_saved to authenticated;
grant update (data) on public.seo_saved to authenticated;
grant select, insert, update, delete on public.seo_saved to service_role;
notify pgrst, 'reload schema';

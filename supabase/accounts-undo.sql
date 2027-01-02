-- Emergency switch for accounts.sql: puts the login check back to what it was (supabase/admin.sql).
-- Run only if customers or admins suddenly cannot see their own data after accounts.sql. It deletes nothing.
create or replace function public.st_is_active(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'active' from public.profiles where id = uid), true);
$$;

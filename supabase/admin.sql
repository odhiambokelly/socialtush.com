-- SocialTush Superadmin Control Centre: roles, client profiles, plans, subscriptions, payments,
-- notifications, settings and an immutable audit log.
-- Run once in Supabase -> SQL Editor -> New query -> paste -> Run. Safe to run again.
-- Adds tables and columns only: no existing user, request or tool record is changed or removed.
--
-- Security model
--   * The website never writes these tables directly. Every admin action goes through the
--     admin-api Edge Function, which checks the caller's role and calls the st_admin_* functions
--     below with the service role. Each function changes data AND writes the audit entry in one
--     transaction.
--   * No API key (not even the service role) can create, demote or delete the superadmin.
--   * Audit log entries and payment records can never be edited or deleted. A payment's status
--     can only change through st_admin_payment_correct, which records who, why and when.
--   * A suspended or deleted account loses access to its data through restrictive RLS policies,
--     even with an access token issued before the suspension.
--
-- After running this file, make the owner the superadmin once (the login email is kept out of this file):
--   insert into public.admin_roles (user_id, role)
--   select id, 'superadmin' from auth.users where lower(email) = lower('OWNER-LOGIN-EMAIL')
--   on conflict (user_id) do update set role = 'superadmin';

create extension if not exists pgcrypto;

-- =====================================================================================
-- 1. Roles
-- =====================================================================================
create table if not exists public.admin_roles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null check (role in ('superadmin', 'admin')),
  granted_at timestamptz not null default now(),
  granted_by uuid
);
alter table public.admin_roles enable row level security;
revoke all on public.admin_roles from anon, authenticated;

-- True when the request comes through the Supabase API (PostgREST / Edge Functions / Auth) rather than
-- the SQL editor or the database owner.
create or replace function public.st_via_api() returns boolean
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> ''
      or session_user in ('authenticator', 'authenticated', 'anon', 'service_role', 'supabase_auth_admin');
$$;

create or replace function public.st_protect_superadmin() returns trigger
language plpgsql as $$
begin
  if public.st_via_api() then
    if tg_op = 'INSERT' and new.role = 'superadmin' then
      raise exception 'The superadmin role can only be granted by the database owner.' using errcode = '42501';
    elsif tg_op = 'UPDATE' and (old.role = 'superadmin' or new.role = 'superadmin') then
      raise exception 'The superadmin role cannot be changed through the API.' using errcode = '42501';
    elsif tg_op = 'DELETE' and old.role = 'superadmin' then
      raise exception 'The superadmin cannot be removed through the API.' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists st_protect_superadmin on public.admin_roles;
create trigger st_protect_superadmin before insert or update or delete on public.admin_roles
  for each row execute function public.st_protect_superadmin();

create or replace function public.st_role(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.admin_roles where user_id = uid;
$$;
create or replace function public.st_is_superadmin(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_roles where user_id = uid and role = 'superadmin');
$$;

-- =====================================================================================
-- 2. Client profiles (one row per auth user)
-- =====================================================================================
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  email             text,
  full_name         text check (full_name is null or char_length(full_name) <= 120),
  phone             text check (phone is null or char_length(phone) <= 40),
  country           text check (country is null or char_length(country) <= 60),
  company           text check (company is null or char_length(company) <= 120),
  status            text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
  status_reason     text check (status_reason is null or status_reason in ('payment', 'tos', 'suspicious', 'admin', 'client_request', 'other')),
  status_note       text check (status_note is null or char_length(status_note) <= 1000),
  status_changed_by uuid,
  status_changed_at timestamptz,
  source            text not null default 'website',
  admin_note        text check (admin_note is null or char_length(admin_note) <= 2000),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists profiles_status_idx on public.profiles (status);
create index if not exists profiles_email_idx on public.profiles (lower(email));
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select (id, email, full_name, phone, country, company, status, status_reason, status_changed_at, created_at) on public.profiles to authenticated;
drop policy if exists "Own profile: read" on public.profiles;
create policy "Own profile: read" on public.profiles for select to authenticated using (id = (select auth.uid()));

-- keep profiles in step with auth.users
create or replace function public.st_sync_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.profiles (id, email, full_name, phone, source, created_at)
    values (new.id, new.email,
            nullif(left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), ''),
            nullif(left(coalesce(new.phone, ''), 40), ''),
            coalesce(nullif(new.raw_app_meta_data ->> 'provider', ''), 'email'),
            coalesce(new.created_at, now()))
    on conflict (id) do nothing;
  elsif new.email is distinct from old.email then
    update public.profiles set email = new.email, updated_at = now() where id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists st_sync_profile on auth.users;
create trigger st_sync_profile after insert or update of email on auth.users
  for each row execute function public.st_sync_profile();

-- backfill existing accounts (no existing data is changed)
insert into public.profiles (id, email, full_name, phone, source, created_at)
select u.id, u.email,
       nullif(left(coalesce(u.raw_user_meta_data ->> 'full_name', ''), 120), ''),
       nullif(left(coalesce(u.phone, ''), 40), ''),
       coalesce(nullif(u.raw_app_meta_data ->> 'provider', ''), 'email'),
       u.created_at
from auth.users u
on conflict (id) do nothing;


-- =====================================================================================
-- 2b. Login history (this project does not keep auth.audit_log_entries, so every new sign-in session is recorded here)
-- =====================================================================================
create table if not exists public.login_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  session_id uuid unique,
  created_at timestamptz not null default now(),
  ip         text,
  user_agent text
);
create index if not exists login_events_user_idx on public.login_events (user_id, created_at desc);
create index if not exists login_events_created_idx on public.login_events (created_at desc);
alter table public.login_events enable row level security;
revoke all on public.login_events from anon, authenticated;

create or replace function public.st_record_login() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.login_events (user_id, session_id, created_at, ip, user_agent)
  values (new.user_id, new.id, coalesce(new.created_at, now()), host(new.ip), left(new.user_agent, 300))
  on conflict (session_id) do nothing;
  return new;
exception when others then
  return new;   -- never block a sign-in because of the history
end $$;
drop trigger if exists st_record_login on auth.sessions;
create trigger st_record_login after insert on auth.sessions for each row execute function public.st_record_login();

insert into public.login_events (user_id, session_id, created_at, ip, user_agent)
select s.user_id, s.id, s.created_at, host(s.ip), left(s.user_agent, 300) from auth.sessions s
on conflict (session_id) do nothing;

create or replace function public.st_is_active(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'active' from public.profiles where id = uid), true);
$$;

-- never let the superadmin's own auth row be deleted through the Auth API
create or replace function public.st_protect_superadmin_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.st_is_superadmin(old.id) and public.st_via_api() then
    raise exception 'The superadmin account cannot be deleted.' using errcode = '42501';
  end if;
  return old;
end $$;
drop trigger if exists st_protect_superadmin_user on auth.users;
create trigger st_protect_superadmin_user before delete on auth.users
  for each row execute function public.st_protect_superadmin_user();

-- =====================================================================================
-- 3. Platform settings
-- =====================================================================================
create table if not exists public.platform_settings (
  key        text primary key check (key ~ '^[a-z_]{2,40}$'),
  value      jsonb not null,
  is_public  boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
grant select on public.platform_settings to anon, authenticated;
drop policy if exists "Public settings: read" on public.platform_settings;
create policy "Public settings: read" on public.platform_settings for select to anon, authenticated using (is_public);

insert into public.platform_settings (key, value, is_public) values
  ('platform_name',       '"SocialTush"', true),
  ('support_email',       '"support@socialtush.com"', true),
  ('support_phone',       '"+254 727 424 569"', true),
  ('registration_open',   'true', true),
  ('maintenance',         '{"enabled": false, "message": ""}', true),
  ('announcement',        '{"enabled": false, "text": "", "level": "info"}', true),
  ('max_monitors',        '5', true),
  ('payment_methods',     '{"instructions": "", "methods": ["mpesa", "paypal", "bank"]}', true),
  ('default_currency',    '"USD"', true),
  ('terms_text',          '{"text": "", "updated_at": null}', true),
  ('privacy_text',        '{"text": "", "updated_at": null}', true),
  ('notify_client_on_status', 'true', false),
  ('admin_alert_email',   '"support@socialtush.com"', false)
on conflict (key) do nothing;

create or replace function public.st_setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.platform_settings where key = k;
$$;

-- registration switch, enforced on the server
create or replace function public.st_registration_gate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((public.st_setting('registration_open'))::text, 'true') = 'false' then
    raise exception 'New registrations are closed.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists st_registration_gate on auth.users;
create trigger st_registration_gate before insert on auth.users
  for each row execute function public.st_registration_gate();

-- =====================================================================================
-- 4. Plans and subscriptions
-- =====================================================================================
create table if not exists public.plans (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 2 and 80),
  description    text check (description is null or char_length(description) <= 1000),
  price          numeric(12, 2) not null check (price >= 0),
  currency       text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  billing_period text not null check (billing_period in ('month', 'year', 'one_time')),
  period_count   integer not null default 1 check (period_count between 1 and 36),
  features       jsonb not null default '[]'::jsonb,
  active         boolean not null default true,
  sort           integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
grant select on public.plans to anon, authenticated;
drop policy if exists "Active plans: read" on public.plans;
create policy "Active plans: read" on public.plans for select to anon, authenticated using (active);

create table if not exists public.subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid references auth.users (id) on delete set null,
  customer_email       text not null,
  plan_id              uuid references public.plans (id) on delete set null,
  plan_name            text not null,
  status               text not null default 'active' check (status in ('active', 'suspended', 'cancelled')),
  price                numeric(12, 2) not null check (price >= 0),
  currency             text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  discount_pct         numeric(5, 2) not null default 0 check (discount_pct between 0 and 100),
  complimentary        boolean not null default false,
  started_at           timestamptz not null default now(),
  current_period_end   timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at         timestamptz,
  cancel_reason        text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  note                 text check (note is null or char_length(note) <= 1000),
  created_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
alter table public.subscriptions add column if not exists auto_invoice boolean not null default true;
create index if not exists subscriptions_user_idx on public.subscriptions (user_id, created_at desc);
create index if not exists subscriptions_end_idx on public.subscriptions (current_period_end);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
drop policy if exists "Own subscriptions: read" on public.subscriptions;
create policy "Own subscriptions: read" on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));

-- status as the customer experiences it right now
create or replace function public.st_sub_state(s public.subscriptions) returns text
language sql stable as $$
  select case
    when s.status = 'cancelled' then 'cancelled'
    when s.status = 'suspended' then 'suspended'
    when s.current_period_end is not null and s.current_period_end < now() and s.cancel_at_period_end then 'cancelled'
    when s.current_period_end is not null and s.current_period_end < now() then 'expired'
    else 'active' end;
$$;

create table if not exists public.subscription_events (
  id              bigint generated always as identity primary key,
  subscription_id uuid not null references public.subscriptions (id) on delete cascade,
  user_id         uuid,
  action          text not null,
  old_value       jsonb,
  new_value       jsonb,
  actor_id        uuid,
  created_at      timestamptz not null default now()
);
create index if not exists subscription_events_sub_idx on public.subscription_events (subscription_id, created_at desc);
alter table public.subscription_events enable row level security;
revoke all on public.subscription_events from anon, authenticated;

-- =====================================================================================
-- 5. Payments (manually recorded, immutable)
-- =====================================================================================
create table if not exists public.payments (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references auth.users (id) on delete set null,
  customer_email  text not null,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  amount          numeric(12, 2) not null check (amount > 0),
  currency        text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  method          text not null check (method in ('mpesa', 'paypal', 'bank', 'card', 'cash', 'other')),
  reference       text not null check (char_length(reference) between 3 and 80),
  status          text not null check (status in ('pending', 'succeeded', 'failed', 'refunded', 'cancelled')),
  paid_at         timestamptz not null default now(),
  description     text check (description is null or char_length(description) <= 300),
  recorded_by     uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (method, reference)
);
create index if not exists payments_user_idx on public.payments (user_id, paid_at desc);
create index if not exists payments_paid_idx on public.payments (paid_at desc);
alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
drop policy if exists "Own payments: read" on public.payments;
create policy "Own payments: read" on public.payments for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.payment_corrections (
  id          bigint generated always as identity primary key,
  payment_id  uuid not null references public.payments (id),
  from_status text not null,
  to_status   text not null,
  reason      text not null check (char_length(reason) between 5 and 500),
  actor_id    uuid not null,
  created_at  timestamptz not null default now()
);
alter table public.payment_corrections enable row level security;
revoke all on public.payment_corrections from anon, authenticated;

create or replace function public.st_payments_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payment records cannot be deleted. Record a correction instead.' using errcode = '42501';
  end if;
  -- the record itself never changes
  if row(new.amount, new.currency, new.method, new.reference, new.paid_at, new.customer_email, new.recorded_by, new.created_at, new.description)
     is distinct from row(old.amount, old.currency, old.method, old.reference, old.paid_at, old.customer_email, old.recorded_by, old.created_at, old.description)
     or (new.subscription_id is distinct from old.subscription_id and new.subscription_id is not null)
     or (new.user_id is distinct from old.user_id and new.user_id is not null) then
    raise exception 'Payment records cannot be edited. Record a correction instead.' using errcode = '42501';
  end if;
  -- the status only changes through st_admin_payment_correct
  if new.status <> old.status and coalesce(current_setting('st.payment_correction', true), '') <> 'on' then
    raise exception 'Payment status can only change through a recorded correction.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists st_payments_immutable on public.payments;
create trigger st_payments_immutable before update or delete on public.payments
  for each row execute function public.st_payments_immutable();

create or replace function public.st_corrections_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'Payment corrections cannot be changed or deleted.' using errcode = '42501';
end $$;
drop trigger if exists st_corrections_immutable on public.payment_corrections;
create trigger st_corrections_immutable before update or delete on public.payment_corrections
  for each row execute function public.st_corrections_immutable();

-- =====================================================================================
-- 6. Notifications
-- =====================================================================================
create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users (id) on delete cascade,   -- null = every client
  audience      text not null default 'one' check (audience in ('one', 'selected', 'all')),
  kind          text not null default 'info' check (kind in ('info', 'announcement', 'renewal', 'payment', 'suspension', 'activation', 'maintenance')),
  title         text not null check (char_length(title) between 2 and 140),
  body          text not null check (char_length(body) between 2 and 5000),
  batch_id      uuid,
  email_status  text not null default 'not_requested' check (email_status in ('not_requested', 'pending', 'sent', 'failed', 'skipped')),
  email_sent    integer not null default 0,
  email_failed  integer not null default 0,
  email_error   text,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_batch_idx on public.notifications (batch_id);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select (id, user_id, audience, kind, title, body, created_at) on public.notifications to authenticated;
drop policy if exists "Own notifications: read" on public.notifications;
create policy "Own notifications: read" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) or (user_id is null and audience = 'all'));

create table if not exists public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (notification_id, user_id)
);
alter table public.notification_reads enable row level security;
revoke all on public.notification_reads from anon, authenticated;
grant select, insert on public.notification_reads to authenticated;
drop policy if exists "Own reads" on public.notification_reads;
create policy "Own reads" on public.notification_reads for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- =====================================================================================
-- 7. Audit log (append only)
-- =====================================================================================
create table if not exists public.admin_audit_log (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  actor_id     uuid,
  actor_email  text,
  action       text not null,
  target_type  text,
  target_id    text,
  target_email text,
  old_value    jsonb,
  new_value    jsonb,
  ip           text,
  user_agent   text,
  result       text not null default 'success' check (result in ('success', 'denied', 'failed')),
  detail       text
);
create index if not exists admin_audit_created_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_target_idx on public.admin_audit_log (target_id, created_at desc);
create index if not exists admin_audit_actor_idx on public.admin_audit_log (actor_id, created_at desc);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;

create or replace function public.st_audit_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'Audit log entries cannot be changed or deleted.' using errcode = '42501';
end $$;
drop trigger if exists st_audit_immutable on public.admin_audit_log;
create trigger st_audit_immutable before update or delete on public.admin_audit_log
  for each row execute function public.st_audit_immutable();
drop trigger if exists st_audit_no_truncate on public.admin_audit_log;
create trigger st_audit_no_truncate before truncate on public.admin_audit_log
  for each statement execute function public.st_audit_immutable();

create or replace function public.st_audit(p_actor uuid, p_action text, p_target_type text, p_target_id text,
  p_old jsonb, p_new jsonb, p_ip text, p_ua text, p_result text default 'success', p_detail text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_target_email text;
begin
  if p_target_type = 'client' and p_target_id is not null then
    select email into v_target_email from public.profiles where id::text = p_target_id;
  end if;
  insert into public.admin_audit_log (actor_id, actor_email, action, target_type, target_id, target_email, old_value, new_value, ip, user_agent, result, detail)
  values (p_actor, (select email from auth.users where id = p_actor), p_action, p_target_type, p_target_id,
          coalesce(v_target_email, p_new ->> 'email', p_old ->> 'email'), p_old, p_new, left(p_ip, 64), left(p_ua, 300), p_result, left(p_detail, 1000))
  returning id into v_id;
  return v_id;
end $$;

-- =====================================================================================
-- 8. Suspended / deleted accounts lose access everywhere (server side)
-- =====================================================================================
do $$
declare t text;
begin
  foreach t in array array['inquiries', 'seo_audits', 'seo_keyword_lists', 'seo_monitors', 'seo_monitor_events',
                           'subscriptions', 'payments', 'notification_reads'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "Active accounts only" on public.%I', t);
      execute format('create policy "Active accounts only" on public.%I as restrictive for all to authenticated using (public.st_is_active()) with check (public.st_is_active())', t);
    end if;
  end loop;
end $$;

-- the monitor checker skips accounts that are not active, and the per-user cap follows the setting
create or replace function public.st_claim_due_monitors(max_rows integer default 15)
returns setof public.seo_monitors
language sql security definer set search_path = public as $$
  with due as (
    select m.id from public.seo_monitors m
    where not m.paused and m.next_run_at <= now() and public.st_is_active(m.user_id)
    order by m.next_run_at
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

create or replace function public.st_monitor_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap integer := coalesce((public.st_setting('max_monitors'))::text::integer, 5);
begin
  if tg_table_name = 'seo_monitors' then
    if (select count(*) from public.seo_monitors where user_id = new.user_id) >= cap then
      raise exception 'You can monitor up to % pages. Delete one to add another.', cap using errcode = 'P0001';
    end if;
    return new;
  end if;
  delete from public.seo_monitor_events where monitor_id = new.monitor_id and id not in
    (select id from public.seo_monitor_events where monitor_id = new.monitor_id order by created_at desc limit 60);
  return null;
end $$;

-- what a signed-in client may see about their own account standing
create or replace function public.st_my_account() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'status', p.status, 'status_reason', p.status_reason, 'status_changed_at', p.status_changed_at,
    'role', (select role from public.admin_roles r where r.user_id = p.id),
    'unread', (select count(*) from public.notifications n
               where (n.user_id = p.id or (n.user_id is null and n.audience = 'all')) and n.created_at >= p.created_at - interval '1 day'
                 and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = p.id)))
  from public.profiles p where p.id = auth.uid();
$$;
revoke all on function public.st_my_account() from public, anon;
grant execute on function public.st_my_account() to authenticated;

-- =====================================================================================
-- 9. Admin read functions (called by admin-api with the service role only)
-- =====================================================================================
create or replace function public.st_admin_clients(p_search text, p_status text, p_page integer, p_per_page integer, p_sort text)
returns json language plpgsql stable security definer set search_path = public, auth as $$
declare v_q text := nullif(trim(coalesce(p_search, '')), ''); v_per integer := least(greatest(coalesce(p_per_page, 25), 1), 10000);
        v_off integer; v_res json;
begin
  v_off := (greatest(coalesce(p_page, 1), 1) - 1) * v_per;
  with base as (
    select p.id, p.email, p.full_name, p.phone, p.country, p.company, p.status, p.status_reason, p.source, p.created_at,
           u.last_sign_in_at, u.email_confirmed_at, r.role,
           (select count(*) from public.inquiries i where i.user_id = p.id) as requests,
           (select s.plan_name from public.subscriptions s where s.user_id = p.id and public.st_sub_state(s) = 'active' order by s.created_at desc limit 1) as plan
    from public.profiles p join auth.users u on u.id = p.id left join public.admin_roles r on r.user_id = p.id
    where (v_q is null or p.email ilike '%' || v_q || '%' or p.full_name ilike '%' || v_q || '%' or p.phone ilike '%' || v_q || '%' or p.id::text ilike v_q || '%')
      and (p_status is null or p_status = '' or p_status = 'all'
           or (p_status = 'pending' and u.email_confirmed_at is null and p.status = 'active')
           or (p_status = 'active' and p.status = 'active' and u.email_confirmed_at is not null)
           or (p_status in ('suspended', 'deleted') and p.status = p_status))
  )
  select json_build_object(
    'total', (select count(*) from base),
    'rows', coalesce((select json_agg(b) from (
       select * from base order by
         case when p_sort = 'name' then lower(coalesce(full_name, email)) end asc,
         case when p_sort = 'last_login' then last_sign_in_at end desc nulls last,
         case when p_sort = 'oldest' then created_at end asc,
         created_at desc
       limit v_per offset v_off) b), '[]'::json)) into v_res;
  return v_res;
end $$;

create or replace function public.st_admin_client(p_id uuid)
returns json language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'profile', (select row_to_json(p) from public.profiles p where p.id = p_id),
    'auth', (select json_build_object('email', u.email, 'email_confirmed_at', u.email_confirmed_at, 'last_sign_in_at', u.last_sign_in_at,
                    'created_at', u.created_at, 'provider', u.raw_app_meta_data ->> 'provider', 'banned_until', u.banned_until)
             from auth.users u where u.id = p_id),
    'role', (select role from public.admin_roles where user_id = p_id),
    'subscriptions', coalesce((select json_agg(x order by x.created_at desc) from (
        select s.*, public.st_sub_state(s) as state from public.subscriptions s where s.user_id = p_id) x), '[]'::json),
    'subscription_events', coalesce((select json_agg(e order by e.created_at desc) from (
        select e.id, e.subscription_id, e.action, e.created_at, e.new_value ->> 'plan_name' as plan_name,
               (select email from auth.users u where u.id = e.actor_id) as actor_email
        from public.subscription_events e where e.user_id = p_id order by e.created_at desc limit 100) e), '[]'::json),
    'payments', coalesce((select json_agg(x order by x.paid_at desc) from public.payments x where x.user_id = p_id), '[]'::json),
    'requests', coalesce((select json_agg(x order by x.created_at desc) from (
        select ref, kind, status, service, booking_date, booking_time, created_at, email_sent from public.inquiries where user_id = p_id) x), '[]'::json),
    'usage', json_build_object(
        'requests', (select count(*) from public.inquiries where user_id = p_id),
        'seo_audits', (select count(*) from public.seo_audits where user_id = p_id),
        'keyword_lists', (select count(*) from public.seo_keyword_lists where user_id = p_id),
        'monitors', (select count(*) from public.seo_monitors where user_id = p_id),
        'logins_30d', (select count(*) from public.login_events l where l.user_id = p_id and l.created_at > now() - interval '30 days')),
    'logins', coalesce((select json_agg(x) from (
        select l.created_at, l.ip as ip_address, 'login' as action, l.user_agent from public.login_events l
        where l.user_id = p_id order by l.created_at desc limit 50) x), '[]'::json),
    'activity', coalesce((select json_agg(x) from (
        select created_at as at, 'request' as type, kind || ' ' || ref as label from public.inquiries where user_id = p_id
        union all select created_at, 'seo_audit', site from public.seo_audits where user_id = p_id
        union all select created_at, 'keyword_list', seed from public.seo_keyword_lists where user_id = p_id
        union all select created_at, 'monitor', url from public.seo_monitors where user_id = p_id
        order by 1 desc limit 100) x), '[]'::json),
    'notifications', coalesce((select json_agg(x order by x.created_at desc) from (
        select n.id, n.kind, n.title, n.body, n.email_status, n.created_at, n.audience,
               exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = p_id) as read
        from public.notifications n where n.user_id = p_id order by n.created_at desc limit 100) x), '[]'::json),
    'audit', coalesce((select json_agg(x) from (
        select id, created_at, actor_email, action, old_value, new_value, result, detail from public.admin_audit_log
        where target_id = p_id::text order by created_at desc limit 100) x), '[]'::json)
  );
$$;

create or replace function public.st_admin_stats(p_from timestamptz, p_to timestamptz)
returns json language sql stable security definer set search_path = public, auth as $$
  with days as (
    select d::date as day from generate_series(date_trunc('day', p_from), date_trunc('day', p_to), interval '1 day') d
  ), ok as (
    select * from public.payments where status = 'succeeded'
  ), clients as (
    select p.*, u.email_confirmed_at from public.profiles p join auth.users u on u.id = p.id
    where not exists (select 1 from public.admin_roles r where r.user_id = p.id)
  )
  select json_build_object(
    'range', json_build_object('from', p_from, 'to', p_to),
    'clients', json_build_object(
      'total', (select count(*) from clients),
      'active', (select count(*) from clients where status = 'active' and email_confirmed_at is not null),
      'pending', (select count(*) from clients where status = 'active' and email_confirmed_at is null),
      'suspended', (select count(*) from clients where status = 'suspended'),
      'deleted', (select count(*) from clients where status = 'deleted'),
      'new_in_range', (select count(*) from clients where created_at between p_from and p_to),
      'active_in_range', (select count(distinct l.user_id) from public.login_events l where l.created_at between p_from and p_to
                            and not exists (select 1 from public.admin_roles r where r.user_id = l.user_id))),
    'subscriptions', json_build_object(
      'active', (select count(*) from public.subscriptions s where public.st_sub_state(s) = 'active'),
      'expired', (select count(*) from public.subscriptions s where public.st_sub_state(s) = 'expired'),
      'cancelled', (select count(*) from public.subscriptions s where public.st_sub_state(s) = 'cancelled'),
      'suspended', (select count(*) from public.subscriptions s where public.st_sub_state(s) = 'suspended'),
      'renewals_14d', coalesce((select json_agg(x) from (
          select s.id, s.user_id, s.customer_email, s.plan_name, s.current_period_end, s.price, s.currency, s.cancel_at_period_end
          from public.subscriptions s where public.st_sub_state(s) = 'active' and s.current_period_end between now() and now() + interval '14 days'
          order by s.current_period_end) x), '[]'::json)),
    'revenue', json_build_object(
      'total', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from ok group by currency) x), '{}'::json),
      'in_range', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from ok where paid_at between p_from and p_to group by currency) x), '{}'::json),
      'month', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from ok where paid_at >= date_trunc('month', now()) group by currency) x), '{}'::json),
      'today', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from ok where paid_at >= date_trunc('day', now()) group by currency) x), '{}'::json),
      'failed_in_range', (select count(*) from public.payments where status = 'failed' and paid_at between p_from and p_to),
      'pending', (select count(*) from public.payments where status = 'pending')),
    'series', coalesce((select json_agg(json_build_object(
        'day', d.day,
        'registrations', (select count(*) from clients p where p.created_at::date = d.day),
        'revenue', (select coalesce(sum(amount), 0) from ok where paid_at::date = d.day),
        'payments_ok', (select count(*) from public.payments where status = 'succeeded' and paid_at::date = d.day),
        'payments_failed', (select count(*) from public.payments where status in ('failed', 'cancelled') and paid_at::date = d.day),
        'subs_new', (select count(*) from public.subscriptions where created_at::date = d.day),
        'subs_cancelled', (select count(*) from public.subscriptions where cancelled_at::date = d.day),
        'logins', (select count(*) from public.login_events l where l.created_at::date = d.day),
        'requests', (select count(*) from public.inquiries i where i.created_at::date = d.day),
        'tool_saves', (select count(*) from public.seo_audits x where x.created_at::date = d.day) + (select count(*) from public.seo_keyword_lists x where x.created_at::date = d.day)
      ) order by d.day) from days d), '[]'::json),
    'most_active', coalesce((select json_agg(x) from (
        select * from (
          select p.id, p.email, p.full_name,
            (select count(*) from public.inquiries i where i.user_id = p.id and i.created_at between p_from and p_to)
            + (select count(*) from public.seo_audits a where a.user_id = p.id and a.created_at between p_from and p_to)
            + (select count(*) from public.seo_keyword_lists k where k.user_id = p.id and k.created_at between p_from and p_to)
            + (select count(*) from public.login_events l where l.user_id = p.id and l.created_at between p_from and p_to) as score
          from public.profiles p) s
        where s.score > 0 order by s.score desc limit 8) x), '[]'::json),
    'recent_clients', coalesce((select json_agg(x) from (
        select id, email, full_name, status, created_at from clients order by created_at desc limit 6) x), '[]'::json)
  );
$$;

create or replace function public.st_admin_subscriptions(p_search text, p_state text, p_page integer, p_per_page integer)
returns json language sql stable security definer set search_path = public as $$
  with base as (
    select s.*, public.st_sub_state(s) as state, p.full_name
    from public.subscriptions s left join public.profiles p on p.id = s.user_id
    where (coalesce(p_search, '') = '' or s.customer_email ilike '%' || p_search || '%' or s.plan_name ilike '%' || p_search || '%' or p.full_name ilike '%' || p_search || '%')
  ), f as (select * from base where coalesce(p_state, 'all') = 'all' or state = p_state)
  select json_build_object('total', (select count(*) from f),
    'rows', coalesce((select json_agg(x) from (select * from f order by created_at desc
      limit least(greatest(coalesce(p_per_page, 25), 1), 10000) offset (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_per_page, 25), 1), 10000)) x), '[]'::json));
$$;

create or replace function public.st_admin_payments(p_search text, p_status text, p_method text, p_from timestamptz, p_to timestamptz, p_page integer, p_per_page integer)
returns json language sql stable security definer set search_path = public, auth as $$
  with f as (
    select x.*, (select count(*) from public.payment_corrections c where c.payment_id = x.id) as corrections,
           (select email from auth.users u where u.id = x.recorded_by) as recorded_by_email,
           (select s.plan_name from public.subscriptions s where s.id = x.subscription_id) as plan_name,
           (select full_name from public.profiles p where p.id = x.user_id) as full_name
    from public.payments x
    where (coalesce(p_search, '') = '' or x.customer_email ilike '%' || p_search || '%' or x.reference ilike '%' || p_search || '%' or x.description ilike '%' || p_search || '%')
      and (coalesce(p_status, 'all') = 'all' or x.status = p_status)
      and (coalesce(p_method, 'all') = 'all' or x.method = p_method)
      and (p_from is null or x.paid_at >= p_from) and (p_to is null or x.paid_at <= p_to)
  )
  select json_build_object('total', (select count(*) from f),
    'sum', coalesce((select json_object_agg(currency, amt) from (select currency, sum(amount) amt from f where status = 'succeeded' group by currency) s), '{}'::json),
    'by_status', coalesce((select json_object_agg(status, n) from (select status, count(*) n from f group by status) s), '{}'::json),
    'rows', coalesce((select json_agg(x) from (select * from f order by paid_at desc
      limit least(greatest(coalesce(p_per_page, 25), 1), 10000) offset (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_per_page, 25), 1), 10000)) x), '[]'::json));
$$;

create or replace function public.st_admin_payment(p_id uuid)
returns json language sql stable security definer set search_path = public, auth as $$
  select json_build_object(
    'payment', (select row_to_json(x) from (
        select x.*, (select email from auth.users u where u.id = x.recorded_by) as recorded_by_email,
               (select full_name from public.profiles p where p.id = x.user_id) as full_name,
               (select plan_name from public.subscriptions s where s.id = x.subscription_id) as plan_name
        from public.payments x where x.id = p_id) x),
    'corrections', coalesce((select json_agg(c order by c.created_at) from (
       select c.*, (select email from auth.users u where u.id = c.actor_id) as actor_email from public.payment_corrections c where c.payment_id = p_id) c), '[]'::json));
$$;

create or replace function public.st_admin_audit(p_search text, p_action text, p_result text, p_from timestamptz, p_to timestamptz, p_page integer, p_per_page integer)
returns json language sql stable security definer set search_path = public as $$
  with f as (
    select * from public.admin_audit_log a
    where (coalesce(p_search, '') = '' or a.actor_email ilike '%' || p_search || '%' or a.target_email ilike '%' || p_search || '%'
           or a.target_id ilike p_search || '%' or a.detail ilike '%' || p_search || '%' or a.action ilike '%' || p_search || '%')
      and (coalesce(p_action, 'all') = 'all' or a.action like p_action || '.%')
      and (coalesce(p_result, 'all') = 'all' or a.result = p_result)
      and (p_from is null or a.created_at >= p_from) and (p_to is null or a.created_at <= p_to)
  )
  select json_build_object('total', (select count(*) from f),
    'actions', coalesce((select json_agg(a order by a) from (select distinct split_part(action, '.', 1) a from public.admin_audit_log) x), '[]'::json),
    'rows', coalesce((select json_agg(x) from (select * from f order by created_at desc
      limit least(greatest(coalesce(p_per_page, 50), 1), 10000) offset (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_per_page, 50), 1), 10000)) x), '[]'::json));
$$;

create or replace function public.st_admin_notifications(p_page integer, p_per_page integer)
returns json language sql stable security definer set search_path = public, auth as $$
  with b as (
    select coalesce(n.batch_id, n.id) as batch, min(n.created_at) as created_at, min(n.title) as title, min(n.body) as body, min(n.kind) as kind,
           min(n.audience) as audience, count(*) as recipients,
           sum(n.email_sent) as emailed, sum(n.email_failed) as email_failed,
           count(*) filter (where n.email_status = 'pending') as email_pending,
           bool_or(n.email_status <> 'not_requested') as email_requested,
           (select email from auth.users u where u.id = (array_agg(n.created_by))[1]) as sent_by,
           case when count(*) = 1 then (select email from public.profiles p where p.id = (array_agg(n.user_id))[1]) end as recipient_email,
           (select count(*) from public.notification_reads r where r.notification_id = any (array_agg(n.id))) as reads
    from public.notifications n group by coalesce(n.batch_id, n.id)
  )
  select json_build_object('total', (select count(*) from b),
    'rows', coalesce((select json_agg(x) from (select * from b order by created_at desc
      limit least(greatest(coalesce(p_per_page, 25), 1), 500) offset (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_per_page, 25), 1), 500)) x), '[]'::json));
$$;

create or replace function public.st_admin_settings()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'settings', coalesce((select json_object_agg(key, json_build_object('value', value, 'is_public', is_public, 'updated_at', updated_at)) from public.platform_settings), '{}'::json),
    'plans', coalesce((select json_agg(p order by p.sort, p.created_at) from (
       select p.*, (select count(*) from public.subscriptions s where s.plan_id = p.id and public.st_sub_state(s) = 'active') as active_subscribers from public.plans p) p), '[]'::json),
    'team', coalesce((select json_agg(x) from (select r.user_id, r.role, r.granted_at, p.email, p.full_name from public.admin_roles r left join public.profiles p on p.id = r.user_id order by r.granted_at) x), '[]'::json));
$$;

-- =====================================================================================
-- 10. Admin write functions (each change + its audit entry in one transaction)
-- =====================================================================================
create or replace function public.st_admin_update_profile(p_actor uuid, p_id uuid, p_patch jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old public.profiles; v_new public.profiles;
begin
  select * into v_old from public.profiles where id = p_id for update;
  if not found then raise exception 'Client not found.' using errcode = 'P0002'; end if;
  update public.profiles set
    full_name  = case when p_patch ? 'full_name' then nullif(trim(p_patch ->> 'full_name'), '') else full_name end,
    phone      = case when p_patch ? 'phone' then nullif(trim(p_patch ->> 'phone'), '') else phone end,
    country    = case when p_patch ? 'country' then nullif(trim(p_patch ->> 'country'), '') else country end,
    company    = case when p_patch ? 'company' then nullif(trim(p_patch ->> 'company'), '') else company end,
    admin_note = case when p_patch ? 'admin_note' then nullif(trim(p_patch ->> 'admin_note'), '') else admin_note end,
    updated_at = now()
  where id = p_id returning * into v_new;
  perform public.st_audit(p_actor, 'client.update', 'client', p_id::text,
    jsonb_build_object('full_name', v_old.full_name, 'phone', v_old.phone, 'country', v_old.country, 'company', v_old.company, 'admin_note', v_old.admin_note),
    jsonb_build_object('full_name', v_new.full_name, 'phone', v_new.phone, 'country', v_new.country, 'company', v_new.company, 'admin_note', v_new.admin_note),
    p_ip, p_ua);
  return row_to_json(v_new);
end $$;

create or replace function public.st_admin_set_status(p_actor uuid, p_id uuid, p_status text, p_reason text, p_note text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old public.profiles; v_new public.profiles; v_action text;
begin
  if p_status not in ('active', 'suspended', 'deleted') then raise exception 'Unknown status.' using errcode = '22023'; end if;
  if public.st_is_superadmin(p_id) and p_status <> 'active' then
    raise exception 'The superadmin account cannot be suspended or deleted.' using errcode = '42501';
  end if;
  if p_status = 'suspended' and coalesce(p_reason, '') not in ('payment', 'tos', 'suspicious', 'admin', 'other') then
    raise exception 'Choose a suspension reason.' using errcode = '22023';
  end if;
  select * into v_old from public.profiles where id = p_id for update;
  if not found then raise exception 'Client not found.' using errcode = 'P0002'; end if;
  v_action := case
    when p_status = 'suspended' then 'client.suspend'
    when p_status = 'deleted' then 'client.soft_delete'
    when v_old.status = 'deleted' then 'client.restore'
    when v_old.status = 'suspended' then 'client.unsuspend'
    else 'client.activate' end;
  update public.profiles set status = p_status,
    status_reason = case when p_status = 'active' then null else coalesce(nullif(p_reason, ''), 'admin') end,
    status_note = nullif(trim(coalesce(p_note, '')), ''),
    status_changed_by = p_actor, status_changed_at = now(), updated_at = now()
  where id = p_id returning * into v_new;
  perform public.st_audit(p_actor, v_action, 'client', p_id::text,
    jsonb_build_object('status', v_old.status, 'reason', v_old.status_reason),
    jsonb_build_object('status', v_new.status, 'reason', v_new.status_reason, 'note', v_new.status_note), p_ip, p_ua);
  return row_to_json(v_new);
end $$;

create or replace function public.st_admin_plan_save(p_actor uuid, p_plan jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old public.plans; v_new public.plans; v_id uuid := nullif(p_plan ->> 'id', '')::uuid;
begin
  if v_id is not null then
    select * into v_old from public.plans where id = v_id for update;
    if not found then raise exception 'Plan not found.' using errcode = 'P0002'; end if;
    update public.plans set name = trim(p_plan ->> 'name'), description = nullif(trim(coalesce(p_plan ->> 'description', '')), ''),
      price = (p_plan ->> 'price')::numeric, currency = upper(coalesce(p_plan ->> 'currency', 'USD')),
      billing_period = p_plan ->> 'billing_period', period_count = coalesce((p_plan ->> 'period_count')::integer, 1),
      features = coalesce(p_plan -> 'features', '[]'::jsonb), active = coalesce((p_plan ->> 'active')::boolean, true),
      sort = coalesce((p_plan ->> 'sort')::integer, 0), updated_at = now()
    where id = v_id returning * into v_new;
  else
    insert into public.plans (name, description, price, currency, billing_period, period_count, features, active, sort)
    values (trim(p_plan ->> 'name'), nullif(trim(coalesce(p_plan ->> 'description', '')), ''), (p_plan ->> 'price')::numeric,
            upper(coalesce(p_plan ->> 'currency', 'USD')), p_plan ->> 'billing_period', coalesce((p_plan ->> 'period_count')::integer, 1),
            coalesce(p_plan -> 'features', '[]'::jsonb), coalesce((p_plan ->> 'active')::boolean, true), coalesce((p_plan ->> 'sort')::integer, 0))
    returning * into v_new;
  end if;
  perform public.st_audit(p_actor, case when v_id is null then 'plan.create' else 'plan.update' end, 'plan', v_new.id::text,
    case when v_id is null then null else to_jsonb(v_old) end, to_jsonb(v_new), p_ip, p_ua);
  return row_to_json(v_new);
end $$;

create or replace function public.st_period_end(p_start timestamptz, p_period text, p_count integer)
returns timestamptz language sql immutable as $$
  select case p_period when 'month' then p_start + make_interval(months => p_count)
                       when 'year' then p_start + make_interval(years => p_count) else null end;
$$;

create or replace function public.st_admin_sub_create(p_actor uuid, p_user uuid, p_plan uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_plan public.plans; v_prof public.profiles; v_new public.subscriptions; v_start timestamptz; v_end timestamptz;
        v_comp boolean := coalesce((p_data ->> 'complimentary')::boolean, false);
begin
  select * into v_prof from public.profiles where id = p_user;
  if not found then raise exception 'Client not found.' using errcode = 'P0002'; end if;
  if v_prof.status <> 'active' then raise exception 'Reactivate this account before adding a subscription.' using errcode = '22023'; end if;
  select * into v_plan from public.plans where id = p_plan;
  if not found then raise exception 'Plan not found.' using errcode = 'P0002'; end if;
  v_start := coalesce(nullif(p_data ->> 'started_at', '')::timestamptz, now());
  v_end := coalesce(nullif(p_data ->> 'current_period_end', '')::timestamptz, public.st_period_end(v_start, v_plan.billing_period, v_plan.period_count));
  if v_end is not null and v_end <= v_start then raise exception 'The end date must be after the start date.' using errcode = '22023'; end if;
  insert into public.subscriptions (user_id, customer_email, plan_id, plan_name, status, price, currency, discount_pct, complimentary,
                                    started_at, current_period_end, note, created_by)
  values (p_user, v_prof.email, v_plan.id, v_plan.name, 'active',
          case when v_comp then 0 else coalesce(nullif(p_data ->> 'price', '')::numeric, v_plan.price) end,
          v_plan.currency, case when v_comp then 0 else coalesce(nullif(p_data ->> 'discount_pct', '')::numeric, 0) end, v_comp,
          v_start, v_end, nullif(trim(coalesce(p_data ->> 'note', '')), ''), p_actor)
  returning * into v_new;
  insert into public.subscription_events (subscription_id, user_id, action, new_value, actor_id)
  values (v_new.id, p_user, 'created', to_jsonb(v_new), p_actor);
  perform public.st_audit(p_actor, 'subscription.create', 'client', p_user::text, null,
    jsonb_build_object('subscription_id', v_new.id, 'plan', v_new.plan_name, 'price', v_new.price, 'currency', v_new.currency,
                       'discount_pct', v_new.discount_pct, 'complimentary', v_new.complimentary, 'ends', v_new.current_period_end), p_ip, p_ua);
  return row_to_json(v_new);
end $$;

create or replace function public.st_admin_sub_change(p_actor uuid, p_id uuid, p_action text, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old public.subscriptions; v_new public.subscriptions; v_plan public.plans; v_end timestamptz; v_days integer; v_state text; v_base timestamptz;
begin
  select * into v_old from public.subscriptions where id = p_id for update;
  if not found then raise exception 'Subscription not found.' using errcode = 'P0002'; end if;
  v_state := public.st_sub_state(v_old);
  if p_action = 'change_plan' then
    select * into v_plan from public.plans where id = (p_data ->> 'plan_id')::uuid;
    if not found then raise exception 'Plan not found.' using errcode = 'P0002'; end if;
    update public.subscriptions set plan_id = v_plan.id, plan_name = v_plan.name, currency = v_plan.currency,
      price = case when complimentary then 0 else coalesce(nullif(p_data ->> 'price', '')::numeric, v_plan.price) end, updated_at = now()
    where id = p_id returning * into v_new;
  elsif p_action in ('extend', 'shorten', 'set_end') then
    if p_action = 'set_end' then
      v_end := nullif(p_data ->> 'current_period_end', '')::timestamptz;
      if v_end is null then raise exception 'Choose the new end date.' using errcode = '22023'; end if;
    else
      v_days := (p_data ->> 'days')::integer;
      if v_days is null or v_days < 1 or v_days > 3650 then raise exception 'Enter a number of days between 1 and 3650.' using errcode = '22023'; end if;
      if v_old.current_period_end is null then raise exception 'This subscription has no end date. Set one instead.' using errcode = '22023'; end if;
      -- extending an expired subscription counts from today
      v_base := case when p_action = 'extend' and v_old.current_period_end < now() then now() else v_old.current_period_end end;
      v_end := case when p_action = 'extend' then v_base + make_interval(days => v_days) else v_base - make_interval(days => v_days) end;
    end if;
    if v_end <= v_old.started_at then raise exception 'The new end date must be after the start date.' using errcode = '22023'; end if;
    update public.subscriptions set current_period_end = v_end, updated_at = now() where id = p_id returning * into v_new;
  elsif p_action = 'suspend' then
    if v_state <> 'active' then raise exception 'Only an active subscription can be suspended.' using errcode = '22023'; end if;
    update public.subscriptions set status = 'suspended', updated_at = now() where id = p_id returning * into v_new;
  elsif p_action in ('activate', 'reactivate') then
    v_end := coalesce(nullif(p_data ->> 'current_period_end', '')::timestamptz, v_old.current_period_end);
    if v_end is not null and v_end < now() then
      raise exception 'This subscription has ended. Choose a new end date to reactivate it.' using errcode = '22023';
    end if;
    update public.subscriptions set status = 'active', cancel_at_period_end = false, cancelled_at = null, cancel_reason = null,
      current_period_end = v_end, updated_at = now()
    where id = p_id returning * into v_new;
  elsif p_action = 'cancel' then
    if v_state = 'cancelled' then raise exception 'This subscription is already cancelled.' using errcode = '22023'; end if;
    if coalesce(p_data ->> 'when', 'now') = 'period_end' then
      if v_old.current_period_end is null or v_old.current_period_end <= now() then
        raise exception 'This subscription has no paid period left. Cancel it immediately instead.' using errcode = '22023';
      end if;
      update public.subscriptions set cancel_at_period_end = true, cancel_reason = nullif(trim(coalesce(p_data ->> 'reason', '')), ''), updated_at = now()
      where id = p_id returning * into v_new;
    else
      update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_at_period_end = false,
        cancel_reason = nullif(trim(coalesce(p_data ->> 'reason', '')), ''), updated_at = now()
      where id = p_id returning * into v_new;
    end if;
  elsif p_action = 'discount' then
    if (p_data ->> 'discount_pct')::numeric not between 0 and 100 then raise exception 'Enter a discount between 0 and 100%%.' using errcode = '22023'; end if;
    update public.subscriptions set discount_pct = (p_data ->> 'discount_pct')::numeric, updated_at = now() where id = p_id returning * into v_new;
  elsif p_action = 'complimentary' then
    update public.subscriptions set complimentary = coalesce((p_data ->> 'complimentary')::boolean, true),
      price = case when coalesce((p_data ->> 'complimentary')::boolean, true) then 0
                   else coalesce(nullif(p_data ->> 'price', '')::numeric, (select p.price from public.plans p where p.id = v_old.plan_id), v_old.price) end,
      discount_pct = case when coalesce((p_data ->> 'complimentary')::boolean, true) then 0 else discount_pct end,
      updated_at = now() where id = p_id returning * into v_new;
  elsif p_action = 'auto_invoice' then
    update public.subscriptions set auto_invoice = coalesce((p_data ->> 'auto_invoice')::boolean, true), updated_at = now() where id = p_id returning * into v_new;
  else
    raise exception 'Unknown subscription action.' using errcode = '22023';
  end if;
  insert into public.subscription_events (subscription_id, user_id, action, old_value, new_value, actor_id)
  values (p_id, v_old.user_id, p_action, to_jsonb(v_old), to_jsonb(v_new), p_actor);
  perform public.st_audit(p_actor, 'subscription.' || p_action, 'client', coalesce(v_old.user_id::text, v_old.customer_email),
    jsonb_build_object('subscription_id', p_id, 'plan', v_old.plan_name, 'status', v_state, 'ends', v_old.current_period_end, 'price', v_old.price, 'discount_pct', v_old.discount_pct, 'cancel_at_period_end', v_old.cancel_at_period_end),
    jsonb_build_object('subscription_id', p_id, 'plan', v_new.plan_name, 'status', public.st_sub_state(v_new), 'ends', v_new.current_period_end, 'price', v_new.price, 'discount_pct', v_new.discount_pct, 'cancel_at_period_end', v_new.cancel_at_period_end, 'reason', v_new.cancel_reason),
    p_ip, p_ua);
  return json_build_object('subscription', row_to_json(v_new), 'state', public.st_sub_state(v_new));
end $$;

create or replace function public.st_admin_payment_record(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_new public.payments; v_user uuid := nullif(p_data ->> 'user_id', '')::uuid; v_email text; v_sub uuid := nullif(p_data ->> 'subscription_id', '')::uuid;
begin
  if v_user is not null then
    select email into v_email from public.profiles where id = v_user;
    if v_email is null then raise exception 'Client not found.' using errcode = 'P0002'; end if;
  else
    v_email := lower(trim(coalesce(p_data ->> 'customer_email', '')));
    if v_email !~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$' then raise exception 'Enter the customer''s email address.' using errcode = '22023'; end if;
    select id into v_user from public.profiles where lower(email) = v_email;
  end if;
  if v_sub is not null and not exists (select 1 from public.subscriptions where id = v_sub and user_id is not distinct from v_user) then
    raise exception 'That subscription does not belong to this client.' using errcode = '22023';
  end if;
  if coalesce(p_data ->> 'status', '') not in ('pending', 'succeeded', 'failed') then
    raise exception 'A new payment can be recorded as pending, succeeded or failed.' using errcode = '22023';
  end if;
  if coalesce(nullif(p_data ->> 'paid_at', '')::timestamptz, now()) > now() + interval '1 hour' then
    raise exception 'The payment date cannot be in the future.' using errcode = '22023';
  end if;
  begin
    insert into public.payments (user_id, customer_email, subscription_id, amount, currency, method, reference, status, paid_at, description, recorded_by)
    values (v_user, v_email, v_sub, (p_data ->> 'amount')::numeric, upper(coalesce(p_data ->> 'currency', 'USD')), p_data ->> 'method',
            upper(trim(p_data ->> 'reference')), p_data ->> 'status', coalesce(nullif(p_data ->> 'paid_at', '')::timestamptz, now()),
            nullif(trim(coalesce(p_data ->> 'description', '')), ''), p_actor)
    returning * into v_new;
  exception when unique_violation then
    raise exception 'A payment with this method and reference is already recorded.' using errcode = '23505';
  end;
  perform public.st_audit(p_actor, 'payment.record', 'client', coalesce(v_user::text, v_email), null,
    jsonb_build_object('payment_id', v_new.id, 'email', v_email, 'amount', v_new.amount, 'currency', v_new.currency, 'method', v_new.method,
                       'reference', v_new.reference, 'status', v_new.status, 'paid_at', v_new.paid_at), p_ip, p_ua);
  return row_to_json(v_new);
end $$;

create or replace function public.st_admin_payment_correct(p_actor uuid, p_id uuid, p_status text, p_reason text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old public.payments; v_new public.payments;
begin
  if p_status not in ('pending', 'succeeded', 'failed', 'refunded', 'cancelled') then raise exception 'Unknown status.' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Explain the correction (at least 5 characters).' using errcode = '22023'; end if;
  select * into v_old from public.payments where id = p_id for update;
  if not found then raise exception 'Payment not found.' using errcode = 'P0002'; end if;
  if v_old.status = p_status then raise exception 'The payment already has this status.' using errcode = '22023'; end if;
  perform set_config('st.payment_correction', 'on', true);
  update public.payments set status = p_status, updated_at = now() where id = p_id returning * into v_new;
  perform set_config('st.payment_correction', 'off', true);
  insert into public.payment_corrections (payment_id, from_status, to_status, reason, actor_id) values (p_id, v_old.status, p_status, trim(p_reason), p_actor);
  perform public.st_audit(p_actor, 'payment.correct', 'client', coalesce(v_old.user_id::text, v_old.customer_email),
    jsonb_build_object('payment_id', p_id, 'reference', v_old.reference, 'status', v_old.status),
    jsonb_build_object('payment_id', p_id, 'reference', v_old.reference, 'status', p_status, 'reason', trim(p_reason)), p_ip, p_ua);
  return row_to_json(v_new);
end $$;

create or replace function public.st_admin_notify(p_actor uuid, p_users uuid[], p_audience text, p_kind text, p_title text, p_body text, p_email boolean, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_batch uuid := gen_random_uuid(); v_count integer;
begin
  if p_audience = 'all' then
    insert into public.notifications (user_id, audience, kind, title, body, batch_id, email_status, created_by)
    values (null, 'all', p_kind, trim(p_title), trim(p_body), v_batch, case when p_email then 'pending' else 'not_requested' end, p_actor);
    select count(*) into v_count from public.profiles p where p.status = 'active';
  else
    if coalesce(array_length(p_users, 1), 0) = 0 then raise exception 'Choose at least one client.' using errcode = '22023'; end if;
    insert into public.notifications (user_id, audience, kind, title, body, batch_id, email_status, created_by)
    select p.id, p_audience, p_kind, trim(p_title), trim(p_body), v_batch, case when p_email then 'pending' else 'not_requested' end, p_actor
    from public.profiles p where p.id = any (p_users);
    get diagnostics v_count = row_count;
    if v_count = 0 then raise exception 'None of the chosen clients exist.' using errcode = 'P0002'; end if;
  end if;
  perform public.st_audit(p_actor, 'notification.send', case when p_audience = 'one' then 'client' else 'clients' end,
    case when p_audience = 'one' then p_users[1]::text else v_batch::text end, null,
    jsonb_build_object('batch_id', v_batch, 'audience', p_audience, 'kind', p_kind, 'title', trim(p_title), 'recipients', v_count, 'email', p_email), p_ip, p_ua);
  return json_build_object('batch_id', v_batch, 'count', v_count);
end $$;

-- recipients for the email part of a notification batch (active accounts with a confirmed email)
create or replace function public.st_admin_notify_recipients(p_batch uuid)
returns table (notification_id uuid, user_id uuid, email text, full_name text)
language sql stable security definer set search_path = public, auth as $$
  select n.id, p.id, u.email, p.full_name
  from public.notifications n
  join public.profiles p on (n.user_id = p.id) or (n.user_id is null and n.audience = 'all')
  join auth.users u on u.id = p.id
  where n.batch_id = p_batch and p.status = 'active' and u.email_confirmed_at is not null;
$$;

create or replace function public.st_admin_notify_result(p_batch uuid, p_results jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  -- p_results: {"<notification_id>": {"sent": n, "failed": n, "error": "..."}}
  update public.notifications n set
    email_sent = coalesce((p_results -> n.id::text ->> 'sent')::integer, 0),
    email_failed = coalesce((p_results -> n.id::text ->> 'failed')::integer, 0),
    email_error = left(p_results -> n.id::text ->> 'error', 500),
    email_status = case when coalesce((p_results -> n.id::text ->> 'sent')::integer, 0) > 0 and coalesce((p_results -> n.id::text ->> 'failed')::integer, 0) = 0 then 'sent'
                        when coalesce((p_results -> n.id::text ->> 'sent')::integer, 0) = 0 and coalesce((p_results -> n.id::text ->> 'failed')::integer, 0) = 0 then 'skipped'
                        when coalesce((p_results -> n.id::text ->> 'sent')::integer, 0) = 0 then 'failed'
                        else 'sent' end
  where n.batch_id = p_batch and n.email_status = 'pending';
end $$;

create or replace function public.st_admin_setting_set(p_actor uuid, p_key text, p_value jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old jsonb;
begin
  select value into v_old from public.platform_settings where key = p_key for update;
  if not found then raise exception 'Unknown setting.' using errcode = 'P0002'; end if;
  if v_old = p_value then return json_build_object('key', p_key, 'value', p_value, 'unchanged', true); end if;
  update public.platform_settings set value = p_value, updated_at = now(), updated_by = p_actor where key = p_key;
  perform public.st_audit(p_actor, 'settings.update', 'setting', p_key, jsonb_build_object('value', v_old), jsonb_build_object('value', p_value), p_ip, p_ua);
  return json_build_object('key', p_key, 'value', p_value);
end $$;

create or replace function public.st_admin_role_set(p_actor uuid, p_id uuid, p_role text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  if not exists (select 1 from public.profiles where id = p_id) then raise exception 'Client not found.' using errcode = 'P0002'; end if;
  select role into v_old from public.admin_roles where user_id = p_id;
  if v_old = 'superadmin' then raise exception 'The superadmin role cannot be changed.' using errcode = '42501'; end if;
  if p_role = 'admin' then
    insert into public.admin_roles (user_id, role, granted_by) values (p_id, 'admin', p_actor) on conflict (user_id) do update set role = 'admin';
  elsif p_role = 'none' then
    delete from public.admin_roles where user_id = p_id;
  else
    raise exception 'Only the admin role can be granted here.' using errcode = '42501';
  end if;
  perform public.st_audit(p_actor, 'role.' || case when p_role = 'none' then 'revoke' else 'grant' end, 'client', p_id::text,
    jsonb_build_object('role', v_old), jsonb_build_object('role', nullif(p_role, 'none')), p_ip, p_ua);
  return json_build_object('user_id', p_id, 'role', nullif(p_role, 'none'));
end $$;

-- recent failed re-authentications and recent writes, used for lockout and rate limiting
create or replace function public.st_admin_failed_reauth(p_actor uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.admin_audit_log where actor_id = p_actor and action = 'auth.reauth' and result = 'denied'
    and created_at > now() - interval '15 minutes';
$$;
create or replace function public.st_admin_recent_writes(p_actor uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.admin_audit_log where actor_id = p_actor and created_at > now() - interval '1 minute';
$$;

-- only the service role (admin-api) may call the admin functions
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'st\_admin\_%' or p.proname in ('st_audit', 'st_role', 'st_is_superadmin', 'st_setting')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant execute on function public.st_is_active(uuid) to authenticated, service_role;

-- service role access to the new tables (newer Supabase projects do not grant new tables to it automatically)
grant select, insert, update, delete on public.profiles, public.admin_roles, public.plans, public.subscriptions, public.subscription_events,
  public.payments, public.payment_corrections, public.notifications, public.notification_reads, public.platform_settings to service_role;
grant select, insert on public.admin_audit_log to service_role;
grant select on public.login_events to service_role;
grant usage on all sequences in schema public to service_role;

-- =====================================================================================
-- 11. JamesInvoicing billing (a new invoice for every billing period)
--     SocialTush creates each invoice through the JamesInvoicing integration API and records the payment
--     only after a signed payment.confirmed event that it re-checks with JamesInvoicing.
-- =====================================================================================
alter table public.payments drop constraint if exists payments_method_check;
alter table public.payments add constraint payments_method_check check (method in ('mpesa', 'paypal', 'bank', 'card', 'cash', 'other', 'jamesinvoicing'));
alter table public.payments alter column recorded_by drop not null;            -- null = recorded automatically by the system
alter table public.payments add column if not exists source text not null default 'manual' check (source in ('manual', 'jamesinvoicing'));
alter table public.payment_corrections alter column actor_id drop not null;
alter table public.subscriptions add column if not exists auto_invoice boolean not null default true;

create table if not exists public.billing_invoices (
  id                  uuid primary key default gen_random_uuid(),
  subscription_id     uuid references public.subscriptions (id) on delete set null,
  user_id             uuid references auth.users (id) on delete set null,
  customer_email      text not null,
  provider            text not null default 'jamesinvoicing',
  provider_order_id   text not null unique,              -- platform_order_id sent to JamesInvoicing
  provider_invoice_id text,
  invoice_number      text,
  pay_url             text,
  amount              numeric(12, 2) not null check (amount > 0),
  currency            text not null default 'USD',
  period_start        timestamptz,
  period_end          timestamptz,
  status              text not null default 'awaiting' check (status in ('awaiting', 'detected', 'underpaid', 'paid', 'expired', 'cancelled', 'failed', 'refunded')),
  expires_at          timestamptz,
  paid_at             timestamptz,
  payment_id          uuid references public.payments (id),
  created_by          uuid,                                -- null = created automatically before renewal
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists billing_invoices_sub_idx on public.billing_invoices (subscription_id, created_at desc);
create index if not exists billing_invoices_user_idx on public.billing_invoices (user_id, created_at desc);
alter table public.billing_invoices enable row level security;
revoke all on public.billing_invoices from anon, authenticated;
grant select (id, subscription_id, user_id, invoice_number, pay_url, amount, currency, period_start, period_end, status, expires_at, paid_at, created_at) on public.billing_invoices to authenticated;
drop policy if exists "Own invoices: read" on public.billing_invoices;
create policy "Own invoices: read" on public.billing_invoices for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Active accounts only" on public.billing_invoices;
create policy "Active accounts only" on public.billing_invoices as restrictive for all to authenticated using (public.st_is_active()) with check (public.st_is_active());

-- private configuration (webhook signing secret); only the service role can read it
create table if not exists public.billing_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.billing_config enable row level security;
revoke all on public.billing_config from anon, authenticated;

-- every webhook event is stored once (replays are ignored)
create table if not exists public.billing_events (
  event_id    text primary key,
  event_type  text not null,
  order_id    text,
  payload     jsonb,
  result      text,
  received_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;

-- the amount, period and order id for the next invoice of a subscription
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
  if v_start = s.started_at and s.current_period_end is not null then v_end := s.current_period_end; end if;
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

-- subscriptions that should get an automatic invoice now: renewing within 3 days (or lapsed up to 7 days ago),
-- with no unexpired open invoice and no paid invoice for that period
create or replace function public.st_billing_due(p_limit integer default 25)
returns setof uuid language sql stable security definer set search_path = public as $$
  select s.id from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.auto_invoice and not s.complimentary and s.price > 0 and s.currency = 'USD' and s.user_id is not null
    and public.st_sub_state(s) in ('active', 'expired') and not s.cancel_at_period_end and p.billing_period <> 'one_time'
    and s.current_period_end between now() - interval '7 days' and now() + interval '3 days'
    and public.st_is_active(s.user_id)
    and not exists (select 1 from public.billing_invoices b where b.subscription_id = s.id
                    and ((b.status in ('awaiting', 'detected') and (b.expires_at is null or b.expires_at > now()))
                         or (b.status = 'paid' and b.period_start >= s.current_period_end - interval '1 day')
                         or b.created_at > now() - interval '20 hours'))
  order by s.current_period_end limit least(greatest(coalesce(p_limit, 25), 1), 100);
$$;

create or replace function public.st_billing_save_invoice(p_actor uuid, p_next jsonb, p_provider jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.billing_invoices;
begin
  insert into public.billing_invoices (subscription_id, user_id, customer_email, provider_order_id, provider_invoice_id, invoice_number, pay_url,
                                       amount, currency, period_start, period_end, expires_at, created_by)
  values ((p_next ->> 'subscription_id')::uuid, (p_next ->> 'user_id')::uuid, p_next ->> 'customer_email', p_next ->> 'order_id',
          p_provider ->> 'invoice_id', p_provider ->> 'invoice_number', p_provider ->> 'pay_url',
          (p_next ->> 'amount')::numeric, p_next ->> 'currency', (p_next ->> 'period_start')::timestamptz, (p_next ->> 'period_end')::timestamptz,
          nullif(p_provider ->> 'expires_at', '')::timestamptz, p_actor)
  on conflict (provider_order_id) do update set pay_url = excluded.pay_url, provider_invoice_id = excluded.provider_invoice_id, updated_at = now()
  returning * into v;
  perform public.st_audit(p_actor, 'billing.invoice_create', 'client', v.user_id::text, null,
    jsonb_build_object('invoice', v.id, 'subscription_id', v.subscription_id, 'amount', v.amount, 'currency', v.currency, 'period_start', v.period_start,
                       'period_end', v.period_end, 'provider_order_id', v.provider_order_id, 'invoice_number', v.invoice_number, 'automatic', p_actor is null), p_ip, p_ua);
  return row_to_json(v);
end $$;

-- a confirmed JamesInvoicing payment: record it, mark the invoice paid and extend the subscription, in one transaction
create or replace function public.st_billing_paid(p_order_id text, p_provider_invoice text, p_event text)
returns json language plpgsql security definer set search_path = public as $$
declare b public.billing_invoices; s public.subscriptions; pay public.payments; v_new_end timestamptz; v_old_end timestamptz;
begin
  select * into b from public.billing_invoices where provider_order_id = p_order_id for update;
  if not found then raise exception 'Unknown invoice %', p_order_id using errcode = 'P0002'; end if;
  if b.status = 'paid' then return json_build_object('already_paid', true, 'invoice', b.id); end if;
  begin
    insert into public.payments (user_id, customer_email, subscription_id, amount, currency, method, reference, status, paid_at, description, recorded_by, source)
    values (b.user_id, b.customer_email, b.subscription_id, b.amount, b.currency, 'jamesinvoicing', upper(coalesce(nullif(p_provider_invoice, ''), b.provider_invoice_id, b.provider_order_id)),
            'succeeded', now(), 'JamesInvoicing invoice ' || coalesce(b.invoice_number, b.provider_order_id) || ' (' || to_char(b.period_start, 'YYYY-MM-DD') || ' to ' || coalesce(to_char(b.period_end, 'YYYY-MM-DD'), '—') || ')',
            null, 'jamesinvoicing')
    returning * into pay;
  exception when unique_violation then
    select * into pay from public.payments where method = 'jamesinvoicing' and reference = upper(coalesce(nullif(p_provider_invoice, ''), b.provider_invoice_id, b.provider_order_id));
  end;
  update public.billing_invoices set status = 'paid', paid_at = now(), payment_id = pay.id, updated_at = now() where id = b.id;
  if b.subscription_id is not null then
    select * into s from public.subscriptions where id = b.subscription_id for update;
    v_old_end := s.current_period_end;
    v_new_end := greatest(coalesce(s.current_period_end, now()), coalesce(b.period_end, now()));
    update public.subscriptions set current_period_end = v_new_end, status = case when status = 'suspended' then status else 'active' end, updated_at = now()
    where id = s.id;
    insert into public.subscription_events (subscription_id, user_id, action, old_value, new_value, actor_id)
    values (s.id, s.user_id, 'renewed_by_payment', jsonb_build_object('current_period_end', v_old_end), jsonb_build_object('current_period_end', v_new_end, 'payment_id', pay.id), null);
  end if;
  perform public.st_audit(null, 'payment.auto_record', 'client', b.user_id::text, null,
    jsonb_build_object('payment_id', pay.id, 'email', b.customer_email, 'amount', b.amount, 'currency', b.currency, 'method', 'jamesinvoicing',
                       'reference', pay.reference, 'status', 'succeeded', 'invoice', b.provider_order_id, 'event', p_event), null, 'jamesinvoicing-webhook');
  if b.subscription_id is not null then
    perform public.st_audit(null, 'subscription.renew', 'client', b.user_id::text, jsonb_build_object('subscription_id', b.subscription_id, 'ends', v_old_end),
      jsonb_build_object('subscription_id', b.subscription_id, 'ends', v_new_end, 'payment_id', pay.id), null, 'jamesinvoicing-webhook');
  end if;
  return json_build_object('recorded', true, 'payment_id', pay.id, 'subscription_end', v_new_end);
end $$;

create or replace function public.st_billing_status(p_order_id text, p_status text, p_event text)
returns json language plpgsql security definer set search_path = public as $$
declare b public.billing_invoices;
begin
  select * into b from public.billing_invoices where provider_order_id = p_order_id for update;
  if not found then raise exception 'Unknown invoice %', p_order_id using errcode = 'P0002'; end if;
  if b.status = 'paid' and p_status = 'refunded' and b.payment_id is not null then
    perform set_config('st.payment_correction', 'on', true);
    update public.payments set status = 'refunded', updated_at = now() where id = b.payment_id and status <> 'refunded';
    perform set_config('st.payment_correction', 'off', true);
    insert into public.payment_corrections (payment_id, from_status, to_status, reason, actor_id) values (b.payment_id, 'succeeded', 'refunded', 'JamesInvoicing reported a refund (' || p_event || ')', null);
  elsif b.status = 'paid' then
    return json_build_object('ignored', 'invoice already paid');
  end if;
  update public.billing_invoices set status = p_status, updated_at = now() where id = b.id;
  perform public.st_audit(null, 'billing.invoice_' || p_status, 'client', b.user_id::text, jsonb_build_object('status', b.status),
    jsonb_build_object('status', p_status, 'invoice', b.provider_order_id, 'event', p_event), null, 'jamesinvoicing-webhook');
  return json_build_object('status', p_status);
end $$;

-- billing invoices in the admin client view and subscriptions list
create or replace function public.st_admin_billing_invoices(p_user uuid, p_sub uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]'::json) from (
    select b.*, (select email from auth.users u where u.id = b.created_by) as created_by_email
    from public.billing_invoices b where (p_user is null or b.user_id = p_user) and (p_sub is null or b.subscription_id = p_sub)
    order by b.created_at desc limit 200) x;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'st\_billing\_%' or p.proname like 'st\_admin\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant select, insert, update on public.billing_invoices, public.billing_config, public.billing_events to service_role;

-- =====================================================================================
-- 12. Paid consultation ($15 by default) through JamesInvoicing
-- =====================================================================================
alter table public.billing_invoices add column if not exists kind text not null default 'subscription';
alter table public.billing_invoices drop constraint if exists billing_invoices_kind_check;
alter table public.billing_invoices add constraint billing_invoices_kind_check check (kind in ('subscription', 'consultation'));
alter table public.billing_invoices add column if not exists inquiry_ref text;
create index if not exists billing_invoices_ref_idx on public.billing_invoices (inquiry_ref);

insert into public.platform_settings (key, value, is_public) values ('consultation_price', '15', true) on conflict (key) do nothing;

-- saves the JamesInvoicing invoice created for a consultation booking (called by submit-inquiry)
create or replace function public.st_billing_save_consultation(p_ref text, p_user uuid, p_email text, p_amount numeric, p_order_id text, p_provider jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v public.billing_invoices;
begin
  insert into public.billing_invoices (kind, inquiry_ref, user_id, customer_email, provider_order_id, provider_invoice_id, invoice_number, pay_url, amount, currency, expires_at)
  values ('consultation', p_ref, p_user, lower(p_email), p_order_id, p_provider ->> 'invoice_id', p_provider ->> 'invoice_number', p_provider ->> 'pay_url', p_amount, 'USD',
          nullif(p_provider ->> 'expires_at', '')::timestamptz)
  on conflict (provider_order_id) do update set pay_url = excluded.pay_url, updated_at = now()
  returning * into v;
  update public.inquiries set details = details || jsonb_build_object('payment', 'awaiting', 'fee', p_amount, 'invoice', v.invoice_number) where ref = p_ref;
  perform public.st_audit(null, 'billing.consultation_invoice', 'client', coalesce(p_user::text, lower(p_email)), null,
    jsonb_build_object('email', lower(p_email), 'booking', p_ref, 'amount', p_amount, 'currency', 'USD', 'invoice_number', v.invoice_number, 'provider_order_id', p_order_id), null, 'submit-inquiry');
  return row_to_json(v);
end $$;

-- when a consultation invoice is paid, the booking is confirmed (in the same transaction as the payment)
create or replace function public.st_billing_paid(p_order_id text, p_provider_invoice text, p_event text)
returns json language plpgsql security definer set search_path = public as $$
declare b public.billing_invoices; s public.subscriptions; pay public.payments; v_new_end timestamptz; v_old_end timestamptz; v_ref text;
begin
  select * into b from public.billing_invoices where provider_order_id = p_order_id for update;
  if not found then raise exception 'Unknown invoice %', p_order_id using errcode = 'P0002'; end if;
  if b.status = 'paid' then return json_build_object('already_paid', true, 'invoice', b.id); end if;
  v_ref := upper(coalesce(nullif(p_provider_invoice, ''), b.provider_invoice_id, b.provider_order_id));
  begin
    insert into public.payments (user_id, customer_email, subscription_id, amount, currency, method, reference, status, paid_at, description, recorded_by, source)
    values (b.user_id, b.customer_email, b.subscription_id, b.amount, b.currency, 'jamesinvoicing', v_ref, 'succeeded', now(),
            case when b.kind = 'consultation' then 'Consultation booking ' || coalesce(b.inquiry_ref, '') || ' (JamesInvoicing ' || coalesce(b.invoice_number, b.provider_order_id) || ')'
                 else 'JamesInvoicing invoice ' || coalesce(b.invoice_number, b.provider_order_id) || ' (' || to_char(b.period_start, 'YYYY-MM-DD') || ' to ' || coalesce(to_char(b.period_end, 'YYYY-MM-DD'), '—') || ')' end,
            null, 'jamesinvoicing')
    returning * into pay;
  exception when unique_violation then
    select * into pay from public.payments where method = 'jamesinvoicing' and reference = v_ref;
  end;
  update public.billing_invoices set status = 'paid', paid_at = now(), payment_id = pay.id, updated_at = now() where id = b.id;
  if b.kind = 'consultation' and b.inquiry_ref is not null then
    update public.inquiries set status = case when status = 'new' then 'confirmed' else status end,
      details = details || jsonb_build_object('payment', 'paid', 'paid_at', now(), 'payment_id', pay.id) where ref = b.inquiry_ref;
  end if;
  if b.subscription_id is not null then
    select * into s from public.subscriptions where id = b.subscription_id for update;
    v_old_end := s.current_period_end;
    v_new_end := greatest(coalesce(s.current_period_end, now()), coalesce(b.period_end, now()));
    update public.subscriptions set current_period_end = v_new_end, status = case when status = 'suspended' then status else 'active' end, updated_at = now() where id = s.id;
    insert into public.subscription_events (subscription_id, user_id, action, old_value, new_value, actor_id)
    values (s.id, s.user_id, 'renewed_by_payment', jsonb_build_object('current_period_end', v_old_end), jsonb_build_object('current_period_end', v_new_end, 'payment_id', pay.id), null);
  end if;
  perform public.st_audit(null, 'payment.auto_record', 'client', coalesce(b.user_id::text, b.customer_email), null,
    jsonb_build_object('payment_id', pay.id, 'email', b.customer_email, 'amount', b.amount, 'currency', b.currency, 'method', 'jamesinvoicing',
                       'reference', pay.reference, 'status', 'succeeded', 'invoice', b.provider_order_id, 'kind', b.kind, 'booking', b.inquiry_ref, 'event', p_event), null, 'jamesinvoicing-webhook');
  if b.subscription_id is not null then
    perform public.st_audit(null, 'subscription.renew', 'client', b.user_id::text, jsonb_build_object('subscription_id', b.subscription_id, 'ends', v_old_end),
      jsonb_build_object('subscription_id', b.subscription_id, 'ends', v_new_end, 'payment_id', pay.id), null, 'jamesinvoicing-webhook');
  end if;
  return json_build_object('recorded', true, 'payment_id', pay.id, 'subscription_end', v_new_end, 'kind', b.kind, 'booking', b.inquiry_ref,
                           'email', b.customer_email, 'amount', b.amount, 'currency', b.currency, 'invoice_number', b.invoice_number);
end $$;

create or replace function public.st_billing_status(p_order_id text, p_status text, p_event text)
returns json language plpgsql security definer set search_path = public as $$
declare b public.billing_invoices;
begin
  select * into b from public.billing_invoices where provider_order_id = p_order_id for update;
  if not found then raise exception 'Unknown invoice %', p_order_id using errcode = 'P0002'; end if;
  if b.status = 'paid' and p_status = 'refunded' and b.payment_id is not null then
    perform set_config('st.payment_correction', 'on', true);
    update public.payments set status = 'refunded', updated_at = now() where id = b.payment_id and status <> 'refunded';
    perform set_config('st.payment_correction', 'off', true);
    insert into public.payment_corrections (payment_id, from_status, to_status, reason, actor_id) values (b.payment_id, 'succeeded', 'refunded', 'JamesInvoicing reported a refund (' || p_event || ')', null);
  elsif b.status = 'paid' then
    return json_build_object('ignored', 'invoice already paid');
  end if;
  update public.billing_invoices set status = p_status, updated_at = now() where id = b.id;
  if b.kind = 'consultation' and b.inquiry_ref is not null then
    update public.inquiries set details = details || jsonb_build_object('payment', p_status) where ref = b.inquiry_ref;
  end if;
  perform public.st_audit(null, 'billing.invoice_' || p_status, 'client', coalesce(b.user_id::text, b.customer_email), jsonb_build_object('status', b.status),
    jsonb_build_object('status', p_status, 'invoice', b.provider_order_id, 'booking', b.inquiry_ref, 'event', p_event), null, 'jamesinvoicing-webhook');
  return json_build_object('status', p_status);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'st\_billing\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

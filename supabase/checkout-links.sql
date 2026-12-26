-- SocialTush: a payment link for every service (/pay/<service>), 26 Dec 2026.
-- The client enters a name and email, confirms the email with a 6-digit code, and goes straight to the payment page
-- (card or crypto). Confirming the code creates (or reuses) the client's account with a verified email, places the order
-- through st_portal_buy and issues the invoice, so payment, the automatic project and receipts follow the normal flow.
-- Run in Supabase -> SQL Editor after catalogue-2026.sql. Safe to run again.

create table if not exists public.checkout_codes (
  id          uuid primary key,
  service_id  uuid not null references public.services(id),
  email       text not null check (char_length(email) between 5 and 254),
  full_name   text not null check (char_length(full_name) between 2 and 100),
  code_hash   text not null check (char_length(code_hash) = 64),
  attempts    int  not null default 0,
  ip          text,
  ua          text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  verified_at timestamptz,
  user_id     uuid,
  invoice_id  uuid
);
create index if not exists checkout_codes_email_idx on public.checkout_codes (email, created_at desc);
create index if not exists checkout_codes_ip_idx on public.checkout_codes (ip, created_at desc);
alter table public.checkout_codes enable row level security;
revoke all on public.checkout_codes from public, anon, authenticated;

-- Step 1: record a code (only its hash is stored). Limits: 5 codes per email and 20 per IP address per hour.
create or replace function public.st_checkout_start(p_id uuid, p_slug text, p_name text, p_email text, p_code_hash text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare s public.services; v_email text := lower(trim(p_email)); v_name text := regexp_replace(trim(p_name), '\s+', ' ', 'g'); v_uid uuid; v_status text;
begin
  if v_email !~ '^[a-z0-9._%+''-]+@[a-z0-9.-]+\.[a-z]{2,}$' or char_length(v_email) > 254 then
    raise exception 'Please enter a valid email address.' using errcode = '22023';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 100 or v_name ~ '[<>{}]' then
    raise exception 'Please enter your full name.' using errcode = '22023';
  end if;
  select * into s from public.services where slug = p_slug and status = 'published';
  if not found then raise exception 'That service is not available.' using errcode = '22023'; end if;
  if s.price_type <> 'fixed' or coalesce(s.price, 0) <= 0 then raise exception 'This service is priced on request.' using errcode = '22023'; end if;
  if (select count(*) from public.checkout_codes where email = v_email and created_at > now() - interval '1 hour') >= 5
     or (p_ip is not null and (select count(*) from public.checkout_codes where ip = p_ip and created_at > now() - interval '1 hour') >= 20) then
    raise exception 'Too many codes were requested. Please wait a while and try again.' using errcode = '22023';
  end if;
  select u.id, p.status into v_uid, v_status from auth.users u left join public.profiles p on p.id = u.id where lower(u.email) = v_email limit 1;
  if v_uid is not null and coalesce(v_status, 'active') <> 'active' then
    raise exception 'This email cannot place orders. Please contact support@socialtush.com.' using errcode = '22023';
  end if;
  if v_uid is null and coalesce((public.st_setting('registration_open'))::text, 'true') = 'false' then
    raise exception 'New orders are paused right now. Please contact support@socialtush.com.' using errcode = '22023';
  end if;
  delete from public.checkout_codes where created_at < now() - interval '30 days';
  insert into public.checkout_codes (id, service_id, email, full_name, code_hash, ip, ua, expires_at)
  values (p_id, s.id, v_email, v_name, p_code_hash, left(p_ip, 64), left(p_ua, 300), now() + interval '15 minutes');
  return json_build_object('id', p_id, 'service', s.name, 'price', s.price);
end $$;

-- Step 2: check the code. A wrong code counts an attempt (5 at most); a used code can be re-entered for 2 hours to reopen
-- the same payment page. Returns ok=false instead of raising, so the attempt count is saved.
create or replace function public.st_checkout_verify(p_id uuid, p_code_hash text)
returns json language plpgsql security definer set search_path = public as $$
declare c public.checkout_codes; v_uid uuid; v_conf timestamptz; v_status text; v_no text;
begin
  select * into c from public.checkout_codes where id = p_id for update;
  if not found then return json_build_object('ok', false, 'reason', 'expired'); end if;
  if c.verified_at is not null then
    if c.code_hash = p_code_hash and c.verified_at > now() - interval '2 hours' then
      select number into v_no from public.invoices where id = c.invoice_id;
      return json_build_object('ok', true, 'email', c.email, 'full_name', c.full_name, 'service_id', c.service_id,
        'user_id', c.user_id, 'confirmed', true, 'user_status', 'active', 'invoice_id', c.invoice_id, 'invoice_number', v_no, 'resumed', true);
    end if;
    return json_build_object('ok', false, 'reason', 'used');
  end if;
  if c.expires_at < now() then return json_build_object('ok', false, 'reason', 'expired'); end if;
  if c.attempts >= 5 then return json_build_object('ok', false, 'reason', 'locked'); end if;
  if c.code_hash <> p_code_hash then
    update public.checkout_codes set attempts = attempts + 1 where id = p_id;
    return json_build_object('ok', false, 'reason', case when c.attempts + 1 >= 5 then 'locked' else 'wrong' end, 'attempts_left', greatest(0, 4 - c.attempts));
  end if;
  update public.checkout_codes set verified_at = now() where id = p_id;
  select u.id, u.email_confirmed_at, p.status into v_uid, v_conf, v_status
    from auth.users u left join public.profiles p on p.id = u.id where lower(u.email) = c.email limit 1;
  return json_build_object('ok', true, 'email', c.email, 'full_name', c.full_name, 'service_id', c.service_id,
    'user_id', v_uid, 'confirmed', v_conf is not null, 'user_status', coalesce(v_status, 'active'), 'invoice_id', null, 'resumed', false);
end $$;

-- Step 3: remember the account and invoice, and fill in a missing name on the profile.
create or replace function public.st_checkout_done(p_id uuid, p_user uuid, p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.checkout_codes;
begin
  select * into c from public.checkout_codes where id = p_id and verified_at is not null;
  if not found then raise exception 'Checkout not found.' using errcode = 'P0002'; end if;
  update public.checkout_codes set user_id = p_user, invoice_id = p_invoice where id = p_id;
  update public.profiles set full_name = c.full_name, updated_at = now() where id = p_user and coalesce(full_name, '') = '';
  perform public.st_audit(p_user, 'checkout.link', 'invoice', p_invoice::text, null,
    jsonb_build_object('service_id', c.service_id, 'via', 'payment link'), c.ip, c.ua);
end $$;

revoke all on function public.st_checkout_start(uuid, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.st_checkout_verify(uuid, text) from public, anon, authenticated;
revoke all on function public.st_checkout_done(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.st_checkout_start(uuid, text, text, text, text, text, text) to service_role;
grant execute on function public.st_checkout_verify(uuid, text) to service_role;
grant execute on function public.st_checkout_done(uuid, uuid, uuid) to service_role;

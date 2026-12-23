-- =====================================================================================
-- SocialTush client portal and business operations: SCHEMA
-- Run after admin.sql. Safe to run again (idempotent).
--
-- Security model
--   * Clients never read or write these tables directly: RLS is on and anon/authenticated have no grants.
--     Every read and change goes through the "portal" Edge Function, which verifies the caller's token and
--     calls the st_portal_* functions below with the caller's own user id (client actions) or after checking
--     the admin role (superadmin actions). Each function re-checks ownership itself.
--   * Financial records (issued invoices, payments, credit notes, refunds), approved quotations, ticket
--     messages, download records and the audit log are protected by triggers against silent changes.
--   * Files live in the private "portal" storage bucket (5 MB, PDF and images only) and are only handed out
--     as short-lived signed links after an ownership check; every download is recorded.
-- =====================================================================================

-- ---------------------------------------------------------------- helpers
create or replace function public.st_portal_ref(p_prefix text) returns text
language sql volatile as $$
  select p_prefix || '-' || to_char(now() at time zone 'Africa/Nairobi', 'YYMMDD') || '-' ||
         (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 5));
$$;

-- notification kinds used by the portal
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'info', 'announcement', 'renewal', 'payment', 'suspension', 'activation', 'maintenance',
  'request', 'quotation', 'invoice', 'project', 'deliverable', 'revision', 'ticket', 'affiliate', 'security'));
alter table public.notifications add column if not exists link text check (link is null or (char_length(link) <= 200 and link ~ '^/'));

-- settings used by the portal
insert into public.platform_settings (key, value, is_public) values
  ('affiliate_rate', '15', true),
  ('affiliate_enabled', 'true', true),
  ('affiliate_min_payout', '10', true),
  ('invoice_due_days', '7', false),
  ('portal_admin_email_alerts', 'true', false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- service catalogue
create table if not exists public.service_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (char_length(name) between 2 and 60),
  slug       text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.services (
  id            uuid primary key default gen_random_uuid(),
  category_id   uuid not null references public.service_categories (id),
  name          text not null check (char_length(name) between 2 and 100),
  slug          text not null unique check (slug ~ '^[a-z0-9-]{2,80}$'),
  summary       text check (summary is null or char_length(summary) <= 300),
  description   text check (description is null or char_length(description) <= 5000),
  price_type    text not null default 'quote' check (price_type in ('fixed', 'from', 'quote')),
  price         numeric(12, 2) check (price is null or price >= 0),
  currency      text not null default 'USD' check (currency = 'USD'),
  delivery_days integer check (delivery_days is null or delivery_days between 1 and 365),
  status        text not null default 'draft' check (status in ('draft', 'published', 'unpublished', 'archived')),
  sort          integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (price_type = 'quote' or price is not null)
);

-- ---------------------------------------------------------------- service requests
create table if not exists public.service_requests (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique,
  user_id         uuid not null references auth.users (id),
  service_id      uuid references public.services (id),
  category        text not null check (char_length(category) between 2 and 60),
  service_name    text not null check (char_length(service_name) between 2 and 100),
  requirements    text not null check (char_length(requirements) between 10 and 5000),
  website_url     text check (website_url is null or (char_length(website_url) <= 300 and website_url ~* '^https?://')),
  social_urls     text[] not null default '{}' check (cardinality(social_urls) <= 6),
  target_country  text check (target_country is null or char_length(target_country) <= 80),
  target_audience text check (target_audience is null or char_length(target_audience) <= 500),
  budget          numeric(12, 2) check (budget is null or (budget >= 0 and budget <= 10000000)),
  timeline        text check (timeline is null or char_length(timeline) <= 120),
  instructions    text check (instructions is null or char_length(instructions) <= 3000),
  status          text not null default 'received' check (status in ('received', 'under_review', 'quoted', 'approved', 'declined', 'cancelled', 'converted')),
  admin_note      text check (admin_note is null or char_length(admin_note) <= 2000),   -- internal, never shown to the client
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists service_requests_user_idx on public.service_requests (user_id, created_at desc);
create index if not exists service_requests_status_idx on public.service_requests (status, created_at desc);

-- ---------------------------------------------------------------- quotations
create table if not exists public.quotations (
  id                 uuid primary key default gen_random_uuid(),
  ref                text not null,
  version            integer not null default 1,
  parent_id          uuid references public.quotations (id),
  request_id         uuid references public.service_requests (id),
  user_id            uuid not null references auth.users (id),
  status             text not null default 'draft' check (status in ('draft', 'sent', 'approved', 'declined', 'withdrawn', 'expired', 'superseded')),
  title              text not null check (char_length(title) between 3 and 140),
  scope              text not null check (char_length(scope) between 10 and 8000),
  deliverables       text check (deliverables is null or char_length(deliverables) <= 5000),
  items              jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  subtotal           numeric(12, 2) not null default 0,
  discount           numeric(12, 2) not null default 0 check (discount >= 0),
  total              numeric(12, 2) not null default 0 check (total >= 0),
  currency           text not null default 'USD' check (currency = 'USD'),
  estimated_delivery date,
  expires_at         date,
  client_note        text check (client_note is null or char_length(client_note) <= 1000),
  sent_at            timestamptz,
  responded_at       timestamptz,
  accepted_snapshot  jsonb,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (ref, version)
);
create index if not exists quotations_user_idx on public.quotations (user_id, created_at desc);
create index if not exists quotations_request_idx on public.quotations (request_id);

-- ---------------------------------------------------------------- projects
create table if not exists public.projects (
  id                  uuid primary key default gen_random_uuid(),
  ref                 text not null unique,
  user_id             uuid not null references auth.users (id),
  quotation_id        uuid unique references public.quotations (id),
  request_id          uuid references public.service_requests (id),
  title               text not null check (char_length(title) between 3 and 140),
  category            text not null check (char_length(category) between 2 and 60),
  description         text check (description is null or char_length(description) <= 8000),
  agreed_amount       numeric(12, 2) not null default 0 check (agreed_amount >= 0),
  currency            text not null default 'USD' check (currency = 'USD'),
  payment_status      text not null default 'unpaid' check (payment_status in ('unpaid', 'partially_paid', 'paid', 'refunded')),
  start_date          date,
  expected_completion date,
  status              text not null default 'request_received' check (status in ('request_received', 'under_review', 'quotation_sent', 'awaiting_payment',
                        'payment_confirmed', 'in_progress', 'awaiting_client_approval', 'revision_requested', 'completed', 'cancelled')),
  completed_at        timestamptz,
  created_by          uuid,             -- null = created automatically after payment
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists projects_user_idx on public.projects (user_id, created_at desc);
create index if not exists projects_status_idx on public.projects (status);

create table if not exists public.project_updates (
  id         bigint generated always as identity primary key,
  project_id uuid not null references public.projects (id) on delete cascade,
  kind       text not null check (kind in ('note', 'status', 'milestone', 'deliverable', 'revision', 'payment', 'created')),
  body       text not null check (char_length(body) between 1 and 5000),
  internal   boolean not null default false,          -- internal notes are never shown to the client
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists project_updates_idx on public.project_updates (project_id, created_at desc);

create table if not exists public.milestones (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  title        text not null check (char_length(title) between 2 and 140),
  description  text check (description is null or char_length(description) <= 2000),
  due_date     date,
  status       text not null default 'pending' check (status in ('pending', 'in_progress', 'done')),
  sort         integer not null default 0,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists milestones_project_idx on public.milestones (project_id, sort);

create table if not exists public.deliverables (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id),
  user_id         uuid not null references auth.users (id),
  title           text not null check (char_length(title) between 2 and 140),
  description     text check (description is null or char_length(description) <= 2000),
  current_version integer not null default 0,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists deliverables_project_idx on public.deliverables (project_id);

create table if not exists public.revisions (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id),
  user_id        uuid not null references auth.users (id),
  deliverable_id uuid references public.deliverables (id),
  details        text not null check (char_length(details) between 10 and 5000),
  status         text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'declined')),
  admin_response text check (admin_response is null or char_length(admin_response) <= 3000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  resolved_at    timestamptz
);
create index if not exists revisions_project_idx on public.revisions (project_id, created_at desc);

-- ---------------------------------------------------------------- support tickets
create table if not exists public.tickets (
  id         uuid primary key default gen_random_uuid(),
  ref        text not null unique,
  user_id    uuid not null references auth.users (id),
  category   text not null check (category in ('general', 'billing', 'payment', 'project', 'technical', 'account', 'affiliate', 'other')),
  subject    text not null check (char_length(subject) between 3 and 140),
  status     text not null default 'open' check (status in ('open', 'awaiting_client', 'awaiting_support', 'resolved', 'closed')),
  priority   text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  project_id uuid references public.projects (id),
  invoice_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index if not exists tickets_user_idx on public.tickets (user_id, updated_at desc);
create index if not exists tickets_status_idx on public.tickets (status, updated_at desc);

create table if not exists public.ticket_messages (
  id          bigint generated always as identity primary key,
  ticket_id   uuid not null references public.tickets (id),
  author_id   uuid,
  author_role text not null check (author_role in ('client', 'admin')),
  body        text not null check (char_length(body) between 1 and 5000),
  created_at  timestamptz not null default now()
);
create index if not exists ticket_messages_idx on public.ticket_messages (ticket_id, id);

-- ---------------------------------------------------------------- invoices, credit notes, refunds
create sequence if not exists public.portal_invoice_seq start 1001;
create sequence if not exists public.portal_credit_seq start 101;

create table if not exists public.invoices (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique,
  user_id       uuid not null references auth.users (id),
  project_id    uuid references public.projects (id),
  quotation_id  uuid references public.quotations (id),
  status        text not null default 'draft' check (status in ('draft', 'issued', 'partially_paid', 'paid', 'void', 'credited')),
  items         jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  subtotal      numeric(12, 2) not null default 0,
  discount      numeric(12, 2) not null default 0 check (discount >= 0),
  total         numeric(12, 2) not null default 0 check (total >= 0),
  amount_paid   numeric(12, 2) not null default 0 check (amount_paid >= 0),
  credit_total  numeric(12, 2) not null default 0 check (credit_total >= 0),
  refund_total  numeric(12, 2) not null default 0 check (refund_total >= 0),
  currency      text not null default 'USD' check (currency = 'USD'),
  notes         text check (notes is null or char_length(notes) <= 2000),
  void_reason   text check (void_reason is null or char_length(void_reason) <= 500),
  issued_at     timestamptz,
  due_date      date,
  paid_at       timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists invoices_user_idx on public.invoices (user_id, created_at desc);
create index if not exists invoices_status_idx on public.invoices (status);
create index if not exists invoices_quote_idx on public.invoices (quotation_id);

create table if not exists public.credit_notes (
  id         uuid primary key default gen_random_uuid(),
  number     text not null unique,
  invoice_id uuid not null references public.invoices (id),
  user_id    uuid not null references auth.users (id),
  amount     numeric(12, 2) not null check (amount > 0),
  currency   text not null default 'USD',
  reason     text not null check (char_length(reason) between 5 and 500),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create table if not exists public.refunds (
  id         uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id),
  invoice_id uuid references public.invoices (id),
  user_id    uuid references auth.users (id),
  amount     numeric(12, 2) not null check (amount > 0),
  currency   text not null default 'USD',
  method     text not null check (method in ('mpesa', 'paypal', 'bank', 'card', 'cash', 'crypto', 'other')),
  reference  text not null check (char_length(reference) between 3 and 80),
  reason     text not null check (char_length(reason) between 5 and 500),
  created_by uuid not null,
  created_at timestamptz not null default now()
);

-- payments (from admin.sql) can belong to a portal invoice
alter table public.payments add column if not exists invoice_id uuid references public.invoices (id);
create index if not exists payments_invoice_idx on public.payments (invoice_id);
-- JamesInvoicing checkouts for portal invoices
alter table public.billing_invoices drop constraint if exists billing_invoices_kind_check;
alter table public.billing_invoices add constraint billing_invoices_kind_check check (kind in ('subscription', 'consultation', 'portal'));
alter table public.billing_invoices add column if not exists portal_invoice_id uuid references public.invoices (id);
create index if not exists billing_invoices_portal_idx on public.billing_invoices (portal_invoice_id);

-- ---------------------------------------------------------------- files (private storage) and download records
create table if not exists public.portal_files (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id),   -- the client who owns it
  scope          text not null check (scope in ('request', 'ticket', 'deliverable', 'revision')),
  request_id     uuid references public.service_requests (id),
  ticket_id      uuid references public.tickets (id),
  message_id     bigint references public.ticket_messages (id),
  deliverable_id uuid references public.deliverables (id),
  revision_id    uuid references public.revisions (id),
  project_id     uuid references public.projects (id),
  version        integer not null default 1,
  storage_path   text not null unique,
  file_name      text not null check (char_length(file_name) between 1 and 180),
  mime           text not null check (mime in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  size_bytes     integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  sha256         text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by    uuid not null,
  uploader_role  text not null check (uploader_role in ('client', 'admin')),
  created_at     timestamptz not null default now()
);
create index if not exists portal_files_user_idx on public.portal_files (user_id, created_at desc);
create index if not exists portal_files_deliv_idx on public.portal_files (deliverable_id, version desc);

create table if not exists public.file_downloads (
  id         bigint generated always as identity primary key,
  file_id    uuid not null references public.portal_files (id),
  user_id    uuid,
  role       text not null check (role in ('client', 'admin')),
  ip         text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists file_downloads_file_idx on public.file_downloads (file_id, created_at desc);

-- private bucket: 5 MB, PDF and images only (the Edge Function also checks the real file content)
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('portal', 'portal', false, 5242880, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
    on conflict (id) do update set public = false, file_size_limit = 5242880,
      allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  end if;
end $$;

-- ---------------------------------------------------------------- affiliates
create table if not exists public.affiliates (
  user_id        uuid primary key references auth.users (id),
  code           text not null unique check (code ~ '^[A-Z0-9]{6,12}$'),
  status         text not null default 'active' check (status in ('active', 'suspended')),
  status_reason  text check (status_reason is null or char_length(status_reason) <= 500),
  payout_details text check (payout_details is null or char_length(payout_details) <= 500),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create table if not exists public.referrals (
  id                uuid primary key default gen_random_uuid(),
  affiliate_user_id uuid not null references auth.users (id),
  referred_user_id  uuid not null unique references auth.users (id),     -- a client can only ever be referred once
  status            text not null default 'registered' check (status in ('registered', 'flagged', 'qualified', 'rejected')),
  status_reason     text check (status_reason is null or char_length(status_reason) <= 500),
  signup_ip         text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (affiliate_user_id <> referred_user_id)
);
create index if not exists referrals_aff_idx on public.referrals (affiliate_user_id, created_at desc);

create table if not exists public.payouts (
  id                uuid primary key default gen_random_uuid(),
  affiliate_user_id uuid not null references auth.users (id),
  amount            numeric(12, 2) not null check (amount > 0),
  currency          text not null default 'USD',
  status            text not null default 'requested' check (status in ('requested', 'paid', 'rejected')),
  payout_details    text not null check (char_length(payout_details) between 5 and 500),
  reference         text check (reference is null or char_length(reference) <= 80),
  note              text check (note is null or char_length(note) <= 500),
  requested_at      timestamptz not null default now(),
  processed_at      timestamptz,
  processed_by      uuid
);
create table if not exists public.commissions (
  id                uuid primary key default gen_random_uuid(),
  affiliate_user_id uuid not null references auth.users (id),
  referral_id       uuid not null unique references public.referrals (id),   -- first paid invoice only: one commission per referral
  referred_user_id  uuid not null references auth.users (id),
  invoice_id        uuid not null unique references public.invoices (id),
  payment_id        uuid references public.payments (id),
  base_amount       numeric(12, 2) not null check (base_amount > 0),
  rate              numeric(5, 2) not null check (rate > 0 and rate <= 100),
  amount            numeric(12, 2) not null check (amount > 0),
  currency          text not null default 'USD',
  status            text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'rejected')),
  status_reason     text check (status_reason is null or char_length(status_reason) <= 500),
  payout_id         uuid references public.payouts (id),
  decided_by        uuid,
  decided_at        timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists commissions_aff_idx on public.commissions (affiliate_user_id, created_at desc);

-- ---------------------------------------------------------------- data requests (export / account deletion)
create table if not exists public.data_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id),
  kind         text not null check (kind in ('export', 'deletion')),
  status       text not null default 'pending' check (status in ('pending', 'completed', 'rejected')),
  note         text check (note is null or char_length(note) <= 1000),
  admin_note   text check (admin_note is null or char_length(admin_note) <= 1000),
  created_at   timestamptz not null default now(),
  processed_at timestamptz,
  processed_by uuid
);

-- ---------------------------------------------------------------- lock everything down (Edge Function + service role only)
do $$
declare t text;
begin
  foreach t in array array['service_categories', 'services', 'service_requests', 'quotations', 'projects', 'project_updates', 'milestones',
    'deliverables', 'revisions', 'tickets', 'ticket_messages', 'invoices', 'credit_notes', 'refunds', 'portal_files', 'file_downloads',
    'affiliates', 'referrals', 'payouts', 'commissions', 'data_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on sequence public.portal_invoice_seq, public.portal_credit_seq to service_role;

-- ---------------------------------------------------------------- protection triggers
-- quotations: content can only change while draft; an approved quotation is final
create or replace function public.st_quotation_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Only draft quotations can be deleted.' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status = 'approved' and row(new.*) is distinct from row(old.*) then
    raise exception 'An approved quotation cannot be changed.' using errcode = '42501';
  end if;
  if old.status <> 'draft' and row(new.title, new.scope, new.deliverables, new.items, new.subtotal, new.discount, new.total, new.currency, new.estimated_delivery, new.user_id, new.request_id, new.ref, new.version)
     is distinct from row(old.title, old.scope, old.deliverables, old.items, old.subtotal, old.discount, old.total, old.currency, old.estimated_delivery, old.user_id, old.request_id, old.ref, old.version) then
    raise exception 'A sent quotation cannot be edited. Create a revision instead.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists st_quotation_guard on public.quotations;
create trigger st_quotation_guard before update or delete on public.quotations for each row execute function public.st_quotation_guard();

-- invoices: lines and totals can only change while draft; money fields only through the portal functions
create or replace function public.st_invoice_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Issued invoices cannot be deleted. Void it or issue a credit note.' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status <> 'draft' and row(new.items, new.subtotal, new.discount, new.total, new.currency, new.user_id, new.number, new.issued_at, new.quotation_id)
     is distinct from row(old.items, old.subtotal, old.discount, old.total, old.currency, old.user_id, old.number, old.issued_at, old.quotation_id) then
    raise exception 'An issued invoice cannot be edited. Void it or issue a credit note.' using errcode = '42501';
  end if;
  if row(new.amount_paid, new.credit_total, new.refund_total) is distinct from row(old.amount_paid, old.credit_total, old.refund_total)
     and coalesce(current_setting('st.invoice_money', true), '') <> 'on' then
    raise exception 'Invoice balances only change through recorded payments, credit notes and refunds.' using errcode = '42501';
  end if;
  if old.status in ('paid', 'void', 'credited') and new.status <> old.status then
    raise exception 'This invoice is closed.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists st_invoice_guard on public.invoices;
create trigger st_invoice_guard before update or delete on public.invoices for each row execute function public.st_invoice_guard();

-- append-only records
create or replace function public.st_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% records cannot be changed or deleted.', initcap(replace(tg_table_name, '_', ' ')) using errcode = '42501';
end $$;
do $$
declare t text;
begin
  foreach t in array array['credit_notes', 'refunds', 'ticket_messages', 'file_downloads', 'project_updates', 'portal_files'] loop
    execute format('drop trigger if exists st_append_only on public.%I', t);
    execute format('create trigger st_append_only before update or delete on public.%I for each row execute function public.st_append_only()', t);
    execute format('drop trigger if exists st_append_only_trunc on public.%I', t);
    execute format('create trigger st_append_only_trunc before truncate on public.%I for each statement execute function public.st_append_only()', t);
  end loop;
end $$;

-- commissions: the amount, base, rate and links never change after creation
create or replace function public.st_commission_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Commission records cannot be deleted.' using errcode = '42501'; end if;
  if row(new.affiliate_user_id, new.referral_id, new.referred_user_id, new.invoice_id, new.payment_id, new.base_amount, new.rate, new.amount, new.created_at)
     is distinct from row(old.affiliate_user_id, old.referral_id, old.referred_user_id, old.invoice_id, old.payment_id, old.base_amount, old.rate, old.amount, old.created_at) then
    raise exception 'Commission amounts cannot be changed.' using errcode = '42501';
  end if;
  if old.status = 'paid' and new.status <> 'paid' then raise exception 'A paid commission is final.' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists st_commission_guard on public.commissions;
create trigger st_commission_guard before update or delete on public.commissions for each row execute function public.st_commission_guard();

-- payouts: amount fixed; a processed payout is final
create or replace function public.st_payout_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Payout records cannot be deleted.' using errcode = '42501'; end if;
  if new.amount <> old.amount or new.affiliate_user_id <> old.affiliate_user_id then raise exception 'Payout amounts cannot be changed.' using errcode = '42501'; end if;
  if old.status <> 'requested' and row(new.*) is distinct from row(old.*) then raise exception 'This payout is already processed.' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists st_payout_guard on public.payouts;
create trigger st_payout_guard before update or delete on public.payouts for each row execute function public.st_payout_guard();

-- a payment's invoice link is fixed once set
create or replace function public.st_payment_invoice_fixed() returns trigger language plpgsql as $$
begin
  if old.invoice_id is not null and new.invoice_id is distinct from old.invoice_id then
    raise exception 'A payment''s invoice cannot be changed.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists st_payment_invoice_fixed on public.payments;
create trigger st_payment_invoice_fixed before update on public.payments for each row execute function public.st_payment_invoice_fixed();

-- ---------------------------------------------------------------- the real services SocialTush already offers (from the Services page)
insert into public.service_categories (name, slug, sort) values
  ('Social media', 'social-media', 1), ('SEO', 'seo', 2), ('Websites & email', 'websites-email', 3), ('Content & design', 'content-design', 4)
on conflict (slug) do nothing;
insert into public.services (category_id, name, slug, summary, price_type, price, delivery_days, status, sort)
select c.id, v.name, v.slug, v.summary, v.price_type, v.price, null, 'published', v.sort
from (values
  ('social-media', 'Social media ad consultation', 'social-media-ad-consultation', 'A focused 30-minute session where we analyse your objectives, audience and budget, then give you a clear ad plan.', 'fixed', 15::numeric, 1),
  ('social-media', 'Social media marketing', 'social-media-marketing', 'Reach prospects where they already spend time: we build your brand on Facebook, X (Twitter), Instagram, LinkedIn and more.', 'quote', null, 2),
  ('seo', 'Search engine optimization (SEO)', 'seo', 'Improve your visibility and rankings on Google so more customers find you organically.', 'quote', null, 3),
  ('seo', 'Backlink building', 'backlink-building', 'High-quality, relevant links from other websites that build your authority and rankings.', 'quote', null, 4),
  ('websites-email', 'Live websites', 'live-website', 'A complete, well-designed website, from a simple business site to a full online store.', 'quote', null, 5),
  ('websites-email', 'Custom email addresses', 'custom-email-address', 'Professional addresses on your own domain, like name@yourbrand.com.', 'quote', null, 6),
  ('content-design', 'Articles & content writing', 'articles-content', 'Engaging articles written for your business that inform, educate and attract readers.', 'quote', null, 7),
  ('content-design', 'Logo design', 'logo-design', 'A customised logo that makes the right first impression.', 'quote', null, 8)
) as v(cat, name, slug, summary, price_type, price, sort)
join public.service_categories c on c.slug = v.cat
on conflict (slug) do nothing;

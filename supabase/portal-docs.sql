-- =====================================================================================
-- SocialTush: PAYMENT RECEIPTS and SERVICE COMPLETION RECEIPTS (run after portal-admin.sql)
--
--  * Every verified payment (status "succeeded" in public.payments) gets its OWN payment receipt record,
--    created by a database trigger in the same transaction as the payment. The PDF is rendered by the "portal"
--    Edge Function, stored in the private "portal" bucket and emailed to the client as an attachment.
--  * Service completion receipts are separate documents, created only by an administrator for a project that is
--    completed and whose invoice is paid. Drafts can be edited; issued documents are locked.
--  * Issued documents are never edited: a correction creates a replacement document that points to the original,
--    and the original stays on record. Every generation, issue, email and download is logged (document_events).
-- =====================================================================================

create sequence if not exists public.receipt_seq start 1;
create sequence if not exists public.completion_seq start 1;

create table if not exists public.payment_receipts (
  id             uuid primary key default gen_random_uuid(),
  number         text not null unique,
  payment_id     uuid not null references public.payments (id),
  invoice_id     uuid references public.invoices (id),
  user_id        uuid references auth.users (id),
  amount         numeric(12, 2) not null check (amount > 0),
  currency       text not null,
  method         text not null,
  reference      text not null,
  paid_at        timestamptz not null,
  balance_after  numeric(12, 2),                      -- open balance on the invoice right after this payment (null when not tied to a portal invoice)
  snapshot       jsonb not null,                      -- client details, invoice number, what was paid for, line items (as they were at payment time)
  status         text not null default 'issued' check (status in ('issued', 'replaced', 'void')),
  version        integer not null default 1,
  replaces_id    uuid references public.payment_receipts (id),
  replace_reason text check (replace_reason is null or char_length(replace_reason) between 5 and 500),
  storage_path   text,
  pdf_sha256     text,
  pdf_version    integer not null default 0,
  generated_at   timestamptz,
  emailed_at     timestamptz,
  created_by     uuid,                                -- null = automatic
  created_at     timestamptz not null default now()
);
create unique index if not exists payment_receipts_one_original on public.payment_receipts (payment_id) where replaces_id is null;
create index if not exists payment_receipts_user_idx on public.payment_receipts (user_id, paid_at desc);
create index if not exists payment_receipts_invoice_idx on public.payment_receipts (invoice_id);

create table if not exists public.completion_docs (
  id              uuid primary key default gen_random_uuid(),
  number          text unique,                         -- assigned when issued
  project_id      uuid not null references public.projects (id),
  invoice_id      uuid not null references public.invoices (id),
  receipt_id      uuid references public.payment_receipts (id),
  user_id         uuid not null references auth.users (id),
  status          text not null default 'draft' check (status in ('draft', 'issued', 'replaced', 'void')),
  service         text not null check (char_length(service) between 2 and 200),
  description     text not null check (char_length(description) between 10 and 8000),
  deliverables    text check (deliverables is null or char_length(deliverables) <= 5000),
  commenced_on    date,
  completed_on    date not null,
  delivery_status text not null default 'Delivered in full' check (char_length(delivery_status) between 2 and 120),
  acceptance      text check (acceptance is null or char_length(acceptance) <= 300),
  notes           text check (notes is null or char_length(notes) <= 3000),
  signatory_name  text check (signatory_name is null or char_length(signatory_name) <= 120),
  signatory_title text check (signatory_title is null or char_length(signatory_title) <= 120),
  snapshot        jsonb,                               -- client details + references, frozen when issued
  version         integer not null default 1,
  replaces_id     uuid references public.completion_docs (id),
  replace_reason  text check (replace_reason is null or char_length(replace_reason) between 5 and 500),
  storage_path    text,
  pdf_sha256      text,
  pdf_version     integer not null default 0,
  generated_at    timestamptz,
  emailed_at      timestamptz,
  issued_at       timestamptz,
  issued_by       uuid,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists completion_docs_user_idx on public.completion_docs (user_id, created_at desc);
create index if not exists completion_docs_project_idx on public.completion_docs (project_id);
create unique index if not exists completion_docs_one_open on public.completion_docs (project_id) where status in ('draft', 'issued');

create table if not exists public.document_events (
  id         bigint generated always as identity primary key,
  doc_type   text not null check (doc_type in ('receipt', 'completion')),
  doc_id     uuid not null,
  action     text not null check (action in ('created', 'generated', 'regenerated', 'issued', 'emailed', 'email_failed', 'downloaded', 'replaced', 'voided', 'edited')),
  actor      uuid,
  role       text check (role in ('client', 'admin', 'system')),
  ip         text,
  detail     jsonb,
  created_at timestamptz not null default now()
);
create index if not exists document_events_doc_idx on public.document_events (doc_type, doc_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['payment_receipts', 'completion_docs', 'document_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on sequence public.receipt_seq, public.completion_seq to service_role;

-- ---------------------------------------------------------------- protection
create or replace function public.st_receipt_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Payment receipts cannot be deleted.' using errcode = '42501'; end if;
  if row(new.number, new.payment_id, new.invoice_id, new.user_id, new.amount, new.currency, new.method, new.reference, new.paid_at, new.balance_after, new.snapshot, new.version, new.replaces_id, new.created_at)
     is distinct from row(old.number, old.payment_id, old.invoice_id, old.user_id, old.amount, old.currency, old.method, old.reference, old.paid_at, old.balance_after, old.snapshot, old.version, old.replaces_id, old.created_at) then
    raise exception 'An issued payment receipt cannot be edited. Create a replacement receipt instead.' using errcode = '42501';
  end if;
  if old.status <> 'issued' and new.status <> old.status then raise exception 'This receipt is already %.', old.status using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists st_receipt_guard on public.payment_receipts;
create trigger st_receipt_guard before update or delete on public.payment_receipts for each row execute function public.st_receipt_guard();

create or replace function public.st_completion_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Issued completion documents cannot be deleted.' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status <> 'draft' and row(new.number, new.project_id, new.invoice_id, new.receipt_id, new.user_id, new.service, new.description, new.deliverables, new.commenced_on, new.completed_on,
       new.delivery_status, new.acceptance, new.notes, new.signatory_name, new.signatory_title, new.snapshot, new.version, new.replaces_id, new.issued_at, new.issued_by)
     is distinct from row(old.number, old.project_id, old.invoice_id, old.receipt_id, old.user_id, old.service, old.description, old.deliverables, old.commenced_on, old.completed_on,
       old.delivery_status, old.acceptance, old.notes, old.signatory_name, old.signatory_title, old.snapshot, old.version, old.replaces_id, old.issued_at, old.issued_by) then
    raise exception 'An issued completion document cannot be edited. Create a replacement instead.' using errcode = '42501';
  end if;
  if old.status in ('replaced', 'void') and new.status <> old.status then raise exception 'This document is closed.' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists st_completion_guard on public.completion_docs;
create trigger st_completion_guard before update or delete on public.completion_docs for each row execute function public.st_completion_guard();

drop trigger if exists st_append_only on public.document_events;
create trigger st_append_only before update or delete on public.document_events for each row execute function public.st_append_only();
drop trigger if exists st_append_only_trunc on public.document_events;
create trigger st_append_only_trunc before truncate on public.document_events for each statement execute function public.st_append_only();

-- ---------------------------------------------------------------- receipt creation (automatic, from the verified payment record)
create or replace function public.st_receipt_snapshot(p public.payments)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i public.invoices; b public.billing_invoices; pr public.profiles; v_inv text; v_service text; v_desc text; v_items jsonb; v_disc numeric := 0; v_proj text; inq public.inquiries;
begin
  select * into pr from public.profiles where id = p.user_id;
  if p.invoice_id is not null then
    select * into i from public.invoices where id = p.invoice_id;
    v_inv := i.number; v_items := i.items; v_disc := i.discount;
    select ref || ' · ' || title into v_proj from public.projects where id = i.project_id or (i.quotation_id is not null and quotation_id = i.quotation_id) limit 1;
    v_service := coalesce((select title from public.quotations where id = i.quotation_id), (select string_agg(x ->> 'description', ', ') from jsonb_array_elements(i.items) x));
    v_desc := coalesce((select left(scope, 600) from public.quotations where id = i.quotation_id), i.notes, v_service);
  else
    select * into b from public.billing_invoices where payment_id = p.id order by created_at desc limit 1;
    if b.kind = 'consultation' then
      select * into inq from public.inquiries where ref = b.inquiry_ref;
      v_inv := coalesce(b.invoice_number, b.provider_order_id); v_service := 'Social media ad consultation';
      v_desc := 'Consultation booking ' || coalesce(b.inquiry_ref, '') || coalesce(' on ' || inq.booking_date::text || ' ' || coalesce(inq.booking_time::text, ''), '');
    elsif b.id is not null then
      v_inv := coalesce(b.invoice_number, b.provider_order_id);
      v_service := coalesce((select 'SocialTush ' || plan_name || ' subscription' from public.subscriptions where id = b.subscription_id), 'SocialTush subscription');
      v_desc := v_service || coalesce(' (' || to_char(b.period_start, 'DD Mon YYYY') || ' to ' || to_char(b.period_end, 'DD Mon YYYY') || ')', '');
    else
      v_inv := null;
      v_service := coalesce((select 'SocialTush ' || plan_name || ' subscription' from public.subscriptions where id = p.subscription_id), p.description, 'SocialTush services');
      v_desc := coalesce(p.description, v_service);
    end if;
    v_items := jsonb_build_array(jsonb_build_object('description', v_service, 'qty', 1, 'unit_price', p.amount, 'amount', p.amount));
  end if;
  return jsonb_build_object('client_name', coalesce(pr.full_name, split_part(p.customer_email, '@', 1)), 'client_email', p.customer_email, 'client_phone', pr.phone, 'client_company', pr.company,
    'client_country', pr.country, 'invoice_number', v_inv, 'service', left(coalesce(v_service, 'SocialTush services'), 300), 'description', left(coalesce(v_desc, ''), 1000),
    'items', coalesce(v_items, '[]'::jsonb), 'discount', coalesce(v_disc, 0), 'invoice_total', i.total, 'project', v_proj, 'tax', 0, 'fees', 0);
end $$;

create or replace function public.st_receipt_number() returns text language sql volatile as $$
  select 'ST-PAY-' || to_char(now() at time zone 'Africa/Nairobi', 'YYYY') || '-' || lpad(nextval('public.receipt_seq')::text, 6, '0');
$$;

create or replace function public.st_receipt_create(p_payment uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare p public.payments; v uuid; i public.invoices; v_bal numeric; v_paid_before numeric;
begin
  select * into p from public.payments where id = p_payment;
  if not found or p.status <> 'succeeded' then return null; end if;            -- never for failed / pending / cancelled payments
  select id into v from public.payment_receipts where payment_id = p.id and replaces_id is null;
  if found then return v; end if;
  if p.invoice_id is not null then
    select * into i from public.invoices where id = p.invoice_id;
    select coalesce(sum(amount), 0) into v_paid_before from public.payments x where x.invoice_id = p.invoice_id and x.status in ('succeeded', 'refunded') and x.id <> p.id
      and (x.paid_at, x.created_at) <= (p.paid_at, p.created_at);
    v_bal := greatest(i.total - i.credit_total - v_paid_before - p.amount, 0);
  end if;
  insert into public.payment_receipts (number, payment_id, invoice_id, user_id, amount, currency, method, reference, paid_at, balance_after, snapshot)
  values (public.st_receipt_number(), p.id, p.invoice_id, p.user_id, p.amount, p.currency, p.method, p.reference, p.paid_at, v_bal, public.st_receipt_snapshot(p))
  returning id into v;
  insert into public.document_events (doc_type, doc_id, action, role, detail) values ('receipt', v, 'created', 'system', jsonb_build_object('payment_id', p.id, 'amount', p.amount));
  return v;
end $$;

create or replace function public.st_payment_receipt_trigger() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'succeeded' and (tg_op = 'INSERT' or old.status is distinct from 'succeeded') then
    perform public.st_receipt_create(new.id);
  end if;
  return new;
end $$;
drop trigger if exists st_payment_receipt on public.payments;
create trigger st_payment_receipt after insert or update of status on public.payments for each row execute function public.st_payment_receipt_trigger();

-- ---------------------------------------------------------------- PDF bookkeeping (called by the Edge Function)
create or replace function public.st_docs_pending()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'receipts', (select coalesce(json_agg(r.id), '[]') from (select id from public.payment_receipts where storage_path is null and status = 'issued' order by created_at limit 10) r),
    'completions', (select coalesce(json_agg(c.id), '[]') from (select id from public.completion_docs where storage_path is null and status = 'issued' order by issued_at limit 10) c));
$$;

-- full data for rendering a document
create or replace function public.st_doc_render_data(p_type text, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare r public.payment_receipts; c public.completion_docs;
begin
  if p_type = 'receipt' then
    select * into r from public.payment_receipts where id = p_id;
    if not found then raise exception 'Receipt not found.' using errcode = 'P0002'; end if;
    return json_build_object('doc', to_jsonb(r), 'original', (select json_build_object('number', o.number) from public.payment_receipts o where o.id = r.replaces_id),
      'refunded', (select coalesce(sum(amount), 0) from public.refunds where payment_id = r.payment_id));
  end if;
  select * into c from public.completion_docs where id = p_id;
  if not found then raise exception 'Document not found.' using errcode = 'P0002'; end if;
  return json_build_object('doc', to_jsonb(c), 'original', (select json_build_object('number', o.number) from public.completion_docs o where o.id = c.replaces_id));
end $$;

create or replace function public.st_doc_saved(p_type text, p_id uuid, p_path text, p_sha text, p_actor uuid, p_action text)
returns json language plpgsql security definer set search_path = public as $$
declare v_old text; v_ver int;
begin
  if p_type = 'receipt' then
    select storage_path into v_old from public.payment_receipts where id = p_id;
    update public.payment_receipts set storage_path = p_path, pdf_sha256 = p_sha, pdf_version = pdf_version + 1, generated_at = now() where id = p_id returning pdf_version into v_ver;
  else
    select storage_path into v_old from public.completion_docs where id = p_id;
    update public.completion_docs set storage_path = p_path, pdf_sha256 = p_sha, pdf_version = pdf_version + 1, generated_at = now() where id = p_id returning pdf_version into v_ver;
  end if;
  if not found then raise exception 'Document not found.' using errcode = 'P0002'; end if;
  insert into public.document_events (doc_type, doc_id, action, actor, role, detail)
  values (p_type, p_id, p_action, p_actor, case when p_actor is null then 'system' else 'admin' end, jsonb_build_object('pdf_version', v_ver, 'sha256', p_sha, 'previous_file', v_old));
  return json_build_object('pdf_version', v_ver);
end $$;

create or replace function public.st_doc_email_target(p_type text, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare r public.payment_receipts; c public.completion_docs;
begin
  if p_type = 'receipt' then
    select * into r from public.payment_receipts where id = p_id;
    if r.emailed_at is not null or r.status <> 'issued' or r.storage_path is null then return null; end if;
    return json_build_object('email', r.snapshot ->> 'client_email', 'name', r.snapshot ->> 'client_name', 'number', r.number, 'path', r.storage_path, 'amount', r.amount, 'currency', r.currency,
      'invoice', r.snapshot ->> 'invoice_number', 'service', r.snapshot ->> 'service', 'balance', r.balance_after);
  end if;
  select * into c from public.completion_docs where id = p_id;
  if c.emailed_at is not null or c.status <> 'issued' or c.storage_path is null then return null; end if;
  return json_build_object('email', c.snapshot ->> 'client_email', 'name', c.snapshot ->> 'client_name', 'number', c.number, 'path', c.storage_path, 'service', c.service, 'project', c.snapshot ->> 'project_ref');
end $$;

create or replace function public.st_doc_emailed(p_type text, p_id uuid, p_ok boolean, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    if p_type = 'receipt' then update public.payment_receipts set emailed_at = now() where id = p_id;
    else update public.completion_docs set emailed_at = now() where id = p_id; end if;
  end if;
  insert into public.document_events (doc_type, doc_id, action, role, detail) values (p_type, p_id, case when p_ok then 'emailed' else 'email_failed' end, 'system', case when p_error is not null then jsonb_build_object('error', left(p_error, 300)) end);
end $$;

-- ---------------------------------------------------------------- listings and downloads
create or replace function public.st_docs_client(p_user uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'receipts', (select coalesce(json_agg(x order by x.paid_at desc), '[]') from (
      select r.id, r.number, r.snapshot ->> 'invoice_number' as invoice_number, r.paid_at, r.snapshot ->> 'service' as service, r.amount, r.currency, r.method, r.reference,
        r.balance_after, r.version, (r.storage_path is not null) as ready, p.status as payment_status,
        (select coalesce(sum(amount), 0) from public.refunds f where f.payment_id = r.payment_id) as refunded,
        (select o.number from public.payment_receipts o where o.id = r.replaces_id) as replaces
      from public.payment_receipts r join public.payments p on p.id = r.payment_id where r.user_id = p_user and r.status = 'issued') x),
    'completions', (select coalesce(json_agg(x order by x.completed_on desc), '[]') from (
      select c.id, c.number, (select number from public.invoices i where i.id = c.invoice_id) as invoice_number, c.service, (select ref from public.projects pr where pr.id = c.project_id) as project_ref,
        c.completed_on, c.delivery_status, c.status, c.issued_at, (c.storage_path is not null) as ready,
        (select o.number from public.completion_docs o where o.id = c.replaces_id) as replaces
      from public.completion_docs c where c.user_id = p_user and c.status = 'issued') x));
$$;

create or replace function public.st_docs_admin(p_kind text, p_search text, p_from timestamptz, p_to timestamptz)
returns json language sql stable security definer set search_path = public as $$
  select case when p_kind = 'completions' then
    (select coalesce(json_agg(x order by x.created_at desc), '[]') from (
      select c.id, c.number, c.status, c.service, c.completed_on, c.issued_at, c.created_at, c.version, c.project_id, c.invoice_id, c.user_id, (c.storage_path is not null) as ready, c.emailed_at,
        (select number from public.invoices i where i.id = c.invoice_id) as invoice_number, (select ref from public.projects pr where pr.id = c.project_id) as project_ref,
        (select json_build_object('email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = c.user_id) as client,
        (select o.number from public.completion_docs o where o.id = c.replaces_id) as replaces
      from public.completion_docs c left join public.profiles p on p.id = c.user_id
      where (coalesce(p_search, '') = '' or c.number ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%' or p.full_name ilike '%' || p_search || '%'
             or exists (select 1 from public.invoices i where i.id = c.invoice_id and i.number ilike '%' || p_search || '%'))
        and (p_from is null or c.created_at >= p_from) and (p_to is null or c.created_at <= p_to)
      order by c.created_at desc limit 500) x)
  else
    (select coalesce(json_agg(x order by x.paid_at desc), '[]') from (
      select r.id, r.number, r.status, r.paid_at, r.amount, r.currency, r.method, r.reference, r.balance_after, r.version, r.invoice_id, r.user_id, r.payment_id, r.created_at,
        r.snapshot ->> 'invoice_number' as invoice_number, r.snapshot ->> 'service' as service, r.snapshot ->> 'client_name' as client_name, r.snapshot ->> 'client_email' as client_email,
        (r.storage_path is not null) as ready, r.emailed_at, r.pdf_version, (select o.number from public.payment_receipts o where o.id = r.replaces_id) as replaces,
        (select coalesce(sum(amount), 0) from public.refunds f where f.payment_id = r.payment_id) as refunded
      from public.payment_receipts r
      where (coalesce(p_search, '') = '' or r.number ilike '%' || p_search || '%' or r.reference ilike '%' || p_search || '%' or (r.snapshot ->> 'invoice_number') ilike '%' || p_search || '%'
             or (r.snapshot ->> 'client_name') ilike '%' || p_search || '%' or (r.snapshot ->> 'client_email') ilike '%' || p_search || '%')
        and (p_from is null or r.paid_at >= p_from) and (p_to is null or r.paid_at <= p_to)
      order by r.paid_at desc limit 500) x)
  end;
$$;

create or replace function public.st_doc_history(p_type text, p_id uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select e.action, e.role, e.ip, e.detail, e.created_at, (select email from public.profiles p where p.id = e.actor) as actor_email
    from public.document_events e where e.doc_type = p_type and e.doc_id = p_id) x;
$$;

create or replace function public.st_doc_access(p_user uuid, p_is_admin boolean, p_type text, p_id uuid, p_ip text)
returns json language plpgsql security definer set search_path = public as $$
declare v_path text; v_num text; v_owner uuid; v_status text;
begin
  if p_type = 'receipt' then select storage_path, number, user_id, status into v_path, v_num, v_owner, v_status from public.payment_receipts where id = p_id;
  elsif p_type = 'completion' then select storage_path, number, user_id, status into v_path, v_num, v_owner, v_status from public.completion_docs where id = p_id;
  end if;
  if v_owner is null and v_num is null or (not p_is_admin and (v_owner is distinct from p_user or v_status <> 'issued')) then raise exception 'Document not found.' using errcode = 'P0002'; end if;
  if not p_is_admin then perform public.st_portal_active(p_user); end if;
  if v_path is null then raise exception 'The PDF is being prepared. Try again in a minute.' using errcode = '22023'; end if;
  insert into public.document_events (doc_type, doc_id, action, actor, role, ip) values (p_type, p_id, 'downloaded', p_user, case when p_is_admin then 'admin' else 'client' end, p_ip);
  return json_build_object('storage_path', v_path, 'file_name', coalesce(v_num, 'document') || '.pdf');
end $$;

-- ---------------------------------------------------------------- receipt replacement (corrections never overwrite the original)
create or replace function public.st_receipt_replace(p_actor uuid, p_id uuid, p_reason text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare r public.payment_receipts; p public.payments; n uuid;
begin
  select * into r from public.payment_receipts where id = p_id for update;
  if not found then raise exception 'Receipt not found.' using errcode = 'P0002'; end if;
  if r.status <> 'issued' then raise exception 'Only the current receipt can be replaced.' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give the reason for the correction (at least 5 characters).' using errcode = '22023'; end if;
  select * into p from public.payments where id = r.payment_id;
  update public.payment_receipts set status = 'replaced' where id = r.id;
  -- amounts, reference and date always come from the payment record itself; the client details/description are refreshed
  insert into public.payment_receipts (number, payment_id, invoice_id, user_id, amount, currency, method, reference, paid_at, balance_after, snapshot, version, replaces_id, replace_reason, created_by)
  values (split_part(r.number, '-R', 1) || '-R' || r.version, r.payment_id, r.invoice_id, r.user_id, p.amount, p.currency, p.method, p.reference, p.paid_at, r.balance_after,
          public.st_receipt_snapshot(p) || jsonb_build_object('corrects', r.number), r.version + 1, r.id, trim(p_reason), p_actor)
  returning id into n;
  insert into public.document_events (doc_type, doc_id, action, actor, role, ip, detail) values ('receipt', r.id, 'replaced', p_actor, 'admin', p_ip, jsonb_build_object('replacement', n, 'reason', trim(p_reason)));
  insert into public.document_events (doc_type, doc_id, action, actor, role, ip, detail) values ('receipt', n, 'created', p_actor, 'admin', p_ip, jsonb_build_object('replaces', r.number, 'reason', trim(p_reason)));
  perform public.st_audit(p_actor, 'receipt.replace', 'receipt', r.id::text, jsonb_build_object('number', r.number), jsonb_build_object('replacement', n, 'reason', trim(p_reason)), p_ip, p_ua);
  return json_build_object('id', n, 'replaces', r.number);
end $$;

-- ---------------------------------------------------------------- service completion receipts
create or replace function public.st_completion_prefill(p_project uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare pr public.projects; q public.quotations; i public.invoices; r public.payment_receipts; v_files text; v_approved timestamptz;
begin
  select * into pr from public.projects where id = p_project;
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  select * into q from public.quotations where id = pr.quotation_id;
  select * into i from public.invoices where (project_id = pr.id or (pr.quotation_id is not null and quotation_id = pr.quotation_id)) and status = 'paid' order by paid_at desc limit 1;
  select * into r from public.payment_receipts where invoice_id = i.id and status = 'issued' order by paid_at desc limit 1;
  select string_agg('• ' || d.title || ' (version ' || d.current_version || ')', E'\n' order by d.created_at) into v_files from public.deliverables d where d.project_id = pr.id and d.current_version > 0;
  select created_at into v_approved from public.project_updates where project_id = pr.id and kind = 'status' and body like 'The client approved the delivery%' order by created_at desc limit 1;
  return json_build_object('project', json_build_object('id', pr.id, 'ref', pr.ref, 'status', pr.status, 'title', pr.title), 'invoice', case when i.id is not null then json_build_object('id', i.id, 'number', i.number) end,
    'receipt', case when r.id is not null then json_build_object('id', r.id, 'number', r.number) end,
    'service', pr.title, 'description', coalesce(q.accepted_snapshot ->> 'scope', pr.description, pr.title),
    'deliverables', nullif(concat_ws(E'\n\n', q.accepted_snapshot ->> 'deliverables', case when v_files is not null then E'Files delivered:\n' || v_files end), ''),
    'commenced_on', coalesce(pr.start_date, pr.created_at::date), 'completed_on', coalesce(pr.completed_at, now())::date,
    'acceptance', case when v_approved is not null then 'Approved by the client in the SocialTush dashboard on ' || to_char(v_approved at time zone 'Africa/Nairobi', 'DD Mon YYYY') else 'Completion confirmed by SocialTush' end);
end $$;

create or replace function public.st_completion_save(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare c public.completion_docs; pr public.projects; pf json; v_inv uuid; v_rec uuid;
begin
  if nullif(p_data ->> 'id', '') is null then
    select * into pr from public.projects where id = (p_data ->> 'project_id')::uuid;
    if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
    if pr.status = 'cancelled' then raise exception 'This project was cancelled. A completion receipt cannot be issued for cancelled work.' using errcode = '22023'; end if;
    if pr.status <> 'completed' then raise exception 'The project is not completed yet (status: %). Mark it completed first.', replace(pr.status, '_', ' ') using errcode = '22023'; end if;
    if exists (select 1 from public.completion_docs where project_id = pr.id and status in ('draft', 'issued')) then
      raise exception 'This project already has a completion receipt (draft or issued). Open it instead, or replace the issued one.' using errcode = '22023';
    end if;
    pf := public.st_completion_prefill(pr.id);
    v_inv := ((pf -> 'invoice') ->> 'id')::uuid; v_rec := ((pf -> 'receipt') ->> 'id')::uuid;
    if v_inv is null then raise exception 'This project has no paid invoice. A completion receipt is issued against a paid invoice.' using errcode = '22023'; end if;
    insert into public.completion_docs (project_id, invoice_id, receipt_id, user_id, service, description, deliverables, commenced_on, completed_on, delivery_status, acceptance, notes, signatory_name, signatory_title, created_by)
    values (pr.id, v_inv, v_rec, pr.user_id, coalesce(nullif(trim(p_data ->> 'service'), ''), pf ->> 'service'), coalesce(nullif(trim(p_data ->> 'description'), ''), pf ->> 'description'),
            coalesce(nullif(trim(p_data ->> 'deliverables'), ''), pf ->> 'deliverables'), coalesce(nullif(p_data ->> 'commenced_on', '')::date, (pf ->> 'commenced_on')::date),
            coalesce(nullif(p_data ->> 'completed_on', '')::date, (pf ->> 'completed_on')::date), coalesce(nullif(trim(p_data ->> 'delivery_status'), ''), 'Delivered in full'),
            coalesce(nullif(trim(p_data ->> 'acceptance'), ''), pf ->> 'acceptance'), nullif(trim(coalesce(p_data ->> 'notes', '')), ''),
            nullif(trim(coalesce(p_data ->> 'signatory_name', '')), ''), nullif(trim(coalesce(p_data ->> 'signatory_title', '')), ''), p_actor)
    returning * into c;
    insert into public.document_events (doc_type, doc_id, action, actor, role, ip) values ('completion', c.id, 'created', p_actor, 'admin', p_ip);
  else
    select * into c from public.completion_docs where id = (p_data ->> 'id')::uuid for update;
    if not found then raise exception 'Document not found.' using errcode = 'P0002'; end if;
    if c.status <> 'draft' then raise exception 'Only drafts can be edited. Create a replacement for an issued document.' using errcode = '22023'; end if;
    update public.completion_docs set service = coalesce(nullif(trim(p_data ->> 'service'), ''), service), description = coalesce(nullif(trim(p_data ->> 'description'), ''), description),
      deliverables = case when p_data ? 'deliverables' then nullif(trim(p_data ->> 'deliverables'), '') else deliverables end,
      commenced_on = case when p_data ? 'commenced_on' then nullif(p_data ->> 'commenced_on', '')::date else commenced_on end,
      completed_on = coalesce(nullif(p_data ->> 'completed_on', '')::date, completed_on), delivery_status = coalesce(nullif(trim(p_data ->> 'delivery_status'), ''), delivery_status),
      acceptance = case when p_data ? 'acceptance' then nullif(trim(p_data ->> 'acceptance'), '') else acceptance end, notes = case when p_data ? 'notes' then nullif(trim(p_data ->> 'notes'), '') else notes end,
      signatory_name = case when p_data ? 'signatory_name' then nullif(trim(p_data ->> 'signatory_name'), '') else signatory_name end,
      signatory_title = case when p_data ? 'signatory_title' then nullif(trim(p_data ->> 'signatory_title'), '') else signatory_title end, updated_at = now()
    where id = c.id returning * into c;
    insert into public.document_events (doc_type, doc_id, action, actor, role, ip) values ('completion', c.id, 'edited', p_actor, 'admin', p_ip);
  end if;
  if c.commenced_on is not null and c.completed_on < c.commenced_on then raise exception 'The completion date is before the start date.' using errcode = '22023'; end if;
  if c.completed_on > (now() at time zone 'Africa/Nairobi')::date then raise exception 'The completion date cannot be in the future.' using errcode = '22023'; end if;
  return row_to_json(c);
end $$;

create or replace function public.st_completion_action(p_actor uuid, p_id uuid, p_action text, p_reason text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare c public.completion_docs; pr public.projects; i public.invoices; p public.profiles; n public.completion_docs;
begin
  select * into c from public.completion_docs where id = p_id for update;
  if not found then raise exception 'Document not found.' using errcode = 'P0002'; end if;
  if p_action = 'issue' then
    if c.status <> 'draft' then raise exception 'Only drafts can be issued.' using errcode = '22023'; end if;
    select * into pr from public.projects where id = c.project_id;
    select * into i from public.invoices where id = c.invoice_id;
    if pr.status <> 'completed' then raise exception 'The project is no longer marked completed (status: %). It cannot be certified as completed.', replace(pr.status, '_', ' ') using errcode = '22023'; end if;
    if i.status <> 'paid' then raise exception 'Invoice % is not paid.', i.number using errcode = '22023'; end if;
    select * into p from public.profiles where id = c.user_id;
    update public.completion_docs set status = 'issued', number = 'ST-SCR-' || to_char(now() at time zone 'Africa/Nairobi', 'YYYY') || '-' || lpad(nextval('public.completion_seq')::text, 6, '0'),
      issued_at = now(), issued_by = p_actor, updated_at = now(),
      snapshot = jsonb_build_object('client_name', coalesce(p.full_name, split_part(p.email, '@', 1)), 'client_email', p.email, 'client_phone', p.phone, 'client_company', p.company, 'client_country', p.country,
        'invoice_number', i.number, 'receipt_number', (select number from public.payment_receipts where id = c.receipt_id), 'project_ref', pr.ref, 'project_title', pr.title,
        'invoice_total', i.total, 'issued_by_email', (select email from public.profiles where id = p_actor))
    where id = c.id returning * into c;
    insert into public.document_events (doc_type, doc_id, action, actor, role, ip, detail) values ('completion', c.id, 'issued', p_actor, 'admin', p_ip, jsonb_build_object('number', c.number));
    perform public.st_portal_notify(c.user_id, 'project', 'Service completion receipt ' || c.number, 'SocialTush has issued a service completion receipt for “' || c.service || '” (project ' || pr.ref || '). Download it from My documents in your dashboard.', '/portal/#/documents', false);
    perform public.st_audit(p_actor, 'completion.issue', 'project', pr.id::text, null, jsonb_build_object('number', c.number, 'invoice', i.number), p_ip, p_ua);
    return row_to_json(c);
  elsif p_action = 'delete' then
    if c.status <> 'draft' then raise exception 'Only drafts can be deleted.' using errcode = '22023'; end if;
    delete from public.completion_docs where id = c.id;
    return json_build_object('deleted', true);
  elsif p_action in ('replace', 'void') then
    if c.status <> 'issued' then raise exception 'Only an issued document can be %.', case when p_action = 'void' then 'voided' else 'replaced' end using errcode = '22023'; end if;
    if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give the reason (at least 5 characters).' using errcode = '22023'; end if;
    update public.completion_docs set status = case when p_action = 'void' then 'void' else 'replaced' end, replace_reason = trim(p_reason), updated_at = now() where id = c.id;
    insert into public.document_events (doc_type, doc_id, action, actor, role, ip, detail) values ('completion', c.id, case when p_action = 'void' then 'voided' else 'replaced' end, p_actor, 'admin', p_ip, jsonb_build_object('reason', trim(p_reason)));
    perform public.st_audit(p_actor, 'completion.' || p_action, 'project', c.project_id::text, jsonb_build_object('number', c.number), jsonb_build_object('reason', trim(p_reason)), p_ip, p_ua);
    if p_action = 'void' then return json_build_object('voided', true); end if;
    -- replacement starts as an editable draft copy that references the original
    insert into public.completion_docs (project_id, invoice_id, receipt_id, user_id, service, description, deliverables, commenced_on, completed_on, delivery_status, acceptance, notes, signatory_name, signatory_title,
                                        version, replaces_id, replace_reason, created_by)
    values (c.project_id, c.invoice_id, c.receipt_id, c.user_id, c.service, c.description, c.deliverables, c.commenced_on, c.completed_on, c.delivery_status, c.acceptance, c.notes, c.signatory_name, c.signatory_title,
            c.version + 1, c.id, trim(p_reason), p_actor)
    returning * into n;
    insert into public.document_events (doc_type, doc_id, action, actor, role, ip, detail) values ('completion', n.id, 'created', p_actor, 'admin', p_ip, jsonb_build_object('replaces', c.number));
    return row_to_json(n);
  end if;
  raise exception 'Unknown action.' using errcode = '22023';
end $$;

create or replace function public.st_completion_get(p_id uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('doc', to_jsonb(c), 'project', (select json_build_object('id', pr.id, 'ref', pr.ref, 'status', pr.status, 'title', pr.title) from public.projects pr where pr.id = c.project_id),
    'invoice', (select json_build_object('id', i.id, 'number', i.number, 'status', i.status) from public.invoices i where i.id = c.invoice_id),
    'receipt', (select json_build_object('id', r.id, 'number', r.number) from public.payment_receipts r where r.id = c.receipt_id),
    'client', (select json_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = c.user_id),
    'original', (select json_build_object('id', o.id, 'number', o.number) from public.completion_docs o where o.id = c.replaces_id),
    'history', public.st_doc_history('completion', c.id))
  from public.completion_docs c where c.id = p_id;
$$;

-- ---------------------------------------------------------------- receipts for verified payments recorded before this upgrade
do $$
declare p record;
begin
  for p in select id from public.payments where status = 'succeeded' and not exists (select 1 from public.payment_receipts r where r.payment_id = payments.id) order by paid_at loop
    perform public.st_receipt_create(p.id);
  end loop;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'st\_doc%' or p.proname like 'st\_receipt\_%' or p.proname like 'st\_completion\_%' or p.proname like 'st\_docs\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- =====================================================================================
-- SocialTush client portal: SHARED + CLIENT LOGIC (run after portal-schema.sql)
-- Every function takes the caller's own user id from the Edge Function (verified token) and checks ownership.
-- =====================================================================================

-- ---------------------------------------------------------------- shared helpers
create or replace function public.st_portal_setting(p_key text, p_default jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.platform_settings where key = p_key), p_default);
$$;

create or replace function public.st_portal_active(p_user uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    raise exception 'Your account is not active. Contact support@socialtush.com.' using errcode = '42501';
  end if;
end $$;

-- in-dashboard notification; p_email queues an email that the Edge Function sends right after the action
create or replace function public.st_portal_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_email boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if p_user is null then return null; end if;
  insert into public.notifications (user_id, audience, kind, title, body, link, email_status)
  values (p_user, 'one', p_kind, left(p_title, 140), left(p_body, 5000), p_link, case when p_email then 'pending' else 'not_requested' end)
  returning id into v;
  return v;
end $$;

-- the same notice for every administrator (the superadmin gets it in the dashboard and by email)
create or replace function public.st_portal_notify_admins(p_kind text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = public as $$
declare r record; v_mail boolean := coalesce((public.st_portal_setting('portal_admin_email_alerts', 'true'))::text::boolean, true);
begin
  for r in select user_id from public.admin_roles loop
    perform public.st_portal_notify(r.user_id, p_kind, p_title, p_body, p_link, v_mail);
  end loop;
end $$;

-- queued emails for the Edge Function to deliver (only for the given users, recent, small batch)
create or replace function public.st_portal_pending_emails(p_users uuid[])
returns json language sql security definer set search_path = public as $$
  select coalesce(json_agg(x), '[]'::json) from (
    select n.id, n.title, n.body, n.link, u.email, p.full_name
    from public.notifications n join auth.users u on u.id = n.user_id left join public.profiles p on p.id = n.user_id
    where n.email_status = 'pending' and n.created_at > now() - interval '1 day'
      and (p_users is null or n.user_id = any (p_users))
    order by n.created_at limit 25) x;
$$;
create or replace function public.st_portal_email_result(p_id uuid, p_ok boolean, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.notifications set email_status = case when p_ok then 'sent' else 'failed' end,
    email_sent = case when p_ok then 1 else 0 end, email_failed = case when p_ok then 0 else 1 end, email_error = left(p_error, 300)
  where id = p_id and email_status = 'pending';
$$;

-- line items -> normalised array + totals (computed on the server, never trusted from the browser)
create or replace function public.st_portal_lines(p_items jsonb, p_discount numeric)
returns jsonb language plpgsql immutable as $$
declare it jsonb; v_out jsonb := '[]'; v_sub numeric := 0; v_qty numeric; v_price numeric; v_desc text;
begin
  if jsonb_typeof(p_items) = 'string' then p_items := (p_items #>> '{}')::jsonb; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one line item.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Up to 50 line items.' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_desc := trim(coalesce(it ->> 'description', ''));
    v_qty := coalesce(nullif(it ->> 'qty', '')::numeric, 1);
    v_price := nullif(it ->> 'unit_price', '')::numeric;
    if char_length(v_desc) < 2 or char_length(v_desc) > 300 then raise exception 'Each line needs a description (2–300 characters).' using errcode = '22023'; end if;
    if v_qty <= 0 or v_qty > 100000 then raise exception 'Quantity must be more than 0.' using errcode = '22023'; end if;
    if v_price is null or v_price < 0 or v_price > 10000000 then raise exception 'Enter a valid unit price for “%”.', v_desc using errcode = '22023'; end if;
    v_out := v_out || jsonb_build_object('description', v_desc, 'qty', round(v_qty, 2), 'unit_price', round(v_price, 2), 'amount', round(v_qty * v_price, 2));
    v_sub := v_sub + round(v_qty * v_price, 2);
  end loop;
  p_discount := round(coalesce(p_discount, 0), 2);
  if p_discount < 0 or p_discount > v_sub then raise exception 'The discount cannot be more than the subtotal.' using errcode = '22023'; end if;
  return jsonb_build_object('items', v_out, 'subtotal', v_sub, 'discount', p_discount, 'total', v_sub - p_discount);
end $$;

create or replace function public.st_portal_balance(i public.invoices) returns numeric
language sql immutable as $$ select greatest(i.total - i.credit_total - i.amount_paid, 0) $$;

-- ---------------------------------------------------------------- catalogue (client view: published only)
create or replace function public.st_portal_services(p_admin boolean)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'categories', (select coalesce(json_agg(c order by c.sort, c.name), '[]') from public.service_categories c),
    'services', (select coalesce(json_agg(json_build_object('id', s.id, 'category_id', s.category_id, 'category', c.name, 'name', s.name, 'slug', s.slug,
        'summary', s.summary, 'description', s.description, 'price_type', s.price_type, 'price', s.price, 'currency', s.currency,
        'delivery_days', s.delivery_days, 'status', s.status, 'sort', s.sort, 'updated_at', s.updated_at,
        'requests', case when p_admin then (select count(*) from public.service_requests r where r.service_id = s.id) end) order by c.sort, s.sort, s.name), '[]')
      from public.services s join public.service_categories c on c.id = s.category_id
      where p_admin or s.status = 'published'));
$$;

-- ---------------------------------------------------------------- service requests
create or replace function public.st_portal_request_create(p_user uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.service_requests; s public.services; c text; v_urls text[]; u text; v_name text;
begin
  perform public.st_portal_active(p_user);
  if (select count(*) from public.service_requests where user_id = p_user and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You have sent many requests in the last hour. Please wait a little.' using errcode = '22023';
  end if;
  if nullif(p_data ->> 'service_id', '') is not null then
    select * into s from public.services where id = (p_data ->> 'service_id')::uuid and status = 'published';
    if not found then raise exception 'That service is not available.' using errcode = '22023'; end if;
    select name into c from public.service_categories where id = s.category_id;
    v_name := s.name;
  else
    v_name := trim(coalesce(p_data ->> 'service_name', '')); c := 'Other';
    if char_length(v_name) < 2 then raise exception 'Choose a service or describe the service you need.' using errcode = '22023'; end if;
  end if;
  if char_length(trim(coalesce(p_data ->> 'requirements', ''))) not between 10 and 5000 then
    raise exception 'Describe your requirements (10–5000 characters).' using errcode = '22023';
  end if;
  v_urls := '{}';
  for u in select trim(x) from jsonb_array_elements_text(coalesce(p_data -> 'social_urls', '[]')) x loop
    if u = '' then continue; end if;
    if u !~* '^https?://[^\s]+$' or char_length(u) > 300 then raise exception 'Social media links must start with http:// or https:// (%).', left(u, 40) using errcode = '22023'; end if;
    v_urls := v_urls || u;
  end loop;
  insert into public.service_requests (ref, user_id, service_id, category, service_name, requirements, website_url, social_urls, target_country, target_audience, budget, timeline, instructions)
  values (public.st_portal_ref('SR'), p_user, s.id, c, left(v_name, 100), trim(coalesce(p_data ->> 'requirements', '')),
          nullif(trim(coalesce(p_data ->> 'website_url', '')), ''), v_urls, nullif(trim(coalesce(p_data ->> 'target_country', '')), ''),
          nullif(trim(coalesce(p_data ->> 'target_audience', '')), ''), nullif(p_data ->> 'budget', '')::numeric,
          nullif(trim(coalesce(p_data ->> 'timeline', '')), ''), nullif(trim(coalesce(p_data ->> 'instructions', '')), ''))
  returning * into v;
  perform public.st_portal_notify(p_user, 'request', 'We received your request ' || v.ref,
    'Thank you. Your request for ' || v.service_name || ' (' || v.ref || ') has been received. We will review it and send you a quotation.', '/portal/#/requests/' || v.id, true);
  perform public.st_portal_notify_admins('request', 'New service request ' || v.ref || ': ' || v.service_name,
    'A client sent a new request for ' || v.service_name || '.' || coalesce(' Budget: $' || v.budget::text || '.', '') || E'\n\n' || left(v.requirements, 600), '/admin/#/requests/' || v.id);
  perform public.st_audit(p_user, 'request.create', 'request', v.id::text, null, jsonb_build_object('ref', v.ref, 'service', v.service_name), p_ip, p_ua);
  return row_to_json(v);
end $$;

create or replace function public.st_portal_request_cancel(p_user uuid, p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v public.service_requests;
begin
  select * into v from public.service_requests where id = p_id and user_id = p_user for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if v.status not in ('received', 'under_review', 'quoted') then raise exception 'This request can no longer be cancelled.' using errcode = '22023'; end if;
  update public.service_requests set status = 'cancelled', updated_at = now() where id = p_id returning * into v;
  update public.quotations set status = 'withdrawn', updated_at = now() where request_id = p_id and status = 'sent';
  perform public.st_portal_notify_admins('request', 'Request ' || v.ref || ' cancelled by the client', v.service_name, '/admin/#/requests/' || v.id);
  return row_to_json(v);
end $$;

-- p_user null = administrator (sees every client and internal notes)
create or replace function public.st_portal_requests(p_user uuid, p_status text, p_search text)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select r.id, r.ref, r.user_id, r.service_name, r.category, r.status, r.budget, r.timeline, r.created_at, r.updated_at,
      case when p_user is null then (select json_build_object('email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = r.user_id) end as client,
      (select count(*) from public.quotations q where q.request_id = r.id and (p_user is null or q.status <> 'draft')) as quotations
    from public.service_requests r
    where (p_user is null or r.user_id = p_user)
      and (coalesce(p_status, '') = '' or r.status = p_status)
      and (coalesce(p_search, '') = '' or r.ref ilike '%' || p_search || '%' or r.service_name ilike '%' || p_search || '%'
           or (p_user is null and exists (select 1 from public.profiles p where p.id = r.user_id and (p.email ilike '%' || p_search || '%' or p.full_name ilike '%' || p_search || '%'))))
    order by r.created_at desc limit 300) x;
$$;

create or replace function public.st_portal_files_for(p_col text, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare v json;
begin
  execute format('select coalesce(json_agg(json_build_object(''id'', f.id, ''file_name'', f.file_name, ''mime'', f.mime, ''size_bytes'', f.size_bytes, ''version'', f.version,
      ''uploader_role'', f.uploader_role, ''created_at'', f.created_at, ''message_id'', f.message_id, ''deliverable_id'', f.deliverable_id, ''revision_id'', f.revision_id,
      ''downloads'', (select count(*) from public.file_downloads d where d.file_id = f.id)) order by f.created_at), ''[]'') from public.portal_files f where f.%I = $1', p_col)
  into v using p_id;
  return v;
end $$;

create or replace function public.st_portal_request_get(p_user uuid, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare r public.service_requests;
begin
  select * into r from public.service_requests where id = p_id and (p_user is null or user_id = p_user);
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  return json_build_object(
    'request', (to_jsonb(r) - case when p_user is null then '' else 'admin_note' end),
    'client', (select json_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'phone', p.phone, 'country', p.country, 'company', p.company) from public.profiles p where p.id = r.user_id),
    'files', public.st_portal_files_for('request_id', r.id),
    'quotations', (select coalesce(json_agg(json_build_object('id', q.id, 'ref', q.ref, 'version', q.version, 'status', q.status, 'title', q.title, 'total', q.total,
        'currency', q.currency, 'expires_at', q.expires_at, 'sent_at', q.sent_at, 'created_at', q.created_at) order by q.created_at desc), '[]')
      from public.quotations q where q.request_id = r.id and (p_user is null or q.status <> 'draft')),
    'project', (select json_build_object('id', pr.id, 'ref', pr.ref, 'status', pr.status) from public.projects pr where pr.request_id = r.id order by pr.created_at desc limit 1));
end $$;

-- ---------------------------------------------------------------- quotations (client side)
create or replace function public.st_portal_expire_quotes() returns void
language sql security definer set search_path = public as $$
  update public.quotations set status = 'expired', updated_at = now()
  where status = 'sent' and expires_at is not null and expires_at < (now() at time zone 'Africa/Nairobi')::date;
$$;

create or replace function public.st_portal_quotes(p_user uuid, p_status text)
returns json language plpgsql security definer set search_path = public as $$
begin
  perform public.st_portal_expire_quotes();
  return (select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select q.id, q.ref, q.version, q.status, q.title, q.total, q.currency, q.expires_at, q.estimated_delivery, q.sent_at, q.responded_at, q.created_at, q.request_id, q.user_id,
      (select r.ref from public.service_requests r where r.id = q.request_id) as request_ref,
      case when p_user is null then (select json_build_object('email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = q.user_id) end as client
    from public.quotations q
    where (p_user is null or (q.user_id = p_user and q.status <> 'draft')) and (coalesce(p_status, '') = '' or q.status = p_status)
    order by q.created_at desc limit 300) x);
end $$;

create or replace function public.st_portal_quote_get(p_user uuid, p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare q public.quotations;
begin
  perform public.st_portal_expire_quotes();
  select * into q from public.quotations where id = p_id and (p_user is null or (user_id = p_user and status <> 'draft'));
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  return json_build_object('quotation', to_jsonb(q),
    'request', (select json_build_object('id', r.id, 'ref', r.ref, 'service_name', r.service_name) from public.service_requests r where r.id = q.request_id),
    'client', (select json_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = q.user_id),
    'invoices', (select coalesce(json_agg(json_build_object('id', i.id, 'number', i.number, 'status', i.status, 'total', i.total)), '[]') from public.invoices i where i.quotation_id = q.id and (p_user is null or i.status <> 'draft')),
    'project', (select json_build_object('id', pr.id, 'ref', pr.ref, 'status', pr.status) from public.projects pr where pr.quotation_id = q.id),
    'history', (select coalesce(json_agg(json_build_object('id', h.id, 'version', h.version, 'status', h.status, 'total', h.total, 'created_at', h.created_at) order by h.version), '[]')
      from public.quotations h where h.ref = q.ref and (p_user is null or h.status <> 'draft')));
end $$;

-- issues the invoice for an approved quotation (full payment before work starts)
create or replace function public.st_portal_invoice_for_quote(q public.quotations, p_actor uuid)
returns public.invoices language plpgsql security definer set search_path = public as $$
declare i public.invoices; v_due int := coalesce((public.st_portal_setting('invoice_due_days', '7'))::text::int, 7);
begin
  select * into i from public.invoices where quotation_id = q.id and status not in ('void') limit 1;
  if found then return i; end if;
  insert into public.invoices (number, user_id, quotation_id, status, items, subtotal, discount, total, currency, notes, issued_at, due_date, created_by)
  values ('ST-INV-' || nextval('public.portal_invoice_seq'), q.user_id, q.id, 'issued', q.items, q.subtotal, q.discount, q.total, 'USD',
          'Payment for quotation ' || q.ref || ' (v' || q.version || '): ' || q.title || '. Work starts once this invoice is paid in full.', now(),
          ((now() at time zone 'Africa/Nairobi')::date + v_due), p_actor)
  returning * into i;
  perform public.st_portal_notify(q.user_id, 'invoice', 'Invoice ' || i.number || ' is ready: $' || to_char(i.total, 'FM999999990.00'),
    'Your invoice for “' || q.title || '” is ready. Pay with crypto or card from your dashboard; work starts as soon as the payment is confirmed.', '/portal/#/invoices/' || i.id, true);
  return i;
end $$;

create or replace function public.st_portal_quote_respond(p_user uuid, p_id uuid, p_decision text, p_note text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare q public.quotations; i public.invoices;
begin
  perform public.st_portal_active(p_user);
  perform public.st_portal_expire_quotes();
  select * into q from public.quotations where id = p_id and user_id = p_user for update;
  if not found or q.status = 'draft' then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if q.status = 'expired' then raise exception 'This quotation has expired. Ask us for an updated quotation.' using errcode = '22023'; end if;
  if q.status <> 'sent' then raise exception 'This quotation is already %.', q.status using errcode = '22023'; end if;
  if p_decision = 'approve' then
    update public.quotations set status = 'approved', responded_at = now(), client_note = nullif(left(trim(coalesce(p_note, '')), 1000), ''), updated_at = now(),
      accepted_snapshot = jsonb_build_object('ref', q.ref, 'version', q.version, 'title', q.title, 'scope', q.scope, 'deliverables', q.deliverables, 'items', q.items,
        'subtotal', q.subtotal, 'discount', q.discount, 'total', q.total, 'currency', q.currency, 'estimated_delivery', q.estimated_delivery, 'accepted_at', now(), 'accepted_by', p_user)
    where id = p_id returning * into q;
    update public.service_requests set status = 'approved', updated_at = now() where id = q.request_id and status in ('received', 'under_review', 'quoted');
    i := public.st_portal_invoice_for_quote(q, null);
    perform public.st_portal_notify(p_user, 'quotation', 'You approved quotation ' || q.ref, 'Thank you. The agreed scope is saved. Invoice ' || i.number || ' for $' || to_char(i.total, 'FM999999990.00') || ' is ready to pay.', '/portal/#/invoices/' || i.id, false);
    perform public.st_portal_notify_admins('quotation', 'Quotation ' || q.ref || ' approved ($' || to_char(q.total, 'FM999999990.00') || ')', 'The client approved “' || q.title || '”. Invoice ' || i.number || ' was issued automatically.', '/admin/#/quotations/' || q.id);
    perform public.st_audit(p_user, 'quotation.approve', 'quotation', q.id::text, jsonb_build_object('status', 'sent'), jsonb_build_object('status', 'approved', 'total', q.total, 'invoice', i.number), p_ip, p_ua);
    return json_build_object('quotation', row_to_json(q), 'invoice_id', i.id, 'invoice_number', i.number);
  elsif p_decision = 'decline' then
    update public.quotations set status = 'declined', responded_at = now(), client_note = nullif(left(trim(coalesce(p_note, '')), 1000), ''), updated_at = now()
    where id = p_id returning * into q;
    perform public.st_portal_notify_admins('quotation', 'Quotation ' || q.ref || ' declined', coalesce('Client note: ' || q.client_note, 'No reason given.'), '/admin/#/quotations/' || q.id);
    perform public.st_audit(p_user, 'quotation.decline', 'quotation', q.id::text, jsonb_build_object('status', 'sent'), jsonb_build_object('status', 'declined'), p_ip, p_ua);
    return json_build_object('quotation', row_to_json(q));
  end if;
  raise exception 'Choose approve or decline.' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------- invoices (shared reads)
create or replace function public.st_portal_invoices(p_user uuid, p_status text)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select i.id, i.number, i.status, i.total, i.amount_paid, i.credit_total, i.refund_total, public.st_portal_balance(i) as balance, i.currency,
      i.issued_at, i.due_date, i.paid_at, i.created_at, i.user_id, i.project_id, i.quotation_id,
      case when p_user is null then (select json_build_object('email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = i.user_id) end as client
    from public.invoices i
    where (p_user is null or (i.user_id = p_user and i.status <> 'draft')) and (coalesce(p_status, '') = '' or i.status = p_status
      or (p_status = 'outstanding' and i.status in ('issued', 'partially_paid')))
    order by i.created_at desc limit 500) x;
$$;

create or replace function public.st_portal_invoice_get(p_user uuid, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_id and (p_user is null or (user_id = p_user and status <> 'draft'));
  if not found then raise exception 'Invoice not found.' using errcode = 'P0002'; end if;
  return json_build_object('invoice', to_jsonb(i) || jsonb_build_object('balance', public.st_portal_balance(i)),
    'client', (select json_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'phone', p.phone, 'country', p.country, 'company', p.company) from public.profiles p where p.id = i.user_id),
    'payments', (select coalesce(json_agg(json_build_object('id', pa.id, 'amount', pa.amount, 'currency', pa.currency, 'method', pa.method, 'reference', pa.reference,
        'status', pa.status, 'paid_at', pa.paid_at, 'source', pa.source) order by pa.paid_at), '[]') from public.payments pa where pa.invoice_id = i.id),
    'credit_notes', (select coalesce(json_agg(c order by c.created_at), '[]') from public.credit_notes c where c.invoice_id = i.id),
    'refunds', (select coalesce(json_agg(json_build_object('id', r.id, 'payment_id', r.payment_id, 'amount', r.amount, 'method', r.method, 'reference', r.reference, 'reason', r.reason, 'created_at', r.created_at) order by r.created_at), '[]') from public.refunds r where r.invoice_id = i.id),
    'checkout', (select json_build_object('pay_url', b.pay_url, 'expires_at', b.expires_at, 'status', b.status, 'amount', b.amount) from public.billing_invoices b
      where b.portal_invoice_id = i.id and b.status in ('awaiting', 'detected', 'underpaid') and (b.expires_at is null or b.expires_at > now()) order by b.created_at desc limit 1),
    'project', (select json_build_object('id', pr.id, 'ref', pr.ref) from public.projects pr where pr.id = i.project_id or (i.quotation_id is not null and pr.quotation_id = i.quotation_id) limit 1),
    'quotation', (select json_build_object('id', q.id, 'ref', q.ref, 'version', q.version) from public.quotations q where q.id = i.quotation_id));
end $$;

-- JamesInvoicing checkout: what to charge (the open balance) and an existing open link to reuse
create or replace function public.st_portal_checkout_prepare(p_user uuid, p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare i public.invoices; b public.billing_invoices; p public.profiles;
begin
  perform public.st_portal_active(p_user);
  select * into i from public.invoices where id = p_id and user_id = p_user and status in ('issued', 'partially_paid');
  if not found then raise exception 'This invoice is not open for payment.' using errcode = '22023'; end if;
  if public.st_portal_balance(i) < 1 then raise exception 'The remaining balance is too small for online payment. Contact support.' using errcode = '22023'; end if;
  select * into b from public.billing_invoices where portal_invoice_id = i.id and status in ('awaiting', 'detected', 'underpaid')
    and (expires_at is null or expires_at > now() + interval '30 minutes') and amount = public.st_portal_balance(i) order by created_at desc limit 1;
  select * into p from public.profiles where id = p_user;
  return json_build_object('open', case when b.id is not null then json_build_object('pay_url', b.pay_url, 'expires_at', b.expires_at) end,
    'order_id', 'ST-PINV-' || i.number || '-' || to_char(now(), 'YYMMDDHH24MI'), 'amount', public.st_portal_balance(i), 'number', i.number,
    'email', p.email, 'name', p.full_name, 'user_id', p_user, 'invoice_id', i.id);
end $$;

create or replace function public.st_portal_checkout_save(p_user uuid, p_id uuid, p_order_id text, p_amount numeric, p_provider jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v public.billing_invoices; p public.profiles;
begin
  select * into p from public.profiles where id = p_user;
  if not exists (select 1 from public.invoices where id = p_id and user_id = p_user and status in ('issued', 'partially_paid')) then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  insert into public.billing_invoices (user_id, customer_email, provider_order_id, provider_invoice_id, invoice_number, pay_url, amount, currency, status, expires_at, created_by, kind, portal_invoice_id)
  values (p_user, p.email, p_order_id, p_provider ->> 'invoice_id', p_provider ->> 'invoice_number', p_provider ->> 'pay_url', p_amount, 'USD', 'awaiting',
          nullif(p_provider ->> 'expires_at', '')::timestamptz, p_user, 'portal', p_id)
  returning * into v;
  return json_build_object('pay_url', v.pay_url, 'expires_at', v.expires_at);
end $$;

-- ---------------------------------------------------------------- the one place a verified payment is applied to an invoice
-- called by the JamesInvoicing webhook (st_billing_paid) and by manual payments recorded by the superadmin
create or replace function public.st_portal_apply_payment(p_invoice uuid, p_payment uuid, p_actor uuid)
returns json language plpgsql security definer set search_path = public as $$
declare i public.invoices; pay public.payments; q public.quotations; pr public.projects; v_paid numeric; v_new_status text;
        rf public.referrals; v_rate numeric; v_base numeric; v_comm uuid; v_project_created boolean := false;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found.' using errcode = 'P0002'; end if;
  select * into pay from public.payments where id = p_payment;
  if not found or pay.status <> 'succeeded' then raise exception 'Only a succeeded payment can be applied.' using errcode = '22023'; end if;
  if pay.invoice_id is distinct from i.id then raise exception 'This payment belongs to another invoice.' using errcode = '22023'; end if;
  if i.status not in ('issued', 'partially_paid') then
    return json_build_object('ignored', 'invoice is ' || i.status);
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where invoice_id = i.id and status in ('succeeded', 'refunded');
  v_new_status := case when v_paid + i.credit_total >= i.total then 'paid' else 'partially_paid' end;
  perform set_config('st.invoice_money', 'on', true);
  update public.invoices set amount_paid = v_paid, status = v_new_status, paid_at = case when v_new_status = 'paid' then now() else paid_at end, updated_at = now()
  where id = i.id returning * into i;
  perform set_config('st.invoice_money', 'off', true);

  perform public.st_portal_notify(i.user_id, 'payment', case when i.status = 'paid' then 'Payment confirmed: invoice ' || i.number else 'Part payment received: invoice ' || i.number end,
    'We received $' || to_char(pay.amount, 'FM999999990.00') || ' for invoice ' || i.number || '.' || case when i.status = 'paid' then ' The invoice is now paid in full.' else ' Remaining balance: $' || to_char(public.st_portal_balance(i), 'FM999999990.00') || '.' end,
    '/portal/#/invoices/' || i.id, false);   -- the email goes out with the PDF payment receipt (portal-docs.sql)

  if i.status = 'paid' then
    -- project: created automatically once the approved quotation is paid in full
    if i.quotation_id is not null then
      select * into q from public.quotations where id = i.quotation_id;
      select * into pr from public.projects where quotation_id = q.id;
      if not found and q.status = 'approved' then
        insert into public.projects (ref, user_id, quotation_id, request_id, title, category, description, agreed_amount, payment_status, start_date, expected_completion, status)
        values (public.st_portal_ref('PRJ'), q.user_id, q.id, q.request_id, q.title,
                coalesce((select category from public.service_requests where id = q.request_id), 'Custom'), q.scope, q.total, 'paid',
                (now() at time zone 'Africa/Nairobi')::date, q.estimated_delivery, 'payment_confirmed')
        returning * into pr;
        v_project_created := true;
        insert into public.project_updates (project_id, kind, body) values (pr.id, 'created', 'Project created after payment of invoice ' || i.number || ' was confirmed.');
        update public.invoices set project_id = pr.id, updated_at = now() where id = i.id;
        update public.service_requests set status = 'converted', updated_at = now() where id = q.request_id;
        perform public.st_portal_notify(i.user_id, 'project', 'Your project ' || pr.ref || ' has started', 'Payment is confirmed and your project “' || pr.title || '” is set up. You can follow progress, milestones and files in your dashboard.', '/portal/#/projects/' || pr.id, true);
      end if;
    end if;
    if i.project_id is not null or pr.id is not null then
      update public.projects p2 set payment_status = case when (select bool_and(x.status in ('paid', 'credited', 'void')) from public.invoices x where x.project_id = p2.id) then 'paid' else 'partially_paid' end,
        updated_at = now() where p2.id = coalesce(i.project_id, pr.id);
      insert into public.project_updates (project_id, kind, body, internal) values (coalesce(i.project_id, pr.id), 'payment', 'Invoice ' || i.number || ' paid ($' || to_char(i.total, 'FM999999990.00') || ').', false);
    end if;
    -- affiliate commission: first paid invoice of a referred client only, from verified money
    select * into rf from public.referrals where referred_user_id = i.user_id and status in ('registered', 'flagged') for update;
    if found and not exists (select 1 from public.commissions where referral_id = rf.id)
       and exists (select 1 from public.affiliates a where a.user_id = rf.affiliate_user_id and a.status = 'active')
       and coalesce((public.st_portal_setting('affiliate_enabled', 'true'))::text::boolean, true) then
      v_rate := coalesce((public.st_portal_setting('affiliate_rate', '15'))::text::numeric, 15);
      v_base := least(i.amount_paid, i.total - i.credit_total);
      if v_base > 0 and round(v_base * v_rate / 100, 2) > 0 then
        insert into public.commissions (affiliate_user_id, referral_id, referred_user_id, invoice_id, payment_id, base_amount, rate, amount, status, status_reason)
        values (rf.affiliate_user_id, rf.id, i.user_id, i.id, pay.id, v_base, v_rate, round(v_base * v_rate / 100, 2), 'pending',
                case when rf.status = 'flagged' then 'Referral flagged for review: ' || coalesce(rf.status_reason, '') end)
        returning id into v_comm;
        update public.referrals set status = case when status = 'flagged' then 'flagged' else 'qualified' end, updated_at = now() where id = rf.id;
        perform public.st_portal_notify(rf.affiliate_user_id, 'affiliate', 'New commission pending: $' || to_char(round(v_base * v_rate / 100, 2), 'FM999999990.00'),
          'A client you referred made their first payment. Your ' || v_rate || '% commission is pending approval.', '/portal/#/affiliate', false);
      end if;
    end if;
  end if;

  perform public.st_audit(p_actor, 'invoice.payment_applied', 'invoice', i.id::text, null,
    jsonb_build_object('invoice', i.number, 'payment_id', pay.id, 'amount', pay.amount, 'status', i.status, 'project_created', v_project_created, 'commission_id', v_comm), null,
    case when p_actor is null then 'jamesinvoicing-webhook' else null end);
  return json_build_object('invoice', i.number, 'status', i.status, 'project_id', pr.id, 'project_created', v_project_created, 'commission_id', v_comm, 'user_id', i.user_id);
end $$;

-- JamesInvoicing webhook: same as admin.sql plus portal invoices
create or replace function public.st_billing_paid(p_order_id text, p_provider_invoice text, p_event text)
returns json language plpgsql security definer set search_path = public as $$
declare b public.billing_invoices; s public.subscriptions; pay public.payments; v_new_end timestamptz; v_old_end timestamptz; v_ref text; v_portal json;
begin
  select * into b from public.billing_invoices where provider_order_id = p_order_id for update;
  if not found then raise exception 'Unknown invoice %', p_order_id using errcode = 'P0002'; end if;
  if b.status = 'paid' then return json_build_object('already_paid', true, 'invoice', b.id); end if;
  v_ref := upper(coalesce(nullif(p_provider_invoice, ''), b.provider_invoice_id, b.provider_order_id));
  begin
    insert into public.payments (user_id, customer_email, subscription_id, amount, currency, method, reference, status, paid_at, description, recorded_by, source, invoice_id)
    values (b.user_id, b.customer_email, b.subscription_id, b.amount, b.currency, 'jamesinvoicing', v_ref, 'succeeded', now(),
            case when b.kind = 'consultation' then 'Consultation booking ' || coalesce(b.inquiry_ref, '') || ' (JamesInvoicing ' || coalesce(b.invoice_number, b.provider_order_id) || ')'
                 when b.kind = 'portal' then 'Invoice ' || coalesce((select number from public.invoices where id = b.portal_invoice_id), '') || ' (JamesInvoicing ' || coalesce(b.invoice_number, b.provider_order_id) || ')'
                 else 'JamesInvoicing invoice ' || coalesce(b.invoice_number, b.provider_order_id) || ' (' || to_char(b.period_start, 'YYYY-MM-DD') || ' to ' || coalesce(to_char(b.period_end, 'YYYY-MM-DD'), '—') || ')' end,
            null, 'jamesinvoicing', b.portal_invoice_id)
    returning * into pay;
  exception when unique_violation then
    select * into pay from public.payments where method = 'jamesinvoicing' and reference = v_ref;
  end;
  update public.billing_invoices set status = 'paid', paid_at = now(), payment_id = pay.id, updated_at = now() where id = b.id;
  if b.kind = 'consultation' and b.inquiry_ref is not null then
    update public.inquiries set status = case when status = 'new' then 'confirmed' else status end,
      details = details || jsonb_build_object('payment', 'paid', 'paid_at', now(), 'payment_id', pay.id) where ref = b.inquiry_ref;
  end if;
  if b.kind = 'portal' and b.portal_invoice_id is not null and pay.invoice_id = b.portal_invoice_id then
    v_portal := public.st_portal_apply_payment(b.portal_invoice_id, pay.id, null);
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
                           'email', b.customer_email, 'amount', b.amount, 'currency', b.currency, 'invoice_number', b.invoice_number, 'portal', v_portal, 'user_id', b.user_id);
end $$;

-- ---------------------------------------------------------------- projects (shared reads; clients never see internal notes)
create or replace function public.st_portal_projects(p_user uuid, p_status text)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select pr.id, pr.ref, pr.title, pr.category, pr.status, pr.payment_status, pr.agreed_amount, pr.currency, pr.start_date, pr.expected_completion, pr.completed_at, pr.created_at, pr.updated_at, pr.user_id,
      (select count(*) filter (where m.status = 'done') || '/' || count(*) from public.milestones m where m.project_id = pr.id) as milestones,
      case when p_user is null then (select json_build_object('email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = pr.user_id) end as client
    from public.projects pr where (p_user is null or pr.user_id = p_user) and (coalesce(p_status, '') = '' or pr.status = p_status
      or (p_status = 'active' and pr.status not in ('completed', 'cancelled')))
    order by pr.created_at desc limit 300) x;
$$;

create or replace function public.st_portal_project_get(p_user uuid, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare pr public.projects;
begin
  select * into pr from public.projects where id = p_id and (p_user is null or user_id = p_user);
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  return json_build_object('project', to_jsonb(pr),
    'client', (select json_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = pr.user_id),
    'quotation', (select json_build_object('id', q.id, 'ref', q.ref, 'version', q.version, 'accepted_snapshot', q.accepted_snapshot) from public.quotations q where q.id = pr.quotation_id),
    'milestones', (select coalesce(json_agg(m order by m.sort, m.created_at), '[]') from public.milestones m where m.project_id = pr.id),
    'updates', (select coalesce(json_agg(json_build_object('id', u.id, 'kind', u.kind, 'body', u.body, 'internal', u.internal, 'created_at', u.created_at) order by u.created_at desc), '[]')
      from public.project_updates u where u.project_id = pr.id and (p_user is null or not u.internal)),
    'deliverables', (select coalesce(json_agg(json_build_object('id', d.id, 'title', d.title, 'description', d.description, 'current_version', d.current_version, 'created_at', d.created_at, 'updated_at', d.updated_at,
        'files', public.st_portal_files_for('deliverable_id', d.id)) order by d.created_at), '[]') from public.deliverables d where d.project_id = pr.id),
    'revisions', (select coalesce(json_agg(json_build_object('id', r.id, 'deliverable_id', r.deliverable_id, 'details', r.details, 'status', r.status, 'admin_response', r.admin_response,
        'created_at', r.created_at, 'resolved_at', r.resolved_at, 'files', public.st_portal_files_for('revision_id', r.id)) order by r.created_at desc), '[]') from public.revisions r where r.project_id = pr.id),
    'invoices', (select coalesce(json_agg(json_build_object('id', i.id, 'number', i.number, 'status', i.status, 'total', i.total, 'balance', public.st_portal_balance(i)) order by i.created_at), '[]')
      from public.invoices i where (i.project_id = pr.id or (pr.quotation_id is not null and i.quotation_id = pr.quotation_id)) and (p_user is null or i.status <> 'draft')));
end $$;

create or replace function public.st_portal_revision_create(p_user uuid, p_project uuid, p_deliverable uuid, p_details text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare pr public.projects; v public.revisions;
begin
  perform public.st_portal_active(p_user);
  select * into pr from public.projects where id = p_project and user_id = p_user for update;
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  if pr.status not in ('in_progress', 'awaiting_client_approval', 'revision_requested', 'payment_confirmed') then
    raise exception 'Revisions can be requested while the project is in progress or awaiting your approval.' using errcode = '22023';
  end if;
  if p_deliverable is not null and not exists (select 1 from public.deliverables where id = p_deliverable and project_id = pr.id) then
    raise exception 'That file is not part of this project.' using errcode = '22023';
  end if;
  if (select count(*) from public.revisions where user_id = p_user and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many revision requests in the last hour.' using errcode = '22023';
  end if;
  insert into public.revisions (project_id, user_id, deliverable_id, details) values (pr.id, p_user, p_deliverable, trim(coalesce(p_details, ''))) returning * into v;
  update public.projects set status = 'revision_requested', updated_at = now() where id = pr.id;
  insert into public.project_updates (project_id, kind, body, created_by) values (pr.id, 'revision', 'Revision requested: ' || left(v.details, 300), p_user);
  perform public.st_portal_notify_admins('revision', 'Revision requested on ' || pr.ref, left(v.details, 800), '/admin/#/projects/' || pr.id);
  perform public.st_audit(p_user, 'revision.create', 'project', pr.id::text, null, jsonb_build_object('revision_id', v.id), p_ip, p_ua);
  return row_to_json(v);
end $$;

-- client approves the delivered work -> completed
create or replace function public.st_portal_project_approve(p_user uuid, p_id uuid, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare pr public.projects;
begin
  perform public.st_portal_active(p_user);
  select * into pr from public.projects where id = p_id and user_id = p_user for update;
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  if pr.status <> 'awaiting_client_approval' then raise exception 'There is no delivery waiting for your approval.' using errcode = '22023'; end if;
  update public.projects set status = 'completed', completed_at = now(), updated_at = now() where id = p_id returning * into pr;
  insert into public.project_updates (project_id, kind, body, created_by) values (pr.id, 'status', 'The client approved the delivery. Project completed.', p_user);
  update public.revisions set status = 'resolved', resolved_at = now(), updated_at = now() where project_id = pr.id and status in ('open', 'in_progress');
  perform public.st_portal_notify(p_user, 'project', 'Project ' || pr.ref || ' completed', 'Thank you for approving the delivery. Your files stay available in your dashboard.', '/portal/#/projects/' || pr.id, true);
  perform public.st_portal_notify_admins('project', 'Client approved delivery: ' || pr.ref, pr.title || ' is now completed.', '/admin/#/projects/' || pr.id);
  perform public.st_audit(p_user, 'project.approve', 'project', pr.id::text, jsonb_build_object('status', 'awaiting_client_approval'), jsonb_build_object('status', 'completed'), p_ip, p_ua);
  return row_to_json(pr);
end $$;

-- ---------------------------------------------------------------- files: record after upload, check access before download
create or replace function public.st_portal_file_add(p_actor uuid, p_is_admin boolean, p_data jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v public.portal_files; v_owner uuid; v_scope text := p_data ->> 'scope'; v_version int := 1; d public.deliverables; v_msg bigint := nullif(p_data ->> 'message_id', '')::bigint;
begin
  if not p_is_admin then perform public.st_portal_active(p_actor); end if;
  if v_scope = 'request' then
    select user_id into v_owner from public.service_requests where id = (p_data ->> 'request_id')::uuid and (p_is_admin or (user_id = p_actor and status in ('received', 'under_review', 'quoted')));
  elsif v_scope = 'ticket' then
    select t.user_id into v_owner from public.tickets t where t.id = (p_data ->> 'ticket_id')::uuid and (p_is_admin or (t.user_id = p_actor and t.status <> 'closed'));
    if v_msg is not null and not exists (select 1 from public.ticket_messages m where m.id = v_msg and m.ticket_id = (p_data ->> 'ticket_id')::uuid) then v_owner := null; end if;
  elsif v_scope = 'revision' then
    select r.user_id into v_owner from public.revisions r where r.id = (p_data ->> 'revision_id')::uuid and (p_is_admin or (r.user_id = p_actor and r.status = 'open'));
  elsif v_scope = 'deliverable' and p_is_admin then
    select * into d from public.deliverables where id = (p_data ->> 'deliverable_id')::uuid for update;
    v_owner := d.user_id; v_version := d.current_version + 1;
  end if;
  if v_owner is null then raise exception 'You cannot attach a file here.' using errcode = '42501'; end if;
  if not p_is_admin and (select count(*) from public.portal_files where uploaded_by = p_actor and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Too many uploads in the last hour.' using errcode = '22023';
  end if;
  insert into public.portal_files (user_id, scope, request_id, ticket_id, message_id, deliverable_id, revision_id, project_id, version, storage_path, file_name, mime, size_bytes, sha256, uploaded_by, uploader_role)
  values (v_owner, v_scope, nullif(p_data ->> 'request_id', '')::uuid, nullif(p_data ->> 'ticket_id', '')::uuid, v_msg, nullif(p_data ->> 'deliverable_id', '')::uuid,
          nullif(p_data ->> 'revision_id', '')::uuid, coalesce(d.project_id, (select project_id from public.revisions where id = nullif(p_data ->> 'revision_id', '')::uuid)),
          v_version, p_data ->> 'storage_path', left(p_data ->> 'file_name', 180), p_data ->> 'mime', (p_data ->> 'size_bytes')::int, p_data ->> 'sha256', p_actor,
          case when p_is_admin then 'admin' else 'client' end)
  returning * into v;
  if v_scope = 'deliverable' then
    update public.deliverables set current_version = v_version, updated_at = now() where id = d.id;
    insert into public.project_updates (project_id, kind, body, created_by) values (d.project_id, 'deliverable', 'File delivered: ' || d.title || ' (version ' || v_version || ', ' || v.file_name || ')', p_actor);
  end if;
  return row_to_json(v);
end $$;

-- returns the storage path only if the caller may download it, and records the download
create or replace function public.st_portal_file_access(p_user uuid, p_is_admin boolean, p_id uuid, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare f public.portal_files;
begin
  select * into f from public.portal_files where id = p_id and (p_is_admin or user_id = p_user);
  if not found then raise exception 'File not found.' using errcode = 'P0002'; end if;
  if not p_is_admin then perform public.st_portal_active(p_user); end if;
  if not p_is_admin and (select count(*) from public.file_downloads where user_id = p_user and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'Too many downloads in the last hour.' using errcode = '22023';
  end if;
  insert into public.file_downloads (file_id, user_id, role, ip, user_agent) values (f.id, p_user, case when p_is_admin then 'admin' else 'client' end, p_ip, left(p_ua, 300));
  return json_build_object('storage_path', f.storage_path, 'file_name', f.file_name, 'mime', f.mime);
end $$;

-- ---------------------------------------------------------------- support tickets (client side)
create or replace function public.st_portal_ticket_create(p_user uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare t public.tickets; v_msg bigint; v_body text := trim(coalesce(p_data ->> 'message', ''));
begin
  perform public.st_portal_active(p_user);
  if (select count(*) from public.tickets where user_id = p_user and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You opened several tickets in the last hour. Please reply on an existing ticket.' using errcode = '22023';
  end if;
  if char_length(v_body) < 10 then raise exception 'Describe the problem (at least 10 characters).' using errcode = '22023'; end if;
  if nullif(p_data ->> 'project_id', '') is not null and not exists (select 1 from public.projects where id = (p_data ->> 'project_id')::uuid and user_id = p_user) then
    raise exception 'Project not found.' using errcode = '22023';
  end if;
  if nullif(p_data ->> 'invoice_id', '') is not null and not exists (select 1 from public.invoices where id = (p_data ->> 'invoice_id')::uuid and user_id = p_user and status <> 'draft') then
    raise exception 'Invoice not found.' using errcode = '22023';
  end if;
  insert into public.tickets (ref, user_id, category, subject, project_id, invoice_id, status)
  values (public.st_portal_ref('TK'), p_user, coalesce(nullif(p_data ->> 'category', ''), 'general'), trim(coalesce(p_data ->> 'subject', '')),
          nullif(p_data ->> 'project_id', '')::uuid, nullif(p_data ->> 'invoice_id', '')::uuid, 'awaiting_support')
  returning * into t;
  insert into public.ticket_messages (ticket_id, author_id, author_role, body) values (t.id, p_user, 'client', v_body) returning id into v_msg;
  perform public.st_portal_notify(p_user, 'ticket', 'Ticket ' || t.ref || ' opened', 'We received your support ticket “' || t.subject || '” and will reply here.', '/portal/#/tickets/' || t.id, false);
  perform public.st_portal_notify_admins('ticket', 'New ' || t.category || ' ticket ' || t.ref || ': ' || t.subject, left(v_body, 800), '/admin/#/tickets/' || t.id);
  perform public.st_audit(p_user, 'ticket.create', 'ticket', t.id::text, null, jsonb_build_object('ref', t.ref, 'category', t.category), p_ip, p_ua);
  return json_build_object('ticket', row_to_json(t), 'message_id', v_msg);
end $$;

create or replace function public.st_portal_tickets(p_user uuid, p_status text)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.updated_at desc), '[]') from (
    select t.id, t.ref, t.category, t.subject, t.status, t.priority, t.created_at, t.updated_at, t.closed_at, t.user_id,
      (select count(*) from public.ticket_messages m where m.ticket_id = t.id) as messages,
      (select m.author_role from public.ticket_messages m where m.ticket_id = t.id order by m.id desc limit 1) as last_from,
      case when p_user is null then (select json_build_object('email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = t.user_id) end as client
    from public.tickets t where (p_user is null or t.user_id = p_user) and (coalesce(p_status, '') = '' or t.status = p_status
      or (p_status = 'open_all' and t.status not in ('resolved', 'closed')))
    order by t.updated_at desc limit 300) x;
$$;

create or replace function public.st_portal_ticket_get(p_user uuid, p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_id and (p_user is null or user_id = p_user);
  if not found then raise exception 'Ticket not found.' using errcode = 'P0002'; end if;
  return json_build_object('ticket', to_jsonb(t),
    'client', (select json_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name) from public.profiles p where p.id = t.user_id),
    'messages', (select coalesce(json_agg(json_build_object('id', m.id, 'author_role', m.author_role, 'body', m.body, 'created_at', m.created_at) order by m.id), '[]') from public.ticket_messages m where m.ticket_id = t.id),
    'files', public.st_portal_files_for('ticket_id', t.id),
    'project', (select json_build_object('id', pr.id, 'ref', pr.ref) from public.projects pr where pr.id = t.project_id),
    'invoice', (select json_build_object('id', i.id, 'number', i.number) from public.invoices i where i.id = t.invoice_id));
end $$;

-- p_role: 'client' (must own it) or 'admin'
create or replace function public.st_portal_ticket_reply(p_actor uuid, p_role text, p_id uuid, p_body text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare t public.tickets; v_msg bigint;
begin
  select * into t from public.tickets where id = p_id and (p_role = 'admin' or user_id = p_actor) for update;
  if not found then raise exception 'Ticket not found.' using errcode = 'P0002'; end if;
  if p_role = 'client' then
    perform public.st_portal_active(p_actor);
    if t.status = 'closed' then raise exception 'This ticket is closed. Open a new ticket if you still need help.' using errcode = '22023'; end if;
    if (select count(*) from public.ticket_messages where author_id = p_actor and created_at > now() - interval '10 minutes') >= 15 then
      raise exception 'Please wait a moment before sending more messages.' using errcode = '22023';
    end if;
  end if;
  if char_length(trim(coalesce(p_body, ''))) < 1 then raise exception 'Write a message.' using errcode = '22023'; end if;
  insert into public.ticket_messages (ticket_id, author_id, author_role, body) values (t.id, p_actor, p_role, trim(p_body)) returning id into v_msg;
  update public.tickets set status = case when p_role = 'admin' then 'awaiting_client' else 'awaiting_support' end, closed_at = null, updated_at = now() where id = t.id returning * into t;
  if p_role = 'admin' then
    perform public.st_portal_notify(t.user_id, 'ticket', 'New reply on ticket ' || t.ref, left(trim(p_body), 1500), '/portal/#/tickets/' || t.id, true);
    perform public.st_audit(p_actor, 'ticket.reply', 'ticket', t.id::text, null, jsonb_build_object('ref', t.ref), p_ip, p_ua);
  else
    perform public.st_portal_notify_admins('ticket', 'Client replied on ticket ' || t.ref, left(trim(p_body), 800), '/admin/#/tickets/' || t.id);
  end if;
  return json_build_object('ticket', row_to_json(t), 'message_id', v_msg);
end $$;

create or replace function public.st_portal_ticket_close(p_user uuid, p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  update public.tickets set status = 'closed', closed_at = now(), updated_at = now() where id = p_id and user_id = p_user and status <> 'closed' returning * into t;
  if not found then raise exception 'Ticket not found or already closed.' using errcode = 'P0002'; end if;
  insert into public.ticket_messages (ticket_id, author_id, author_role, body) values (t.id, p_user, 'client', '(The client closed this ticket.)');
  return row_to_json(t);
end $$;

-- ---------------------------------------------------------------- affiliates (client side)
create or replace function public.st_portal_affiliate_get(p_user uuid)
returns json language plpgsql security definer set search_path = public as $$
declare a public.affiliates;
begin
  select * into a from public.affiliates where user_id = p_user;
  return json_build_object(
    'enabled', coalesce((public.st_portal_setting('affiliate_enabled', 'true'))::text::boolean, true),
    'rate', public.st_portal_setting('affiliate_rate', '15'), 'min_payout', public.st_portal_setting('affiliate_min_payout', '10'),
    'affiliate', case when a.user_id is not null then json_build_object('code', a.code, 'status', a.status, 'status_reason', a.status_reason, 'payout_details', a.payout_details, 'created_at', a.created_at) end,
    'referrals', (select coalesce(json_agg(json_build_object('id', r.id, 'status', r.status, 'created_at', r.created_at,
        'client', regexp_replace(coalesce(p.email, ''), '^(.).*(@.*)$', '\1•••\2')) order by r.created_at desc), '[]')
      from public.referrals r left join public.profiles p on p.id = r.referred_user_id where r.affiliate_user_id = p_user),
    'commissions', (select coalesce(json_agg(json_build_object('id', c.id, 'amount', c.amount, 'base_amount', c.base_amount, 'rate', c.rate, 'status', c.status,
        'status_reason', case when c.status = 'rejected' then c.status_reason end, 'created_at', c.created_at, 'decided_at', c.decided_at, 'payout_id', c.payout_id) order by c.created_at desc), '[]')
      from public.commissions c where c.affiliate_user_id = p_user),
    'payouts', (select coalesce(json_agg(json_build_object('id', o.id, 'amount', o.amount, 'status', o.status, 'reference', o.reference, 'note', o.note, 'requested_at', o.requested_at, 'processed_at', o.processed_at) order by o.requested_at desc), '[]')
      from public.payouts o where o.affiliate_user_id = p_user),
    'totals', (select json_build_object(
        'pending', coalesce(sum(amount) filter (where status = 'pending'), 0),
        'approved', coalesce(sum(amount) filter (where status = 'approved' and payout_id is null), 0),
        'requested', coalesce(sum(amount) filter (where status = 'approved' and payout_id is not null), 0),
        'paid', coalesce(sum(amount) filter (where status = 'paid'), 0)) from public.commissions where affiliate_user_id = p_user));
end $$;

create or replace function public.st_portal_affiliate_join(p_user uuid, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v_code text; a public.affiliates;
begin
  perform public.st_portal_active(p_user);
  if not coalesce((public.st_portal_setting('affiliate_enabled', 'true'))::text::boolean, true) then
    raise exception 'The affiliate programme is closed for new members at the moment.' using errcode = '22023';
  end if;
  select * into a from public.affiliates where user_id = p_user;
  if found then return row_to_json(a); end if;
  loop
    v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 8));
    exit when not exists (select 1 from public.affiliates where code = v_code);
  end loop;
  insert into public.affiliates (user_id, code) values (p_user, v_code) returning * into a;
  perform public.st_audit(p_user, 'affiliate.join', 'affiliate', p_user::text, null, jsonb_build_object('code', v_code), p_ip, p_ua);
  return row_to_json(a);
end $$;

-- links a newly registered client to the affiliate whose link they used (self-referrals and late claims refused; same network flagged)
create or replace function public.st_portal_referral_attach(p_user uuid, p_code text, p_ip text)
returns json language plpgsql security definer set search_path = public as $$
declare a public.affiliates; u auth.users; v_status text := 'registered'; v_reason text; r public.referrals;
begin
  select * into a from public.affiliates where code = upper(trim(coalesce(p_code, '')));
  if not found or a.status <> 'active' then return json_build_object('attached', false, 'reason', 'invalid code'); end if;
  if a.user_id = p_user then return json_build_object('attached', false, 'reason', 'self-referral'); end if;
  select * into u from auth.users where id = p_user;
  if u.created_at < now() - interval '7 days' then return json_build_object('attached', false, 'reason', 'account too old'); end if;
  if exists (select 1 from public.referrals where referred_user_id = p_user) then return json_build_object('attached', false, 'reason', 'already referred'); end if;
  if exists (select 1 from public.payments where user_id = p_user and status = 'succeeded') then return json_build_object('attached', false, 'reason', 'already a paying client'); end if;
  if exists (select 1 from public.referrals where referred_user_id = a.user_id and affiliate_user_id = p_user) then
    v_status := 'flagged'; v_reason := 'The two accounts referred each other.';
  elsif p_ip is not null and exists (select 1 from public.login_events l where l.user_id = a.user_id and l.ip = p_ip) then
    v_status := 'flagged'; v_reason := 'Signed up from the same network address the affiliate uses.';
  elsif lower(split_part(u.email, '@', 1)) = lower(split_part((select email from auth.users where id = a.user_id), '@', 1)) then
    v_status := 'flagged'; v_reason := 'Same email name as the affiliate.';
  end if;
  insert into public.referrals (affiliate_user_id, referred_user_id, status, status_reason, signup_ip) values (a.user_id, p_user, v_status, v_reason, p_ip) returning * into r;
  return json_build_object('attached', true, 'status', r.status);
end $$;

create or replace function public.st_portal_payout_request(p_user uuid, p_details text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare a public.affiliates; v_sum numeric; o public.payouts; v_min numeric := coalesce((public.st_portal_setting('affiliate_min_payout', '10'))::text::numeric, 10);
begin
  perform public.st_portal_active(p_user);
  select * into a from public.affiliates where user_id = p_user for update;
  if not found then raise exception 'Join the affiliate programme first.' using errcode = '22023'; end if;
  if a.status <> 'active' then raise exception 'Your affiliate account is suspended.' using errcode = '42501'; end if;
  if exists (select 1 from public.payouts where affiliate_user_id = p_user and status = 'requested') then raise exception 'You already have a payout request waiting.' using errcode = '22023'; end if;
  select coalesce(sum(amount), 0) into v_sum from public.commissions where affiliate_user_id = p_user and status = 'approved' and payout_id is null;
  if v_sum < v_min or v_sum <= 0 then raise exception 'You need at least $% in approved commissions to request a payout (you have $%).', v_min, v_sum using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_details, ''))) < 5 then raise exception 'Tell us how to pay you (M-Pesa number, PayPal email or bank details).' using errcode = '22023'; end if;
  insert into public.payouts (affiliate_user_id, amount, payout_details) values (p_user, v_sum, trim(p_details)) returning * into o;
  update public.commissions set payout_id = o.id where affiliate_user_id = p_user and status = 'approved' and payout_id is null;
  update public.affiliates set payout_details = trim(p_details), updated_at = now() where user_id = p_user;
  perform public.st_portal_notify_admins('affiliate', 'Affiliate payout request: $' || to_char(v_sum, 'FM999999990.00'), 'Pay to: ' || trim(p_details), '/admin/#/affiliates');
  perform public.st_audit(p_user, 'affiliate.payout_request', 'payout', o.id::text, null, jsonb_build_object('amount', v_sum), p_ip, p_ua);
  return row_to_json(o);
end $$;

-- ---------------------------------------------------------------- dashboard overview, profile, data export, deletion request
create or replace function public.st_portal_overview(p_user uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  perform public.st_portal_expire_quotes();
  return json_build_object(
    'profile', (select json_build_object('email', p.email, 'full_name', p.full_name, 'status', p.status, 'created_at', p.created_at) from public.profiles p where p.id = p_user),
    'counts', json_build_object(
      'requests_open', (select count(*) from public.service_requests where user_id = p_user and status in ('received', 'under_review', 'quoted', 'approved')),
      'quotes_waiting', (select count(*) from public.quotations where user_id = p_user and status = 'sent'),
      'projects_active', (select count(*) from public.projects where user_id = p_user and status not in ('completed', 'cancelled')),
      'projects_done', (select count(*) from public.projects where user_id = p_user and status = 'completed'),
      'invoices_unpaid', (select count(*) from public.invoices where user_id = p_user and status in ('issued', 'partially_paid')),
      'balance', (select coalesce(sum(public.st_portal_balance(i)), 0) from public.invoices i where i.user_id = p_user and i.status in ('issued', 'partially_paid')),
      'tickets_open', (select count(*) from public.tickets where user_id = p_user and status not in ('resolved', 'closed')),
      'tickets_reply', (select count(*) from public.tickets where user_id = p_user and status = 'awaiting_client'),
      'unread', (select count(*) from public.notifications n where (n.user_id = p_user or n.user_id is null) and n.created_at >= coalesce((select created_at from auth.users where id = p_user), now())
                   and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = p_user))),
    'projects', (select coalesce(json_agg(x), '[]') from (select pr.id, pr.ref, pr.title, pr.status, pr.expected_completion,
        (select count(*) filter (where m.status = 'done') || '/' || count(*) from public.milestones m where m.project_id = pr.id) as milestones
      from public.projects pr where pr.user_id = p_user and pr.status not in ('completed', 'cancelled') order by pr.updated_at desc limit 5) x),
    'quotes', (select coalesce(json_agg(x), '[]') from (select q.id, q.ref, q.title, q.total, q.expires_at from public.quotations q where q.user_id = p_user and q.status = 'sent' order by q.sent_at desc limit 5) x),
    'invoices', (select coalesce(json_agg(x), '[]') from (select i.id, i.number, public.st_portal_balance(i) as balance, i.due_date from public.invoices i where i.user_id = p_user and i.status in ('issued', 'partially_paid') order by i.issued_at desc limit 5) x),
    'activity', (select coalesce(json_agg(x), '[]') from (select n.id, n.kind, n.title, n.link, n.created_at from public.notifications n where n.user_id = p_user order by n.created_at desc limit 8) x));
end $$;

create or replace function public.st_portal_notifications(p_user uuid, p_mark_read boolean)
returns json language plpgsql security definer set search_path = public as $$
declare v json; v_since timestamptz := coalesce((select created_at from auth.users where id = p_user), now());
begin
  select coalesce(json_agg(x order by x.created_at desc), '[]') into v from (
    select n.id, n.kind, n.title, n.body, n.link, n.created_at,
      exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = p_user) as read
    from public.notifications n where n.user_id = p_user or (n.user_id is null and n.created_at >= v_since)
    order by n.created_at desc limit 100) x;
  if p_mark_read then
    insert into public.notification_reads (notification_id, user_id)
    select n.id, p_user from public.notifications n where (n.user_id = p_user or (n.user_id is null and n.created_at >= v_since))
    on conflict do nothing;
  end if;
  return v;
end $$;

create or replace function public.st_portal_profile_update(p_user uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare old public.profiles; v public.profiles;
begin
  perform public.st_portal_active(p_user);
  select * into old from public.profiles where id = p_user;
  update public.profiles set full_name = nullif(left(trim(coalesce(p_data ->> 'full_name', '')), 120), ''), phone = nullif(left(trim(coalesce(p_data ->> 'phone', '')), 40), ''),
    country = nullif(left(trim(coalesce(p_data ->> 'country', '')), 60), ''), company = nullif(left(trim(coalesce(p_data ->> 'company', '')), 120), ''), updated_at = now()
  where id = p_user returning * into v;
  perform public.st_audit(p_user, 'profile.update', 'client', p_user::text, jsonb_build_object('full_name', old.full_name, 'phone', old.phone, 'country', old.country, 'company', old.company),
    jsonb_build_object('full_name', v.full_name, 'phone', v.phone, 'country', v.country, 'company', v.company), p_ip, p_ua);
  return json_build_object('email', v.email, 'full_name', v.full_name, 'phone', v.phone, 'country', v.country, 'company', v.company, 'created_at', v.created_at);
end $$;

create or replace function public.st_portal_profile(p_user uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('email', p.email, 'full_name', p.full_name, 'phone', p.phone, 'country', p.country, 'company', p.company, 'status', p.status, 'created_at', p.created_at,
    'logins', (select coalesce(json_agg(json_build_object('at', l.created_at, 'ip', l.ip, 'user_agent', l.user_agent) order by l.created_at desc), '[]') from (select * from public.login_events where user_id = p_user order by created_at desc limit 10) l),
    'data_requests', (select coalesce(json_agg(json_build_object('kind', d.kind, 'status', d.status, 'created_at', d.created_at, 'processed_at', d.processed_at) order by d.created_at desc), '[]') from public.data_requests d where d.user_id = p_user))
  from public.profiles p where p.id = p_user;
$$;

-- everything stored about the client, as one JSON document
create or replace function public.st_portal_export(p_user uuid, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v json;
begin
  v := json_build_object('exported_at', now(), 'profile', public.st_portal_profile(p_user),
    'service_requests', (select coalesce(json_agg(to_jsonb(r) - 'admin_note'), '[]') from public.service_requests r where r.user_id = p_user),
    'quotations', (select coalesce(json_agg(q), '[]') from public.quotations q where q.user_id = p_user and q.status <> 'draft'),
    'projects', (select coalesce(json_agg(pr), '[]') from public.projects pr where pr.user_id = p_user),
    'project_updates', (select coalesce(json_agg(u), '[]') from public.project_updates u join public.projects pr on pr.id = u.project_id where pr.user_id = p_user and not u.internal),
    'milestones', (select coalesce(json_agg(m), '[]') from public.milestones m join public.projects pr on pr.id = m.project_id where pr.user_id = p_user),
    'revisions', (select coalesce(json_agg(r), '[]') from public.revisions r where r.user_id = p_user),
    'invoices', (select coalesce(json_agg(i), '[]') from public.invoices i where i.user_id = p_user and i.status <> 'draft'),
    'payments', (select coalesce(json_agg(json_build_object('amount', p.amount, 'currency', p.currency, 'method', p.method, 'reference', p.reference, 'status', p.status, 'paid_at', p.paid_at, 'description', p.description)), '[]') from public.payments p where p.user_id = p_user),
    'credit_notes', (select coalesce(json_agg(c), '[]') from public.credit_notes c where c.user_id = p_user),
    'tickets', (select coalesce(json_agg(json_build_object('ticket', t, 'messages', (select json_agg(json_build_object('from', m.author_role, 'body', m.body, 'at', m.created_at) order by m.id) from public.ticket_messages m where m.ticket_id = t.id))), '[]') from public.tickets t where t.user_id = p_user),
    'files', (select coalesce(json_agg(json_build_object('file_name', f.file_name, 'scope', f.scope, 'size_bytes', f.size_bytes, 'created_at', f.created_at)), '[]') from public.portal_files f where f.user_id = p_user),
    'affiliate', public.st_portal_affiliate_get(p_user),
    'notifications', (select coalesce(json_agg(json_build_object('title', n.title, 'body', n.body, 'at', n.created_at)), '[]') from public.notifications n where n.user_id = p_user));
  insert into public.data_requests (user_id, kind, status, processed_at) values (p_user, 'export', 'completed', now());
  perform public.st_audit(p_user, 'data.export', 'client', p_user::text, null, null, p_ip, p_ua);
  return v;
end $$;

create or replace function public.st_portal_deletion_request(p_user uuid, p_note text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.data_requests;
begin
  if exists (select 1 from public.data_requests where user_id = p_user and kind = 'deletion' and status = 'pending') then
    raise exception 'Your deletion request is already being processed.' using errcode = '22023';
  end if;
  insert into public.data_requests (user_id, kind, note) values (p_user, 'deletion', nullif(left(trim(coalesce(p_note, '')), 1000), '')) returning * into d;
  perform public.st_portal_notify(p_user, 'security', 'Account deletion requested', 'We received your request to delete your account. We will confirm by email. Invoices and payment records are kept as the law requires; everything else is removed.', '/portal/#/security', true);
  perform public.st_portal_notify_admins('security', 'Account deletion request', 'A client asked for their account to be deleted.' || coalesce(E'\n\nNote: ' || d.note, ''), '/admin/#/client/' || p_user);
  perform public.st_audit(p_user, 'data.deletion_request', 'client', p_user::text, null, null, p_ip, p_ua);
  return row_to_json(d);
end $$;

-- ---------------------------------------------------------------- client lists across projects
create or replace function public.st_portal_deliverables(p_user uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.updated_at desc), '[]') from (
    select d.id, d.title, d.description, d.current_version, d.updated_at, d.project_id, pr.ref as project_ref, pr.title as project_title,
      public.st_portal_files_for('deliverable_id', d.id) as files
    from public.deliverables d join public.projects pr on pr.id = d.project_id where pr.user_id = p_user and d.current_version > 0) x;
$$;
create or replace function public.st_portal_revisions(p_user uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select r.id, r.details, r.status, r.admin_response, r.created_at, r.resolved_at, r.project_id, pr.ref as project_ref, pr.title as project_title,
      (select d.title from public.deliverables d where d.id = r.deliverable_id) as deliverable
    from public.revisions r join public.projects pr on pr.id = r.project_id where r.user_id = p_user) x;
$$;
revoke all on function public.st_portal_deliverables(uuid), public.st_portal_revisions(uuid) from public, anon, authenticated;
grant execute on function public.st_portal_deliverables(uuid), public.st_portal_revisions(uuid) to service_role;
create or replace function public.st_portal_payments(p_user uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.paid_at desc), '[]') from (
    select p.id, p.amount, p.currency, p.method, p.reference, p.status, p.paid_at, p.description, p.invoice_id, i.number as invoice_number,
      (select coalesce(sum(r.amount), 0) from public.refunds r where r.payment_id = p.id) as refunded
    from public.payments p left join public.invoices i on i.id = p.invoice_id
    where p.user_id = p_user and p.status in ('succeeded', 'refunded') order by p.paid_at desc limit 300) x;
$$;
revoke all on function public.st_portal_payments(uuid) from public, anon, authenticated;
grant execute on function public.st_portal_payments(uuid) to service_role;

-- =====================================================================================
-- SocialTush client portal: SUPERADMIN BUSINESS LOGIC (run after portal-logic.sql)
-- Called only by the "portal" Edge Function after it has verified the caller is an administrator.
-- Every change writes an audit entry in the same transaction.
-- =====================================================================================

-- ---------------------------------------------------------------- catalogue
create or replace function public.st_portal_service_save(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.services; old public.services; v_cat uuid; v_cat_name text := trim(coalesce(p_data ->> 'category', '')); v_slug text;
begin
  if char_length(v_cat_name) < 2 then raise exception 'Choose or type a category.' using errcode = '22023'; end if;
  select id into v_cat from public.service_categories where lower(name) = lower(v_cat_name);
  if v_cat is null then
    insert into public.service_categories (name, slug, sort) values (left(v_cat_name, 60), trim(both '-' from regexp_replace(lower(v_cat_name), '[^a-z0-9]+', '-', 'g')),
      (select coalesce(max(sort), 0) + 1 from public.service_categories)) returning id into v_cat;
  end if;
  v_slug := trim(both '-' from regexp_replace(lower(coalesce(nullif(p_data ->> 'slug', ''), p_data ->> 'name', '')), '[^a-z0-9]+', '-', 'g'));
  if nullif(p_data ->> 'id', '') is null then
    insert into public.services (category_id, name, slug, summary, description, price_type, price, delivery_days, status, sort)
    values (v_cat, trim(p_data ->> 'name'), v_slug, nullif(trim(coalesce(p_data ->> 'summary', '')), ''), nullif(trim(coalesce(p_data ->> 'description', '')), ''),
            coalesce(nullif(p_data ->> 'price_type', ''), 'quote'), nullif(p_data ->> 'price', '')::numeric, nullif(p_data ->> 'delivery_days', '')::int,
            coalesce(nullif(p_data ->> 'status', ''), 'draft'), coalesce(nullif(p_data ->> 'sort', '')::int, 0))
    returning * into v;
  else
    select * into old from public.services where id = (p_data ->> 'id')::uuid for update;
    if not found then raise exception 'Service not found.' using errcode = 'P0002'; end if;
    update public.services set category_id = v_cat, name = trim(p_data ->> 'name'), slug = v_slug, summary = nullif(trim(coalesce(p_data ->> 'summary', '')), ''),
      description = nullif(trim(coalesce(p_data ->> 'description', '')), ''), price_type = coalesce(nullif(p_data ->> 'price_type', ''), 'quote'),
      price = case when coalesce(nullif(p_data ->> 'price_type', ''), 'quote') = 'quote' then null else nullif(p_data ->> 'price', '')::numeric end,
      delivery_days = nullif(p_data ->> 'delivery_days', '')::int, status = coalesce(nullif(p_data ->> 'status', ''), old.status), sort = coalesce(nullif(p_data ->> 'sort', '')::int, old.sort), updated_at = now()
    where id = old.id returning * into v;
  end if;
  perform public.st_audit(p_actor, 'service.save', 'service', v.id::text, to_jsonb(old), to_jsonb(v), p_ip, p_ua);
  return row_to_json(v);
exception when unique_violation then
  raise exception 'Another service already uses this name or web address (slug).' using errcode = '23505';
end $$;

create or replace function public.st_portal_service_status(p_actor uuid, p_id uuid, p_status text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare old public.services; v public.services;
begin
  select * into old from public.services where id = p_id for update;
  if not found then raise exception 'Service not found.' using errcode = 'P0002'; end if;
  update public.services set status = p_status, updated_at = now() where id = p_id returning * into v;
  perform public.st_audit(p_actor, 'service.' || p_status, 'service', p_id::text, jsonb_build_object('status', old.status), jsonb_build_object('status', v.status, 'name', v.name), p_ip, p_ua);
  return row_to_json(v);
end $$;

-- ---------------------------------------------------------------- requests
create or replace function public.st_portal_request_update(p_actor uuid, p_id uuid, p_status text, p_note text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare old public.service_requests; v public.service_requests;
begin
  select * into old from public.service_requests where id = p_id for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if p_status is not null and p_status not in ('received', 'under_review', 'declined', 'cancelled') then
    raise exception 'Quoted, approved and converted are set automatically by quotations and payments.' using errcode = '22023';
  end if;
  if p_status is not null and old.status in ('approved', 'converted') then raise exception 'This request already has an approved quotation.' using errcode = '22023'; end if;
  update public.service_requests set status = coalesce(p_status, status), admin_note = case when p_note is null then admin_note else nullif(left(trim(p_note), 2000), '') end, updated_at = now()
  where id = p_id returning * into v;
  if p_status is not null and p_status <> old.status then
    perform public.st_portal_notify(v.user_id, 'request', 'Request ' || v.ref || ': ' || replace(v.status, '_', ' '),
      case v.status when 'under_review' then 'We are reviewing your request for ' || v.service_name || '. You will receive a quotation soon.'
                    when 'declined' then 'Unfortunately we cannot take on your request for ' || v.service_name || ' at this time. Open a support ticket if you have questions.'
                    when 'cancelled' then 'Your request for ' || v.service_name || ' was cancelled.'
                    else 'Status updated.' end, '/portal/#/requests/' || v.id, v.status <> 'received');
  end if;
  perform public.st_audit(p_actor, 'request.update', 'request', v.id::text, jsonb_build_object('status', old.status), jsonb_build_object('status', v.status, 'note_changed', p_note is not null), p_ip, p_ua);
  return row_to_json(v);
end $$;

-- ---------------------------------------------------------------- quotations
create or replace function public.st_portal_quote_save(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.quotations; old public.quotations; t jsonb; r public.service_requests; v_user uuid; v_exp date; v_del date;
begin
  t := public.st_portal_lines(p_data -> 'items', nullif(p_data ->> 'discount', '')::numeric);
  v_exp := nullif(p_data ->> 'expires_at', '')::date; v_del := nullif(p_data ->> 'estimated_delivery', '')::date;
  if v_exp is not null and v_exp < (now() at time zone 'Africa/Nairobi')::date then raise exception 'The expiry date is in the past.' using errcode = '22023'; end if;
  if nullif(p_data ->> 'id', '') is null then
    if nullif(p_data ->> 'request_id', '') is not null then
      select * into r from public.service_requests where id = (p_data ->> 'request_id')::uuid;
      if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
      if r.status in ('approved', 'converted', 'cancelled') then raise exception 'This request is already % and cannot get a new quotation.', r.status using errcode = '22023'; end if;
      v_user := r.user_id;
    else
      v_user := (p_data ->> 'user_id')::uuid;
      if not exists (select 1 from public.profiles where id = v_user and status = 'active') then raise exception 'Choose an active client.' using errcode = '22023'; end if;
    end if;
    insert into public.quotations (ref, request_id, user_id, title, scope, deliverables, items, subtotal, discount, total, estimated_delivery, expires_at, created_by)
    values (public.st_portal_ref('QT'), r.id, v_user, trim(coalesce(p_data ->> 'title', '')), trim(coalesce(p_data ->> 'scope', '')), nullif(trim(coalesce(p_data ->> 'deliverables', '')), ''),
            t -> 'items', (t ->> 'subtotal')::numeric, (t ->> 'discount')::numeric, (t ->> 'total')::numeric, v_del, v_exp, p_actor)
    returning * into v;
  else
    select * into old from public.quotations where id = (p_data ->> 'id')::uuid for update;
    if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
    if old.status <> 'draft' then raise exception 'Only drafts can be edited. Use “Revise” to create a new version.' using errcode = '22023'; end if;
    update public.quotations set title = trim(coalesce(p_data ->> 'title', '')), scope = trim(coalesce(p_data ->> 'scope', '')), deliverables = nullif(trim(coalesce(p_data ->> 'deliverables', '')), ''),
      items = t -> 'items', subtotal = (t ->> 'subtotal')::numeric, discount = (t ->> 'discount')::numeric, total = (t ->> 'total')::numeric,
      estimated_delivery = v_del, expires_at = v_exp, updated_at = now()
    where id = old.id returning * into v;
  end if;
  if v.total <= 0 then raise exception 'The quotation total must be more than $0.' using errcode = '22023'; end if;
  perform public.st_audit(p_actor, 'quotation.save', 'quotation', v.id::text, case when old.id is not null then jsonb_build_object('total', old.total) end,
    jsonb_build_object('ref', v.ref, 'version', v.version, 'total', v.total), p_ip, p_ua);
  return row_to_json(v);
end $$;

create or replace function public.st_portal_quote_action(p_actor uuid, p_id uuid, p_action text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare q public.quotations; n public.quotations;
begin
  perform public.st_portal_expire_quotes();
  select * into q from public.quotations where id = p_id for update;
  if not found then raise exception 'Quotation not found.' using errcode = 'P0002'; end if;
  if p_action = 'send' then
    if q.status <> 'draft' then raise exception 'Only drafts can be sent.' using errcode = '22023'; end if;
    if q.expires_at is null then raise exception 'Set an expiry date before sending.' using errcode = '22023'; end if;
    if q.expires_at < (now() at time zone 'Africa/Nairobi')::date then raise exception 'The expiry date is in the past.' using errcode = '22023'; end if;
    if not exists (select 1 from public.profiles where id = q.user_id and status = 'active') then raise exception 'The client''s account is not active.' using errcode = '22023'; end if;
    update public.quotations set status = 'sent', sent_at = now(), updated_at = now() where id = q.id returning * into q;
    update public.quotations set status = 'superseded', updated_at = now() where ref = q.ref and id <> q.id and status in ('sent', 'declined', 'expired', 'withdrawn');
    update public.service_requests set status = 'quoted', updated_at = now() where id = q.request_id and status in ('received', 'under_review', 'quoted');
    perform public.st_portal_notify(q.user_id, 'quotation', 'Your quotation ' || q.ref || case when q.version > 1 then ' (v' || q.version || ')' else '' end || ' is ready: $' || to_char(q.total, 'FM999999990.00'),
      'We prepared a quotation for “' || q.title || '”. Review the scope and price in your dashboard and approve or decline it before ' || to_char(q.expires_at, 'DD Mon YYYY') || '.', '/portal/#/quotations/' || q.id, true);
  elsif p_action = 'withdraw' then
    if q.status <> 'sent' then raise exception 'Only a sent quotation can be withdrawn.' using errcode = '22023'; end if;
    update public.quotations set status = 'withdrawn', updated_at = now() where id = q.id returning * into q;
    perform public.st_portal_notify(q.user_id, 'quotation', 'Quotation ' || q.ref || ' withdrawn', 'The quotation for “' || q.title || '” was withdrawn. We will contact you if an updated quotation follows.', '/portal/#/quotations/' || q.id, true);
  elsif p_action = 'revise' then
    if q.status not in ('sent', 'declined', 'expired', 'withdrawn') then raise exception 'Only a sent, declined, expired or withdrawn quotation can be revised.' using errcode = '22023'; end if;
    if exists (select 1 from public.quotations where ref = q.ref and status = 'draft') then raise exception 'A draft revision already exists.' using errcode = '22023'; end if;
    if exists (select 1 from public.quotations where ref = q.ref and status = 'approved') then raise exception 'This quotation was approved and cannot be revised.' using errcode = '22023'; end if;
    insert into public.quotations (ref, version, parent_id, request_id, user_id, title, scope, deliverables, items, subtotal, discount, total, estimated_delivery, expires_at, created_by)
    values (q.ref, (select max(version) + 1 from public.quotations where ref = q.ref), q.id, q.request_id, q.user_id, q.title, q.scope, q.deliverables, q.items, q.subtotal, q.discount, q.total, q.estimated_delivery, null, p_actor)
    returning * into n;
    perform public.st_audit(p_actor, 'quotation.revise', 'quotation', n.id::text, jsonb_build_object('from', q.id, 'version', q.version), jsonb_build_object('version', n.version), p_ip, p_ua);
    return row_to_json(n);
  elsif p_action = 'delete' then
    if q.status <> 'draft' then raise exception 'Only drafts can be deleted.' using errcode = '22023'; end if;
    delete from public.quotations where id = q.id;
    perform public.st_audit(p_actor, 'quotation.delete_draft', 'quotation', q.id::text, jsonb_build_object('ref', q.ref, 'version', q.version), null, p_ip, p_ua);
    return json_build_object('deleted', true);
  else
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  perform public.st_audit(p_actor, 'quotation.' || p_action, 'quotation', q.id::text, null, jsonb_build_object('ref', q.ref, 'version', q.version, 'status', q.status), p_ip, p_ua);
  return row_to_json(q);
end $$;

-- ---------------------------------------------------------------- projects
create or replace function public.st_portal_project_save(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.projects; old public.projects; v_status text := nullif(p_data ->> 'status', ''); v_text text;
begin
  if nullif(p_data ->> 'id', '') is null then
    if not exists (select 1 from public.profiles where id = (p_data ->> 'user_id')::uuid) then raise exception 'Choose a client.' using errcode = '22023'; end if;
    insert into public.projects (ref, user_id, request_id, title, category, description, agreed_amount, payment_status, start_date, expected_completion, status, created_by)
    values (public.st_portal_ref('PRJ'), (p_data ->> 'user_id')::uuid, nullif(p_data ->> 'request_id', '')::uuid, trim(coalesce(p_data ->> 'title', '')), trim(coalesce(p_data ->> 'category', '')),
            nullif(trim(coalesce(p_data ->> 'description', '')), ''), coalesce(nullif(p_data ->> 'agreed_amount', '')::numeric, 0), coalesce(nullif(p_data ->> 'payment_status', ''), 'unpaid'),
            nullif(p_data ->> 'start_date', '')::date, nullif(p_data ->> 'expected_completion', '')::date, coalesce(v_status, 'in_progress'), p_actor)
    returning * into v;
    insert into public.project_updates (project_id, kind, body, created_by) values (v.id, 'created', 'Project created.', p_actor);
    perform public.st_portal_notify(v.user_id, 'project', 'New project ' || v.ref || ': ' || v.title, 'A project was set up for you. Follow its progress in your dashboard.', '/portal/#/projects/' || v.id, true);
    perform public.st_audit(p_actor, 'project.create', 'project', v.id::text, null, jsonb_build_object('ref', v.ref, 'user_id', v.user_id, 'amount', v.agreed_amount), p_ip, p_ua);
    return row_to_json(v);
  end if;
  select * into old from public.projects where id = (p_data ->> 'id')::uuid for update;
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  if old.quotation_id is not null and coalesce(nullif(p_data ->> 'agreed_amount', '')::numeric, old.agreed_amount) <> old.agreed_amount then
    raise exception 'The agreed amount comes from the approved quotation and cannot be changed here. Use a credit note or a new invoice.' using errcode = '22023';
  end if;
  update public.projects set title = coalesce(nullif(trim(p_data ->> 'title'), ''), title), category = coalesce(nullif(trim(p_data ->> 'category'), ''), category),
    description = case when p_data ? 'description' then nullif(trim(p_data ->> 'description'), '') else description end,
    agreed_amount = coalesce(nullif(p_data ->> 'agreed_amount', '')::numeric, agreed_amount),
    payment_status = case when quotation_id is null then coalesce(nullif(p_data ->> 'payment_status', ''), payment_status) else payment_status end,
    start_date = case when p_data ? 'start_date' then nullif(p_data ->> 'start_date', '')::date else start_date end,
    expected_completion = case when p_data ? 'expected_completion' then nullif(p_data ->> 'expected_completion', '')::date else expected_completion end,
    status = coalesce(v_status, status), completed_at = case when coalesce(v_status, status) = 'completed' then coalesce(completed_at, now()) when v_status is not null then null else completed_at end,
    updated_at = now()
  where id = old.id returning * into v;
  if v.status <> old.status then
    v_text := case v.status when 'in_progress' then 'Work on your project has started.' when 'awaiting_client_approval' then 'Your delivery is ready. Please review the files and approve it, or request a revision.'
      when 'completed' then 'Your project is complete. Your files stay available in your dashboard.' when 'cancelled' then 'Your project was cancelled. Open a support ticket if you have questions.'
      else 'Project status: ' || replace(v.status, '_', ' ') || '.' end;
    insert into public.project_updates (project_id, kind, body, created_by) values (v.id, 'status', 'Status: ' || replace(old.status, '_', ' ') || ' → ' || replace(v.status, '_', ' '), p_actor);
    perform public.st_portal_notify(v.user_id, 'project', case v.status when 'in_progress' then 'Project ' || v.ref || ' started' when 'completed' then 'Project ' || v.ref || ' completed' else 'Project ' || v.ref || ' updated' end,
      v_text, '/portal/#/projects/' || v.id, true);
  end if;
  perform public.st_audit(p_actor, 'project.update', 'project', v.id::text,
    jsonb_build_object('status', old.status, 'expected_completion', old.expected_completion, 'agreed_amount', old.agreed_amount),
    jsonb_build_object('status', v.status, 'expected_completion', v.expected_completion, 'agreed_amount', v.agreed_amount), p_ip, p_ua);
  return row_to_json(v);
end $$;

create or replace function public.st_portal_project_note(p_actor uuid, p_id uuid, p_body text, p_internal boolean, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare pr public.projects; v bigint;
begin
  select * into pr from public.projects where id = p_id;
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  if char_length(trim(coalesce(p_body, ''))) < 2 then raise exception 'Write a note.' using errcode = '22023'; end if;
  insert into public.project_updates (project_id, kind, body, internal, created_by) values (pr.id, 'note', trim(p_body), coalesce(p_internal, false), p_actor) returning id into v;
  if not coalesce(p_internal, false) then
    perform public.st_portal_notify(pr.user_id, 'project', 'Progress update on ' || pr.ref, left(trim(p_body), 1500), '/portal/#/projects/' || pr.id, true);
  end if;
  perform public.st_audit(p_actor, 'project.note', 'project', pr.id::text, null, jsonb_build_object('internal', coalesce(p_internal, false)), p_ip, p_ua);
  return json_build_object('id', v);
end $$;

create or replace function public.st_portal_milestone_save(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.milestones; old public.milestones; pr public.projects;
begin
  if nullif(p_data ->> 'id', '') is null then
    select * into pr from public.projects where id = (p_data ->> 'project_id')::uuid;
    if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
    insert into public.milestones (project_id, title, description, due_date, status, sort)
    values (pr.id, trim(coalesce(p_data ->> 'title', '')), nullif(trim(coalesce(p_data ->> 'description', '')), ''), nullif(p_data ->> 'due_date', '')::date,
            coalesce(nullif(p_data ->> 'status', ''), 'pending'), coalesce(nullif(p_data ->> 'sort', '')::int, (select count(*) from public.milestones where project_id = pr.id)::int))
    returning * into v;
  else
    select * into old from public.milestones where id = (p_data ->> 'id')::uuid for update;
    if not found then raise exception 'Milestone not found.' using errcode = 'P0002'; end if;
    select * into pr from public.projects where id = old.project_id;
    update public.milestones set title = coalesce(nullif(trim(p_data ->> 'title'), ''), title), description = case when p_data ? 'description' then nullif(trim(p_data ->> 'description'), '') else description end,
      due_date = case when p_data ? 'due_date' then nullif(p_data ->> 'due_date', '')::date else due_date end, status = coalesce(nullif(p_data ->> 'status', ''), status),
      completed_at = case when coalesce(nullif(p_data ->> 'status', ''), status) = 'done' then coalesce(completed_at, now()) else null end, updated_at = now()
    where id = old.id returning * into v;
  end if;
  if old.id is null or v.status <> old.status then
    insert into public.project_updates (project_id, kind, body, created_by) values (pr.id, 'milestone',
      case when old.id is null then 'Milestone added: ' || v.title else 'Milestone “' || v.title || '”: ' || replace(v.status, '_', ' ') end, p_actor);
    if v.status = 'done' then
      perform public.st_portal_notify(pr.user_id, 'project', 'Milestone completed on ' || pr.ref, '“' || v.title || '” is done.', '/portal/#/projects/' || pr.id, true);
    end if;
  end if;
  perform public.st_audit(p_actor, 'milestone.save', 'project', pr.id::text, case when old.id is not null then jsonb_build_object('status', old.status) end, jsonb_build_object('milestone', v.id, 'title', v.title, 'status', v.status), p_ip, p_ua);
  return row_to_json(v);
end $$;

create or replace function public.st_portal_milestone_delete(p_actor uuid, p_id uuid, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare m public.milestones;
begin
  delete from public.milestones where id = p_id returning * into m;
  if not found then raise exception 'Milestone not found.' using errcode = 'P0002'; end if;
  insert into public.project_updates (project_id, kind, body, created_by) values (m.project_id, 'milestone', 'Milestone removed: ' || m.title, p_actor);
  perform public.st_audit(p_actor, 'milestone.delete', 'project', m.project_id::text, jsonb_build_object('title', m.title), null, p_ip, p_ua);
  return json_build_object('deleted', true);
end $$;

create or replace function public.st_portal_deliverable_create(p_actor uuid, p_project uuid, p_title text, p_description text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare pr public.projects; d public.deliverables;
begin
  select * into pr from public.projects where id = p_project;
  if not found then raise exception 'Project not found.' using errcode = 'P0002'; end if;
  insert into public.deliverables (project_id, user_id, title, description, created_by) values (pr.id, pr.user_id, trim(coalesce(p_title, '')), nullif(trim(coalesce(p_description, '')), ''), p_actor) returning * into d;
  perform public.st_audit(p_actor, 'deliverable.create', 'project', pr.id::text, null, jsonb_build_object('deliverable', d.id, 'title', d.title), p_ip, p_ua);
  return row_to_json(d);
end $$;

-- after the file is stored: tell the client and (optionally) ask for approval
create or replace function public.st_portal_deliverable_announce(p_actor uuid, p_deliverable uuid, p_request_approval boolean)
returns void language plpgsql security definer set search_path = public as $$
declare d public.deliverables; pr public.projects;
begin
  select * into d from public.deliverables where id = p_deliverable;
  select * into pr from public.projects where id = d.project_id for update;
  if p_request_approval and pr.status not in ('completed', 'cancelled') then
    update public.projects set status = 'awaiting_client_approval', updated_at = now() where id = pr.id;
    update public.revisions set status = 'resolved', resolved_at = now(), updated_at = now() where project_id = pr.id and status in ('open', 'in_progress');
    insert into public.project_updates (project_id, kind, body, created_by) values (pr.id, 'status', 'Status: ' || replace(pr.status, '_', ' ') || ' → awaiting client approval', p_actor);
  end if;
  perform public.st_portal_notify(pr.user_id, 'deliverable', 'New files on ' || pr.ref || ': ' || d.title,
    'Version ' || d.current_version || ' of “' || d.title || '” is ready to download in your dashboard.' || case when p_request_approval then ' Please review it and approve the delivery or request a revision.' else '' end,
    '/portal/#/projects/' || pr.id, true);
end $$;

create or replace function public.st_portal_revision_update(p_actor uuid, p_id uuid, p_status text, p_response text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.revisions; old public.revisions; pr public.projects;
begin
  select * into old from public.revisions where id = p_id for update;
  if not found then raise exception 'Revision not found.' using errcode = 'P0002'; end if;
  update public.revisions set status = p_status, admin_response = coalesce(nullif(trim(coalesce(p_response, '')), ''), admin_response),
    resolved_at = case when p_status in ('resolved', 'declined') then now() else null end, updated_at = now() where id = p_id returning * into v;
  select * into pr from public.projects where id = v.project_id;
  if p_status = 'in_progress' and pr.status = 'revision_requested' then update public.projects set status = 'in_progress', updated_at = now() where id = pr.id; end if;
  insert into public.project_updates (project_id, kind, body, created_by) values (pr.id, 'revision', 'Revision ' || replace(p_status, '_', ' ') || coalesce(': ' || nullif(trim(coalesce(p_response, '')), ''), ''), p_actor);
  perform public.st_portal_notify(pr.user_id, 'revision', 'Revision update on ' || pr.ref, 'Your revision request is now ' || replace(p_status, '_', ' ') || '.' || coalesce(E'\n\n' || nullif(trim(coalesce(p_response, '')), ''), ''), '/portal/#/projects/' || pr.id, true);
  perform public.st_audit(p_actor, 'revision.update', 'project', pr.id::text, jsonb_build_object('status', old.status), jsonb_build_object('revision', v.id, 'status', v.status), p_ip, p_ua);
  return row_to_json(v);
end $$;

-- ---------------------------------------------------------------- invoices, payments, credit notes, refunds
create or replace function public.st_portal_invoice_save(p_actor uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare v public.invoices; old public.invoices; t jsonb; v_user uuid;
begin
  t := public.st_portal_lines(p_data -> 'items', nullif(p_data ->> 'discount', '')::numeric);
  if (t ->> 'total')::numeric <= 0 then raise exception 'The invoice total must be more than $0.' using errcode = '22023'; end if;
  if nullif(p_data ->> 'id', '') is null then
    v_user := (p_data ->> 'user_id')::uuid;
    if not exists (select 1 from public.profiles where id = v_user) then raise exception 'Choose a client.' using errcode = '22023'; end if;
    if nullif(p_data ->> 'project_id', '') is not null and not exists (select 1 from public.projects where id = (p_data ->> 'project_id')::uuid and user_id = v_user) then
      raise exception 'That project belongs to another client.' using errcode = '22023';
    end if;
    insert into public.invoices (number, user_id, project_id, status, items, subtotal, discount, total, notes, due_date, created_by)
    values ('ST-INV-' || nextval('public.portal_invoice_seq'), v_user, nullif(p_data ->> 'project_id', '')::uuid, 'draft', t -> 'items', (t ->> 'subtotal')::numeric, (t ->> 'discount')::numeric,
            (t ->> 'total')::numeric, nullif(trim(coalesce(p_data ->> 'notes', '')), ''), nullif(p_data ->> 'due_date', '')::date, p_actor)
    returning * into v;
  else
    select * into old from public.invoices where id = (p_data ->> 'id')::uuid for update;
    if not found then raise exception 'Invoice not found.' using errcode = 'P0002'; end if;
    if old.status <> 'draft' then raise exception 'Only draft invoices can be edited.' using errcode = '22023'; end if;
    if nullif(p_data ->> 'project_id', '') is not null and not exists (select 1 from public.projects where id = (p_data ->> 'project_id')::uuid and user_id = old.user_id) then
      raise exception 'That project belongs to another client.' using errcode = '22023';
    end if;
    update public.invoices set items = t -> 'items', subtotal = (t ->> 'subtotal')::numeric, discount = (t ->> 'discount')::numeric, total = (t ->> 'total')::numeric,
      project_id = nullif(p_data ->> 'project_id', '')::uuid, notes = nullif(trim(coalesce(p_data ->> 'notes', '')), ''), due_date = nullif(p_data ->> 'due_date', '')::date, updated_at = now()
    where id = old.id returning * into v;
  end if;
  perform public.st_audit(p_actor, 'invoice.save_draft', 'invoice', v.id::text, case when old.id is not null then jsonb_build_object('total', old.total) end, jsonb_build_object('number', v.number, 'total', v.total, 'user_id', v.user_id), p_ip, p_ua);
  return row_to_json(v);
end $$;

create or replace function public.st_portal_invoice_action(p_actor uuid, p_id uuid, p_action text, p_reason text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare i public.invoices; v_due int := coalesce((public.st_portal_setting('invoice_due_days', '7'))::text::int, 7);
begin
  select * into i from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.' using errcode = 'P0002'; end if;
  if p_action = 'issue' then
    if i.status <> 'draft' then raise exception 'Only drafts can be issued.' using errcode = '22023'; end if;
    update public.invoices set status = 'issued', issued_at = now(), due_date = coalesce(due_date, (now() at time zone 'Africa/Nairobi')::date + v_due), updated_at = now() where id = i.id returning * into i;
    perform public.st_portal_notify(i.user_id, 'invoice', 'Invoice ' || i.number || ': $' || to_char(i.total, 'FM999999990.00'), 'A new invoice is ready in your dashboard. Pay with crypto or card before ' || to_char(i.due_date, 'DD Mon YYYY') || '.', '/portal/#/invoices/' || i.id, true);
  elsif p_action = 'void' then
    if i.status not in ('draft', 'issued') then raise exception 'Only unpaid invoices can be voided. Use a credit note or refund instead.' using errcode = '22023'; end if;
    if exists (select 1 from public.payments where invoice_id = i.id) then raise exception 'This invoice has payments. Use a credit note or refund instead.' using errcode = '22023'; end if;
    if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (at least 5 characters).' using errcode = '22023'; end if;
    if i.status = 'draft' then
      delete from public.invoices where id = i.id;
      perform public.st_audit(p_actor, 'invoice.delete_draft', 'invoice', i.id::text, jsonb_build_object('number', i.number, 'total', i.total), null, p_ip, p_ua);
      return json_build_object('deleted', true);
    end if;
    update public.invoices set status = 'void', void_reason = trim(p_reason), updated_at = now() where id = i.id returning * into i;
    update public.billing_invoices set status = 'cancelled', updated_at = now() where portal_invoice_id = i.id and status in ('awaiting', 'detected', 'underpaid');
    perform public.st_portal_notify(i.user_id, 'invoice', 'Invoice ' || i.number || ' cancelled', 'Invoice ' || i.number || ' was cancelled: ' || trim(p_reason) || '. You do not need to pay it.', '/portal/#/invoices/' || i.id, true);
  else
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  perform public.st_audit(p_actor, 'invoice.' || p_action, 'invoice', i.id::text, null, jsonb_build_object('number', i.number, 'status', i.status, 'reason', p_reason), p_ip, p_ua);
  return row_to_json(i);
end $$;

-- a verified manual payment (M-Pesa, bank, PayPal …) against an invoice
create or replace function public.st_portal_payment_record(p_actor uuid, p_invoice uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare i public.invoices; pay public.payments; v_amount numeric := nullif(p_data ->> 'amount', '')::numeric; v_at timestamptz := coalesce(nullif(p_data ->> 'paid_at', '')::timestamptz, now()); r json;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found.' using errcode = 'P0002'; end if;
  if i.status not in ('issued', 'partially_paid') then raise exception 'Payments can only be recorded on issued, unpaid invoices.' using errcode = '22023'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter the amount received.' using errcode = '22023'; end if;
  if v_amount > public.st_portal_balance(i) then raise exception 'The amount ($%) is more than the open balance ($%).', v_amount, public.st_portal_balance(i) using errcode = '22023'; end if;
  if v_at > now() + interval '1 hour' then raise exception 'The payment date cannot be in the future.' using errcode = '22023'; end if;
  if coalesce(p_data ->> 'method', '') not in ('mpesa', 'paypal', 'bank', 'card', 'cash', 'other') then raise exception 'Choose how the money was received.' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_data ->> 'reference', ''))) < 3 then raise exception 'Enter the transaction reference (e.g. the M-Pesa code).' using errcode = '22023'; end if;
  begin
    insert into public.payments (user_id, customer_email, amount, currency, method, reference, status, paid_at, description, recorded_by, source, invoice_id)
    values (i.user_id, (select email from public.profiles where id = i.user_id), round(v_amount, 2), 'USD', p_data ->> 'method', upper(trim(p_data ->> 'reference')), 'succeeded', v_at,
            left('Invoice ' || i.number || coalesce(' — ' || nullif(trim(p_data ->> 'note'), ''), ''), 300), p_actor, 'manual', i.id)
    returning * into pay;
  exception when unique_violation then
    raise exception 'A payment with this method and reference is already recorded.' using errcode = '23505';
  end;
  perform public.st_audit(p_actor, 'payment.record', 'client', i.user_id::text, null, jsonb_build_object('payment_id', pay.id, 'invoice', i.number, 'amount', pay.amount, 'method', pay.method, 'reference', pay.reference), p_ip, p_ua);
  r := public.st_portal_apply_payment(i.id, pay.id, p_actor);
  return json_build_object('payment_id', pay.id, 'result', r);
end $$;

create or replace function public.st_portal_credit_note(p_actor uuid, p_invoice uuid, p_amount numeric, p_reason text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare i public.invoices; c public.credit_notes; v_bal numeric;
begin
  select * into i from public.invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found.' using errcode = 'P0002'; end if;
  if i.status not in ('issued', 'partially_paid') then raise exception 'Credit notes can only be issued on unpaid or part-paid invoices. Use a refund for paid invoices.' using errcode = '22023'; end if;
  v_bal := public.st_portal_balance(i);
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) > v_bal then raise exception 'The credit must be between $0.01 and the open balance ($%).', v_bal using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason (at least 5 characters).' using errcode = '22023'; end if;
  insert into public.credit_notes (number, invoice_id, user_id, amount, reason, created_by) values ('ST-CN-' || nextval('public.portal_credit_seq'), i.id, i.user_id, round(p_amount, 2), trim(p_reason), p_actor) returning * into c;
  perform set_config('st.invoice_money', 'on', true);
  update public.invoices set credit_total = credit_total + c.amount,
    status = case when credit_total + c.amount + amount_paid >= total then case when amount_paid > 0 then 'paid' else 'credited' end else status end,
    paid_at = case when credit_total + c.amount + amount_paid >= total and amount_paid > 0 then now() else paid_at end, updated_at = now()
  where id = i.id returning * into i;
  perform set_config('st.invoice_money', 'off', true);
  update public.billing_invoices set status = 'cancelled', updated_at = now() where portal_invoice_id = i.id and status = 'awaiting';
  perform public.st_portal_notify(i.user_id, 'invoice', 'Credit note ' || c.number || ' on invoice ' || i.number, 'We credited $' || to_char(c.amount, 'FM999999990.00') || ' on invoice ' || i.number || ': ' || c.reason || '. New balance: $' || to_char(public.st_portal_balance(i), 'FM999999990.00') || '.', '/portal/#/invoices/' || i.id, true);
  perform public.st_audit(p_actor, 'invoice.credit_note', 'invoice', i.id::text, jsonb_build_object('balance', v_bal), jsonb_build_object('credit_note', c.number, 'amount', c.amount, 'balance', public.st_portal_balance(i)), p_ip, p_ua);
  return row_to_json(c);
end $$;

create or replace function public.st_portal_refund(p_actor uuid, p_payment uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare pay public.payments; i public.invoices; r public.refunds; v_amount numeric := round(nullif(p_data ->> 'amount', '')::numeric, 2); v_done numeric; v_full boolean;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found.' using errcode = 'P0002'; end if;
  if pay.status <> 'succeeded' then raise exception 'Only a succeeded payment can be refunded.' using errcode = '22023'; end if;
  select coalesce(sum(amount), 0) into v_done from public.refunds where payment_id = pay.id;
  if v_amount is null or v_amount <= 0 or v_amount > pay.amount - v_done then raise exception 'The refund must be between $0.01 and $% (what is left of this payment).', pay.amount - v_done using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_data ->> 'reason', ''))) < 5 then raise exception 'Give a reason (at least 5 characters).' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_data ->> 'reference', ''))) < 3 then raise exception 'Enter the refund transaction reference.' using errcode = '22023'; end if;
  insert into public.refunds (payment_id, invoice_id, user_id, amount, currency, method, reference, reason, created_by)
  values (pay.id, pay.invoice_id, pay.user_id, v_amount, pay.currency, coalesce(nullif(p_data ->> 'method', ''), 'other'), upper(trim(p_data ->> 'reference')), trim(p_data ->> 'reason'), p_actor)
  returning * into r;
  v_full := v_done + v_amount >= pay.amount;
  if v_full then
    perform set_config('st.payment_correction', 'on', true);
    update public.payments set status = 'refunded', updated_at = now() where id = pay.id;
    perform set_config('st.payment_correction', 'off', true);
    insert into public.payment_corrections (payment_id, from_status, to_status, reason, actor_id) values (pay.id, 'succeeded', 'refunded', 'Refund ' || r.reference || ': ' || r.reason, p_actor);
  end if;
  if pay.invoice_id is not null then
    perform set_config('st.invoice_money', 'on', true);
    update public.invoices set refund_total = refund_total + v_amount, updated_at = now() where id = pay.invoice_id returning * into i;
    perform set_config('st.invoice_money', 'off', true);
    if i.refund_total >= i.amount_paid then
      update public.projects set payment_status = 'refunded', updated_at = now() where id = i.project_id or (i.quotation_id is not null and quotation_id = i.quotation_id);
    end if;
    -- a refunded first payment no longer earns a commission (unless already paid out)
    update public.commissions set status = 'rejected', status_reason = 'The referred client''s payment was refunded.', decided_at = now(), decided_by = p_actor, payout_id = null
    where invoice_id = pay.invoice_id and status in ('pending', 'approved') and i.refund_total >= i.amount_paid
      and (payout_id is null or exists (select 1 from public.payouts o where o.id = payout_id and o.status = 'requested'));
    perform public.st_portal_notify(pay.user_id, 'payment', 'Refund of $' || to_char(v_amount, 'FM999999990.00') || ' on invoice ' || i.number, 'We refunded $' || to_char(v_amount, 'FM999999990.00') || ' (' || r.method || ', reference ' || r.reference || ').', '/portal/#/invoices/' || i.id, true);
  end if;
  perform public.st_audit(p_actor, 'payment.refund', 'client', coalesce(pay.user_id::text, pay.customer_email), jsonb_build_object('status', pay.status, 'refunded_before', v_done),
    jsonb_build_object('payment_id', pay.id, 'refund_id', r.id, 'amount', v_amount, 'full', v_full, 'reference', r.reference), p_ip, p_ua);
  return row_to_json(r);
end $$;

-- ---------------------------------------------------------------- tickets (admin)
create or replace function public.st_portal_ticket_update(p_actor uuid, p_id uuid, p_status text, p_priority text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare old public.tickets; t public.tickets;
begin
  select * into old from public.tickets where id = p_id for update;
  if not found then raise exception 'Ticket not found.' using errcode = 'P0002'; end if;
  update public.tickets set status = coalesce(nullif(p_status, ''), status), priority = coalesce(nullif(p_priority, ''), priority),
    closed_at = case when coalesce(nullif(p_status, ''), status) in ('resolved', 'closed') then coalesce(closed_at, now()) else null end, updated_at = now()
  where id = p_id returning * into t;
  if t.status <> old.status and t.status in ('resolved', 'closed') then
    perform public.st_portal_notify(t.user_id, 'ticket', 'Ticket ' || t.ref || ' ' || t.status, 'Your ticket “' || t.subject || '” was marked ' || t.status || '. Reply to reopen it if you still need help.', '/portal/#/tickets/' || t.id, true);
  end if;
  perform public.st_audit(p_actor, 'ticket.update', 'ticket', t.id::text, jsonb_build_object('status', old.status, 'priority', old.priority), jsonb_build_object('status', t.status, 'priority', t.priority), p_ip, p_ua);
  return row_to_json(t);
end $$;

-- ---------------------------------------------------------------- affiliates (admin)
create or replace function public.st_portal_affiliates_admin()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'affiliates', (select coalesce(json_agg(x order by x.created_at desc), '[]') from (
      select a.user_id, a.code, a.status, a.status_reason, a.payout_details, a.created_at, p.email, p.full_name,
        (select count(*) from public.referrals r where r.affiliate_user_id = a.user_id) as referrals,
        (select count(*) from public.referrals r where r.affiliate_user_id = a.user_id and r.status = 'qualified') as qualified,
        (select coalesce(sum(amount), 0) from public.commissions c where c.affiliate_user_id = a.user_id and c.status = 'pending') as pending,
        (select coalesce(sum(amount), 0) from public.commissions c where c.affiliate_user_id = a.user_id and c.status = 'approved') as approved,
        (select coalesce(sum(amount), 0) from public.commissions c where c.affiliate_user_id = a.user_id and c.status = 'paid') as paid
      from public.affiliates a left join public.profiles p on p.id = a.user_id) x),
    'referrals', (select coalesce(json_agg(x order by x.created_at desc), '[]') from (
      select r.id, r.status, r.status_reason, r.signup_ip, r.created_at, ap.email as affiliate_email, rp.email as referred_email, r.affiliate_user_id, r.referred_user_id
      from public.referrals r left join public.profiles ap on ap.id = r.affiliate_user_id left join public.profiles rp on rp.id = r.referred_user_id order by r.created_at desc limit 300) x),
    'commissions', (select coalesce(json_agg(x order by x.created_at desc), '[]') from (
      select c.*, ap.email as affiliate_email, rp.email as referred_email, i.number as invoice_number, r.status as referral_status
      from public.commissions c left join public.profiles ap on ap.id = c.affiliate_user_id left join public.profiles rp on rp.id = c.referred_user_id
      left join public.invoices i on i.id = c.invoice_id left join public.referrals r on r.id = c.referral_id order by c.created_at desc limit 300) x),
    'payouts', (select coalesce(json_agg(x order by x.requested_at desc), '[]') from (
      select o.*, p.email as affiliate_email from public.payouts o left join public.profiles p on p.id = o.affiliate_user_id order by o.requested_at desc limit 300) x));
$$;

create or replace function public.st_portal_affiliate_admin(p_actor uuid, p_kind text, p_id uuid, p_status text, p_reason text, p_reference text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare a public.affiliates; r public.referrals; c public.commissions; o public.payouts;
begin
  if p_kind = 'affiliate' then
    update public.affiliates set status = p_status, status_reason = nullif(trim(coalesce(p_reason, '')), ''), updated_at = now() where user_id = p_id returning * into a;
    if not found then raise exception 'Affiliate not found.' using errcode = 'P0002'; end if;
    if p_status = 'suspended' then
      update public.commissions set status = 'rejected', status_reason = 'Affiliate account suspended' || coalesce(': ' || nullif(trim(p_reason), ''), ''), decided_by = p_actor, decided_at = now()
      where affiliate_user_id = p_id and status = 'pending';
    end if;
    perform public.st_portal_notify(p_id, 'affiliate', case when p_status = 'suspended' then 'Your affiliate account is suspended' else 'Your affiliate account is active' end,
      case when p_status = 'suspended' then 'Your affiliate account was suspended' || coalesce(': ' || nullif(trim(p_reason), ''), '.') || ' Contact support if you have questions.' else 'You can refer clients and earn commissions again.' end, '/portal/#/affiliate', true);
    perform public.st_audit(p_actor, 'affiliate.' || p_status, 'affiliate', p_id::text, null, jsonb_build_object('reason', p_reason), p_ip, p_ua);
    return row_to_json(a);
  elsif p_kind = 'referral' then
    if p_status not in ('registered', 'qualified', 'rejected') then raise exception 'Choose valid or rejected.' using errcode = '22023'; end if;
    update public.referrals set status = case when p_status = 'registered' and exists (select 1 from public.commissions where referral_id = p_id) then 'qualified' else p_status end,
      status_reason = nullif(trim(coalesce(p_reason, '')), ''), updated_at = now() where id = p_id returning * into r;
    if not found then raise exception 'Referral not found.' using errcode = 'P0002'; end if;
    if p_status = 'rejected' then
      update public.commissions set status = 'rejected', status_reason = 'Referral rejected' || coalesce(': ' || nullif(trim(p_reason), ''), ''), decided_by = p_actor, decided_at = now()
      where referral_id = p_id and status in ('pending', 'approved') and payout_id is null;
    end if;
    perform public.st_audit(p_actor, 'referral.' || p_status, 'referral', p_id::text, null, jsonb_build_object('reason', p_reason), p_ip, p_ua);
    return row_to_json(r);
  elsif p_kind = 'commission' then
    select * into c from public.commissions where id = p_id for update;
    if not found then raise exception 'Commission not found.' using errcode = 'P0002'; end if;
    if c.status <> 'pending' then raise exception 'Only pending commissions can be approved or rejected.' using errcode = '22023'; end if;
    if p_status = 'approved' then
      if (select status from public.referrals where id = c.referral_id) = 'flagged' then raise exception 'Validate the flagged referral first (Referrals tab).' using errcode = '22023'; end if;
      if not exists (select 1 from public.invoices i where i.id = c.invoice_id and i.status = 'paid' and i.refund_total < i.amount_paid) then raise exception 'The referred client''s invoice is not paid (or was refunded).' using errcode = '22023'; end if;
    elsif p_status <> 'rejected' then raise exception 'Choose approve or reject.' using errcode = '22023'; end if;
    update public.commissions set status = p_status, status_reason = nullif(trim(coalesce(p_reason, '')), ''), decided_by = p_actor, decided_at = now() where id = p_id returning * into c;
    if p_status = 'approved' then
      perform public.st_portal_notify(c.affiliate_user_id, 'affiliate', 'Commission approved: $' || to_char(c.amount, 'FM999999990.00'), 'Your commission was approved. You can request a payout from your affiliate dashboard once you reach the minimum.', '/portal/#/affiliate', true);
    end if;
    perform public.st_audit(p_actor, 'commission.' || p_status, 'commission', c.id::text, jsonb_build_object('status', 'pending'), jsonb_build_object('status', c.status, 'amount', c.amount, 'reason', p_reason), p_ip, p_ua);
    return row_to_json(c);
  elsif p_kind = 'payout' then
    select * into o from public.payouts where id = p_id for update;
    if not found then raise exception 'Payout not found.' using errcode = 'P0002'; end if;
    if o.status <> 'requested' then raise exception 'This payout is already processed.' using errcode = '22023'; end if;
    if p_status = 'paid' then
      if char_length(trim(coalesce(p_reference, ''))) < 3 then raise exception 'Enter the payment reference.' using errcode = '22023'; end if;
      update public.payouts set status = 'paid', reference = upper(trim(p_reference)), note = nullif(trim(coalesce(p_reason, '')), ''), processed_at = now(), processed_by = p_actor where id = p_id returning * into o;
      update public.commissions set status = 'paid', decided_at = now(), decided_by = p_actor where payout_id = o.id and status = 'approved';
      perform public.st_portal_notify(o.affiliate_user_id, 'affiliate', 'Payout sent: $' || to_char(o.amount, 'FM999999990.00'), 'We paid your affiliate commission (reference ' || o.reference || ').', '/portal/#/affiliate', true);
    elsif p_status = 'rejected' then
      update public.payouts set status = 'rejected', note = nullif(trim(coalesce(p_reason, '')), ''), processed_at = now(), processed_by = p_actor where id = p_id returning * into o;
      update public.commissions set payout_id = null where payout_id = o.id and status = 'approved';
      perform public.st_portal_notify(o.affiliate_user_id, 'affiliate', 'Payout request not processed', coalesce(o.note, 'Contact support for details.') || ' Your approved commissions are available to request again.', '/portal/#/affiliate', true);
    else raise exception 'Choose paid or rejected.' using errcode = '22023'; end if;
    perform public.st_audit(p_actor, 'payout.' || o.status, 'payout', o.id::text, null, jsonb_build_object('amount', o.amount, 'reference', o.reference), p_ip, p_ua);
    return row_to_json(o);
  end if;
  raise exception 'Unknown action.' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------- data requests (admin)
create or replace function public.st_portal_data_requests()
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.created_at desc), '[]') from (
    select d.*, p.email, p.full_name from public.data_requests d left join public.profiles p on p.id = d.user_id where d.kind = 'deletion' order by d.created_at desc limit 200) x;
$$;
create or replace function public.st_portal_data_request_close(p_actor uuid, p_id uuid, p_status text, p_note text, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare d public.data_requests;
begin
  update public.data_requests set status = p_status, admin_note = nullif(left(trim(coalesce(p_note, '')), 1000), ''), processed_at = now(), processed_by = p_actor
  where id = p_id and status = 'pending' returning * into d;
  if not found then raise exception 'Request not found or already closed.' using errcode = 'P0002'; end if;
  perform public.st_audit(p_actor, 'data.deletion_' || p_status, 'client', d.user_id::text, null, jsonb_build_object('note', p_note), p_ip, p_ua);
  return row_to_json(d);
end $$;

-- ---------------------------------------------------------------- business analytics (real records only)
create or replace function public.st_portal_stats(p_from timestamptz, p_to timestamptz)
returns json language sql stable security definer set search_path = public as $$
  with clients as (select p.id, p.created_at from public.profiles p where not exists (select 1 from public.admin_roles a where a.user_id = p.id) and p.status <> 'deleted'),
  pay as (select pa.* from public.payments pa where pa.status in ('succeeded', 'refunded') and pa.paid_at between p_from and p_to),
  buyers as (select user_id, min(paid_at) as first_paid from public.payments where status in ('succeeded', 'refunded') and user_id is not null group by user_id)
  select json_build_object(
    'clients_total', (select count(*) from clients),
    'clients_new', (select count(*) from clients where created_at between p_from and p_to),
    'clients_returning', (select count(distinct pay.user_id) from pay join buyers b on b.user_id = pay.user_id where b.first_paid < p_from),
    'requests', (select count(*) from public.service_requests where created_at between p_from and p_to),
    'quotes_sent', (select count(*) from public.quotations where sent_at between p_from and p_to),
    'quotes_approved', (select count(*) from public.quotations where status = 'approved' and responded_at between p_from and p_to),
    'quotes_value_issued', (select coalesce(sum(total), 0) from public.quotations where sent_at between p_from and p_to and status <> 'superseded'),
    'conversion_rate', (select case when count(*) filter (where sent_at between p_from and p_to) = 0 then null
        else round(100.0 * count(*) filter (where status = 'approved' and sent_at between p_from and p_to) / count(*) filter (where sent_at between p_from and p_to), 1) end
      from public.quotations where status <> 'superseded'),
    'projects_total', (select count(*) from public.projects),
    'projects_active', (select count(*) from public.projects where status not in ('completed', 'cancelled')),
    'projects_completed', (select count(*) from public.projects where status = 'completed' and completed_at between p_from and p_to),
    'invoices_outstanding', (select count(*) from public.invoices where status in ('issued', 'partially_paid')),
    'outstanding_amount', (select coalesce(sum(public.st_portal_balance(i)), 0) from public.invoices i where i.status in ('issued', 'partially_paid')),
    'revenue_verified', (select coalesce(sum(amount), 0) from pay),
    'refunds_total', (select coalesce(sum(amount), 0) from public.refunds where created_at between p_from and p_to),
    'revenue_net', (select coalesce(sum(amount), 0) from pay) - (select coalesce(sum(amount), 0) from public.refunds where created_at between p_from and p_to),
    'commissions', (select json_build_object('pending', coalesce(sum(amount) filter (where status = 'pending'), 0), 'approved', coalesce(sum(amount) filter (where status = 'approved'), 0),
        'paid', coalesce(sum(amount) filter (where status = 'paid'), 0)) from public.commissions where created_at between p_from and p_to),
    'top_services', (select coalesce(json_agg(x), '[]') from (select service_name as name, count(*) as requests from public.service_requests where created_at between p_from and p_to group by 1 order by 2 desc limit 8) x),
    'revenue_by_category', (select coalesce(json_agg(x), '[]') from (
        select coalesce(pr.category, r.category, case when pa.source = 'jamesinvoicing' and pa.invoice_id is null then 'Subscriptions & bookings' else 'Other' end) as category, sum(pa.amount) as revenue
        from pay pa left join public.invoices i on i.id = pa.invoice_id left join public.projects pr on pr.id = i.project_id
          left join public.quotations q on q.id = i.quotation_id left join public.service_requests r on r.id = q.request_id
        group by 1 order by 2 desc) x),
    'series', (select coalesce(json_agg(x order by x.day), '[]') from (
        select d::date as day,
          (select count(*) from public.service_requests r where r.created_at >= d and r.created_at < d + interval '1 day') as requests,
          (select coalesce(sum(amount), 0) from pay where paid_at >= d and paid_at < d + interval '1 day') as revenue
        from generate_series(date_trunc('day', p_from), date_trunc('day', p_to), interval '1 day') d) x));
$$;

-- rows for the downloadable CSV reports
create or replace function public.st_portal_report(p_kind text, p_from timestamptz, p_to timestamptz)
returns json language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'payments' then (select coalesce(json_agg(x order by x.paid_at), '[]') from (select pa.paid_at, pa.customer_email, pa.amount, pa.currency, pa.method, pa.reference, pa.status, pa.source,
        (select number from public.invoices i where i.id = pa.invoice_id) as invoice, pa.description from public.payments pa where pa.paid_at between p_from and p_to) x)
    when 'invoices' then (select coalesce(json_agg(x order by x.created_at), '[]') from (select i.number, p.email, i.status, i.total, i.credit_total, i.amount_paid, i.refund_total,
        public.st_portal_balance(i) as balance, i.currency, i.issued_at, i.due_date, i.paid_at, i.created_at from public.invoices i left join public.profiles p on p.id = i.user_id where i.created_at between p_from and p_to) x)
    when 'quotations' then (select coalesce(json_agg(x order by x.created_at), '[]') from (select q.ref, q.version, p.email, q.status, q.title, q.total, q.currency, q.sent_at, q.responded_at, q.expires_at, q.created_at
        from public.quotations q left join public.profiles p on p.id = q.user_id where q.created_at between p_from and p_to) x)
    when 'projects' then (select coalesce(json_agg(x order by x.created_at), '[]') from (select pr.ref, p.email, pr.title, pr.category, pr.status, pr.payment_status, pr.agreed_amount, pr.start_date, pr.expected_completion, pr.completed_at, pr.created_at
        from public.projects pr left join public.profiles p on p.id = pr.user_id where pr.created_at between p_from and p_to) x)
    when 'requests' then (select coalesce(json_agg(x order by x.created_at), '[]') from (select r.ref, p.email, r.category, r.service_name, r.status, r.budget, r.target_country, r.timeline, r.created_at
        from public.service_requests r left join public.profiles p on p.id = r.user_id where r.created_at between p_from and p_to) x)
    when 'refunds' then (select coalesce(json_agg(x order by x.created_at), '[]') from (select rf.created_at, p.email, rf.amount, rf.currency, rf.method, rf.reference, rf.reason,
        (select number from public.invoices i where i.id = rf.invoice_id) as invoice from public.refunds rf left join public.profiles p on p.id = rf.user_id where rf.created_at between p_from and p_to) x)
    when 'commissions' then (select coalesce(json_agg(x order by x.created_at), '[]') from (select c.created_at, ap.email as affiliate, rp.email as referred, c.base_amount, c.rate, c.amount, c.status, c.decided_at
        from public.commissions c left join public.profiles ap on ap.id = c.affiliate_user_id left join public.profiles rp on rp.id = c.referred_user_id where c.created_at between p_from and p_to) x)
    else '[]'::json end;
$$;

-- ---------------------------------------------------------------- grants: Edge Function (service role) only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'st\_portal\_%' or p.proname like 'st\_billing\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

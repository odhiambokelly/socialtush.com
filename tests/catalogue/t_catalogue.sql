-- Fixed-price catalogue + Buy now: database tests (rolled back)
begin;
do $$
declare A uuid := '00000000-0000-0000-0000-00000000000a'; B uuid := '00000000-0000-0000-0000-00000000000b'; Cc uuid := '00000000-0000-0000-0000-00000000000c';
  s_logo uuid; s_cons uuid; s_old uuid; j json; j2 json; inv public.invoices; q public.quotations; r public.service_requests; pr public.projects; n int; prices text; ok boolean;
begin
  update public.profiles set status = 'active' where id in (A, B, Cc);
  update auth.users set email_confirmed_at = now() where id in (A, B);
  update auth.users set email_confirmed_at = null where id = Cc;
  -- catalogue shape
  select string_agg(p::text, ',' order by p) into prices from (select distinct price::int p from public.services where status = 'published') x;
  if prices <> '15,17,25,35,40,42,45,56,60,70,75,82,90,95,124,125,140,220' then raise exception 'FAIL prices %', prices; end if;
  if (select count(*) from public.services where status = 'published' and price_type = 'fixed') <> 25 then raise exception 'FAIL 25 fixed products'; end if;
  if exists (select 1 from public.services where status = 'published' and (price_type <> 'fixed' or price is null)) then raise exception 'FAIL quote item still published'; end if;
  raise notice 'OK: 25 published fixed-price products, prices exactly the 18 distinct prices requested';
  j := public.st_portal_services(false);
  if json_array_length(j -> 'categories') <> 5 or json_array_length(j -> 'services') <> 25 then raise exception 'FAIL client catalogue %/%', json_array_length(j -> 'categories'), json_array_length(j -> 'services'); end if;
  if (j -> 'services')::text ~ 'social-media-marketing|backlink-building' then raise exception 'FAIL archived shown'; end if;
  raise notice 'OK: client catalogue shows 5 categories / 25 products, no archived or empty categories';
  if (select value::text from public.platform_settings where key = 'consultation_price') <> '15' then raise exception 'FAIL consultation price'; end if;
  raise notice 'OK: consultation booking price set to $15';

  select id into s_logo from public.services where slug = 'logo-design-pack';
  select id into s_cons from public.services where slug = 'strategy-consultation';
  select id into s_old from public.services where slug = 'social-media-marketing';

  -- unverified email blocked
  begin perform public.st_portal_buy(Cc, s_logo, '{}', null, null); raise exception 'FAIL unverified bought';
  exception when others then if sqlerrm not like 'Please confirm your email address%' then raise; end if; end;
  if exists (select 1 from public.invoices where user_id = Cc) then raise exception 'FAIL invoice for unverified'; end if;
  raise notice 'OK: client with unconfirmed email cannot buy (no order, no invoice created)';

  -- archived / quote-only blocked
  begin perform public.st_portal_buy(B, s_old, '{}', null, null); raise exception 'FAIL archived bought';
  exception when others then if sqlerrm not like 'That service is not available%' then raise; end if; end;
  raise notice 'OK: retired services cannot be bought';

  -- suspended blocked
  update public.profiles set status = 'suspended' where id = A;
  begin perform public.st_portal_buy(A, s_logo, '{}', null, null); raise exception 'FAIL suspended bought';
  exception when others then if sqlerrm not like '%suspended%' and sqlerrm not like '%not active%' then raise exception 'unexpected: %', sqlerrm; end if; end;
  update public.profiles set status = 'active' where id = A;
  raise notice 'OK: suspended client cannot buy';

  -- bad input
  begin perform public.st_portal_buy(B, s_logo, '{"website_url":"javascript:alert(1)"}', null, null); raise exception 'FAIL bad url';
  exception when others then if sqlerrm not like 'The website or page link must start%' then raise; end if; end;
  raise notice 'OK: invalid website link refused';

  -- successful purchase
  j := public.st_portal_buy(B, s_logo, '{"notes":"Bakery in Kisumu, we like green and gold.","website_url":"https://example.com"}', '1.2.3.4', 'test');
  select * into inv from public.invoices where id = (j ->> 'invoice_id')::uuid;
  if inv.total <> 40 or inv.status <> 'issued' or inv.user_id <> B or jsonb_array_length(inv.items) <> 1 or (inv.items -> 0 ->> 'description') <> 'Logo design' then raise exception 'FAIL invoice %', row_to_json(inv); end if;
  select * into q from public.quotations where id = inv.quotation_id;
  select * into r from public.service_requests where id = q.request_id;
  if q.status <> 'approved' or q.accepted_snapshot ->> 'source' <> 'catalogue' or r.service_id <> s_logo or r.requirements not like 'Bakery in Kisumu%' then raise exception 'FAIL order records'; end if;
  raise notice 'OK: Buy now created order %, approved quote % and invoice % for exactly $40', r.ref, q.ref, inv.number;
  if not exists (select 1 from public.notifications where user_id = B and title like 'Invoice ' || inv.number || '%') then raise exception 'FAIL client invoice notification'; end if;
  if not exists (select 1 from public.notifications where title like 'New order ' || r.ref || '%') then raise exception 'FAIL admin notification'; end if;
  if not exists (select 1 from public.admin_audit_log where action = 'order.create' and target_id = r.id::text) then raise exception 'FAIL audit'; end if;
  raise notice 'OK: client invoice notice, admin "New order" alert and audit entry recorded';

  -- duplicate click reuses the unpaid invoice
  j2 := public.st_portal_buy(B, s_logo, '{}', null, null);
  if (j2 ->> 'invoice_id') <> (j ->> 'invoice_id') or (j2 ->> 'existing')::boolean is not true then raise exception 'FAIL duplicate %', j2; end if;
  raise notice 'OK: buying the same product again while unpaid reopens the same invoice (no duplicates)';

  -- the client cannot change the price: the function takes only the product id
  j2 := public.st_portal_buy(B, s_cons, '{"price":1,"total":1,"items":[{"description":"x","qty":1,"unit_price":0.01}]}', null, null);
  if (select total from public.invoices where id = (j2 ->> 'invoice_id')::uuid) <> 15 then raise exception 'FAIL price tampering'; end if;
  raise notice 'OK: price fields sent by the browser are ignored ($15 consultation invoiced at $15)';

  -- payment -> project, invoice paid, receipt
  perform public.st_portal_payment_record(A, inv.id, '{"amount":40,"method":"bank","reference":"TEST-REF-40"}', null, null);
  select * into inv from public.invoices where id = inv.id;
  select * into pr from public.projects where quotation_id = q.id;
  if inv.status <> 'paid' or pr.id is null or pr.status <> 'payment_confirmed' or pr.agreed_amount <> 40 then raise exception 'FAIL after payment % %', inv.status, pr.status; end if;
  if (select status from public.service_requests where id = r.id) <> 'converted' then raise exception 'FAIL request not converted'; end if;
  if not exists (select 1 from public.payment_receipts where invoice_id = inv.id and status = 'issued') then raise exception 'FAIL receipt'; end if;
  raise notice 'OK: payment marks invoice paid, project % starts automatically, payment receipt issued', pr.ref;
  -- after paying, buying again creates a new order (repeat purchase allowed)
  j2 := public.st_portal_buy(B, s_logo, '{}', null, null);
  if (j2 ->> 'existing')::boolean or (j2 ->> 'invoice_id') = inv.id::text then raise exception 'FAIL repeat purchase'; end if;
  raise notice 'OK: after paying, the client can order the same product again (new invoice)';

  -- rate limit
  for n in 1..12 loop
    begin
      perform public.st_portal_buy(A, (select id from public.services where status = 'published' order by sort offset n limit 1), '{}', null, null);
    exception when others then
      if sqlerrm like 'You have placed many orders%' then ok := true; exit; else raise; end if;
    end;
  end loop;
  if not coalesce(ok, false) then raise exception 'FAIL rate limit'; end if;
  raise notice 'OK: more than 10 orders in an hour are refused';

  -- permissions
  if has_function_privilege('anon', 'public.st_portal_buy(uuid,uuid,jsonb,text,text)', 'execute') or has_function_privilege('authenticated', 'public.st_portal_buy(uuid,uuid,jsonb,text,text)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'OK: only the server (service role) can call st_portal_buy';
  raise notice 'ALL CATALOGUE TESTS PASSED';
end $$;
rollback;

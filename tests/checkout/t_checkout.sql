-- Payment links (/pay/<service>): database tests (rolled back)
begin;
do $$
declare A uuid := '00000000-0000-0000-0000-00000000000a'; B uuid := '00000000-0000-0000-0000-00000000000b';
  H text := repeat('a', 64); W text := repeat('b', 64); id1 uuid := gen_random_uuid(); id2 uuid; j json; i int; emA text; newu uuid := gen_random_uuid(); s_id uuid; inv uuid;
begin
  update public.profiles set status = 'active' where id in (A, B);
  select email into emA from auth.users where id = A;
  -- no durations anywhere in the catalogue
  if exists (select 1 from public.services where status = 'published' and (name || summary || description) ~* 'month|week|minute|renew|per day') then raise exception 'FAIL a duration is still shown'; end if;
  if not exists (select 1 from public.services where slug = 'growth-package' and status = 'published') or exists (select 1 from public.services where slug in ('growth-month', 'seo-growth-month', 'website-care-monthly')) then raise exception 'FAIL renamed slugs'; end if;
  raise notice 'OK: no service mentions a month, week, minutes or renewal; renamed slugs in place';

  -- validation
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Jo Client', 'not-an-email', H, '1.1.1.1', 'x'); raise exception 'FAIL bad email';
  exception when others then if sqlerrm not like 'Please enter a valid email%' then raise; end if; end;
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'J', 'jo@example.com', H, '1.1.1.1', 'x'); raise exception 'FAIL short name';
  exception when others then if sqlerrm not like 'Please enter your full name%' then raise; end if; end;
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', '<script>x', 'jo@example.com', H, '1.1.1.1', 'x'); raise exception 'FAIL html name';
  exception when others then if sqlerrm not like 'Please enter your full name%' then raise; end if; end;
  begin perform public.st_checkout_start(gen_random_uuid(), 'social-media-marketing', 'Jo Client', 'jo@example.com', H, '1.1.1.1', 'x'); raise exception 'FAIL archived';
  exception when others then if sqlerrm not like 'That service is not available%' then raise; end if; end;
  raise notice 'OK: bad email, bad name and retired services are refused';

  -- start + wrong codes + lock
  j := public.st_checkout_start(id1, 'logo-design-pack', '  Jo   Client ', 'Jo@Example.com', H, '1.1.1.1', 'x');
  if (j ->> 'price')::numeric <> 40 or (select email || '|' || full_name from public.checkout_codes where id = id1) <> 'jo@example.com|Jo Client' then raise exception 'FAIL start %', j; end if;
  if (select code_hash from public.checkout_codes where id = id1) <> H then raise exception 'FAIL hash'; end if;
  raise notice 'OK: code recorded for the right service and price ($40), email lower-cased, name tidied, only the hash stored';
  j := public.st_checkout_verify(id1, W);
  if (j ->> 'ok')::boolean or j ->> 'reason' <> 'wrong' or (j ->> 'attempts_left')::int <> 4 then raise exception 'FAIL wrong 1 %', j; end if;
  for i in 1..3 loop j := public.st_checkout_verify(id1, W); end loop;
  j := public.st_checkout_verify(id1, W);
  if j ->> 'reason' <> 'locked' then raise exception 'FAIL lock %', j; end if;
  j := public.st_checkout_verify(id1, H);
  if (j ->> 'ok')::boolean then raise exception 'FAIL right code accepted after lock'; end if;
  raise notice 'OK: wrong codes counted (4 left after the first), locked after 5: even the right code is then refused';

  -- expiry
  id2 := gen_random_uuid(); perform public.st_checkout_start(id2, 'logo-design-pack', 'Jo Client', 'jo@example.com', H, '1.1.1.1', 'x');
  update public.checkout_codes set expires_at = now() - interval '1 second' where id = id2;
  if public.st_checkout_verify(id2, H) ->> 'reason' <> 'expired' then raise exception 'FAIL expiry'; end if;
  if public.st_checkout_verify(gen_random_uuid(), H) ->> 'reason' <> 'expired' then raise exception 'FAIL unknown id'; end if;
  raise notice 'OK: expired and unknown codes refused';

  -- new client: right code
  id2 := gen_random_uuid(); perform public.st_checkout_start(id2, 'logo-design-pack', 'Jo Client', 'jo@example.com', H, '1.1.1.1', 'x');
  j := public.st_checkout_verify(id2, H);
  if not (j ->> 'ok')::boolean or j ->> 'user_id' is not null or j ->> 'email' <> 'jo@example.com' or (j ->> 'resumed')::boolean then raise exception 'FAIL verify new %', j; end if;
  if public.st_checkout_verify(id2, W) ->> 'reason' <> 'used' then raise exception 'FAIL reuse wrong'; end if;
  raise notice 'OK: right code accepted for a new client (no account yet); a used code cannot be guessed again';
  -- the function then creates the account (simulated here) and places the order
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (newu, 'jo@example.com', now(), '{"full_name":"Jo Client"}');
  update public.profiles set status = 'active' where id = newu;
  s_id := (j ->> 'service_id')::uuid;
  inv := (public.st_portal_buy(newu, s_id, '{}', null, null) ->> 'invoice_id')::uuid;
  perform public.st_checkout_done(id2, newu, inv);
  if (select total from public.invoices where id = inv) <> 40 or (select user_id from public.invoices where id = inv) <> newu then raise exception 'FAIL invoice'; end if;
  j := public.st_checkout_verify(id2, H);
  if not (j ->> 'resumed')::boolean or (j ->> 'invoice_id')::uuid <> inv then raise exception 'FAIL resume %', j; end if;
  raise notice 'OK: order placed at exactly $40 on the new account; re-entering the same code reopens the same invoice';

  -- existing client, unconfirmed email -> reported so the function confirms it
  update auth.users set email_confirmed_at = null where id = B;
  id2 := gen_random_uuid(); perform public.st_checkout_start(id2, 'seo-health-audit', 'Bee', (select email from auth.users where id = B), H, '2.2.2.2', 'x');
  j := public.st_checkout_verify(id2, H);
  if (j ->> 'user_id')::uuid <> B or (j ->> 'confirmed')::boolean then raise exception 'FAIL existing %', j; end if;
  raise notice 'OK: existing client found by email (unconfirmed flag returned so the code confirms it)';

  -- suspended client refused at step 1
  update public.profiles set status = 'suspended' where id = A;
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Ann', emA, H, '3.3.3.3', 'x'); raise exception 'FAIL suspended';
  exception when others then if sqlerrm not like 'This email cannot place orders%' then raise; end if; end;
  raise notice 'OK: suspended account cannot start a payment';

  -- registration closed: new emails refused, existing clients still fine
  update public.platform_settings set value = 'false' where key = 'registration_open';
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'New Person', 'new@example.com', H, '4.4.4.4', 'x'); raise exception 'FAIL closed';
  exception when others then if sqlerrm not like 'New orders are paused%' then raise; end if; end;
  perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Jo Client', 'jo@example.com', H, '4.4.4.4', 'x');
  update public.platform_settings set value = 'true' where key = 'registration_open';
  raise notice 'OK: with registration closed, new emails are refused and existing clients can still pay';

  -- rate limits
  for i in 1..5 loop
    begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Rate Test', 'rate@example.com', H, '5.5.5.' || i, 'x');
    exception when others then if i < 5 or sqlerrm not like 'Too many codes%' then raise; end if; end;
  end loop;
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Rate Test', 'rate@example.com', H, '6.6.6.6', 'x'); raise exception 'FAIL email limit';
  exception when others then if sqlerrm not like 'Too many codes%' then raise; end if; end;
  for i in 1..20 loop perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Ip Test', 'ip' || i || '@example.com', H, '7.7.7.7', 'x'); end loop;
  begin perform public.st_checkout_start(gen_random_uuid(), 'logo-design-pack', 'Ip Test', 'ip99@example.com', H, '7.7.7.7', 'x'); raise exception 'FAIL ip limit';
  exception when others then if sqlerrm not like 'Too many codes%' then raise; end if; end;
  raise notice 'OK: at most 5 codes per email and 20 per IP address per hour';

  -- privileges
  if has_function_privilege('anon', 'public.st_checkout_start(uuid,text,text,text,text,text,text)', 'execute') or has_function_privilege('authenticated', 'public.st_checkout_verify(uuid,text)', 'execute')
     or has_table_privilege('anon', 'public.checkout_codes', 'select') or has_table_privilege('authenticated', 'public.checkout_codes', 'select') then raise exception 'FAIL privileges'; end if;
  raise notice 'OK: browsers cannot call the checkout functions or read the codes table';
  raise notice 'ALL CHECKOUT TESTS PASSED';
end $$;
rollback;

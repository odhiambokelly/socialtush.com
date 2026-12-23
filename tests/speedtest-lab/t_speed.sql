-- SocialTush speed test: database tests. psql -f t_speed.sql (everything rolled back)
begin;
do $$
declare A uuid := '00000000-0000-0000-0000-00000000000a'; B uuid := '00000000-0000-0000-0000-00000000000b'; C uuid := '00000000-0000-0000-0000-00000000000c';
  k text := repeat('a', 64); k2 text := repeat('b', 64); j json; id1 uuid; id2 uuid; tok text; n int; ok boolean; s json; r record;
  net jsonb := '{"isp":"Safaricom PLC","org":"Safaricom","asn":"AS33771","country_code":"ke","country":"Kenya","region":"Nairobi County","city":"Nairobi","ip_version":"4","conn_type":"Wireless","vpn":false}';
begin
  -- begin + finish
  j := public.st_speed_begin('hashX', null, k, '{"data_saver":false,"server_id":"cloudflare","browser":"Chrome 131","device":"mobile"}', net);
  id1 := (j->>'id')::uuid;
  if (j->>'ref') !~ '^ST-SPD-\d{6}-[2-9A-HJ-NP-Z]{5}$' then raise exception 'FAIL ref format %', j->>'ref'; end if;
  raise notice 'OK: test started with reference %', j->>'ref';
  select * into r from public.speedtest_results where id = id1;
  if r.country_code <> 'KE' or r.isp <> 'Safaricom PLC' or r.status <> 'running' or r.device <> 'mobile' then raise exception 'FAIL begin row'; end if;
  raise notice 'OK: server-side network info stored (ISP, country code upper-cased)';

  begin perform public.st_speed_finish(id1, k2, '{"status":"completed","download_bps":5e7}'); raise exception 'FAIL wrong key accepted';
  exception when others then if sqlerrm not like 'Test not found%' then raise; end if; end;
  raise notice 'OK: another browser (wrong key) cannot write the result';

  begin perform public.st_speed_finish(id1, k, '{"status":"completed"}'); raise exception 'FAIL completed without download';
  exception when others then if sqlerrm not like 'A completed test needs%' then raise; end if; end;
  raise notice 'OK: a completed test without a download measurement is refused';

  j := public.st_speed_finish(id1, k, jsonb_build_object('status','completed','download_bps',4.99e6,'upload_bps',1.2e6,'latency_ms',41.5,'jitter_ms',6.2,
     'loaded_down_ms',190,'loaded_up_ms',88,'packet_loss','0.5','quality','poor','classification','fast','bytes_down',4.9e7,'bytes_up',1.2e7,'duration_ms',21000,
     'server_name','Cloudflare NBO','server_city','Nairobi','server_country','ke','distance_km',8.4,'samples',jsonb_build_object('d',jsonb_build_array(jsonb_build_array(1.2,4.1)))));
  select * into r from public.speedtest_results where id = id1;
  if r.classification <> 'low' then raise exception 'FAIL classification trusted from browser: %', r.classification; end if;
  raise notice 'OK: classification computed on the server from the download (4.99 Mbps = low, browser said fast)';
  if r.packet_loss is not null then raise exception 'FAIL packet loss given as string accepted'; end if;
  raise notice 'OK: packet loss sent as text is ignored (stays unavailable, not 0)';
  if r.server_country <> 'KE' or r.status <> 'completed' or r.finished_at is null then raise exception 'FAIL finish row'; end if;

  begin perform public.st_speed_finish(id1, k, '{"status":"completed","download_bps":1e8}'); raise exception 'FAIL double save';
  exception when others then if sqlerrm not like 'This test has already been saved%' then raise; end if; end;
  raise notice 'OK: a saved result cannot be overwritten';

  -- out-of-range / NaN-ish values
  j := public.st_speed_begin('hashX', null, k, '{}', '{}'); id2 := (j->>'id')::uuid;
  perform public.st_speed_finish(id2, k, '{"status":"completed","download_bps":2e7,"upload_bps":-5,"latency_ms":999999,"jitter_ms":3,"packet_loss":1.5}');
  select * into r from public.speedtest_results where id = id2;
  if r.upload_bps is not null or r.latency_ms is not null or r.packet_loss is not null or r.classification <> 'medium' then raise exception 'FAIL range validation'; end if;
  raise notice 'OK: impossible values (negative upload, 1000 s ping, 150%% loss) are dropped, not stored';

  -- failed + cancelled
  j := public.st_speed_begin('hashY', null, k, '{}', '{}');
  perform public.st_speed_finish((j->>'id')::uuid, k, '{"status":"failed","error_code":"server_unreachable","error_detail":"<script>x</script> fetch failed"}');
  select * into r from public.speedtest_results where id = (j->>'id')::uuid;
  if r.error_code <> 'server_unreachable' or r.error_detail like '%<%' or r.download_bps is not null then raise exception 'FAIL failed row %', r.error_detail; end if;
  raise notice 'OK: failed test stored with error code, HTML stripped, no speed values';
  j := public.st_speed_begin('hashY', null, k, '{}', '{}');
  perform public.st_speed_finish((j->>'id')::uuid, k, '{"status":"cancelled"}');

  -- share privacy
  begin perform public.st_speed_share((j->>'id')::uuid, k, true, true); raise exception 'FAIL shared cancelled';
  exception when others then if sqlerrm not like 'Only completed%' then raise; end if; end;
  raise notice 'OK: cancelled tests cannot be shared';
  tok := public.st_speed_share(id1, k, false, false) ->> 'token';
  if tok !~ '^[A-Za-z0-9]{12}$' then raise exception 'FAIL token'; end if;
  s := public.st_speed_shared(tok);
  if s->>'isp' is not null or s->>'city' is not null or s->>'country' is not null then raise exception 'FAIL private info leaked'; end if;
  if s::text ~ 'hashX|edit_key|ip_hash|user_id' then raise exception 'FAIL internal fields leaked'; end if;
  raise notice 'OK: shared link without permission shows no provider/location, never IP hash or keys';
  if public.st_speed_share(id1, k, true, true) ->> 'token' <> tok then raise exception 'FAIL token changed'; end if;
  s := public.st_speed_shared(tok);
  if s->>'isp' <> 'Safaricom PLC' or s->>'city' <> 'Nairobi' then raise exception 'FAIL opt-in share'; end if;
  raise notice 'OK: provider and location appear only after the visitor opts in (same link)';
  begin perform public.st_speed_shared('short'); raise exception 'FAIL bad token'; exception when others then if sqlerrm not like 'Result not found%' then raise; end if; end;
  begin perform public.st_speed_shared('ZZZZZZZZZZZZ'); raise exception 'FAIL unknown token'; exception when others then if sqlerrm not like 'Result not found%' then raise; end if; end;
  raise notice 'OK: invalid and unknown share tokens return "Result not found"';

  -- history + isolation + delete
  for n in 1..3 loop
    j := public.st_speed_begin('hashB', B, k, '{}', net);
    perform public.st_speed_finish((j->>'id')::uuid, k, jsonb_build_object('status','completed','download_bps', n * 1e7, 'latency_ms', 20 + n));
  end loop;
  j := public.st_speed_begin('hashC', C, k, '{}', net); perform public.st_speed_finish((j->>'id')::uuid, k, '{"status":"completed","download_bps":3e7}');
  if json_array_length(public.st_speed_history(B)) <> 3 or json_array_length(public.st_speed_history(C)) <> 1 then raise exception 'FAIL history isolation'; end if;
  if json_array_length(public.st_speed_history(A)) <> 0 then raise exception 'FAIL anonymous tests in history'; end if;
  raise notice 'OK: each client sees only their own history';
  begin perform public.st_speed_history_delete(C, ((public.st_speed_history(B)) -> 0 ->> 'id')::uuid); raise exception 'FAIL C deleted B';
  exception when others then if sqlerrm not like 'Test not found%' then raise; end if; end;
  raise notice 'OK: a client cannot delete another client''s test';
  perform public.st_speed_history_delete(B, ((public.st_speed_history(B)) -> 0 ->> 'id')::uuid);
  if json_array_length(public.st_speed_history(B)) <> 2 then raise exception 'FAIL delete one'; end if;
  j := public.st_speed_history_delete(B, null);
  if (j ->> 'deleted')::int <> 2 or json_array_length(public.st_speed_history(B)) <> 0 then raise exception 'FAIL delete all % %', j, public.st_speed_history(B); end if;
  raise notice 'OK: delete one test, then delete all history';

  -- rate limit (default 20/hour per hash)
  for n in 1..20 loop perform public.st_speed_begin('hashRL', null, k, '{}', '{}'); end loop;
  begin perform public.st_speed_begin('hashRL', null, k, '{}', '{}'); raise exception 'FAIL rate limit';
  exception when others then if sqlerrm not like 'You have run many speed tests%' then raise; end if; end;
  perform public.st_speed_begin('hashOther', null, k, '{}', '{}');
  raise notice 'OK: 21st test in an hour from the same network is refused; other networks unaffected';

  -- maintenance
  update public.speedtest_results set created_at = now() - interval '3 days' where ip_hash = 'hashY';
  update public.speedtest_results set created_at = now() - interval '200 days' where ip_hash = 'hashC';
  j := public.st_speed_maintain();
  if (select count(*) from public.speedtest_results where ip_hash = 'hashY') <> 0 then raise exception 'FAIL hash not cleared'; end if;
  if exists (select 1 from public.speedtest_results where user_id = C) then raise exception 'FAIL retention'; end if;
  raise notice 'OK: maintenance: %', j;
  update public.speedtest_results set created_at = now() - interval '20 minutes' where ip_hash = 'hashRL';
  perform public.st_speed_maintain();
  if (select count(*) from public.speedtest_results where status = 'abandoned') < 20 then raise exception 'FAIL abandoned'; end if;
  raise notice 'OK: tests left running for 15+ minutes become "abandoned"';

  -- stats + export
  s := public.st_speed_stats(now() - interval '30 days', now() + interval '1 day');
  if (s #>> '{totals,completed}')::int < 2 or s->'download_buckets' is null or json_array_length(s->'download_buckets') <> 9 then raise exception 'FAIL stats %', s->'totals'; end if;
  if (s->'isps')::text like '%Safaricom%' then raise exception 'FAIL small ISP group not folded: %', s->'isps'; end if;
  raise notice 'OK: stats (totals %, ISP groups under 3 tests folded into "Other providers": %)', s->'totals', s->'isps';
  s := public.st_speed_export(now() - interval '30 days', now() + interval '1 day');
  if s::text ~ 'hash|edit_key|share_token|user_id' or (s->0->>'date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'FAIL export privacy'; end if;
  raise notice 'OK: export has day-level dates and no hashes, keys, tokens or user ids (% rows)', json_array_length(s);

  -- settings + audit
  perform public.st_speed_settings_set(A, '{"thresholds":{"medium_from_mbps":10,"fast_from_mbps":50}}', '127.0.0.1', 'test');
  j := public.st_speed_begin('hashS', null, k, '{}', '{}');
  if (public.st_speed_finish((j->>'id')::uuid, k, '{"status":"completed","download_bps":3e7}') ->> 'classification') <> 'medium' then raise exception 'FAIL configured thresholds'; end if;
  if not exists (select 1 from public.admin_audit_log where action = 'speedtest.settings') then raise exception 'FAIL audit'; end if;
  raise notice 'OK: changed thresholds (10/50) apply to new results; change is in the audit log';

  -- health throttle
  if not public.st_speed_health_due(5) then raise exception 'FAIL due'; end if;
  perform public.st_speed_health_add('cloudflare', true, 200, 41.2, 'NBO', null);
  if public.st_speed_health_due(5) then raise exception 'FAIL throttle'; end if;
  raise notice 'OK: health probe recorded and throttled to one per 5 minutes';

  -- permissions
  select bool_or(has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) into ok
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'st\_speed\_%';
  if ok then raise exception 'FAIL anon/authenticated can execute speed functions'; end if;
  if has_table_privilege('anon', 'public.speedtest_results', 'select') or has_table_privilege('authenticated', 'public.speedtest_results', 'select') then raise exception 'FAIL table grant'; end if;
  raise notice 'OK: public roles cannot read the table or call any speed test function';
  raise notice 'ALL SPEED TEST DB TESTS PASSED';
end $$;
rollback;

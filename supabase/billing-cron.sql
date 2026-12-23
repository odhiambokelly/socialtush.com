-- SocialTush: hourly JamesInvoicing renewal invoices.
-- Run once in Supabase -> SQL Editor after deploying the "billing" Edge Function. Safe to run again.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'st-billing';
select cron.schedule('st-billing', '17 * * * *', $job$
  select net.http_post(
    url := 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/billing',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "run"}'::jsonb,
    timeout_milliseconds := 30000
  );
$job$);

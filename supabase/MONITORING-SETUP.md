# Turn on website monitoring (about 10 minutes)

Monitoring checks the pages your users choose (daily or weekly) and emails them when the status,
redirect target, title, description, canonical, noindex, robots.txt or SSL certificate changes.
The page is at https://socialtush.com/seo-monitor. It refuses to add monitors until step 2 is done.

## 1. Check the email secret
Supabase -> Edge Functions -> Secrets. `HTSEND_API_KEY` must be there (the same key the contact
forms use). `FROM_EMAIL` is optional (default noreply@socialtush.com; it must be on your verified
HTsend domain).

## 2. Deploy the function
1. Supabase -> Edge Functions -> **Deploy a new function** -> **Via Editor**.
2. Name it exactly `seo-monitor`.
3. Delete the sample code, paste all of `supabase/functions/seo-monitor/index.ts`, click **Deploy**.
4. Open the function -> **Details** (or Settings) -> turn **off** "Verify JWT" / "Enforce JWT verification" -> Save.
   This is needed because the site uses the new publishable key, which is not a JWT. It is safe: the
   function only checks monitors that are already due, and the test email needs a signed-in user.

Check: open `https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/seo-monitor?action=ping`
in a browser. It should show `{"ok":true,"service":"seo-monitor",...,"email":true}`.

## 3. Create the tables and the schedule
Supabase -> SQL Editor -> New query -> paste all of `supabase/monitoring.sql` -> **Run**.
It turns on pg_cron and pg_net, creates the two tables (owner-only), limits each user to 5 pages,
and schedules a check run every 10 minutes.

## 4. Prove it works
1. Sign in at https://socialtush.com/seo-monitor and add a page you control.
2. Within 10 minutes it shows "Last checked ..." with the title, status and SSL days. The first check
   is only the starting point, so no email is sent.
3. Click **Send me a test email** and confirm it arrives (check spam the first time).
4. Optional real alert: change that page's title, then in SQL Editor run
   `update public.seo_monitors set next_run_at = now() where url = 'https://your-page';`
   Within 10 minutes you get a "The title changed" email.

If something fails: Edge Functions -> seo-monitor -> Logs, and in SQL Editor
`select * from cron.job_run_details order by start_time desc limit 5;`

To stop everything: `select cron.unschedule('st-seo-monitor');`

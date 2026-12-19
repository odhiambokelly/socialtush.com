// ---------------------------------------------------------------- runner (tools/seo-monitor-runner.ts)
const VERSION = '1.0.0';
const FETCHER = 'https://wputilityhub.net/st-seo/fetch.php';
const SITE = 'https://socialtush.com';
const LOGO = 'https://socialtush.com/assets/images/400_640c7883f383c.png';
const FROM = Deno.env.get('FROM_EMAIL') ?? 'noreply@socialtush.com';
const HTSEND_KEY = Deno.env.get('HTSEND_API_KEY') ?? '';
const ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8771', 'http://127.0.0.1:8771'];
const PER_RUN = 15, CONCURRENCY = 5, DEADLINE_MS = 70_000; // stay well inside the 150 s function limit

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

function cors(origin) {
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (body, status, origin) => new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'Content-Type': 'application/json' } });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(mode, url) {
  try {
    const r = await fetch(FETCHER + '?mode=' + mode + '&url=' + encodeURIComponent(url), { headers: { Origin: SITE }, signal: AbortSignal.timeout(20_000) });
    let body = null; try { body = await r.json(); } catch (e) { /* not json */ }
    return { httpStatus: r.status, json: body };
  } catch (e) { return { httpStatus: 0, json: null }; }
}

async function sendEmail(to, subject, html) {
  if (!HTSEND_KEY) throw new Error('HTSEND_API_KEY is not set');
  const res = await fetch('https://htsend.com/api/public/v1/send', {
    method: 'POST', headers: { Authorization: `Bearer ${HTSEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, from_name: 'SocialTush', to: [to], subject, html }),
  });
  if (!res.ok) throw new Error(`HTsend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

function layout(title, inner) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f2f4f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
<tr><td style="background:#053f3e;padding:18px 24px;"><img src="${LOGO}" width="36" height="36" alt="" style="vertical-align:middle;border-radius:50%;background:#fff;"> <span style="color:#fff;font-size:17px;font-weight:bold;vertical-align:middle;margin-left:8px;">SocialTush monitoring</span></td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.55;">${inner}</td></tr>
<tr><td style="padding:16px 24px;background:#f7faf9;font-size:12px;color:#6b7280;">You get this email because you set up a page monitor at SocialTush. To pause or delete it, open <a href="${SITE}/seo-monitor" style="color:#0b7f7c;">your monitors</a>.</td></tr>
</table></td></tr></table></body></html>`;
}

const SEV_COLOR = { error: '#d93025', warning: '#b07800', notice: '#55627a' };
function changeEmail(m, changes) {
  const where = m.label ? `${m.label} (${m.url})` : m.url;
  const rows = changes.map((c) => `<tr><td style="padding:10px 0;border-top:1px solid #eef0f3;">
<div style="font-weight:bold;color:${SEV_COLOR[c.severity] || '#1f2937'};">${esc(c.label)}</div>
${c.from !== null || c.to !== null ? `<div style="font-size:13px;color:#4b5563;margin-top:4px;">Before: <span style="font-family:monospace;">${esc(cut(c.from ?? '(none)', 300))}</span><br>Now: <span style="font-family:monospace;">${esc(cut(c.to ?? '(none)', 300))}</span></div>` : ''}
</td></tr>`).join('');
  const n = changes.length;
  const subject = `${n === 1 ? changes[0].label : n + ' changes'}: ${cut(new URL(m.url).hostname + new URL(m.url).pathname, 70)}`;
  return { subject, html: layout(subject, `<p style="margin:0 0 6px;">We noticed ${n === 1 ? 'a change' : n + ' changes'} on</p>
<p style="margin:0 0 16px;font-weight:bold;word-break:break-all;">${esc(cut(where, 300))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin:18px 0 0;"><a href="${SITE}/meta-tag-checker?url=${encodeURIComponent(m.url)}" style="display:inline-block;background:#0b7f7c;color:#fff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:999px;">Check the page now</a></p>
<p style="margin:16px 0 0;font-size:13px;color:#6b7280;">Checked from our server in India at ${esc(new Date().toUTCString())}.</p>`) };
}

async function recipient(userId) {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const u = data && data.user;
  if (error || !u || !u.email || !u.email_confirmed_at) return null;
  return u.email;
}

async function check(m) {
  const prev = m.snapshot || null;
  const origin = new URL(m.url).origin;
  let [page, robots, ssl] = await Promise.all([call('page', m.url), call('page', origin + '/robots.txt'), needSsl(prev, m.url) ? call('ssl', m.url) : Promise.resolve(null)]);
  let why = unusable(page);
  const wasUp = prev && prev.status >= 200 && prev.status < 400;
  if (!why && wasUp && looksDown(page)) { await sleep(20_000); page = await call('page', m.url); why = unusable(page); }
  if (why) {
    // try again in about an hour instead of waiting a whole day/week
    await admin.from('seo_monitors').update({ last_error: cut('Could not check: ' + why, 300), next_run_at: new Date(Date.now() + 3600e3).toISOString() }).eq('id', m.id);
    return 'skipped';
  }
  if (robots && unusable(robots)) robots = null;
  if (ssl && (ssl.httpStatus !== 200 || !ssl.json || typeof ssl.json.daysLeft !== 'number')) ssl = null;
  const cur = merge(prev, snapshot(m.url, page, robots, ssl));
  const d = decide(prev, cur, { lastEmailAt: m.last_email_at });
  let emailed = false;
  if (d.email) {
    const to = await recipient(m.user_id);
    if (to) {
      try { const e = changeEmail(m, d.changes); await sendEmail(to, e.subject, e.html); emailed = true; }
      catch (e) {
        // keep the old snapshot so the change is reported on the retry, in about an hour
        console.error('email failed', m.id, String(e));
        await admin.from('seo_monitors').update({ last_error: 'A change was found but the alert email could not be sent. Retrying soon.', next_run_at: new Date(Date.now() + 3600e3).toISOString() }).eq('id', m.id);
        return 'email_failed';
      }
    }
  }
  const now = new Date().toISOString();
  await admin.from('seo_monitors').update({ snapshot: cur, last_ok_at: now, last_error: null, ...(emailed ? { last_email_at: now } : {}) }).eq('id', m.id);
  if (d.kind !== 'same') await admin.from('seo_monitor_events').insert({ monitor_id: m.id, user_id: m.user_id, kind: d.kind, changes: d.changes, emailed });
  return d.kind;
}

async function runDue() {
  const started = Date.now();
  const { data: rows, error } = await admin.rpc('st_claim_due_monitors', { max_rows: PER_RUN });
  if (error) throw new Error('claim failed: ' + error.message);
  const queue = (rows || []).slice(); const done = {}; const left = [];
  async function worker() {
    while (queue.length) {
      const m = queue.shift();
      if (Date.now() - started > DEADLINE_MS) { left.push(m.id); continue; }
      try { const k = await check(m); done[k] = (done[k] || 0) + 1; }
      catch (e) { console.error('check failed', m.id, String(e)); done.failed = (done.failed || 0) + 1; await admin.from('seo_monitors').update({ last_error: 'Could not check: internal error' }).eq('id', m.id); }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (left.length) await admin.from('seo_monitors').update({ next_run_at: new Date().toISOString() }).in('id', left); // retry on the next run
  console.log('seo-monitor run', JSON.stringify({ claimed: (rows || []).length, ...done, deferred: left.length, ms: Date.now() - started }));
  return { claimed: (rows || []).length, ...done, deferred: left.length };
}

// A signed-in user can ask for a test email (max 3 a day) to confirm alerts reach their inbox.
async function testEmail(req) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data, error } = await admin.auth.getUser(token);
  const user = data && data.user;
  if (error || !user) return [401, { error: 'signin', message: 'Please sign in again.' }];
  if (!user.email || !user.email_confirmed_at) return [400, { error: 'unconfirmed', message: 'Confirm your email address first.' }];
  const { data: mons } = await admin.from('seo_monitors').select('id,url,label').eq('user_id', user.id).order('created_at').limit(1);
  if (!mons || !mons.length) return [400, { error: 'none', message: 'Add a page to monitor first.' }];
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { count } = await admin.from('seo_monitor_events').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('kind', 'test').gte('created_at', since);
  if ((count || 0) >= 3) return [429, { error: 'limit', message: 'You can send 3 test emails a day.' }];
  const m = mons[0];
  const e = changeEmail(m, [{ key: 'test', label: 'Test alert: your monitoring emails work', from: null, to: null, severity: 'notice' }]);
  await sendEmail(user.email, 'Test alert from SocialTush monitoring', e.html);
  await admin.from('seo_monitor_events').insert({ monitor_id: m.id, user_id: user.id, kind: 'test', changes: [], emailed: true });
  return [200, { ok: true, message: 'Test email sent to ' + user.email.replace(/^(.).*(@.*)$/, '$1•••$2') + '.' }];
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  let action = new URL(req.url).searchParams.get('action') || '';
  if (req.method === 'POST') { try { const b = await req.json(); action = String(b && b.action || action); } catch (e) { /* no body */ } }
  try {
    if (action === 'ping') return json({ ok: true, service: 'seo-monitor', version: VERSION, email: !!HTSEND_KEY }, 200, origin);
    if (action === 'run' && req.method === 'POST') {
      const job = runDue().catch((e) => console.error('run failed', String(e)));
      if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) { EdgeRuntime.waitUntil(job); return json({ ok: true, started: true }, 202, origin); }
      return json({ ok: true, ...(await job) }, 200, origin);
    }
    if (action === 'test-email' && req.method === 'POST') { const [status, body] = await testEmail(req); return json(body, status, origin); }
    return json({ error: 'unknown_action' }, 400, origin);
  } catch (e) {
    console.error('seo-monitor error', String(e));
    return json({ error: 'server', message: 'Something went wrong. Please try again later.' }, 500, origin);
  }
});

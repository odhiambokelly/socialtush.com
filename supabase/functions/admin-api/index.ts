// SocialTush: admin-api Edge Function (Superadmin Control Centre backend)
//
// Every admin screen calls this one function with { action, ...params } and the signed-in user's
// access token. The function:
//   1. verifies the token and loads the caller's role from public.admin_roles (server side, never trusting the browser),
//   2. checks the action against the role's permissions,
//   3. asks for the caller's password again before high-impact actions (suspend, delete, payment corrections,
//      email changes, role changes) and locks re-authentication after 5 failed attempts in 15 minutes,
//   4. rate-limits requests,
//   5. runs the change through a st_admin_* database function that updates the data AND writes the audit entry
//      in one transaction (denied attempts are audited too).
//
// Secrets (Supabase -> Edge Functions -> Secrets): HTSEND_API_KEY and FROM_EMAIL (already used by submit-inquiry),
// optional ALLOWED_ORIGINS. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with "Verify JWT" turned OFF: the function verifies the token itself.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const HTSEND_KEY = Deno.env.get('HTSEND_API_KEY') ?? '';
const FROM = Deno.env.get('FROM_EMAIL') ?? 'support@socialtush.com';
const SITE = 'https://socialtush.com';
const LOGO = 'https://socialtush.com/assets/images/400_640c7883f383c.png';
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://socialtush.com,https://www.socialtush.com,http://localhost:8765')
  .split(',').map((s) => s.trim()).filter(Boolean);

const admin = createClient(SB_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// ---------------------------------------------------------------- JamesInvoicing (payments for subscriptions)
const JI_BASE = 'https://jamesinvoicing.com/api/public/v1';
const JI_KEY = Deno.env.get('JAMESINVOICING_API_KEY') ?? '';
function jiHeaders(extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${JI_KEY}`, 'Content-Type': 'application/json', 'X-JI-Platform': 'custom', 'X-JI-Site-Url': SITE, 'X-JI-Integration-Label': 'SocialTush subscriptions', ...extra };
}
// same logic as the billing function: next period's invoice for a subscription
async function jiCreateInvoice(subId: string, actor: string, ip: string | null, ua: string) {
  if (!JI_KEY) throw new HttpError(400, 'JamesInvoicing is not connected yet: the JAMESINVOICING_API_KEY secret is missing.');
  const next = await rpc<Record<string, any>>('st_billing_next', { p_sub: subId });
  if (next.open_invoice) return { reused: true, ...next.open_invoice };
  const res = await fetch(`${JI_BASE}/integration/orders`, {
    method: 'POST', headers: jiHeaders({ 'Idempotency-Key': next.order_id }),
    body: JSON.stringify({
      platform_order_id: next.order_id, platform_order_number: next.order_id, platform_product_id: next.subscription_id,
      platform_product_name: `SocialTush ${next.plan_name}`, customer_id: next.user_id, customer_email: next.customer_email, customer_name: next.customer_name ?? '',
      description: `SocialTush ${next.plan_name} subscription, ${String(next.period_start).slice(0, 10)} to ${String(next.period_end ?? '').slice(0, 10)}`,
      fiat_amount: Number(next.amount), fiat_currency: 'USD', expires_in_minutes: 1440,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, `JamesInvoicing could not create the invoice (${res.status}): ${body.error ?? body.message ?? 'unknown error'}`);
  const provider = { invoice_id: body.invoice?.invoice_id, invoice_number: body.invoice?.invoice_number, pay_url: body.pay_url, expires_at: body.invoice?.expires_at };
  const saved = await rpc<Record<string, unknown>>('st_billing_save_invoice', { p_actor: actor, p_next: next, p_provider: provider, p_ip: ip, p_ua: ua });
  await admin.from('notifications').insert({
    user_id: next.user_id, audience: 'one', kind: 'payment', title: `Your SocialTush invoice: ${next.plan_name}`,
    body: `Your invoice for ${next.plan_name} (${String(next.period_start).slice(0, 10)} to ${String(next.period_end ?? '').slice(0, 10)}) is ready: $${Number(next.amount).toFixed(2)}.\n\nPay with crypto or card here: ${provider.pay_url}\n\nThe payment link is valid for 24 hours. A new link is sent if it expires before you pay.`,
    created_by: actor,
  });
  return { reused: false, ...saved };
}

// ---------------------------------------------------------------- permissions
type Role = 'superadmin' | 'admin';
const READ = new Set(['me', 'billing.status', 'billing.list', 'stats', 'clients.list', 'client.get', 'subs.list', 'payments.list', 'payment.get', 'notify.list', 'audit.list', 'settings.get', 'export', 'client.export',
  'overview', 'activity', 'search', 'tools.list', 'tool.get', 'client.more', 'reconcile', 'system', 'storage', 'engines', 'security', 'email.status', 'jobs', 'backups.list', 'services.status']);
const ADMIN_WRITE = new Set(['client.update', 'billing.invoice', 'sub.create', 'sub.change', 'payment.record', 'notify.send']);
const SUPER_ONLY = new Set(['client.email', 'client.status:suspended', 'client.status:deleted', 'client.status:active', 'client.delete',
  'payment.correct', 'settings.set', 'plan.save', 'role.set', 'billing.connect',
  'tool.save', 'plan.delete', 'client.verify', 'client.reset', 'client.signout', 'client.mfa_reset', 'session.end', 'job.set', 'email.test', 'backup.run', 'backup.verify', 'backup.download', 'backup.delete']);
// actions that need the caller's password again
const REAUTH = new Set(['client.email', 'client.status:suspended', 'client.status:deleted', 'client.delete', 'payment.correct', 'role.set', 'client.verify', 'client.mfa_reset', 'backup.download', 'backup.delete']);

function allowed(role: Role, key: string) {
  if (role === 'superadmin') return true;
  return READ.has(key) || ADMIN_WRITE.has(key);
}

// ---------------------------------------------------------------- helpers
function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  };
}
class HttpError extends Error { constructor(public status: number, message: string, public code = '') { super(message); } }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
function uuid(v: unknown, what = 'id') { if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(400, `Invalid ${what}.`); return v; }
function intIn(v: unknown, def: number, min: number, max: number) { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def; }
function date(v: unknown) { if (v == null || v === '') return null; const d = new Date(String(v)); if (isNaN(+d)) throw new HttpError(400, 'Invalid date.'); return d.toISOString(); }

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    const code = (error as { code?: string }).code ?? '';
    const status = code === 'P0002' ? 404 : code === '42501' ? 403 : code === '23505' ? 409 : code.startsWith('22') || code === 'P0001' || code === '23514' ? 400 : 500;
    if (status === 500) console.error(fn, error);
    throw new HttpError(status, status === 500 ? 'The database could not complete this action.' : error.message, code);
  }
  return data as T;
}

// in-memory request rate limit per caller (each function instance); writes are also limited from the audit log
const hits = new Map<string, number[]>();
function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now(); const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new HttpError(429, 'Too many requests. Please wait a moment.');
  list.push(now); hits.set(key, list);
}

async function verifyPassword(email: string, password: unknown, apikey: string) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 200) return false;
  const res = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON_KEY || apikey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const t = await res.json().catch(() => null);
  // checking a password opens a session; close that one again so it does not stay in the list of signed-in devices
  if (res.ok && t?.access_token) await fetch(`${SB_URL}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: ANON_KEY || apikey, Authorization: `Bearer ${t.access_token}` } }).then((r) => r.body?.cancel()).catch(() => {});
  return res.ok;
}

async function sendEmail(to: string, subject: string, html: string) {
  if (!HTSEND_KEY) throw new Error('HTSEND_API_KEY is not set');
  const res = await fetch('https://htsend.com/api/public/v1/send', {
    method: 'POST', headers: { Authorization: `Bearer ${HTSEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, from_name: 'SocialTush', to: [to], subject, html }),
  });
  if (!res.ok) throw new Error(`HTsend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
function emailHtml(title: string, name: string, body: string) {
  const paras = esc(body).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;">${p.replace(/\n/g, '<br>')}</p>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f2f4f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
<tr><td align="center" style="background:#053f3e;padding:24px;"><img src="${LOGO}" width="64" height="64" alt="SocialTush" style="display:block;border:0;width:64px;height:64px;border-radius:50%;background:#fff;">
<div style="color:#fff;font-size:18px;font-weight:bold;margin-top:8px;">SocialTush</div></td></tr>
<tr><td style="height:4px;background:#0b7f7c;line-height:4px;font-size:0;">&nbsp;</td></tr>
<tr><td style="padding:30px 32px;"><h1 style="margin:0 0 14px;font-size:21px;color:#14201f;">${esc(title)}</h1>
${name ? `<p style="margin:0 0 14px;font-size:15px;">Hi ${esc(name.split(' ')[0])},</p>` : ''}${paras}
<p style="margin:18px 0 0;"><a href="${SITE}/account" style="display:inline-block;background:#0b7f7c;color:#fff;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:8px;">Open my account</a></p></td></tr>
<tr><td align="center" style="padding:20px 32px;background:#0e1716;color:#a9b8b5;font-size:12px;line-height:1.7;">SocialTush &middot; A brand of Kokombo Fast, Homa Bay, Kenya<br>
<a href="mailto:support@socialtush.com" style="color:#f9d51c;text-decoration:none;">support@socialtush.com</a> &middot; <a href="tel:+254727424569" style="color:#f9d51c;text-decoration:none;">+254-727424569</a></td></tr>
</table></td></tr></table></body></html>`;
}

// sends the email part of a notification batch and records the delivery result per notification
async function deliverBatch(batchId: string, title: string, body: string) {
  const { data: recips, error } = await admin.rpc('st_admin_notify_recipients', { p_batch: batchId });
  if (error) { console.error('recipients', error); return { sent: 0, failed: 0 }; }
  const results: Record<string, { sent: number; failed: number; error?: string }> = {};
  let sent = 0, failed = 0;
  const list = (recips ?? []) as { notification_id: string; email: string; full_name: string | null }[];
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(list.slice(i, i + 5).map(async (r) => {
      const slot = results[r.notification_id] ??= { sent: 0, failed: 0 };
      try { await sendEmail(r.email, title, emailHtml(title, r.full_name ?? '', body)); slot.sent++; sent++; }
      catch (e) { slot.failed++; failed++; slot.error = String(e).slice(0, 300); console.error('notify email', String(e)); }
    }));
  }
  await admin.rpc('st_admin_notify_result', { p_batch: batchId, p_results: results });
  return { sent, failed, recipients: list.length };
}

const STATUS_NOTICE: Record<string, { kind: string; title: string; body: (reason: string) => string }> = {
  suspended: { kind: 'suspension', title: 'Your SocialTush account has been suspended',
    body: (r) => `Your account has been suspended${r ? ` (reason: ${r})` : ''}. You will not be able to use your account until it is reactivated.\n\nIf you think this is a mistake, reply to this email or contact support@socialtush.com.` },
  active: { kind: 'activation', title: 'Your SocialTush account is active',
    body: () => 'Your account has been reactivated. You can log in and use SocialTush again.' },
};
const REASON_LABEL: Record<string, string> = { payment: 'payment issue', tos: 'terms of service violation', suspicious: 'suspicious activity', admin: 'administrative decision', other: 'other' };

// ---------------------------------------------------------------- backups: every table as compressed JSON in a private bucket
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function backupMake(kind: 'manual' | 'scheduled') {
  const { data: row, error } = await admin.from('backups').insert({ kind }).select('id, created_at').single();
  if (error) throw new HttpError(500, 'The backup could not be started.');
  try {
    const names = ['auth.users', ...await rpc<string[]>('st_backup_tables', {})], tables: Record<string, number> = {};
    let total = 0;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(c) {
        try {
          c.enqueue(enc.encode(`{"format":"socialtush-backup-1","created_at":${JSON.stringify(row.created_at)},"tables":{`));
          for (const [i, t] of names.entries()) {
            c.enqueue(enc.encode(`${i ? ',' : ''}${JSON.stringify(t)}:[`)); let n = 0;
            for (;;) {
              const rows = await rpc<unknown[]>('st_backup_rows', { p_table: t, p_offset: n, p_limit: 500 });
              if (rows.length) c.enqueue(enc.encode((n ? ',' : '') + rows.map((r) => JSON.stringify(r)).join(',')));
              n += rows.length; if (rows.length < 500) break;
            }
            tables[t] = n; total += n; c.enqueue(enc.encode(']'));
          }
          c.enqueue(enc.encode('}}')); c.close();
        } catch (e) { c.error(e); }
      },
    });
    const gz = await new Response(body.pipeThrough(new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer();
    const path = `${String(row.created_at).slice(0, 10)}/${row.id}.json.gz`, sha256 = hex(await crypto.subtle.digest('SHA-256', gz));
    const up = await admin.storage.from('backups').upload(path, gz, { contentType: 'application/gzip' });
    if (up.error) throw new Error(up.error.message);
    await admin.from('backups').update({ status: 'done', path, bytes: gz.byteLength, sha256, tables, total_rows: total }).eq('id', row.id);
    const checked = await backupVerify(row.id);
    if (kind === 'scheduled') {                                                       // the newest 14 daily backups stay; manual ones are never removed automatically
      const { data: old } = await admin.from('backups').select('id, path').eq('kind', 'scheduled').order('created_at', { ascending: false }).range(14, 60);
      for (const o of old ?? []) { if (o.path) await admin.storage.from('backups').remove([o.path]); await admin.from('backups').delete().eq('id', o.id); }
    }
    return { id: row.id, bytes: gz.byteLength, rows: total, ...checked };
  } catch (e) {
    await admin.from('backups').update({ status: 'failed', error: String((e as Error).message ?? e).slice(0, 300) }).eq('id', row.id);
    console.error('backup', String(e)); throw new HttpError(502, 'The backup failed. Nothing was changed. See the backup list for the reason.');
  }
}
// reads the stored file back: same fingerprint, readable, and the same number of records in every table
async function backupVerify(id: string) {
  const { data: b } = await admin.from('backups').select('*').eq('id', id).maybeSingle();
  if (!b?.path) throw new HttpError(404, 'This backup has no file.');
  let result = 'ok';
  const f = await admin.storage.from('backups').download(b.path);
  if (f.error || !f.data) result = 'The file could not be read.';
  else {
    const buf = await f.data.arrayBuffer();
    if (hex(await crypto.subtle.digest('SHA-256', buf)) !== b.sha256) result = 'The file was changed after it was made.';
    else try {
      const j = JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).text());
      for (const [t, n] of Object.entries(b.tables as Record<string, number>)) if (!Array.isArray(j.tables?.[t]) || j.tables[t].length !== n) { result = `Table ${t} is not complete.`; break; }
    } catch { result = 'The file is damaged.'; }
  }
  await admin.from('backups').update({ verified_at: new Date().toISOString(), verify_result: result }).eq('id', id);
  return { verified: result === 'ok', verify_result: result };
}

// ---------------------------------------------------------------- handler
Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const headers = { ...cors(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  // requests from other websites are refused (the token is sent in a header, not a cookie, so CSRF cannot ride on it)
  if (origin && !ORIGINS.includes(origin)) return reply({ error: 'Forbidden origin' }, 403);

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;
  const ua = (req.headers.get('user-agent') ?? '').slice(0, 300);
  let actorId: string | null = null, actorEmail = '', actionKey = '';

  try {
    // the daily backup has no user: it proves itself with a one-time code that only the database can issue
    if (!req.headers.get('Authorization')) {
      const j = await req.clone().json().catch(() => ({}));
      if (j?.action === 'backup.scheduled') {
        rateLimit('backup', 6, 3600_000);
        if (!await rpc<boolean>('st_backup_token_use', { p_token: str(j.token, 100) })) throw new HttpError(401, 'Not allowed.');
        const r = await backupMake('scheduled'); return reply({ ok: true, id: r.id });
      }
    }
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (token.split('.').length !== 3) throw new HttpError(401, 'Please log in.');
    const { data: u, error: uErr } = await admin.auth.getUser(token);
    if (uErr || !u.user) throw new HttpError(401, 'Your session has expired. Please log in again.');
    // two-step login: the password alone is not enough for an account that turned it on (getUser has verified the token)
    if ((u.user.factors ?? []).some((f) => f.status === 'verified')) {
      let aal = ''; try { aal = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal; } catch { /* treated as the first step only */ }
      if (aal !== 'aal2') throw new HttpError(401, 'Enter the code from your authenticator app to continue.', 'mfa_required');
    }
    actorId = u.user.id; actorEmail = u.user.email ?? '';
    rateLimit('r:' + actorId, 240, 60_000);

    let b: Record<string, unknown>;
    try { b = await req.json(); } catch { throw new HttpError(400, 'Invalid request.'); }
    const action = str(b.action, 40);
    actionKey = action === 'client.status' ? `client.status:${str(b.status, 20)}` : action;

    const { data: roleRow } = await admin.from('admin_roles').select('role').eq('user_id', actorId).maybeSingle();
    const role = (roleRow?.role ?? null) as Role | null;
    const { data: me } = await admin.from('profiles').select('status').eq('id', actorId).maybeSingle();
    if (!role || (me && me.status !== 'active')) {
      rateLimit('deny:' + actorId, 10, 60_000);
      await rpc('st_audit', { p_actor: actorId, p_action: 'auth.denied', p_target_type: 'admin-api', p_target_id: null, p_old: null,
        p_new: { action }, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: 'Not an administrator' });
      throw new HttpError(403, 'You do not have access to the admin area.');
    }
    if (action === 'me') return reply({ id: actorId, email: actorEmail, role });
    if (!allowed(role, actionKey) && !(role === 'superadmin')) {
      await rpc('st_audit', { p_actor: actorId, p_action: 'auth.denied', p_target_type: 'admin-api', p_target_id: str(b.id, 60) || null,
        p_old: null, p_new: { action: actionKey }, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: `Role ${role} may not ${actionKey}` });
      throw new HttpError(403, 'Your role does not allow this action.');
    }
    if (!READ.has(actionKey) && !ADMIN_WRITE.has(actionKey) && !SUPER_ONLY.has(actionKey)) throw new HttpError(400, 'Unknown action.');

    if (!READ.has(actionKey)) {
      const recent = await rpc<number>('st_admin_recent_writes', { p_actor: actorId });
      if (recent > 40) throw new HttpError(429, 'Too many changes in a short time. Please wait a minute.');
    }
    if (REAUTH.has(actionKey)) {
      const fails = await rpc<number>('st_admin_failed_reauth', { p_actor: actorId });
      if (fails >= 5) throw new HttpError(429, 'Too many wrong passwords. Try again in 15 minutes.');
      const ok = await verifyPassword(actorEmail, b.password, req.headers.get('apikey') ?? '');
      if (!ok) {
        await rpc('st_audit', { p_actor: actorId, p_action: 'auth.reauth', p_target_type: 'admin-api', p_target_id: str(b.id, 60) || null,
          p_old: null, p_new: { action: actionKey }, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: 'Wrong password' });
        throw new HttpError(401, 'That password is not correct.', 'reauth');
      }
    }
    const A = { p_actor: actorId, p_ip: ip, p_ua: ua };
    const span = (days = 30, max = 400) => {
      const to = date(b.to) ?? new Date().toISOString(), from = date(b.from) ?? new Date(Date.now() - days * 864e5).toISOString();
      if (+new Date(to) < +new Date(from) || +new Date(to) - +new Date(from) > max * 864e5) throw new HttpError(400, `Choose a range of up to ${max} days.`);
      return { p_from: from, p_to: to };
    };
    const person = async () => {
      const id = uuid(b.id), { data: p } = await admin.from('profiles').select('email, full_name').eq('id', id).maybeSingle();
      if (!p) throw new HttpError(404, 'Client not found.');
      return { id, email: String(p.email), name: p.full_name as string | null };
    };
    const note = (p_action: string, id: string, p_new: unknown = null) => rpc('st_audit', { ...A, p_action, p_target_type: 'client', p_target_id: id, p_old: null, p_new });

    switch (action) {
      // ------------------------------------------------ reads
      case 'stats': {
        const to = date(b.to) ?? new Date().toISOString();
        const from = date(b.from) ?? new Date(Date.now() - 30 * 864e5).toISOString();
        if (+new Date(to) - +new Date(from) > 3660 * 864e5) throw new HttpError(400, 'Choose a range of up to 10 years.');
        return reply(await rpc('st_admin_stats', { p_from: from, p_to: to }));
      }
      case 'clients.list':
        return reply(await rpc('st_admin_clients', { p_search: str(b.search, 100), p_status: str(b.status, 20) || 'all',
          p_page: intIn(b.page, 1, 1, 100000), p_per_page: intIn(b.per_page, 25, 1, 200), p_sort: str(b.sort, 20) }));
      case 'client.get': {
        const id = uuid(b.id);
        const [d, inv] = await Promise.all([rpc<Record<string, unknown>>('st_admin_client', { p_id: id }), rpc('st_admin_billing_invoices', { p_user: id, p_sub: null })]);
        return reply({ ...d, invoices: inv });
      }
      case 'billing.list':
        return reply(await rpc('st_admin_billing_invoices', { p_user: b.user_id ? uuid(b.user_id, 'client') : null, p_sub: b.subscription_id ? uuid(b.subscription_id, 'subscription') : null }));
      case 'billing.status': {
        const out: Record<string, unknown> = { key_set: !!JI_KEY, callback_url: `${SB_URL}/functions/v1/billing` };
        const { data: cfgRows } = await admin.from('billing_config').select('key, updated_at').in('key', ['webhook_secret', 'webhook_verified_at']);
        out.secret_stored = (cfgRows ?? []).some((r) => r.key === 'webhook_secret');
        const { data: ver } = await admin.from('billing_config').select('value').eq('key', 'webhook_verified_at').maybeSingle();
        out.verified_at = ver?.value ?? null;
        if (JI_KEY) {
          const a = await fetch(`${JI_BASE}/auth`, { method: 'POST', headers: jiHeaders() });
          const aj = await a.json().catch(() => ({}));
          out.key_valid = a.ok && aj.valid !== false; out.merchant_id = aj.merchant_id ?? null; out.key_status = aj.status ?? (a.ok ? null : `HTTP ${a.status}`);
          const w = await fetch(`${JI_BASE}/integration/webhooks`, { headers: jiHeaders() });
          const wj = await w.json().catch(() => ({}));
          out.webhook = w.ok ? { registered: wj.registered !== false, callback_url: wj.callback_url ?? wj.integration?.callback_url ?? null, last_webhook_at: wj.last_webhook_at ?? wj.integration?.last_webhook_at ?? null, last_error: wj.last_error ?? wj.integration?.last_error ?? null } : { error: `HTTP ${w.status}` };
        }
        const { data: last } = await admin.from('billing_events').select('event_type, result, received_at').order('received_at', { ascending: false }).limit(5);
        out.recent_events = last ?? [];
        return reply(out);
      }
      case 'subs.list':
        return reply(await rpc('st_admin_subscriptions', { p_search: str(b.search, 100), p_state: str(b.state, 20) || 'all',
          p_page: intIn(b.page, 1, 1, 100000), p_per_page: intIn(b.per_page, 25, 1, 200) }));
      case 'payments.list':
        return reply(await rpc('st_admin_payments', { p_search: str(b.search, 100), p_status: str(b.status, 20) || 'all', p_method: str(b.method, 20) || 'all',
          p_from: date(b.from), p_to: date(b.to), p_page: intIn(b.page, 1, 1, 100000), p_per_page: intIn(b.per_page, 25, 1, 200) }));
      case 'payment.get':
        return reply(await rpc('st_admin_payment', { p_id: uuid(b.id) }));
      case 'notify.list':
        return reply(await rpc('st_admin_notifications', { p_page: intIn(b.page, 1, 1, 100000), p_per_page: intIn(b.per_page, 25, 1, 100) }));
      case 'audit.list':
        return reply(await rpc('st_admin_audit', { p_search: str(b.search, 100), p_action: str(b.filter, 30) || 'all', p_result: str(b.result, 20) || 'all',
          p_from: date(b.from), p_to: date(b.to), p_page: intIn(b.page, 1, 1, 100000), p_per_page: intIn(b.per_page, 50, 1, 200) }));
      case 'settings.get':
        return reply(await rpc('st_admin_settings', {}));

      case 'export': {
        const type = str(b.type, 20);
        let data: { rows: unknown[] } | null = null;
        if (type === 'clients') data = await rpc('st_admin_clients', { p_search: str(b.search, 100), p_status: str(b.status, 20) || 'all', p_page: 1, p_per_page: 10000, p_sort: '' });
        else if (type === 'subscriptions') data = await rpc('st_admin_subscriptions', { p_search: str(b.search, 100), p_state: str(b.state, 20) || 'all', p_page: 1, p_per_page: 10000 });
        else if (type === 'payments' || type === 'revenue') data = await rpc('st_admin_payments', { p_search: str(b.search, 100), p_status: type === 'revenue' ? 'succeeded' : (str(b.status, 20) || 'all'),
          p_method: str(b.method, 20) || 'all', p_from: date(b.from), p_to: date(b.to), p_page: 1, p_per_page: 10000 });
        else if (type === 'audit') data = await rpc('st_admin_audit', { p_search: str(b.search, 100), p_action: str(b.filter, 30) || 'all', p_result: 'all', p_from: date(b.from), p_to: date(b.to), p_page: 1, p_per_page: 10000 });
        else throw new HttpError(400, 'Unknown export.');
        await rpc('st_audit', { ...A, p_action: 'export.' + type, p_target_type: 'export', p_target_id: null, p_old: null,
          p_new: { rows: data?.rows?.length ?? 0, filters: { search: str(b.search, 100), status: str(b.status, 20), from: b.from ?? null, to: b.to ?? null } } });
        return reply(data);
      }
      case 'client.export': {
        const id = uuid(b.id);
        const data = await rpc('st_admin_client', { p_id: id });
        await rpc('st_audit', { ...A, p_action: 'export.client', p_target_type: 'client', p_target_id: id, p_old: null, p_new: null });
        return reply(data);
      }

      // ------------------------------------------------ client changes
      case 'client.update': {
        const id = uuid(b.id);
        const p = (b.patch ?? {}) as Record<string, unknown>;
        const patch: Record<string, string> = {};
        for (const [k, max] of [['full_name', 120], ['phone', 40], ['country', 60], ['company', 120], ['admin_note', 2000]] as const) {
          if (k in p) patch[k] = str(p[k], max);
        }
        if (patch.phone && !/^[+\d][\d\s().-]{5,39}$/.test(patch.phone)) throw new HttpError(400, 'Enter a valid phone number.');
        return reply(await rpc('st_admin_update_profile', { ...A, p_id: id, p_patch: patch }));
      }
      case 'client.email': {
        const id = uuid(b.id);
        const email = str(b.email, 254).toLowerCase();
        if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address.');
        const { data: before } = await admin.from('profiles').select('email').eq('id', id).maybeSingle();
        if (!before) throw new HttpError(404, 'Client not found.');
        const { error } = await admin.auth.admin.updateUserById(id, { email, email_confirm: true });
        if (error) {
          await rpc('st_audit', { ...A, p_action: 'client.email', p_target_type: 'client', p_target_id: id, p_old: { email: before.email }, p_new: { email }, p_result: 'failed', p_detail: error.message });
          throw new HttpError(400, /already/i.test(error.message) ? 'Another account already uses this email address.' : error.message);
        }
        await rpc('st_audit', { ...A, p_action: 'client.email', p_target_type: 'client', p_target_id: id, p_old: { email: before.email }, p_new: { email } });
        return reply({ ok: true, email });
      }
      case 'client.status': {
        const id = uuid(b.id);
        const status = str(b.status, 20);
        if (id === actorId) throw new HttpError(400, 'You cannot change the status of your own account.');
        const { data: before } = await admin.from('profiles').select('status, email, full_name').eq('id', id).maybeSingle();
        if (!before) throw new HttpError(404, 'Client not found.');
        const result = await rpc('st_admin_set_status', { ...A, p_id: id, p_status: status, p_reason: str(b.reason, 20) || null, p_note: str(b.note, 1000) || null });
        // enforce in Auth too: a suspended or deleted account cannot log in or refresh its session
        const { error: banErr } = await admin.auth.admin.updateUserById(id, { ban_duration: status === 'active' ? 'none' : '876000h' });
        if (banErr) {
          await rpc('st_admin_set_status', { ...A, p_id: id, p_status: before.status, p_reason: null, p_note: 'Automatic rollback: sign-in block could not be updated' });
          throw new HttpError(502, 'The account status could not be enforced at sign-in, so the change was rolled back. Please try again.');
        }
        let notice: unknown = null;
        const { data: setting } = await admin.from('platform_settings').select('value').eq('key', 'notify_client_on_status').maybeSingle();
        const notify = b.notify === undefined ? setting?.value !== false : b.notify === true;
        const tpl = STATUS_NOTICE[status];
        if (notify && tpl && before.status !== status && !(status === 'active' && before.status === 'active')) {
          const reasonText = REASON_LABEL[str(b.reason, 20)] ?? '';
          const { data: own } = await admin.from('platform_settings').select('value').eq('key', 'email_texts').maybeSingle();
          const mine = (own?.value as Record<string, { title?: string; body?: string }> | null)?.[status];       // the owner's own wording, when there is one
          const title = mine?.title || tpl.title, text = mine?.body ? mine.body.replaceAll('{reason}', reasonText || 'not given') : tpl.body(reasonText);
          const n = await rpc<{ batch_id: string }>('st_admin_notify', { ...A, p_users: [id], p_audience: 'one', p_kind: tpl.kind, p_title: title, p_body: text, p_email: true });
          notice = await deliverBatch(n.batch_id, title, text);
        }
        return reply({ profile: result, notice });
      }
      case 'client.delete': {
        const id = uuid(b.id);
        if (id === actorId) throw new HttpError(400, 'You cannot delete your own account.');
        const { data: p } = await admin.from('profiles').select('email, full_name, status, created_at').eq('id', id).maybeSingle();
        if (!p) throw new HttpError(404, 'Client not found.');
        if (str(b.confirm_email, 254).toLowerCase() !== String(p.email ?? '').toLowerCase()) throw new HttpError(400, 'Type the client\'s email address exactly to confirm.');
        const { data: r } = await admin.from('admin_roles').select('role').eq('user_id', id).maybeSingle();
        if (r?.role === 'superadmin') throw new HttpError(403, 'The superadmin account cannot be deleted.');
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) {
          await rpc('st_audit', { ...A, p_action: 'client.delete_permanent', p_target_type: 'client', p_target_id: id, p_old: p, p_new: null, p_result: 'failed', p_detail: error.message });
          throw new HttpError(400, 'The account could not be deleted: ' + error.message);
        }
        await rpc('st_audit', { ...A, p_action: 'client.delete_permanent', p_target_type: 'client', p_target_id: id, p_old: p, p_new: null,
          p_detail: 'Account and personal tool data removed; payments and subscriptions kept for financial records' });
        return reply({ ok: true });
      }
      // ------------------------------------------------ Control Centre reports
      case 'overview': return reply(await rpc('st_admin_overview', span()));
      case 'activity': return reply(await rpc('st_admin_activity', { p_limit: intIn(b.limit, 20, 1, 50) }));
      case 'search': { const q = str(b.q, 80); return reply(q.length < 2 ? [] : await rpc('st_admin_search', { p_q: q })); }
      case 'tools.list': { const s = span(); return reply(await rpc('st_admin_tools', { p_from: s.p_from.slice(0, 10), p_to: s.p_to.slice(0, 10) })); }
      case 'tool.get': { const s = span(); return reply(await rpc('st_admin_tool', { p_id: str(b.id, 60), p_from: s.p_from.slice(0, 10), p_to: s.p_to.slice(0, 10) })); }
      case 'client.more': return reply(await rpc('st_admin_client_more', { p_id: uuid(b.id) }));
      case 'reconcile': return reply(await rpc('st_admin_reconcile', {}));
      case 'system': return reply(await rpc('st_admin_system', {}));
      case 'storage': return reply(await rpc('st_admin_storage', {}));
      case 'engines': return reply(await rpc('st_admin_engines', span()));
      case 'security': return reply(await rpc('st_admin_security', { p_actor: actorId }));
      case 'email.status': return reply({ ...await rpc<Record<string, unknown>>('st_admin_email', {}), connected: !!HTSEND_KEY, from: FROM });
      case 'jobs': return reply(await rpc('st_admin_jobs', {}));
      case 'backups.list': return reply(await rpc('st_admin_backups', {}));
      // which private keys are stored: only yes or no, the values never leave the server
      case 'services.status': return reply({ keys: { htsend: !!HTSEND_KEY, jamesinvoicing: !!JI_KEY } });

      // ------------------------------------------------ Control Centre changes
      case 'tool.save': {
        const d = (b.data ?? {}) as Record<string, unknown>, out: Record<string, unknown> = {};
        for (const k of ['enabled', 'maintenance', 'visible']) if (k in d) out[k] = d[k] === true;
        if ('access' in d) { if (!['free', 'account', 'plan'].includes(str(d.access, 10))) throw new HttpError(400, 'Choose who can use this tool.'); out.access = str(d.access, 10); }
        if ('plan_ids' in d) out.plan_ids = (Array.isArray(d.plan_ids) ? d.plan_ids : []).slice(0, 50).map((x) => uuid(x, 'plan'));
        if ('daily_limit' in d) {
          const v = d.daily_limit; if (v === '' || v == null) out.daily_limit = '';
          else { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 100000) throw new HttpError(400, 'The daily limit is a whole number from 1 to 100,000.'); out.daily_limit = String(n); }
        }
        if (out.access === 'free') out.daily_limit = '';
        if ('display_name' in d) { const v = str(d.display_name, 60); if (v.length === 1) throw new HttpError(400, 'The name is too short.'); out.display_name = v; }
        if ('message' in d) out.message = str(d.message, 300);
        return reply(await rpc('st_admin_tool_save', { ...A, p_id: str(b.id, 60), p_data: out }));
      }
      case 'plan.delete': return reply(await rpc('st_admin_plan_delete', { ...A, p_id: uuid(b.id, 'plan') }));
      case 'client.verify': {
        const p = await person(); const { error } = await admin.auth.admin.updateUserById(p.id, { email_confirm: true });
        if (error) throw new HttpError(400, error.message);
        await note('client.verify', p.id, { email_confirmed: true }); return reply({ ok: true });
      }
      case 'client.reset': {                                                          // the customer gets the normal reset email; nobody here sees or sets a password
        const p = await person(); rateLimit('reset:' + p.id, 2, 600_000);
        const { error } = await createClient(SB_URL, ANON_KEY || (req.headers.get('apikey') ?? ''), { auth: { persistSession: false } }).auth.resetPasswordForEmail(p.email, { redirectTo: SITE + '/reset-password.html' });
        if (error) throw new HttpError(400, error.message);
        await note('client.password_reset_sent', p.id); return reply({ ok: true });
      }
      case 'client.signout': { const p = await person(); return reply({ ended: await rpc('st_admin_session_end', { ...A, p_user: p.id, p_session: null }) }); }
      case 'session.end': return reply({ ended: await rpc('st_admin_session_end', { ...A, p_user: actorId, p_session: uuid(b.session, 'session') }) });
      case 'client.mfa_reset': {
        const p = await person(); if (p.id === actorId) throw new HttpError(403, 'Your own two-step login can only be changed in your account, with a code from your app.');
        const { data: f, error } = await admin.auth.admin.mfa.listFactors({ userId: p.id }); if (error) throw new HttpError(400, error.message);
        if (!f.factors.length) throw new HttpError(400, 'This customer has not turned on two-step login.');
        for (const x of f.factors) { const r = await admin.auth.admin.mfa.deleteFactor({ id: x.id, userId: p.id }); if (r.error) throw new HttpError(400, r.error.message); }
        await rpc('st_admin_session_end', { ...A, p_user: p.id, p_session: null }); await note('client.mfa_reset', p.id, { removed: f.factors.length });
        const title = 'Two-step login was turned off', text = 'SocialTush support turned off two-step login for your account and signed you out everywhere. Log in with your password and turn it on again under Security.\n\nIf you did not ask for this, contact support@socialtush.com straight away.';
        const n = await rpc<{ batch_id: string }>('st_admin_notify', { ...A, p_users: [p.id], p_audience: 'one', p_kind: 'info', p_title: title, p_body: text, p_email: true });
        return reply({ ok: true, notice: await deliverBatch(n.batch_id, title, text) });
      }
      case 'job.set': return reply(await rpc('st_admin_job', { ...A, p_name: str(b.name, 60), p_op: str(b.op, 10) }));
      case 'email.test': {
        rateLimit('mail:' + actorId, 5, 600_000);
        try { await sendEmail(actorEmail, 'SocialTush test email', emailHtml('Your email sending works', '', 'This test was sent from the Control Centre at ' + new Date().toUTCString() + '.')); }
        catch (e) { await rpc('st_audit', { ...A, p_action: 'email.test', p_target_type: 'email', p_target_id: null, p_old: null, p_new: null, p_result: 'failed', p_detail: String(e).slice(0, 300) }); throw new HttpError(502, 'The email service did not accept the message: ' + String((e as Error).message).slice(0, 160)); }
        await rpc('st_audit', { ...A, p_action: 'email.test', p_target_type: 'email', p_target_id: null, p_old: null, p_new: null }); return reply({ ok: true, to: actorEmail });
      }
      case 'backup.run': { rateLimit('backup:' + actorId, 4, 600_000); const r = await backupMake('manual'); await rpc('st_audit', { ...A, p_action: 'backup.make', p_target_type: 'backup', p_target_id: r.id, p_old: null, p_new: { rows: r.rows, bytes: r.bytes, verified: r.verified } }); return reply(r); }
      case 'backup.verify': return reply(await backupVerify(uuid(b.id, 'backup')));
      case 'backup.download': case 'backup.delete': {
        const id = uuid(b.id, 'backup'), { data: x } = await admin.from('backups').select('*').eq('id', id).maybeSingle();
        if (!x) throw new HttpError(404, 'Backup not found.');
        if (action === 'backup.download') {
          if (!x.path) throw new HttpError(404, 'This backup has no file.');
          const { data: u2, error } = await admin.storage.from('backups').createSignedUrl(x.path, 60, { download: `socialtush-backup-${String(x.created_at).slice(0, 10)}.json.gz` });
          if (error) throw new HttpError(502, 'The file could not be opened.');
          await rpc('st_audit', { ...A, p_action: 'backup.download', p_target_type: 'backup', p_target_id: id, p_old: null, p_new: null }); return reply({ url: u2.signedUrl });
        }
        if (str(b.confirm, 20) !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm.');
        const { data: last } = await admin.from('backups').select('id').eq('status', 'done').eq('verify_result', 'ok').order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (last?.id === id) throw new HttpError(403, 'This is your newest checked backup, so it is protected. Make a new backup first.');
        if (x.path) { const r = await admin.storage.from('backups').remove([x.path]); if (r.error) throw new HttpError(502, 'The file could not be deleted.'); }
        await admin.from('backups').delete().eq('id', id);
        await rpc('st_audit', { ...A, p_action: 'backup.delete', p_target_type: 'backup', p_target_id: id, p_old: { created_at: x.created_at, bytes: x.bytes, kind: x.kind }, p_new: null }); return reply({ deleted: true });
      }

      case 'role.set':
        return reply(await rpc('st_admin_role_set', { ...A, p_id: uuid(b.id), p_role: str(b.role, 20) }));

      // ------------------------------------------------ JamesInvoicing
      case 'billing.invoice':
        return reply(await jiCreateInvoice(uuid(b.subscription_id, 'subscription'), actorId!, ip, ua));
      case 'billing.connect': {
        if (!JI_KEY) throw new HttpError(400, 'Add the JAMESINVOICING_API_KEY secret in Supabase first.');
        const callback = `${SB_URL}/functions/v1/billing`;
        const r = await fetch(`${JI_BASE}/integration/webhooks`, { method: 'POST', headers: jiHeaders(), body: JSON.stringify({ callback_url: callback, verify: true, rotate_secret: true }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new HttpError(502, `JamesInvoicing refused the webhook (${r.status}): ${j.error ?? j.message ?? 'unknown error'}`);
        if (j.signing_secret) {
          await admin.from('billing_config').upsert({ key: 'webhook_secret', value: String(j.signing_secret), updated_at: new Date().toISOString() });
        }
        await rpc('st_audit', { ...A, p_action: 'billing.connect', p_target_type: 'setting', p_target_id: 'jamesinvoicing', p_old: null,
          p_new: { callback_url: callback, secret_rotated: !!j.signing_secret } });
        return reply({ ok: true, callback_url: callback, secret_stored: !!j.signing_secret });
      }

      // ------------------------------------------------ subscriptions and plans
      case 'plan.save': {
        const p = (b.plan ?? {}) as Record<string, unknown>;
        const price = Number(p.price);
        if (!str(p.name, 80) || str(p.name, 80).length < 2) throw new HttpError(400, 'Give the plan a name.');
        if (!Number.isFinite(price) || price < 0 || price > 1e8) throw new HttpError(400, 'Enter a valid price.');
        if (!['month', 'year', 'one_time'].includes(str(p.billing_period, 20))) throw new HttpError(400, 'Choose a billing period.');
        const features = Array.isArray(p.features) ? p.features.map((f) => str(f, 120)).filter(Boolean).slice(0, 20) : [];
        return reply(await rpc('st_admin_plan_save', { ...A, p_plan: {
          id: p.id ? uuid(p.id, 'plan') : null, name: str(p.name, 80), description: str(p.description, 1000), price: price.toFixed(2),
          currency: str(p.currency, 3).toUpperCase() || 'USD', billing_period: str(p.billing_period, 20), period_count: intIn(p.period_count, 1, 1, 36),
          features, active: p.active !== false, sort: intIn(p.sort, 0, -1000, 1000) } }));
      }
      case 'sub.create': {
        const d = (b.data ?? {}) as Record<string, unknown>;
        return reply(await rpc('st_admin_sub_create', { ...A, p_user: uuid(b.user_id, 'client'), p_plan: uuid(b.plan_id, 'plan'), p_data: {
          started_at: date(d.started_at), current_period_end: date(d.current_period_end),
          price: d.price === '' || d.price == null ? null : String(Number(d.price)), discount_pct: d.discount_pct === '' || d.discount_pct == null ? null : String(Number(d.discount_pct)),
          complimentary: d.complimentary === true, note: str(d.note, 1000) } }));
      }
      case 'sub.change': {
        const op = str(b.op, 20);
        if (!['change_plan', 'extend', 'shorten', 'set_end', 'suspend', 'activate', 'reactivate', 'cancel', 'discount', 'complimentary', 'auto_invoice'].includes(op)) throw new HttpError(400, 'Unknown subscription action.');
        const d = (b.data ?? {}) as Record<string, unknown>;
        const data: Record<string, unknown> = {};
        if (op === 'change_plan') { data.plan_id = uuid(d.plan_id, 'plan'); if (d.price !== '' && d.price != null) data.price = String(Number(d.price)); }
        if (op === 'extend' || op === 'shorten') data.days = intIn(d.days, 0, 0, 3650);
        if (op === 'set_end' || op === 'reactivate' || op === 'activate') data.current_period_end = date(d.current_period_end);
        if (op === 'cancel') { data.when = d.when === 'period_end' ? 'period_end' : 'now'; data.reason = str(d.reason, 500); }
        if (op === 'discount') data.discount_pct = String(Number(d.discount_pct));
        if (op === 'auto_invoice') data.auto_invoice = d.auto_invoice === true;
        if (op === 'complimentary') { data.complimentary = d.complimentary !== false; if (d.price != null && d.price !== '') data.price = String(Number(d.price)); }
        return reply(await rpc('st_admin_sub_change', { ...A, p_id: uuid(b.id, 'subscription'), p_action: op, p_data: data }));
      }

      // ------------------------------------------------ payments
      case 'payment.record': {
        const d = (b.data ?? {}) as Record<string, unknown>;
        const amount = Number(d.amount);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) throw new HttpError(400, 'Enter the amount received.');
        if (!['mpesa', 'paypal', 'bank', 'card', 'cash', 'other'].includes(str(d.method, 20))) throw new HttpError(400, 'Choose the payment method.');
        const reference = str(d.reference, 80);
        if (reference.length < 3) throw new HttpError(400, 'Enter the payment reference (for example the M-Pesa or PayPal transaction ID).');
        return reply(await rpc('st_admin_payment_record', { ...A, p_data: {
          user_id: d.user_id ? uuid(d.user_id, 'client') : null, customer_email: str(d.customer_email, 254), subscription_id: d.subscription_id ? uuid(d.subscription_id, 'subscription') : null,
          amount: amount.toFixed(2), currency: str(d.currency, 3).toUpperCase() || 'USD', method: str(d.method, 20), reference,
          status: str(d.status, 20), paid_at: date(d.paid_at), description: str(d.description, 300) } }));
      }
      case 'payment.correct':
        return reply(await rpc('st_admin_payment_correct', { ...A, p_id: uuid(b.id, 'payment'), p_status: str(b.status, 20), p_reason: str(b.reason, 500) }));

      // ------------------------------------------------ communication
      case 'notify.send': {
        const audience = str(b.audience, 20);
        if (!['one', 'selected', 'all'].includes(audience)) throw new HttpError(400, 'Choose who receives this message.');
        if (audience === 'all' && role !== 'superadmin') throw new HttpError(403, 'Only the superadmin can message every client.');
        const kind = str(b.kind, 20) || 'info';
        const title = str(b.title, 140), body = str(b.body, 5000);
        if (title.length < 2 || body.length < 2) throw new HttpError(400, 'Write a title and a message.');
        const ids = audience === 'all' ? null : (Array.isArray(b.user_ids) ? b.user_ids : []).slice(0, 500).map((x) => uuid(x, 'client'));
        if (audience === 'one' && ids && ids.length !== 1) throw new HttpError(400, 'Choose one client.');
        const n = await rpc<{ batch_id: string; count: number }>('st_admin_notify', { ...A, p_users: ids, p_audience: audience, p_kind: kind, p_title: title, p_body: body, p_email: b.email === true });
        const delivery = b.email === true ? await deliverBatch(n.batch_id, title, body) : null;
        return reply({ ...n, delivery });
      }

      // ------------------------------------------------ settings
      case 'settings.set': {
        const key = str(b.key, 40);
        let value = b.value as unknown;
        const s = (v: unknown, max: number) => str(v, max);
        switch (key) {
          case 'platform_name': value = s(value, 60); if (!value) throw new HttpError(400, 'Enter a name.'); break;
          case 'support_email': case 'admin_alert_email': value = s(value, 254).toLowerCase(); if (!EMAIL_RE.test(value as string)) throw new HttpError(400, 'Enter a valid email address.'); break;
          case 'support_phone': value = s(value, 40); break;
          case 'registration_open': case 'notify_client_on_status': case 'affiliate_enabled': case 'portal_admin_email_alerts': value = value === true; break;
          case 'affiliate_rate': { const n = Number(value); if (!Number.isFinite(n) || n < 0.5 || n > 50) throw new HttpError(400, 'Enter a commission between 0.5% and 50%.'); value = Math.round(n * 100) / 100; break; }
          case 'affiliate_min_payout': { const n = Number(value); if (!Number.isFinite(n) || n < 0 || n > 10000) throw new HttpError(400, 'Enter a minimum payout between 0 and 10,000 USD.'); value = Math.round(n * 100) / 100; break; }
          case 'invoice_due_days': value = intIn(value, 7, 1, 90); break;
          case 'max_monitors': value = intIn(value, 5, 0, 100); break;
          case 'consultation_price': { const n = Number(value); if (!Number.isFinite(n) || n < 0 || n > 10000) throw new HttpError(400, 'Enter a price between 0 and 10,000 USD (0 makes consultations free).'); value = Math.round(n * 100) / 100; break; }
          case 'default_currency': value = s(value, 3).toUpperCase(); if (!/^[A-Z]{3}$/.test(value as string)) throw new HttpError(400, 'Use a 3-letter currency code.'); break;
          case 'maintenance': { const v = (value ?? {}) as Record<string, unknown>; value = { enabled: v.enabled === true, message: s(v.message, 500) }; break; }
          case 'announcement': { const v = (value ?? {}) as Record<string, unknown>; value = { enabled: v.enabled === true, text: s(v.text, 300), level: ['info', 'warning', 'success'].includes(s(v.level, 10)) ? s(v.level, 10) : 'info' }; break; }
          case 'payment_methods': { const v = (value ?? {}) as Record<string, unknown>; value = { instructions: s(v.instructions, 2000),
            methods: (Array.isArray(v.methods) ? v.methods : []).map((m) => s(m, 20)).filter((m) => ['mpesa', 'paypal', 'bank', 'card', 'cash', 'other'].includes(m)) }; break; }
          case 'terms_text': case 'privacy_text': { const v = (value ?? {}) as Record<string, unknown>; value = { text: s(v.text, 60000), updated_at: new Date().toISOString() }; break; }
          case 'email_texts': { const v = (value ?? {}) as Record<string, Record<string, unknown>>; const o: Record<string, unknown> = {};
            for (const k of ['suspended', 'active']) { const t = s(v[k]?.title, 140), x = s(v[k]?.body, 4000); if (!t && !x) continue; if (t.length < 2 || x.length < 2) throw new HttpError(400, 'Write both a subject and a message, or leave both empty.'); o[k] = { title: t, body: x }; }
            value = o; break; }
          case 'message_templates': value = (Array.isArray(value) ? value : []).slice(0, 40).map((m: Record<string, unknown>) => ({ name: s(m?.name, 60), title: s(m?.title, 140), body: s(m?.body, 5000) })).filter((m) => m.name && m.title && m.body); break;
          default: throw new HttpError(400, 'Unknown setting.');
        }
        return reply(await rpc('st_admin_setting_set', { ...A, p_key: key, p_value: value }));
      }
    }
    throw new HttpError(400, 'Unknown action.');
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.message, code: e.code || undefined }, e.status);
    console.error('admin-api', actionKey, String(e));
    return reply({ error: 'Something went wrong. Please try again.' }, 500);
  }
});

// SocialTush: billing Edge Function (JamesInvoicing)
//
//  * POST with an X-JamesInvoicing-Signature header  -> signed webhook from JamesInvoicing.
//    The signature (HMAC-SHA256 of the raw body) is checked with the secret stored in public.billing_config,
//    every event is processed once, and a "payment confirmed" event is re-checked against the JamesInvoicing
//    API before the payment is recorded and the subscription extended (st_billing_paid, one transaction).
//  * POST { "action": "run" } (every hour from pg_cron) -> creates the next invoice for subscriptions that renew
//    within 3 days and have no open invoice. JamesInvoicing emails the invoice; the client also sees it in their account.
//
// Secrets: JAMESINVOICING_API_KEY (pch_live_..., from the JamesInvoicing merchant account), HTSEND_API_KEY, FROM_EMAIL.
// Deploy with "Verify JWT" OFF (JamesInvoicing cannot send a Supabase token; the signature is the check).

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const JI = 'https://jamesinvoicing.com/api/public/v1/integration';
const JI_KEY = Deno.env.get('JAMESINVOICING_API_KEY') ?? '';
const SITE = 'https://socialtush.com';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const HTSEND_KEY = Deno.env.get('HTSEND_API_KEY') ?? '';
const FROM = Deno.env.get('FROM_EMAIL') ?? 'support@socialtush.com';
const SUPPORT = Deno.env.get('SUPPORT_EMAIL') ?? 'support@socialtush.com';
async function mail(to: string, subject: string, text: string) {
  if (!HTSEND_KEY) return;
  const esc = (x: string) => x.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#14201f"><div style="background:#053f3e;color:#fff;padding:18px 22px;border-radius:10px 10px 0 0;font-weight:bold;font-size:18px">SocialTush</div>` +
    `<div style="border:1px solid #e2ebe8;border-top:0;padding:22px;border-radius:0 0 10px 10px;font-size:15px;line-height:1.6">${text.split('\n\n').map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div></div>`;
  const r = await fetch('https://htsend.com/api/public/v1/send', { method: 'POST', headers: { Authorization: `Bearer ${HTSEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, from_name: 'SocialTush', to: [to], subject, html }) }).catch(() => null);
  if (r && !r.ok) console.error('mail', to, r.status, (await r.text()).slice(0, 200));
}
// payment receipts: every verified payment gets a PDF receipt; the portal function renders, stores and emails it
async function portalDocs() {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/portal`, { method: 'POST', headers: { 'x-st-internal': key, 'Content-Type': 'application/json' }, body: '{}' }).catch((e) => { console.error('portal docs', String(e)); return null; });
  if (r && !r.ok) console.error('portal docs', r.status, (await r.text()).slice(0, 200)); else await r?.body?.cancel();
}
// portal invoices: the database queues the client/admin notices (payment confirmed, project started, commission); send them now
async function deliverPortalEmails() {
  const { data } = await admin.rpc('st_portal_pending_emails', { p_users: null });
  for (const n of (data ?? []) as { id: string; title: string; body: string; link: string | null; email: string }[]) {
    let ok = true;
    try { await mail(n.email, n.title, n.body + (n.link ? `\n\nOpen in your dashboard: ${SITE}${n.link}` : '')); } catch { ok = false; }
    await admin.rpc('st_portal_email_result', { p_id: n.id, p_ok: ok, p_error: ok ? null : 'send failed' });
  }
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

function jiHeaders(extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${JI_KEY}`, 'Content-Type': 'application/json', 'X-JI-Platform': 'custom', 'X-JI-Site-Url': SITE, 'X-JI-Integration-Label': 'SocialTush subscriptions', ...extra };
}
async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// creates the JamesInvoicing invoice for a subscription's next period and saves it
export async function createInvoice(subId: string, actor: string | null, ip: string | null, ua: string) {
  if (!JI_KEY) throw new Error('JAMESINVOICING_API_KEY is not set.');
  const { data: next, error } = await admin.rpc('st_billing_next', { p_sub: subId });
  if (error) throw new Error(error.message);
  if (next.open_invoice) return { reused: true, ...next.open_invoice };
  const res = await fetch(`${JI}/orders`, {
    method: 'POST', headers: jiHeaders({ 'Idempotency-Key': next.order_id }),
    body: JSON.stringify({
      platform_order_id: next.order_id, platform_order_number: next.order_id,
      platform_product_id: next.subscription_id, platform_product_name: `SocialTush ${next.plan_name}`,
      customer_id: next.user_id, customer_email: next.customer_email, customer_name: next.customer_name ?? '',
      description: `SocialTush ${next.plan_name} subscription, ${String(next.period_start).slice(0, 10)} to ${String(next.period_end ?? '').slice(0, 10)}`,
      fiat_amount: Number(next.amount), fiat_currency: 'USD', expires_in_minutes: 1440,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`JamesInvoicing ${res.status}: ${body.error ?? body.message ?? 'invoice could not be created'}`);
  const provider = { invoice_id: body.invoice?.invoice_id, invoice_number: body.invoice?.invoice_number, pay_url: body.pay_url, expires_at: body.invoice?.expires_at };
  const { data: saved, error: sErr } = await admin.rpc('st_billing_save_invoice', { p_actor: actor, p_next: next, p_provider: provider, p_ip: ip, p_ua: ua });
  if (sErr) throw new Error(sErr.message);
  // the client also sees the invoice in their account
  await admin.from('notifications').insert({
    user_id: next.user_id, audience: 'one', kind: 'payment', title: `Your SocialTush invoice: ${next.plan_name}`,
    body: `Your invoice for ${next.plan_name} (${String(next.period_start).slice(0, 10)} to ${String(next.period_end ?? '').slice(0, 10)}) is ready: $${Number(next.amount).toFixed(2)}.\n\nPay with crypto or card here: ${provider.pay_url}\n\nThe payment link is valid for 24 hours. A new link is sent if it expires before you pay.`,
    created_by: actor,
  });
  return { reused: false, ...saved };
}

const STATUS_FOR_EVENT: Record<string, string> = {
  'payment.detected': 'detected', 'payment.confirming': 'detected', 'payment.underpaid': 'underpaid',
  'payment.expired': 'expired', 'payment.cancelled': 'cancelled', 'payment.failed': 'failed', 'payment.refunded': 'refunded',
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const raw = await req.text();
  const sig = req.headers.get('x-jamesinvoicing-signature');

  // ------------------------------------------------------------ signed webhook
  if (sig) {
    const { data: cfg } = await admin.from('billing_config').select('value').eq('key', 'webhook_secret').maybeSingle();
    if (!cfg?.value) return json({ error: 'Webhook not configured' }, 503);
    if (!safeEqual(await hmacHex(cfg.value, raw), sig.trim().replace(/^sha256=/i, ''))) return json({ error: 'Invalid signature' }, 401);
    let ev: Record<string, any>;
    try { ev = JSON.parse(raw); } catch { return json({ error: 'Invalid body' }, 400); }
    const ts = Number(req.headers.get('x-jamesinvoicing-timestamp') ?? ev.timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 3600) return json({ error: 'Stale event' }, 400);
    const eventId = String(ev.event_id ?? req.headers.get('x-jamesinvoicing-event-id') ?? '');
    const type = String(ev.event_type ?? '');
    const orderId = ev.platform_order_id ? String(ev.platform_order_id) : null;
    if (!eventId) return json({ error: 'Missing event id' }, 400);
    const { error: dup } = await admin.from('billing_events').insert({ event_id: eventId, event_type: type, order_id: orderId, payload: ev });
    if (dup) return json({ ok: true, duplicate: true });          // already processed

    let result = 'ignored';
    try {
      if (type === 'webhook.verification') {
        await admin.from('billing_config').upsert({ key: 'webhook_verified_at', value: new Date().toISOString(), updated_at: new Date().toISOString() });
        result = 'verified';
      } else if (orderId && orderId.startsWith('ST-')) {
        if (type === 'payment.confirmed' || type === 'payment.overpaid') {
          // never trust the event alone: confirm the state with JamesInvoicing
          const r = await fetch(`${JI}/orders/${encodeURIComponent(orderId)}`, { headers: jiHeaders() });
          const body = await r.json().catch(() => ({}));
          const state = String(body.order?.payment_status ?? '');
          if (!r.ok || !['PAID', 'OVERPAID'].includes(state)) { result = `not confirmed by API (${r.status} ${state})`; }
          else {
            const { data, error } = await admin.rpc('st_billing_paid', { p_order_id: orderId, p_provider_invoice: String(body.order?.invoice_id ?? ev.invoice_id ?? ''), p_event: eventId });
            if (error) throw new Error(error.message);
            result = data?.already_paid ? 'already paid' : 'payment recorded';
            if (!data?.already_paid) await portalDocs();
            if (!data?.already_paid && data?.kind === 'portal') await deliverPortalEmails();
            if (!data?.already_paid && data?.kind === 'consultation') {
              const amt = `$${Number(data.amount).toFixed(2)}`;
              await mail(String(data.email), `Payment received: SocialTush consultation ${data.booking ?? ''}`,
                `Thank you. We received your ${amt} payment for consultation ${data.booking ?? ''}.\n\nYour booking is confirmed. We will email you shortly to confirm the exact time, or suggest the nearest available slot.\n\nQuestions? Reply to this email or call +254 727 424 569.`);
              await mail(SUPPORT, `[Paid] Consultation ${data.booking ?? ''} — ${amt}`,
                `A consultation booking has been paid through JamesInvoicing.\n\nBooking: ${data.booking ?? '—'}\nClient: ${data.email}\nAmount: ${amt}\nJamesInvoicing invoice: ${data.invoice_number ?? '—'}\n\nThe payment is recorded in the Control Centre (Payments) and the booking is marked confirmed.`);
            }
          }
        } else if (STATUS_FOR_EVENT[type]) {
          const { error } = await admin.rpc('st_billing_status', { p_order_id: orderId, p_status: STATUS_FOR_EVENT[type], p_event: eventId });
          if (error) throw new Error(error.message);
          result = 'status ' + STATUS_FOR_EVENT[type];
        }
      }
    } catch (e) {
      result = 'error: ' + String(e).slice(0, 300);
      // let JamesInvoicing retry: forget this event so the retry is processed
      await admin.from('billing_events').delete().eq('event_id', eventId);
      console.error('billing webhook', eventId, result);
      return json({ error: 'Processing failed' }, 500);
    }
    await admin.from('billing_events').update({ result }).eq('event_id', eventId);
    return json({ ok: true, result });
  }

  // ------------------------------------------------------------ scheduled renewal invoices
  let b: Record<string, unknown> = {};
  try { b = JSON.parse(raw || '{}'); } catch { /* empty */ }
  if (b.action === 'run') {
    await portalDocs();   // safety net: any receipt PDF not made yet
    if (!JI_KEY) return json({ ok: false, error: 'JAMESINVOICING_API_KEY is not set' });
    const { data: due, error } = await admin.rpc('st_billing_due', { p_limit: 20 });
    if (error) return json({ ok: false, error: error.message }, 500);
    const out: unknown[] = [];
    for (const id of (due ?? []) as string[]) {
      try { const r = await createInvoice(id, null, null, 'billing-cron'); out.push({ id, ok: true, reused: r.reused }); }
      catch (e) { out.push({ id, ok: false, error: String(e).slice(0, 200) }); console.error('auto invoice', id, String(e)); }
    }
    return json({ ok: true, processed: out.length, results: out });
  }
  if (b.action === 'ping') return json({ ok: true, service: 'billing', configured: !!JI_KEY });
  return json({ error: 'Unknown request' }, 400);
});

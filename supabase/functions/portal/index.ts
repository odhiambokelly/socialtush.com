// SocialTush: portal Edge Function (client portal + superadmin business operations)
//
// One endpoint for the client dashboard (/portal/) and the business sections of the Control Centre (/admin/).
//  * Every request carries the signed-in user's access token. The function verifies it with Supabase Auth,
//    then calls st_portal_* database functions with the caller's OWN user id (client actions) or, for "admin.*"
//    actions, only after loading the caller's role from public.admin_roles. The browser never chooses whose data it gets.
//  * Payments are never marked paid from the browser: invoices become paid only through the signed JamesInvoicing
//    webhook (billing function, re-checked against the JamesInvoicing API) or a manual payment recorded by an administrator.
//  * Uploads: 5 MB max, PDF and images only, checked by the real file content (magic bytes), PDFs with scripts or
//    embedded files refused, stored in the private "portal" bucket. Downloads are 60-second signed links after an
//    ownership check, and every download is recorded.
//
// Secrets: HTSEND_API_KEY, FROM_EMAIL, JAMESINVOICING_API_KEY (already set), optional ALLOWED_ORIGINS.
// Deploy with "Verify JWT" OFF: the function verifies the token itself.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const HTSEND_KEY = Deno.env.get('HTSEND_API_KEY') ?? '';
const FROM = Deno.env.get('FROM_EMAIL') ?? 'support@socialtush.com';
const JI_KEY = Deno.env.get('JAMESINVOICING_API_KEY') ?? '';
const JI_BASE = 'https://jamesinvoicing.com/api/public/v1';
const SITE = 'https://socialtush.com';
const LOGO = 'https://socialtush.com/assets/images/400_640c7883f383c.png';
const BUCKET = 'portal';
const MAX_BYTES = 5 * 1024 * 1024;
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://socialtush.com,https://www.socialtush.com,http://localhost:8765')
  .split(',').map((s) => s.trim()).filter(Boolean);

const admin = createClient(SB_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

class HttpError extends Error { constructor(public status: number, message: string, public code = '') { super(message); } }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function uuid(v: unknown, what = 'id') { if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(400, `Invalid ${what}.`); return v; }
function optUuid(v: unknown) { return v == null || v === '' ? null : uuid(v); }
function date(v: unknown) { if (v == null || v === '') return null; const d = new Date(String(v)); if (isNaN(+d)) throw new HttpError(400, 'Invalid date.'); return d.toISOString(); }
function oneOf<T extends string>(v: unknown, list: readonly T[], what: string): T { if (!list.includes(v as T)) throw new HttpError(400, `Invalid ${what}.`); return v as T; }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '600', 'Vary': 'Origin',
  };
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    const code = (error as { code?: string }).code ?? '';
    const status = code === 'P0002' ? 404 : code === '42501' ? 403 : code === '23505' ? 409 : code.startsWith('22') || code === 'P0001' || code === '23514' || code === '23502' ? 400 : 500;
    if (status === 500) console.error(fn, error);
    let msg = error.message;
    if (code === '23514') msg = 'Some details are too long or not valid. Please check the form.';
    throw new HttpError(status, status === 500 ? 'The server could not complete this action. Please try again.' : msg, code);
  }
  return data as T;
}

const hits = new Map<string, number[]>();
function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now(); const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new HttpError(429, 'Too many requests. Please wait a moment.');
  list.push(now); hits.set(key, list);
}

async function verifyPassword(email: string, password: unknown) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 200) return false;
  const res = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  await res.body?.cancel();
  return res.ok;
}

// ---------------------------------------------------------------- email (queued notifications are delivered after the action)
function emailHtml(title: string, name: string, body: string, link: string | null) {
  const paras = esc(body).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;">${p.replace(/\n/g, '<br>')}</p>`).join('');
  const href = link && link.startsWith('/') ? SITE + link : SITE + '/portal/';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f2f4f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
<tr><td align="center" style="background:#053f3e;padding:24px;"><img src="${LOGO}" width="64" height="64" alt="SocialTush" style="display:block;border:0;width:64px;height:64px;border-radius:50%;background:#fff;">
<div style="color:#fff;font-size:18px;font-weight:bold;margin-top:8px;">SocialTush</div></td></tr>
<tr><td style="height:4px;background:#0b7f7c;line-height:4px;font-size:0;">&nbsp;</td></tr>
<tr><td style="padding:30px 32px;"><h1 style="margin:0 0 14px;font-size:21px;color:#14201f;">${esc(title)}</h1>
${name ? `<p style="margin:0 0 14px;font-size:15px;">Hi ${esc(name.split(' ')[0])},</p>` : ''}${paras}
<p style="margin:18px 0 0;"><a href="${esc(href)}" style="display:inline-block;background:#0b7f7c;color:#fff;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:8px;">Open in my dashboard</a></p></td></tr>
<tr><td align="center" style="padding:20px 32px;background:#0e1716;color:#a9b8b5;font-size:12px;line-height:1.7;">SocialTush &middot; A brand of Kokombo Fast, Homa Bay, Kenya<br>
<a href="mailto:support@socialtush.com" style="color:#f9d51c;text-decoration:none;">support@socialtush.com</a> &middot; <a href="tel:+254727424569" style="color:#f9d51c;text-decoration:none;">+254-727424569</a></td></tr>
</table></td></tr></table></body></html>`;
}
async function deliverPending() {
  if (!HTSEND_KEY) return;
  const { data } = await admin.rpc('st_portal_pending_emails', { p_users: null });
  for (const n of (data ?? []) as { id: string; title: string; body: string; link: string | null; email: string; full_name: string | null }[]) {
    let ok = false, err = '';
    try {
      const res = await fetch('https://htsend.com/api/public/v1/send', {
        method: 'POST', headers: { Authorization: `Bearer ${HTSEND_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, from_name: 'SocialTush', to: [n.email], subject: n.title, html: emailHtml(n.title, n.full_name ?? '', n.body, n.link) }),
      });
      ok = res.ok; if (!ok) err = `HTsend ${res.status}: ${(await res.text()).slice(0, 150)}`; else await res.body?.cancel();
    } catch (e) { err = String(e).slice(0, 200); }
    await admin.rpc('st_portal_email_result', { p_id: n.id, p_ok: ok, p_error: err || null });
  }
}
function background(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error('background', String(e)));
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(safe);
}

// ---------------------------------------------------------------- files
function sniff(b: Uint8Array): { mime: string; ext: string } | null {
  const s = (o: number, sig: number[]) => sig.every((x, i) => b[o + i] === x);
  if (s(0, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf' };
  if (s(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  if (s(0, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (s(0, [0x47, 0x49, 0x46, 0x38]) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return { mime: 'image/gif', ext: 'gif' };
  if (s(0, [0x52, 0x49, 0x46, 0x46]) && s(8, [0x57, 0x45, 0x42, 0x50])) return { mime: 'image/webp', ext: 'webp' };
  return null;
}
function unsafePdf(b: Uint8Array) {
  // PDFs that can run code or carry hidden files are refused
  const text = new TextDecoder('latin1').decode(b);
  return /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction\s*<<[^>]*\/S\s*\/JavaScript|RichMedia|XFA)\b/.test(text);
}
function cleanName(n: string, ext: string) {
  const base = n.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[^\w\- .()]+/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+/, '').trim().slice(0, 120) || 'file';
  return `${base}.${ext}`;
}
async function sha256(b: Uint8Array) {
  const h = await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function storeFile(form: FormData, actor: string, isAdmin: boolean) {
  const file = form.get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'Choose a file.');
  if (file.size <= 0) throw new HttpError(400, 'The file is empty.');
  if (file.size > MAX_BYTES) throw new HttpError(413, 'Files can be up to 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) throw new HttpError(413, 'Files can be up to 5 MB.');
  const kind = sniff(bytes);
  if (!kind) throw new HttpError(415, 'Only PDF documents and images (PNG, JPG, WEBP, GIF) can be uploaded.');
  if (kind.mime === 'application/pdf' && unsafePdf(bytes)) throw new HttpError(415, 'This PDF contains scripts or embedded files and cannot be uploaded. Export it again as a plain PDF.');
  const scope = oneOf(String(form.get('scope') ?? ''), ['request', 'ticket', 'deliverable', 'revision'] as const, 'scope');
  if (scope === 'deliverable' && !isAdmin) throw new HttpError(403, 'Only SocialTush can upload deliverables.');
  const ids = {
    request_id: optUuid(form.get('request_id')), ticket_id: optUuid(form.get('ticket_id')), deliverable_id: optUuid(form.get('deliverable_id')),
    revision_id: optUuid(form.get('revision_id')), message_id: form.get('message_id') ? String(Number(form.get('message_id'))) : null,
  };
  const path = `${scope}/${crypto.randomUUID()}.${kind.ext}`;
  const { error: upErr } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (upErr) { console.error('upload', upErr); throw new HttpError(500, 'The file could not be stored. Please try again.'); }
  try {
    return await rpc<Record<string, unknown>>('st_portal_file_add', {
      p_actor: actor, p_is_admin: isAdmin,
      p_data: { scope, ...ids, storage_path: path, file_name: cleanName(file.name || 'file', kind.ext), mime: kind.mime, size_bytes: bytes.byteLength, sha256: await sha256(bytes) },
    });
  } catch (e) {
    await admin.storage.from(BUCKET).remove([path]);
    throw e;
  }
}
async function signedDownload(user: string, isAdmin: boolean, fileId: string, ip: string | null, ua: string) {
  const f = await rpc<{ storage_path: string; file_name: string; mime: string }>('st_portal_file_access', { p_user: user, p_is_admin: isAdmin, p_id: fileId, p_ip: ip, p_ua: ua });
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(f.storage_path, 60, { download: f.file_name });
  if (error || !data) throw new HttpError(500, 'The download link could not be created.');
  return { url: data.signedUrl, file_name: f.file_name, mime: f.mime, expires_in: 60 };
}

// ---------------------------------------------------------------- PDF invoices and receipts
async function invoicePdf(d: Record<string, any>, receipt: boolean) {
  const i = d.invoice, c = d.client ?? {};
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${receipt ? 'Receipt' : 'Invoice'} ${i.number}`); pdf.setAuthor('SocialTush'); pdf.setCreator('SocialTush');
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]); let y = 800;
  const teal = rgb(0.02, 0.25, 0.24), grey = rgb(0.38, 0.45, 0.44), ink = rgb(0.08, 0.13, 0.12);
  const clean = (t: unknown) => String(t ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
  const text = (t: unknown, x: number, yy: number, size = 10, f = font, color = ink) => page.drawText(clean(t), { x, y: yy, size, font: f, color });
  const right = (t: unknown, xr: number, yy: number, size = 10, f = font) => { const s = clean(t); page.drawText(s, { x: xr - f.widthOfTextAtSize(s, size), y: yy, size, font: f, color: ink }); };
  const money = (n: unknown) => `$${Number(n ?? 0).toFixed(2)}`;
  const day = (v: unknown) => (v ? new Date(String(v)).toISOString().slice(0, 10) : '-');
  const wrap = (t: string, max: number, size = 10) => {
    const words = clean(t).split(/\s+/); const lines: string[] = []; let cur = '';
    for (const w of words) { const nx = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(nx, size) > max && cur) { lines.push(cur); cur = w; } else cur = nx; }
    if (cur) lines.push(cur); return lines;
  };
  page.drawRectangle({ x: 0, y: 772, width: 595, height: 70, color: teal });
  page.drawText('SocialTush', { x: 40, y: 802, size: 22, font: bold, color: rgb(1, 1, 1) });
  page.drawText('A brand of Kokombo Fast, Homa Bay, Kenya  |  support@socialtush.com  |  +254 727 424 569', { x: 40, y: 784, size: 8.5, font, color: rgb(0.85, 0.92, 0.9) });
  y = 740;
  text(receipt ? 'RECEIPT' : 'INVOICE', 40, y, 18, bold, teal);
  right(i.number, 555, y, 12, bold);
  y -= 22;
  const meta: [string, string][] = receipt
    ? [['Invoice', i.number], ['Paid on', day(i.paid_at)], ['Status', String(i.status).replace('_', ' ')]]
    : [['Issued', day(i.issued_at)], ['Due', day(i.due_date)], ['Status', String(i.status).replace('_', ' ')]];
  for (const [k, v] of meta) { text(k, 380, y, 9, font, grey); right(v, 555, y, 9.5, bold); y -= 15; }
  let by = 718;
  text('BILL TO', 40, by, 8.5, bold, grey); by -= 15;
  for (const line of [c.full_name, c.company, c.email, c.phone, c.country].filter(Boolean)) { text(line, 40, by, 10); by -= 14; }
  y = Math.min(y, by) - 18;
  page.drawRectangle({ x: 40, y: y - 6, width: 515, height: 22, color: rgb(0.93, 0.96, 0.95) });
  text('Description', 48, y, 9, bold); right('Qty', 390, y, 9, bold); right('Unit price', 470, y, 9, bold); right('Amount', 548, y, 9, bold);
  y -= 24;
  for (const it of (i.items ?? []) as { description: string; qty: number; unit_price: number; amount: number }[]) {
    const lines = wrap(it.description, 300);
    if (y - lines.length * 13 < 120) { page = pdf.addPage([595, 842]); y = 790; }
    lines.forEach((l, k) => text(l, 48, y - k * 13, 10));
    right(String(it.qty), 390, y, 10); right(money(it.unit_price), 470, y, 10); right(money(it.amount), 548, y, 10);
    y -= lines.length * 13 + 8;
    page.drawLine({ start: { x: 40, y: y + 12 }, end: { x: 555, y: y + 12 }, thickness: 0.5, color: rgb(0.88, 0.91, 0.9) });
  }
  y -= 8;
  const totals: [string, string, boolean][] = [['Subtotal', money(i.subtotal), false]];
  if (Number(i.discount) > 0) totals.push(['Discount', '-' + money(i.discount), false]);
  totals.push(['Total (USD)', money(i.total), true]);
  if (Number(i.credit_total) > 0) totals.push(['Credit notes', '-' + money(i.credit_total), false]);
  if (Number(i.amount_paid) > 0) totals.push(['Paid', '-' + money(i.amount_paid), false]);
  if (Number(i.refund_total) > 0) totals.push(['Refunded', money(i.refund_total), false]);
  totals.push([receipt ? 'Balance' : 'Amount due', money(i.balance), true]);
  for (const [k, v, b] of totals) { text(k, 380, y, 10, b ? bold : font, b ? ink : grey); right(v, 548, y, 10, b ? bold : font); y -= 16; }
  const pays = (d.payments ?? []) as { amount: number; method: string; reference: string; paid_at: string; status: string }[];
  if (pays.length) {
    y -= 12; text('PAYMENTS', 40, y, 8.5, bold, grey); y -= 15;
    for (const p of pays) { text(`${day(p.paid_at)}   ${p.method === 'jamesinvoicing' ? 'Crypto / card (JamesInvoicing)' : p.method}   ref ${p.reference}${p.status === 'refunded' ? '   (refunded)' : ''}`, 40, y, 9); right(money(p.amount), 548, y, 9); y -= 13; }
  }
  if (i.notes) { y -= 14; text('NOTES', 40, y, 8.5, bold, grey); y -= 14; for (const l of wrap(String(i.notes), 510, 9)) { text(l, 40, y, 9); y -= 12; } }
  page.drawText(receipt ? 'Thank you for your payment.' : 'Pay online with crypto or card from your SocialTush dashboard: socialtush.com/portal', { x: 40, y: 50, size: 9, font, color: grey });
  return await pdf.save();
}
function b64(bytes: Uint8Array) {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------------------------------------------------------------- official documents: PAYMENT RECEIPT and SERVICE COMPLETION RECEIPT
// Two different documents, rendered as two independent PDFs, numbered, stored and downloaded separately.
const CO = { name: 'SOCIALTUSH', legal: 'SocialTush, a brand of Kokombo Fast', address: '20 Nyangweso, Homa Bay 40311, Kenya', email: 'support@socialtush.com', phone: '+254 727 424 569', web: 'socialtush.com' };
let logoBytes: Uint8Array | null = null;
async function logo() {
  if (logoBytes) return logoBytes;
  try { const r = await fetch(LOGO); if (r.ok) logoBytes = new Uint8Array(await r.arrayBuffer()); } catch { /* the name is printed anyway */ }
  return logoBytes;
}
const METHOD_LABEL: Record<string, string> = { mpesa: 'M-Pesa', paypal: 'PayPal', bank: 'Bank transfer', card: 'Card', cash: 'Cash', other: 'Other', jamesinvoicing: 'Crypto / card via JamesInvoicing' };
type Doc = { pdf: PDFDocument; page: ReturnType<PDFDocument['addPage']>; y: number; font: any; bold: any };
const C_TEAL = rgb(0.02, 0.25, 0.24), C_TEAL2 = rgb(0.04, 0.5, 0.49), C_INK = rgb(0.08, 0.13, 0.12), C_GREY = rgb(0.4, 0.47, 0.46), C_LINE = rgb(0.87, 0.91, 0.9), C_SOFT = rgb(0.95, 0.97, 0.96), C_GOLD = rgb(0.98, 0.84, 0.11), C_GREEN = rgb(0.07, 0.48, 0.27);
const txt = (t: unknown) => String(t ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2022/g, '-').replace(/[^\x20-\x7E\u00A0-\u00FF\n]/g, '');
const fmtMoney = (n: unknown, cur = 'USD') => `${cur === 'USD' ? '$' : cur + ' '}${Number(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (v: unknown, withTime = false) => {
  if (!v) return '-';
  const d = new Date(String(v).length === 10 ? String(v) + 'T12:00:00Z' : String(v));
  return d.toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', day: '2-digit', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}) }) + (withTime ? ' EAT' : '');
};
function wrapLines(d: Doc, t: string, max: number, size: number, f = d.font) {
  const out: string[] = [];
  for (const para of txt(t).split('\n')) {
    let cur = '';
    for (const w of para.split(/\s+/)) { const nx = cur ? cur + ' ' + w : w; if (f.widthOfTextAtSize(nx, size) > max && cur) { out.push(cur); cur = w; } else cur = nx; }
    out.push(cur);
  }
  return out;
}
function ensure(d: Doc, need: number) { if (d.y - need < 70) { d.page = d.pdf.addPage([595, 842]); d.y = 790; } }
function put(d: Doc, t: unknown, x: number, y: number, size = 10, f = d.font, color = C_INK) { d.page.drawText(txt(t), { x, y, size, font: f, color }); }
function putR(d: Doc, t: unknown, xr: number, y: number, size = 10, f = d.font, color = C_INK) { const s = txt(t); d.page.drawText(s, { x: xr - f.widthOfTextAtSize(s, size), y, size, font: f, color }); }
function para(d: Doc, t: string, x: number, max: number, size = 10, gap = 13.5, color = C_INK) { for (const l of wrapLines(d, t, max, size)) { ensure(d, gap); put(d, l, x, d.y, size, d.font, color); d.y -= gap; } }
function label(d: Doc, t: string, x: number, y: number) { put(d, t.toUpperCase(), x, y, 7.5, d.bold, C_GREY); }
async function header(d: Doc, title: string, number: string, stamp: string, stampColor: any) {
  d.page.drawRectangle({ x: 0, y: 742, width: 595, height: 100, color: C_TEAL });
  d.page.drawRectangle({ x: 0, y: 738, width: 595, height: 4, color: C_GOLD });
  const lb = await logo();
  let tx = 40;
  if (lb) { try { const img = await d.pdf.embedPng(lb); d.page.drawCircle({ x: 72, y: 792, size: 30, color: rgb(1, 1, 1) }); d.page.drawImage(img, { x: 46, y: 766, width: 52, height: 52 }); tx = 114; } catch { /* name only */ } }
  put(d, CO.name, tx, 800, 22, d.bold, rgb(1, 1, 1));
  put(d, CO.legal, tx, 784, 8.5, d.font, rgb(0.8, 0.9, 0.88));
  put(d, `${CO.address}  |  ${CO.phone}`, tx, 772, 8.5, d.font, rgb(0.8, 0.9, 0.88));
  put(d, `${CO.email}  |  ${CO.web}`, tx, 760, 8.5, d.font, rgb(0.8, 0.9, 0.88));
  put(d, title, 40, 704, 20, d.bold, C_TEAL);
  put(d, number, 40, 686, 11, d.bold, C_INK);
  // confirmation indicator
  const w = d.bold.widthOfTextAtSize(stamp, 13) + 34;
  d.page.drawRectangle({ x: 555 - w, y: 684, width: w, height: 30, color: stampColor, borderColor: stampColor, borderWidth: 1 });
  d.page.drawCircle({ x: 555 - w + 14, y: 699, size: 6, color: rgb(1, 1, 1) });
  put(d, stamp, 555 - w + 26, 694.5, 13, d.bold, rgb(1, 1, 1));
  d.y = 660;
}
function infoBox(d: Doc, x: number, y: number, w: number, heading: string, rows: [string, string][]) {
  const h = 26 + rows.length * 15;
  d.page.drawRectangle({ x, y: y - h, width: w, height: h, color: C_SOFT, borderColor: C_LINE, borderWidth: 0.6 });
  label(d, heading, x + 12, y - 16);
  rows.forEach(([k, v], i) => {
    const yy = y - 32 - i * 15;
    if (k) { put(d, k, x + 12, yy, 8.5, d.font, C_GREY); put(d, v, x + 96, yy, 9, d.bold, C_INK); } else put(d, v, x + 12, yy, 9.5, i === 0 ? d.bold : d.font, C_INK);
  });
  return h;
}
function signature(d: Doc, leftNote: string, name?: string | null, title?: string | null) {
  ensure(d, 72); d.y -= 22;
  d.page.drawLine({ start: { x: 330, y: d.y }, end: { x: 555, y: d.y }, thickness: 0.8, color: C_INK });
  put(d, name ? txt(name) : 'Authorized signatory', 330, d.y - 13, 9, d.bold);
  put(d, (title ? txt(title) + ', ' : '') + 'for and on behalf of SOCIALTUSH', 330, d.y - 25, 8, d.font, C_GREY);
  const lines = wrapLines(d, leftNote, 260, 8);
  lines.forEach((l, i) => put(d, l, 40, d.y - 2 - i * 11, 8, d.font, C_GREY));
  d.y -= Math.max(40, lines.length * 11 + 10);
}
function footer(d: Doc, docId: string, kind: string) {
  for (const p of d.pdf.getPages()) {
    p.drawLine({ start: { x: 40, y: 50 }, end: { x: 555, y: 50 }, thickness: 0.5, color: C_LINE });
    p.drawText(txt(`${kind} issued by SOCIALTUSH (${CO.web})  |  Document ID ${docId}  |  Questions: ${CO.email}`), { x: 40, y: 36, size: 7.5, font: d.font, color: C_GREY });
  }
}
async function newDoc(title: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title); pdf.setAuthor('SOCIALTUSH'); pdf.setCreator('SOCIALTUSH'); pdf.setProducer('SOCIALTUSH');
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  return { pdf, page: pdf.addPage([595, 842]), y: 790, font, bold } as Doc;
}
async function receiptPdf(data: Record<string, any>) {
  const r = data.doc, s = r.snapshot ?? {}, cur = r.currency || 'USD';
  const d = await newDoc(`Payment receipt ${r.number}`);
  await header(d, 'PAYMENT RECEIPT', r.number, 'PAID', C_GREEN);
  const top = d.y;
  const hl = infoBox(d, 40, top, 252, 'Received from', [['', s.client_name || s.client_email], ['', s.client_company || ''], ['Email', s.client_email || '-'], ['Phone', s.client_phone || '-']].filter((x) => x[1]) as [string, string][]);
  const hr = infoBox(d, 303, top, 252, 'Receipt details', [['Receipt no.', r.number], ['Invoice no.', s.invoice_number || '-'], ['Transaction ref.', r.reference], ['Payment method', METHOD_LABEL[r.method] ?? r.method], ['Payment date', fmtDate(r.paid_at, true)], ['Status', 'PAID']]);
  d.y = top - Math.max(hl, hr) - 22;
  if (r.replaces_id && data.original) { d.page.drawRectangle({ x: 40, y: d.y - 8, width: 515, height: 22, color: rgb(1, 0.96, 0.86) }); put(d, `Corrected receipt: replaces ${data.original.number}. Reason: ${r.replace_reason ?? ''}`, 50, d.y - 1, 8.5, d.bold, rgb(0.5, 0.33, 0)); d.y -= 30; }
  label(d, 'Paid for', 40, d.y); d.y -= 15;
  put(d, s.service || 'SocialTush services', 40, d.y, 12, d.bold); d.y -= 16;
  if (s.description && s.description !== s.service) { para(d, s.description, 40, 515, 9.5, 13, C_GREY); }
  if (s.project) { put(d, 'Project: ' + s.project, 40, d.y, 9, d.font, C_GREY); d.y -= 14; }
  d.y -= 8;
  // itemised invoice lines
  ensure(d, 60);
  d.page.drawRectangle({ x: 40, y: d.y - 7, width: 515, height: 22, color: C_TEAL });
  put(d, 'Description', 50, d.y, 9, d.bold, rgb(1, 1, 1)); putR(d, 'Qty', 380, d.y, 9, d.bold, rgb(1, 1, 1)); putR(d, 'Unit price', 465, d.y, 9, d.bold, rgb(1, 1, 1)); putR(d, 'Amount', 545, d.y, 9, d.bold, rgb(1, 1, 1));
  d.y -= 24;
  for (const it of (s.items ?? []) as any[]) {
    const lines = wrapLines(d, it.description, 300, 9.5);
    ensure(d, lines.length * 13 + 8);
    lines.forEach((l, i) => put(d, l, 50, d.y - i * 13, 9.5));
    putR(d, String(it.qty), 380, d.y, 9.5); putR(d, fmtMoney(it.unit_price, cur), 465, d.y, 9.5); putR(d, fmtMoney(it.amount, cur), 545, d.y, 9.5);
    d.y -= lines.length * 13 + 6;
    d.page.drawLine({ start: { x: 40, y: d.y + 10 }, end: { x: 555, y: d.y + 10 }, thickness: 0.5, color: C_LINE });
  }
  d.y -= 6;
  const sub = (s.items ?? []).reduce((a: number, x: any) => a + Number(x.amount || 0), 0);
  const rows: [string, string, boolean][] = [['Subtotal', fmtMoney(sub, cur), false]];
  if (Number(s.discount) > 0) rows.push(['Discount', '-' + fmtMoney(s.discount, cur), false]);
  rows.push(['Taxes', Number(s.tax) > 0 ? fmtMoney(s.tax, cur) : 'None charged', false], ['Fees', Number(s.fees) > 0 ? fmtMoney(s.fees, cur) : 'None charged', false]);
  if (s.invoice_total != null) rows.push(['Invoice total', fmtMoney(s.invoice_total, cur), true]);
  ensure(d, rows.length * 15 + 110);
  for (const [k, v, b] of rows) { put(d, k, 345, d.y, 9.5, b ? d.bold : d.font, b ? C_INK : C_GREY); putR(d, v, 545, d.y, 9.5, b ? d.bold : d.font); d.y -= 15; }
  // payment summary
  d.y -= 8;
  const boxH = r.balance_after != null ? 74 : 52;
  d.page.drawRectangle({ x: 40, y: d.y - boxH + 14, width: 515, height: boxH, color: rgb(0.89, 0.96, 0.92), borderColor: C_GREEN, borderWidth: 1 });
  put(d, 'AMOUNT RECEIVED', 56, d.y - 4, 9, d.bold, C_GREEN);
  putR(d, fmtMoney(r.amount, cur) + ' ' + cur, 540, d.y - 10, 20, d.bold, C_GREEN);
  put(d, `${METHOD_LABEL[r.method] ?? r.method}  |  ref ${r.reference}  |  ${fmtDate(r.paid_at)}`, 56, d.y - 20, 8.5, d.font, C_INK);
  if (r.balance_after != null) {
    put(d, Number(r.balance_after) > 0 ? 'Remaining balance on invoice ' + (s.invoice_number || '') : 'Invoice ' + (s.invoice_number || '') + ' is paid in full', 56, d.y - 44, 9.5, d.bold, C_INK);
    putR(d, fmtMoney(r.balance_after, cur), 540, d.y - 44, 11, d.bold, Number(r.balance_after) > 0 ? rgb(0.7, 0.25, 0.05) : C_GREEN);
  }
  d.y -= boxH + 10;
  if (Number(data.refunded) > 0) { put(d, `Note: ${fmtMoney(data.refunded, cur)} of this payment was later refunded to the client (recorded separately).`, 40, d.y, 8.5, d.bold, rgb(0.5, 0.33, 0)); d.y -= 16; }
  signature(d, `SOCIALTUSH confirms receipt of ${fmtMoney(r.amount, cur)} ${cur} from ${s.client_name || s.client_email} for the service described above. This is a payment receipt, not a certificate of completed work.`);
  footer(d, r.id, 'Payment receipt');
  return await d.pdf.save();
}
async function completionPdf(data: Record<string, any>) {
  const c = data.doc, s = c.snapshot ?? {};
  const d = await newDoc(`Service completion receipt ${c.number}`);
  await header(d, 'SERVICE COMPLETION RECEIPT', c.number, 'COMPLETED', C_TEAL2);
  const top = d.y;
  const hl = infoBox(d, 40, top, 252, 'Client', [['', s.client_name || s.client_email], ['', s.client_company || ''], ['Email', s.client_email || '-'], ['Phone', s.client_phone || '-']].filter((x) => x[1]) as [string, string][]);
  const hr = infoBox(d, 303, top, 252, 'References', [['Completion ref.', c.number], ['Invoice no.', s.invoice_number || '-'], ['Payment receipt', s.receipt_number || '-'], ['Project ref.', s.project_ref || '-'], ['Issued', fmtDate(c.issued_at)]]);
  d.y = top - Math.max(hl, hr) - 22;
  if (c.replaces_id && data.original) { d.page.drawRectangle({ x: 40, y: d.y - 8, width: 515, height: 22, color: rgb(1, 0.96, 0.86) }); put(d, `Corrected document: replaces ${data.original.number}. Reason: ${c.replace_reason ?? ''}`, 50, d.y - 1, 8.5, d.bold, rgb(0.5, 0.33, 0)); d.y -= 30; }
  label(d, 'Service delivered', 40, d.y); d.y -= 15; put(d, c.service, 40, d.y, 13, d.bold); d.y -= 22;
  // key facts row
  const facts: [string, string][] = [['Service commenced', fmtDate(c.commenced_on)], ['Service completed', fmtDate(c.completed_on)], ['Delivery status', c.delivery_status], ['Client acceptance', c.acceptance || 'Not recorded']];
  const fw = 515 / 4;
  d.page.drawRectangle({ x: 40, y: d.y - 50, width: 515, height: 58, color: C_SOFT, borderColor: C_LINE, borderWidth: 0.6 });
  facts.forEach(([k, v], i) => { label(d, k, 50 + i * fw, d.y - 8); wrapLines(d, v, fw - 18, 8.5, d.bold).slice(0, 3).forEach((l, j) => put(d, l, 50 + i * fw, d.y - 22 - j * 10, 8.5, d.bold)); });
  d.y -= 72;
  label(d, 'Description of completed work', 40, d.y); d.y -= 15; para(d, c.description, 40, 515, 9.5, 13.5); d.y -= 8;
  if (c.deliverables) { ensure(d, 40); label(d, 'Agreed deliverables', 40, d.y); d.y -= 15; para(d, c.deliverables, 40, 515, 9.5, 13.5); d.y -= 8; }
  if (c.notes) { ensure(d, 40); label(d, 'Completion notes', 40, d.y); d.y -= 15; para(d, c.notes, 40, 515, 9.5, 13.5); d.y -= 8; }
  ensure(d, 70);
  d.page.drawRectangle({ x: 40, y: d.y - 34, width: 515, height: 44, color: rgb(0.89, 0.96, 0.95), borderColor: C_TEAL2, borderWidth: 1 });
  wrapLines(d, `SOCIALTUSH confirms that the service described above has been completed and delivered to ${s.client_name || s.client_email} on ${fmtDate(c.completed_on)}.`, 490, 10, d.bold)
    .forEach((l, i) => put(d, l, 52, d.y - 8 - i * 13, 10, d.bold, C_TEAL));
  d.y -= 50;
  signature(d, 'This document certifies completion and delivery of the work. It is not a payment receipt: payments are confirmed by separate payment receipts.', c.signatory_name, c.signatory_title);
  footer(d, c.id, 'Service completion receipt');
  return await d.pdf.save();
}
// renders + stores a document's PDF, then emails it once (with the PDF attached)
async function renderDoc(type: 'receipt' | 'completion', id: string, actor: string | null, action: 'generated' | 'regenerated') {
  const data = await rpc<Record<string, any>>('st_doc_render_data', { p_type: type, p_id: id });
  const bytes = type === 'receipt' ? await receiptPdf(data) : await completionPdf(data);
  const path = `documents/${type === 'receipt' ? 'receipts' : 'completions'}/${crypto.randomUUID()}.pdf`;
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false });
  if (error) { console.error('doc upload', error); throw new HttpError(500, 'The PDF could not be stored.'); }
  await rpc('st_doc_saved', { p_type: type, p_id: id, p_path: path, p_sha: await sha256(bytes), p_actor: actor, p_action: action });
  await emailDoc(type, id, bytes);
  return { pdf_size: bytes.byteLength };
}
async function emailDoc(type: 'receipt' | 'completion', id: string, bytes: Uint8Array) {
  const t = await rpc<Record<string, any> | null>('st_doc_email_target', { p_type: type, p_id: id });
  if (!t || !t.email || !HTSEND_KEY) return;
  const subject = type === 'receipt' ? `Payment receipt ${t.number}: ${fmtMoney(t.amount, t.currency)} received` : `Service completion receipt ${t.number}`;
  const body = type === 'receipt'
    ? `Thank you for your payment. We received ${fmtMoney(t.amount, t.currency)} ${t.currency}${t.invoice ? ' for invoice ' + t.invoice : ''} (${t.service}).\n\nYour official payment receipt ${t.number} is attached as a PDF. ${t.balance != null ? (Number(t.balance) > 0 ? 'Remaining balance on the invoice: ' + fmtMoney(t.balance, t.currency) + '.' : 'The invoice is now paid in full.') : ''}\n\nYou can download all your receipts at any time from My documents in your SocialTush dashboard.`
    : `SocialTush has completed and delivered "${t.service}"${t.project ? ' (project ' + t.project + ')' : ''}.\n\nYour service completion receipt ${t.number} is attached as a PDF. It is also available under My documents in your SocialTush dashboard.`;
  let ok = false, err = '';
  try {
    const res = await fetch('https://htsend.com/api/public/v1/send', {
      method: 'POST', headers: { Authorization: `Bearer ${HTSEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, from_name: 'SocialTush', to: [t.email], subject, html: emailHtml(subject, t.name ?? '', body, '/portal/#/documents'), attachments: [{ name: `${t.number}.pdf`, type: 'application/pdf', content: b64(bytes) }] }),
    });
    ok = res.ok; if (!ok) err = `HTsend ${res.status}: ${(await res.text()).slice(0, 150)}`; else await res.body?.cancel();
  } catch (e) { err = String(e).slice(0, 200); }
  await rpc('st_doc_emailed', { p_type: type, p_id: id, p_ok: ok, p_error: err || null });
}
// makes the PDF for every new receipt / newly issued completion document (called after payments, by the billing webhook and hourly)
async function processDocs() {
  const pend = await rpc<{ receipts: string[]; completions: string[] }>('st_docs_pending', {});
  let made = 0;
  for (const id of pend.receipts ?? []) { try { await renderDoc('receipt', id, null, 'generated'); made++; } catch (e) { console.error('receipt pdf', id, String(e)); } }
  for (const id of pend.completions ?? []) { try { await renderDoc('completion', id, null, 'generated'); made++; } catch (e) { console.error('completion pdf', id, String(e)); } }
  return made;
}
async function docDownload(user: string, isAdmin: boolean, type: string, id: string, ip: string | null) {
  const f = await rpc<{ storage_path: string; file_name: string }>('st_doc_access', { p_user: user, p_is_admin: isAdmin, p_type: oneOf(type, ['receipt', 'completion'] as const, 'document type'), p_id: id, p_ip: ip });
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(f.storage_path, 60, { download: f.file_name });
  if (error || !data) throw new HttpError(500, 'The download link could not be created.');
  return { url: data.signedUrl, file_name: f.file_name, expires_in: 60 };
}

// ---------------------------------------------------------------- JamesInvoicing checkout for a portal invoice
async function checkout(user: string, invoiceId: string) {
  const prep = await rpc<Record<string, any>>('st_portal_checkout_prepare', { p_user: user, p_id: invoiceId });
  const withCard = (u: string) => ({ pay_url: u, card_url: u + (u.includes('?') ? '&' : '?') + 'method=card' });
  if (prep.open) return { ...withCard(prep.open.pay_url), expires_at: prep.open.expires_at, reused: true, amount: prep.amount };
  if (!JI_KEY) throw new HttpError(503, 'Online payment is not available right now. Please contact support@socialtush.com.');
  const res = await fetch(`${JI_BASE}/integration/orders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${JI_KEY}`, 'Content-Type': 'application/json', 'X-JI-Platform': 'custom', 'X-JI-Site-Url': SITE, 'X-JI-Integration-Label': 'SocialTush client invoices', 'Idempotency-Key': prep.order_id },
    body: JSON.stringify({
      platform_order_id: prep.order_id, platform_order_number: prep.number, platform_product_id: prep.invoice_id, platform_product_name: `SocialTush invoice ${prep.number}`,
      customer_id: prep.user_id, customer_email: prep.email, customer_name: prep.name ?? '', description: `SocialTush invoice ${prep.number}`,
      fiat_amount: Number(prep.amount), fiat_currency: 'USD', expires_in_minutes: 1440,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.pay_url) { console.error('JI order', res.status, JSON.stringify(body).slice(0, 300)); throw new HttpError(502, 'The payment page could not be created. Please try again in a few minutes.'); }
  const saved = await rpc<{ pay_url: string; expires_at: string }>('st_portal_checkout_save', {
    p_user: user, p_id: invoiceId, p_order_id: prep.order_id, p_amount: prep.amount,
    p_provider: { invoice_id: body.invoice?.invoice_id, invoice_number: body.invoice?.invoice_number, pay_url: body.pay_url, expires_at: body.invoice?.expires_at },
  });
  return { ...withCard(saved.pay_url), expires_at: saved.expires_at, reused: false, amount: prep.amount };
}

// ---------------------------------------------------------------- public payment links (/pay/<service>), no login needed
// Step 1 emails a 6-digit code (only a keyed hash is stored). Step 2 checks it, creates or reuses the client's account with a
// confirmed email, places the order (st_portal_buy) and returns the JamesInvoicing payment links for card or crypto.
const EMAIL_RE = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
async function codeHash(id: string, code: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`st-checkout:${SERVICE_KEY}:${id}:${code}`));
  return Array.from(new Uint8Array(d)).map((x) => x.toString(16).padStart(2, '0')).join('');
}
function codeEmail(name: string, code: string, service: string, price: number) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your SocialTush code</title></head>
<body style="margin:0;padding:0;background:#f2f4f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
<tr><td align="center" style="background:#053f3e;padding:22px;"><img src="${LOGO}" width="56" height="56" alt="SocialTush" style="display:block;border:0;width:56px;height:56px;border-radius:50%;background:#fff;"></td></tr>
<tr><td style="height:4px;background:#c9a24a;line-height:4px;font-size:0;">&nbsp;</td></tr>
<tr><td style="padding:30px 32px;"><p style="margin:0 0 14px;font-size:15px;">Hi ${esc(name.split(' ')[0])},</p>
<p style="margin:0 0 18px;font-size:15px;line-height:1.6;">Use this code to confirm your email and continue to payment for <b>${esc(service)}</b> ($${Number(price).toFixed(2)}).</p>
<p style="margin:0 0 18px;text-align:center;"><span style="display:inline-block;font-size:32px;letter-spacing:8px;font-weight:bold;color:#071c1b;background:#fbf8f1;border:1px solid #ece3cc;border-radius:10px;padding:14px 22px;">${code}</span></p>
<p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:#4b5563;">The code is valid for 15 minutes. If you did not ask for it, you can ignore this email.</p></td></tr>
<tr><td align="center" style="padding:18px 32px;background:#0e1716;color:#a9b8b5;font-size:12px;line-height:1.7;">SocialTush &middot; <a href="mailto:support@socialtush.com" style="color:#f9d51c;text-decoration:none;">support@socialtush.com</a></td></tr>
</table></td></tr></table></body></html>`;
}
async function publicCheckout(b: Record<string, any>, ip: string | null, ua: string) {
  const who = ip ?? 'unknown';
  if (b.action === 'checkout.start') {
    rateLimit('cs:' + who, 8, 10 * 60_000);
    const slug = str(b.service, 80), name = str(b.name, 100).replace(/\s+/g, ' '), email = str(b.email, 254).toLowerCase();
    if (!/^[a-z0-9-]{2,80}$/.test(slug)) throw new HttpError(400, 'That service is not available.');
    if (name.length < 2) throw new HttpError(400, 'Please enter your full name.');
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address.');
    const id = crypto.randomUUID();
    if (str(b.website, 200)) return { id, sent: true };          // hidden field filled in: a bot, so nothing is sent
    rateLimit('ce:' + email, 4, 10 * 60_000);
    if (!HTSEND_KEY) throw new HttpError(503, 'Online payment is not available right now. Please contact support@socialtush.com.');
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const r = await rpc<{ service: string; price: number }>('st_checkout_start', { p_id: id, p_slug: slug, p_name: name, p_email: email, p_code_hash: await codeHash(id, code), p_ip: ip, p_ua: ua });
    const res = await fetch('https://htsend.com/api/public/v1/send', {
      method: 'POST', headers: { Authorization: `Bearer ${HTSEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, from_name: 'SocialTush', to: [email], subject: `${code} is your SocialTush code`, html: codeEmail(name, code, r.service, r.price) }),
    }).catch(() => null);
    if (!res || !res.ok) { console.error('code email', res?.status, res ? (await res.text()).slice(0, 200) : 'network'); throw new HttpError(502, 'We could not send the code email. Please check the address or try again.'); }
    await res.body?.cancel();
    return { id, sent: true };
  }
  // checkout.verify
  rateLimit('cv:' + who, 20, 10 * 60_000);
  const id = uuid(b.id, 'checkout'); const code = str(b.code, 12).replace(/\D/g, '');
  if (code.length !== 6) throw new HttpError(400, 'Enter the 6-digit code from the email.');
  const v = await rpc<Record<string, any>>('st_checkout_verify', { p_id: id, p_code_hash: await codeHash(id, code) });
  if (!v.ok) {
    const msg = v.reason === 'wrong' ? `That code is not right. ${v.attempts_left} ${v.attempts_left === 1 ? 'try' : 'tries'} left.`
      : v.reason === 'locked' ? 'Too many wrong codes. Please send a new code.'
      : v.reason === 'used' ? 'This code was already used. Please send a new code.'
      : 'This code has expired. Please send a new code.';
    throw new HttpError(400, msg);
  }
  if (v.user_status !== 'active') throw new HttpError(403, 'This email cannot place orders. Please contact support@socialtush.com.');
  let user: string | null = v.user_id ?? null; const isNew = !user;
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({ email: v.email, email_confirm: true, user_metadata: { full_name: v.full_name, source: 'payment_link' } });
    if (error || !data.user) {
      console.error('checkout createUser', error?.message);
      throw new HttpError(/closed/i.test(error?.message ?? '') ? 403 : 500, /closed/i.test(error?.message ?? '') ? 'New orders are paused right now. Please contact support@socialtush.com.' : 'Your order could not be created. Please try again.');
    }
    user = data.user.id;
  } else if (!v.confirmed) {
    const { error } = await admin.auth.admin.updateUserById(user, { email_confirm: true });   // the code proved the address
    if (error) { console.error('checkout confirm', error.message); throw new HttpError(500, 'Your order could not be created. Please try again.'); }
  }
  let invoiceId: string = v.invoice_id, number: string = v.invoice_number;
  if (!invoiceId) {
    const o = await rpc<{ invoice_id: string; invoice_number: string }>('st_portal_buy', { p_user: user, p_service: v.service_id, p_data: {}, p_ip: ip, p_ua: ua });
    invoiceId = o.invoice_id; number = o.invoice_number;
    await rpc('st_checkout_done', { p_id: id, p_user: user, p_invoice: invoiceId });
    background(deliverPending());
  }
  const pay = await checkout(user, invoiceId);
  return { invoice_number: number, amount: pay.amount, pay_url: pay.pay_url, card_url: pay.card_url, expires_at: pay.expires_at, new_account: isNew };
}
const PUBLIC_ACTIONS = new Set(['checkout.start', 'checkout.verify']);

// ---------------------------------------------------------------- admin permissions
type Role = 'superadmin' | 'admin';
const SUPER_ONLY = new Set(['admin.receipt.replace', 'admin.completion.action', 'admin.service.save', 'admin.service.status', 'admin.credit_note', 'admin.refund', 'admin.invoice.action', 'admin.affiliate.action', 'admin.data_request.close']);
const REAUTH = new Set(['admin.refund']);

// ---------------------------------------------------------------- handler
Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const headers = { ...cors(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (origin && !ORIGINS.includes(origin)) return reply({ error: 'Forbidden origin' }, 403);
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;
  const ua = (req.headers.get('user-agent') ?? '').slice(0, 300);

  try {
    const internal = req.headers.get('x-st-internal') ?? '';
    if (internal) {
      if (internal.length < 20 || internal !== SERVICE_KEY) throw new HttpError(401, 'Forbidden.');
      const made = await processDocs();
      await deliverPending();
      return reply({ ok: true, documents: made });
    }
    if ((req.headers.get('content-type') ?? '').startsWith('application/json')) {
      const peek = await req.clone().json().catch(() => null);
      if (peek && typeof peek === 'object' && PUBLIC_ACTIONS.has(peek.action)) return reply(await publicCheckout(peek, ip, ua));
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
    const me = u.user.id, myEmail = u.user.email ?? '';
    rateLimit('r:' + me, 300, 60_000);

    const isForm = (req.headers.get('content-type') ?? '').startsWith('multipart/form-data');
    let b: Record<string, any> = {}; let form: FormData | null = null;
    if (isForm) {
      const len = Number(req.headers.get('content-length') ?? 0);
      if (len > MAX_BYTES + 64 * 1024) throw new HttpError(413, 'Files can be up to 5 MB.');
      form = await req.formData(); b = { action: String(form.get('action') ?? '') };
    } else {
      try { b = await req.json(); } catch { throw new HttpError(400, 'Invalid request.'); }
    }
    const action = str(b.action, 50);

    const { data: prof } = await admin.from('profiles').select('status').eq('id', me).maybeSingle();
    const active = prof?.status === 'active';
    let role: Role | null = null;
    if (action.startsWith('admin.') || action === 'file.download' || action === 'document.download' || action === 'invoice.pdf' || action === 'whoami') {
      const { data: r } = await admin.from('admin_roles').select('role').eq('user_id', me).maybeSingle();
      role = (r?.role ?? null) as Role | null;
    }
    const isAdmin = !!role && active;
    if (action.startsWith('admin.')) {
      if (!isAdmin) {
        rateLimit('deny:' + me, 10, 60_000);
        await rpc('st_audit', { p_actor: me, p_action: 'auth.denied', p_target_type: 'portal', p_target_id: null, p_old: null, p_new: { action }, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: 'Not an administrator' });
        throw new HttpError(403, 'You do not have access to this area.');
      }
      if (SUPER_ONLY.has(action) && role !== 'superadmin') {
        await rpc('st_audit', { p_actor: me, p_action: 'auth.denied', p_target_type: 'portal', p_target_id: null, p_old: null, p_new: { action }, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: `Role ${role} may not ${action}` });
        throw new HttpError(403, 'Only the superadmin can do this.');
      }
      if (REAUTH.has(action)) {
        const fails = await rpc<number>('st_admin_failed_reauth', { p_actor: me });
        if (fails >= 5) throw new HttpError(429, 'Too many wrong passwords. Try again in 15 minutes.');
        if (!(await verifyPassword(myEmail, b.password))) {
          await rpc('st_audit', { p_actor: me, p_action: 'auth.reauth', p_target_type: 'portal', p_target_id: null, p_old: null, p_new: { action }, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: 'Wrong password' });
          throw new HttpError(401, 'That password is not correct.', 'reauth');
        }
      }
      rateLimit('w:' + me, 120, 60_000);
    } else if (!active && !['whoami', 'notifications', 'profile.get', 'data.export'].includes(action)) {
      throw new HttpError(403, prof?.status === 'suspended' ? 'Your account is suspended. Contact support@socialtush.com.' : 'Your account is not active.');
    }
    const C = { p_user: me };              // client actions always use the caller's own id
    const A = { p_actor: me, p_ip: ip, p_ua: ua };
    let out: unknown;

    switch (action) {
      // ============================================== client
      case 'whoami': out = { id: me, email: myEmail, email_confirmed: Boolean(u.user.email_confirmed_at), status: prof?.status ?? null, role }; break;
      case 'buy': out = await rpc('st_portal_buy', { ...C, p_service: uuid(b.service_id), p_data: { notes: str(b.notes, 3000), website_url: str(b.website_url, 300) }, p_ip: ip, p_ua: ua }); break;
      case 'overview': out = await rpc('st_portal_overview', C); break;
      case 'services': out = await rpc('st_portal_services', { p_admin: false }); break;
      case 'request.create': out = await rpc('st_portal_request_create', { ...C, p_data: b.data ?? {}, p_ip: ip, p_ua: ua }); break;
      case 'requests': out = await rpc('st_portal_requests', { ...C, p_status: str(b.status, 20) || null, p_search: str(b.search, 80) || null }); break;
      case 'request.get': out = await rpc('st_portal_request_get', { ...C, p_id: uuid(b.id) }); break;
      case 'request.cancel': out = await rpc('st_portal_request_cancel', { ...C, p_id: uuid(b.id) }); break;
      case 'quotes': out = await rpc('st_portal_quotes', { ...C, p_status: str(b.status, 20) || null }); break;
      case 'quote.get': out = await rpc('st_portal_quote_get', { ...C, p_id: uuid(b.id) }); break;
      case 'quote.respond': out = await rpc('st_portal_quote_respond', { ...C, p_id: uuid(b.id), p_decision: oneOf(b.decision, ['approve', 'decline'] as const, 'decision'), p_note: str(b.note, 1000) || null, p_ip: ip, p_ua: ua }); break;
      case 'invoices': out = await rpc('st_portal_invoices', { ...C, p_status: str(b.status, 20) || null }); break;
      case 'invoice.get': out = await rpc('st_portal_invoice_get', { ...C, p_id: uuid(b.id) }); break;
      case 'invoice.pay': rateLimit('pay:' + me, 10, 60_000); out = await checkout(me, uuid(b.id)); break;
      case 'invoice.pdf': {
        const d = await rpc<Record<string, any>>('st_portal_invoice_get', { p_user: isAdmin ? null : me, p_id: uuid(b.id) });
        const receipt = b.kind === 'receipt';
        if (receipt && Number(d.invoice.amount_paid) <= 0) throw new HttpError(400, 'There is no payment on this invoice yet.');
        const bytes = await invoicePdf(d, receipt);
        out = { file_name: `${receipt ? 'Receipt' : 'Invoice'}-${d.invoice.number}.pdf`, mime: 'application/pdf', base64: b64(bytes) };
        break;
      }
      case 'projects': out = await rpc('st_portal_projects', { ...C, p_status: str(b.status, 30) || null }); break;
      case 'project.get': out = await rpc('st_portal_project_get', { ...C, p_id: uuid(b.id) }); break;
      case 'project.approve': out = await rpc('st_portal_project_approve', { ...C, p_id: uuid(b.id), p_ip: ip, p_ua: ua }); break;
      case 'revision.create': out = await rpc('st_portal_revision_create', { ...C, p_project: uuid(b.project_id), p_deliverable: optUuid(b.deliverable_id), p_details: str(b.details, 5000), p_ip: ip, p_ua: ua }); break;
      case 'file.upload': {
        if (!form) throw new HttpError(400, 'Send the file as a form upload.');
        rateLimit('up:' + me, 20, 60_000);
        const asAdmin = String(form.get('as') ?? '') === 'admin';
        if (asAdmin) {
          const { data: r } = await admin.from('admin_roles').select('role').eq('user_id', me).maybeSingle();
          if (!r || !active) throw new HttpError(403, 'You do not have access to this area.');
        }
        const f = await storeFile(form, me, asAdmin);
        if (asAdmin && f.scope === 'deliverable') {
          await rpc('st_portal_deliverable_announce', { p_actor: me, p_deliverable: f.deliverable_id, p_request_approval: String(form.get('request_approval') ?? '') === 'true' });
          await rpc('st_audit', { p_actor: me, p_action: 'deliverable.upload', p_target_type: 'project', p_target_id: String(f.project_id ?? ''), p_old: null,
            p_new: { file: f.id, name: f.file_name, version: f.version, size: f.size_bytes }, p_ip: ip, p_ua: ua });
        }
        out = { id: f.id, file_name: f.file_name, mime: f.mime, size_bytes: f.size_bytes, version: f.version };
        break;
      }
      case 'file.download': out = await signedDownload(me, isAdmin, uuid(b.id), ip, ua); break;
      case 'payments': out = await rpc('st_portal_payments', C); break;
      case 'deliverables': out = await rpc('st_portal_deliverables', C); break;
      case 'revisions': out = await rpc('st_portal_revisions', C); break;
      case 'documents': out = await rpc('st_docs_client', C); break;
      case 'document.download': out = await docDownload(me, isAdmin, String(b.type), uuid(b.id), ip); break;
      case 'tickets': out = await rpc('st_portal_tickets', { ...C, p_status: str(b.status, 20) || null }); break;
      case 'ticket.get': out = await rpc('st_portal_ticket_get', { ...C, p_id: uuid(b.id) }); break;
      case 'ticket.create': out = await rpc('st_portal_ticket_create', { ...C, p_data: b.data ?? {}, p_ip: ip, p_ua: ua }); break;
      case 'ticket.reply': out = await rpc('st_portal_ticket_reply', { p_actor: me, p_role: 'client', p_id: uuid(b.id), p_body: str(b.body, 5000), p_ip: ip, p_ua: ua }); break;
      case 'ticket.close': out = await rpc('st_portal_ticket_close', { ...C, p_id: uuid(b.id) }); break;
      case 'notifications': out = await rpc('st_portal_notifications', { ...C, p_mark_read: b.mark_read === true }); break;
      case 'affiliate.get': out = await rpc('st_portal_affiliate_get', C); break;
      case 'affiliate.join': out = await rpc('st_portal_affiliate_join', { ...C, p_ip: ip, p_ua: ua }); break;
      case 'referral.attach': out = await rpc('st_portal_referral_attach', { ...C, p_code: str(b.code, 20), p_ip: ip }); break;
      case 'payout.request': out = await rpc('st_portal_payout_request', { ...C, p_details: str(b.details, 500), p_ip: ip, p_ua: ua }); break;
      case 'profile.get': out = await rpc('st_portal_profile', C); break;
      case 'profile.update': out = await rpc('st_portal_profile_update', { ...C, p_data: b.data ?? {}, p_ip: ip, p_ua: ua }); break;
      case 'security.password': {
        rateLimit('pw:' + me, 5, 15 * 60_000);
        const next = typeof b.new_password === 'string' ? b.new_password : '';
        if (next.length < 8 || next.length > 128 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) throw new HttpError(400, 'Use at least 8 characters with letters and numbers.');
        if (!(await verifyPassword(myEmail, b.current_password))) {
          await rpc('st_audit', { p_actor: me, p_action: 'security.password_change', p_target_type: 'client', p_target_id: me, p_old: null, p_new: null, p_ip: ip, p_ua: ua, p_result: 'denied', p_detail: 'Wrong current password' });
          throw new HttpError(401, 'Your current password is not correct.');
        }
        const { error } = await admin.auth.admin.updateUserById(me, { password: next });
        if (error) throw new HttpError(400, error.message.includes('weak') ? 'Choose a stronger password.' : 'The password could not be changed.');
        await rpc('st_audit', { p_actor: me, p_action: 'security.password_change', p_target_type: 'client', p_target_id: me, p_old: null, p_new: null, p_ip: ip, p_ua: ua });
        await rpc('st_portal_notify', { p_user: me, p_kind: 'security', p_title: 'Your SocialTush password was changed',
          p_body: `Your password was changed${ip ? ' from IP ' + ip : ''} on ${new Date().toUTCString()}.\n\nIf this was not you, reset your password now at ${SITE}/forgot-password and contact support@socialtush.com.`, p_link: '/portal/#/security', p_email: true });
        out = { changed: true };
        break;
      }
      case 'data.export': out = await rpc('st_portal_export', { ...C, p_ip: ip, p_ua: ua }); break;
      case 'data.delete_request': out = await rpc('st_portal_deletion_request', { ...C, p_note: str(b.note, 1000) || null, p_ip: ip, p_ua: ua }); break;

      // ============================================== admin (role checked above)
      case 'admin.services': out = await rpc('st_portal_services', { p_admin: true }); break;
      case 'admin.service.save': out = await rpc('st_portal_service_save', { ...A, p_data: b.data ?? {} }); break;
      case 'admin.service.status': out = await rpc('st_portal_service_status', { ...A, p_id: uuid(b.id), p_status: oneOf(b.status, ['draft', 'published', 'unpublished', 'archived'] as const, 'status') }); break;
      case 'admin.requests': out = await rpc('st_portal_requests', { p_user: null, p_status: str(b.status, 20) || null, p_search: str(b.search, 80) || null }); break;
      case 'admin.request.get': out = await rpc('st_portal_request_get', { p_user: null, p_id: uuid(b.id) }); break;
      case 'admin.request.update': out = await rpc('st_portal_request_update', { ...A, p_id: uuid(b.id), p_status: b.status ? oneOf(b.status, ['received', 'under_review', 'declined', 'cancelled'] as const, 'status') : null, p_note: typeof b.note === 'string' ? b.note.slice(0, 2000) : null }); break;
      case 'admin.quotes': out = await rpc('st_portal_quotes', { p_user: null, p_status: str(b.status, 20) || null }); break;
      case 'admin.quote.get': out = await rpc('st_portal_quote_get', { p_user: null, p_id: uuid(b.id) }); break;
      case 'admin.quote.save': out = await rpc('st_portal_quote_save', { ...A, p_data: b.data ?? {} }); break;
      case 'admin.quote.action': out = await rpc('st_portal_quote_action', { ...A, p_id: uuid(b.id), p_action: oneOf(b.op, ['send', 'withdraw', 'revise', 'delete'] as const, 'action') }); break;
      case 'admin.projects': out = await rpc('st_portal_projects', { p_user: null, p_status: str(b.status, 30) || null }); break;
      case 'admin.project.get': out = await rpc('st_portal_project_get', { p_user: null, p_id: uuid(b.id) }); break;
      case 'admin.project.save': out = await rpc('st_portal_project_save', { ...A, p_data: b.data ?? {} }); break;
      case 'admin.project.note': out = await rpc('st_portal_project_note', { ...A, p_id: uuid(b.id), p_body: str(b.body, 5000), p_internal: b.internal === true }); break;
      case 'admin.milestone.save': out = await rpc('st_portal_milestone_save', { ...A, p_data: b.data ?? {} }); break;
      case 'admin.milestone.delete': out = await rpc('st_portal_milestone_delete', { ...A, p_id: uuid(b.id) }); break;
      case 'admin.deliverable.create': out = await rpc('st_portal_deliverable_create', { ...A, p_project: uuid(b.project_id), p_title: str(b.title, 140), p_description: str(b.description, 2000) || null }); break;
      case 'admin.revision.update': out = await rpc('st_portal_revision_update', { ...A, p_id: uuid(b.id), p_status: oneOf(b.status, ['open', 'in_progress', 'resolved', 'declined'] as const, 'status'), p_response: str(b.response, 3000) || null }); break;
      case 'admin.invoices': out = await rpc('st_portal_invoices', { p_user: null, p_status: str(b.status, 20) || null }); break;
      case 'admin.invoice.get': out = await rpc('st_portal_invoice_get', { p_user: null, p_id: uuid(b.id) }); break;
      case 'admin.invoice.save': out = await rpc('st_portal_invoice_save', { ...A, p_data: b.data ?? {} }); break;
      case 'admin.invoice.issue': out = await rpc('st_portal_invoice_action', { ...A, p_id: uuid(b.id), p_action: 'issue', p_reason: null }); break;
      case 'admin.invoice.action': out = await rpc('st_portal_invoice_action', { ...A, p_id: uuid(b.id), p_action: oneOf(b.op, ['void'] as const, 'action'), p_reason: str(b.reason, 500) }); break;
      case 'admin.payment.record': out = await rpc('st_portal_payment_record', { ...A, p_invoice: uuid(b.invoice_id), p_data: { amount: b.amount, method: b.method, reference: str(b.reference, 80), paid_at: date(b.paid_at), note: str(b.note, 200) } }); break;
      case 'admin.credit_note': out = await rpc('st_portal_credit_note', { ...A, p_invoice: uuid(b.invoice_id), p_amount: Number(b.amount), p_reason: str(b.reason, 500) }); break;
      case 'admin.refund': out = await rpc('st_portal_refund', { ...A, p_payment: uuid(b.payment_id), p_data: { amount: b.amount, method: str(b.method, 20), reference: str(b.reference, 80), reason: str(b.reason, 500) } }); break;
      case 'admin.tickets': out = await rpc('st_portal_tickets', { p_user: null, p_status: str(b.status, 20) || null }); break;
      case 'admin.ticket.get': out = await rpc('st_portal_ticket_get', { p_user: null, p_id: uuid(b.id) }); break;
      case 'admin.ticket.reply': out = await rpc('st_portal_ticket_reply', { p_actor: me, p_role: 'admin', p_id: uuid(b.id), p_body: str(b.body, 5000), p_ip: ip, p_ua: ua }); break;
      case 'admin.ticket.update': out = await rpc('st_portal_ticket_update', { ...A, p_id: uuid(b.id),
        p_status: b.status ? oneOf(b.status, ['open', 'awaiting_client', 'awaiting_support', 'resolved', 'closed'] as const, 'status') : null,
        p_priority: b.priority ? oneOf(b.priority, ['low', 'normal', 'high', 'urgent'] as const, 'priority') : null }); break;
      case 'admin.affiliates': out = await rpc('st_portal_affiliates_admin', {}); break;
      case 'admin.affiliate.action': out = await rpc('st_portal_affiliate_admin', { ...A, p_kind: oneOf(b.kind, ['affiliate', 'referral', 'commission', 'payout'] as const, 'kind'),
        p_id: uuid(b.id), p_status: str(b.status, 20), p_reason: str(b.reason, 500) || null, p_reference: str(b.reference, 80) || null }); break;
      case 'admin.documents': out = await rpc('st_docs_admin', { p_kind: oneOf(b.kind, ['receipts', 'completions'] as const, 'kind'), p_search: str(b.search, 80) || null, p_from: date(b.from), p_to: date(b.to) }); break;
      case 'admin.document.history': out = await rpc('st_doc_history', { p_type: oneOf(b.type, ['receipt', 'completion'] as const, 'type'), p_id: uuid(b.id) }); break;
      case 'admin.receipt.regenerate': out = await renderDoc('receipt', uuid(b.id), me, 'regenerated'); break;
      case 'admin.receipt.replace': { const r = await rpc<{ id: string }>('st_receipt_replace', { ...A, p_id: uuid(b.id), p_reason: str(b.reason, 500) }); await renderDoc('receipt', r.id, me, 'generated'); out = r; break; }
      case 'admin.completion.prefill': out = await rpc('st_completion_prefill', { p_project: uuid(b.project_id) }); break;
      case 'admin.completion.get': out = await rpc('st_completion_get', { p_id: uuid(b.id) }); break;
      case 'admin.completion.save': out = await rpc('st_completion_save', { ...A, p_data: b.data ?? {} }); break;
      case 'admin.completion.action': {
        const op = oneOf(b.op, ['issue', 'delete', 'replace', 'void', 'regenerate'] as const, 'action');
        if (op === 'regenerate') { out = await renderDoc('completion', uuid(b.id), me, 'regenerated'); break; }
        out = await rpc<Record<string, any>>('st_completion_action', { ...A, p_id: uuid(b.id), p_action: op, p_reason: str(b.reason, 500) || null });
        if (op === 'issue') await renderDoc('completion', uuid(b.id), me, 'generated');
        break;
      }
      case 'admin.data_requests': out = await rpc('st_portal_data_requests', {}); break;
      case 'admin.data_request.close': out = await rpc('st_portal_data_request_close', { ...A, p_id: uuid(b.id), p_status: oneOf(b.status, ['completed', 'rejected'] as const, 'status'), p_note: str(b.note, 1000) || null }); break;
      case 'admin.stats': case 'admin.report': {
        const to = date(b.to) ?? new Date().toISOString(), from = date(b.from) ?? new Date(Date.now() - 30 * 864e5).toISOString();
        if (+new Date(to) - +new Date(from) > 3660 * 864e5 || +new Date(to) < +new Date(from)) throw new HttpError(400, 'Choose a valid range of up to 10 years.');
        out = action === 'admin.stats' ? await rpc('st_portal_stats', { p_from: from, p_to: to })
          : await rpc('st_portal_report', { p_kind: oneOf(b.kind, ['payments', 'invoices', 'quotations', 'projects', 'requests', 'refunds', 'commissions'] as const, 'report'), p_from: from, p_to: to });
        break;
      }
      default: throw new HttpError(400, 'Unknown action.');
    }
    background(processDocs().then(() => deliverPending()));
    return reply(out ?? {});
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.message, code: e.code || undefined }, e.status);
    console.error('portal', e);
    return reply({ error: 'Something went wrong. Please try again.' }, 500);
  }
});

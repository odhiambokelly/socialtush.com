// SocialTush: adstudio Edge Function (backend for the AI Ad Studio at /ai-ad-generator)
//
// Public actions (no sign-in):
//   config   -> whether the studio is enabled, model choices, limits, languages, platforms and the active rule set
//   event    -> anonymous usage counter: feature, ok, duration, model, device class, short error. No content.
//   analyze  -> fetches a public web page and extracts title, description, headings, calls to action and prices.
//               SSRF protection: http(s) only, ports 80/443, public DNS names only, every resolved address must be
//               public, redirects followed manually (max 3) and re-checked, 8 s timeout, 1.5 MB cap, HTML only.
// Admin actions (Authorization: Bearer <access token>, role from public.admin_roles):
//   admin.get (admin or superadmin), admin.set and admin.rules.publish / admin.rules.activate (superadmin only).
// The language model itself runs in the visitor's browser; this function never receives ad text or business details.
// Deploy with "Verify JWT" OFF. Secrets: none extra (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are automatic).

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(SB_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8765'];
const UA = 'Mozilla/5.0 (compatible; SocialTushAdStudio/1.0; +https://socialtush.com/ai-ad-generator)';
const HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const BLOCKED_HOST = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|onion|arpa|home\.arpa|supabase\.co|supabase\.in)$/;
const FEATURES = /^(load_model|campaign|platform_ad|variations|keywords|keyword_research|hashtags|audience|strategy|improve|calendar|assistant|analyze|image|export|validate|metrics)$/;
const MAX_BYTES = 1_500_000;

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const hits = new Map<string, number[]>();
function rateLimit(key: string, max: number, ms: number) {
  const now = Date.now(); const list = (hits.get(key) ?? []).filter((t) => now - t < ms);
  if (list.length >= max) throw new HttpError(429, 'Too many requests. Please wait a few minutes and try again.');
  list.push(now); hits.set(key, list);
}
const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

// ---------------------------------------------------------------- SSRF guard
export function privateIp(ip: string): boolean {
  const x = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (x.includes(':')) {
    if (x === '::' || x === '::1') return true;
    if (x.startsWith('::ffff:')) return privateIp(x.slice(7));
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x)) return true;
    if (x.startsWith('2001:db8') || x.startsWith('64:ff9b') || x.startsWith('2002:') || x.startsWith('100:')) return true;
    return false;
  }
  const p = x.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51) || (a === 203 && b === 0) || a >= 224;
}
/** Returns a normalised URL or throws a user-facing reason. Does not touch the network. */
export function checkUrl(input: unknown): URL {
  let s = typeof input === 'string' ? input.trim() : '';
  if (!s) throw new HttpError(400, 'Enter a website address.');
  if (s.length > 500) throw new HttpError(400, 'That address is too long.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u: URL;
  try { u = new URL(s); } catch { throw new HttpError(400, 'That is not a valid website address.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'Only http and https websites can be analysed.');
  if (u.username || u.password) throw new HttpError(400, 'Addresses with a user name or password are not allowed.');
  if (u.port && u.port !== '80' && u.port !== '443') throw new HttpError(400, 'Only standard web ports (80 and 443) are allowed.');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (/^\[.*\]$/.test(host) || /^\d+(\.\d+){3}$/.test(host) || /^\d+$/.test(host) || /^0x/i.test(host)) throw new HttpError(400, 'Enter a domain name, not an IP address.');
  if (!HOST_RE.test(host) || BLOCKED_HOST.test(host)) throw new HttpError(400, 'That is not a public website address.');
  u.hash = '';
  return u;
}
async function resolvePublic(host: string) {
  const ips: string[] = [];
  for (const type of ['A', 'AAAA']) {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`, { signal: AbortSignal.timeout(4000) }).catch(() => null);
    if (!res || !res.ok) continue;
    const j = await res.json().catch(() => ({}));
    for (const a of j.Answer ?? []) if (a.type === 1 || a.type === 28) ips.push(String(a.data));
  }
  if (!ips.length) throw new HttpError(422, `The domain ${host} does not resolve to any address, so the site cannot be reached.`);
  const bad = ips.find(privateIp);
  if (bad) throw new HttpError(422, 'That website points to a private or internal network address, so it cannot be analysed.');
}
async function safeFetch(start: URL) {
  let url = start;
  for (let hop = 0; hop <= 3; hop++) {
    await resolvePublic(url.hostname);
    let res: Response;
    try {
      res = await fetch(url.href, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(8000) });
    } catch (e) {
      const m = String((e as Error)?.message || e);
      throw new HttpError(422, /timed? ?out|abort/i.test(m) ? 'The website took longer than 8 seconds to answer.' : /certificate|tls|ssl/i.test(m) ? 'The website\u2019s security certificate is not valid.' : 'The website could not be reached.');
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location'); await res.body?.cancel();
      if (!loc) throw new HttpError(422, 'The website redirected without saying where.');
      if (hop === 3) throw new HttpError(422, 'The website redirected too many times.');
      url = checkUrl(new URL(loc, url).href);
      continue;
    }
    if (res.status === 401 || res.status === 403) { await res.body?.cancel(); throw new HttpError(422, `The website refused our request (HTTP ${res.status}). Some sites block automated visits.`); }
    if (!res.ok) { await res.body?.cancel(); throw new HttpError(422, `The website answered with an error (HTTP ${res.status}).`); }
    const type = res.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml/i.test(type)) { await res.body?.cancel(); throw new HttpError(422, 'That address is not a web page (it returned ' + (type.split(';')[0] || 'an unknown type') + ').'); }
    const reader = res.body!.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { await reader.cancel(); break; } chunks.push(value); }
    const buf = new Uint8Array(Math.min(size, MAX_BYTES)); let o = 0; for (const c of chunks) { buf.set(c.subarray(0, buf.length - o), o); o += c.length; if (o >= buf.length) break; }
    return { finalUrl: url.href, html: new TextDecoder('utf-8', { fatal: false }).decode(buf), truncated: size > MAX_BYTES };
  }
  throw new HttpError(422, 'The website could not be reached.');
}

// ---------------------------------------------------------------- HTML extraction (text only; nothing is executed)
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rarr: '\u2192', larr: '\u2190', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb', middot: '\u00b7', bull: '\u2022', euro: '\u20ac', pound: '\u00a3', times: '\u00d7' };
const dec = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+|#39);/gi, (m, e) => e[0] === '#' ? (() => { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ' '; })() : ENT[e.toLowerCase()] ?? ' ');
const clean = (s: string, max = 300) => dec(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, max);
function meta(html: string, name: string) {
  const re = new RegExp(`<meta[^>]+(?:name|property)\\s*=\\s*["']${name}["'][^>]*>`, 'i'); const tag = html.match(re)?.[0] ?? '';
  return clean(tag.match(/content\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/content\s*=\s*'([^']*)'/i)?.[1] ?? '', 400);
}
const CTA_RE = /\b(shop|buy|order|book|call|contact|get (?:started|a quote|quote|in touch)|sign ?up|register|subscribe|download|try|start|request|join|learn more|whatsapp|chat|enquire|inquire|apply|reserve|add to cart|checkout|free trial|demo)\b/i;
export function extract(html: string, finalUrl: string) {
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, ' ');
  const title = clean(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '', 200);
  const description = meta(body, 'description') || meta(body, 'og:description');
  const ogTitle = meta(body, 'og:title'); const siteName = meta(body, 'og:site_name');
  const headings: string[] = [];
  for (const m of body.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)) { const t = clean(m[2], 160); if (t && t.length > 2 && !headings.includes(t)) headings.push(t); if (headings.length >= 20) break; }
  const ctas: string[] = [];
  for (const m of body.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)) { const t = clean(m[2], 60); if (t && t.length <= 40 && CTA_RE.test(t) && !ctas.some((c) => c.toLowerCase() === t.toLowerCase())) ctas.push(t); if (ctas.length >= 12) break; }
  const paras: string[] = [];
  for (const m of body.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) { const t = clean(m[2], 300); if (t.split(' ').length >= 6 && !paras.includes(t)) paras.push(t); if (paras.join(' ').length > 3500) break; }
  const text = clean(body.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? body, 6000);
  const prices = Array.from(new Set((text.match(/(?:[$€£₦]|\b(?:KES|KSh|Ksh|USD|EUR|GBP|NGN|ZAR|UGX|TZS)\.?\s?)\d[\d,]*(?:\.\d{1,2})?/g) ?? []))).slice(0, 12);
  const lang = (html.match(/<html[^>]+lang\s*=\s*["']?([a-zA-Z-]{2,10})/i)?.[1] ?? '').toLowerCase();
  return { url: finalUrl, title, description, ogTitle, siteName, headings, ctas, paragraphs: paras.slice(0, 25), prices, language: lang, textSample: text.slice(0, 2500), words: text.split(/\s+/).length };
}

// ---------------------------------------------------------------- config / rules
const DEFAULT_SETTINGS = {
  models: {
    gpu: { id: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf', label: 'Qwen2.5 1.5B Instruct', mb: 1117 },
    cpu: { id: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF', file: 'Qwen2.5-0.5B-Instruct-Q4_0.gguf', label: 'Qwen2.5 0.5B Instruct (light)', mb: 353 },
    quality: { id: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf', label: 'Qwen2.5 1.5B Instruct', mb: 1117 },
  },
  image_generation: false,
  limits: { max_platforms: 12, max_description: 3000, max_calendar_days: 90, analyses_per_hour: 20 },
  languages: ['English', 'Swahili', 'French', 'Spanish', 'Portuguese', 'Arabic', 'German'],
  platforms: ['facebook', 'instagram', 'google', 'tiktok', 'youtube', 'linkedin', 'x', 'pinterest', 'snapchat', 'threads', 'whatsapp', 'telegram'],
};
const MODEL_ALLOW = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{3,96}$/;
const FILE_ALLOW = /^[A-Za-z0-9._\/-]{3,160}\.gguf$/;
const PLATFORM_IDS = DEFAULT_SETTINGS.platforms;
export function cleanSettings(v: any) {
  const out: any = structuredClone(DEFAULT_SETTINGS);
  for (const k of ['gpu', 'cpu', 'quality'] as const) {
    const m = v?.models?.[k]; if (!m) continue;
    if (!MODEL_ALLOW.test(String(m.id))) throw new HttpError(400, `Model for ${k} must be a Hugging Face repository id like Qwen/Qwen2.5-0.5B-Instruct-GGUF.`);
    if (!FILE_ALLOW.test(String(m.file)) || String(m.file).includes('..')) throw new HttpError(400, `Model file for ${k} must be a .gguf file name.`);
    out.models[k] = { id: String(m.id), file: String(m.file), label: str(m.label, 60) || String(m.id), mb: Math.max(1, Math.min(5000, Math.round(Number(m.mb) || 0))) };
  }
  out.image_generation = v?.image_generation === true;
  const L = v?.limits ?? {};
  const lim = (x: unknown, d: number, lo: number, hi: number) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  out.limits = { max_platforms: lim(L.max_platforms, 12, 1, 12), max_description: lim(L.max_description, 3000, 200, 10000), max_calendar_days: lim(L.max_calendar_days, 90, 7, 90), analyses_per_hour: lim(L.analyses_per_hour, 20, 1, 200) };
  if (Array.isArray(v?.languages)) { const l = v.languages.map((x: unknown) => str(x, 30)).filter((x: string) => /^[\p{L} ()-]{2,30}$/u.test(x)); if (l.length) out.languages = Array.from(new Set(l)).slice(0, 40); }
  if (Array.isArray(v?.platforms)) { const p = v.platforms.filter((x: unknown) => PLATFORM_IDS.includes(String(x))); if (p.length) out.platforms = p; }
  return out;
}
export function cleanRules(r: any) {
  if (!r || typeof r !== 'object' || !r.platforms || typeof r.platforms !== 'object') throw new HttpError(400, 'Rules must be a JSON object with a "platforms" object.');
  for (const id of Object.keys(r.platforms)) {
    if (!PLATFORM_IDS.includes(id)) throw new HttpError(400, `Unknown platform "${id}".`);
    const p = r.platforms[id];
    if (!p.fields || typeof p.fields !== 'object') throw new HttpError(400, `${id}: "fields" is missing.`);
    for (const [f, spec] of Object.entries<any>(p.fields)) {
      if (!/^[a-z_]{2,20}$/.test(f)) throw new HttpError(400, `${id}: bad field name "${f}".`);
      if (!(spec.max > 0 && spec.max <= 10000) || !(spec.rec > 0 && spec.rec <= spec.max)) throw new HttpError(400, `${id}.${f}: max and rec must be numbers with 0 < rec <= max <= 10000.`);
    }
    if (!Array.isArray(p.ratios) || !p.ratios.every((x: unknown) => /^\d{1,2}:\d{1,2}$/.test(String(x)))) throw new HttpError(400, `${id}: ratios must look like "1:1".`);
  }
  if (r.risk && typeof r.risk !== 'object') throw new HttpError(400, '"risk" must be an object.');
  const json = JSON.stringify(r); if (json.length > 200_000) throw new HttpError(400, 'Rules are too large.');
  return r;
}

async function caller(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || token.split('.').length !== 3) throw new HttpError(401, 'Please sign in.');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Your session has expired. Please sign in again.');
  const { data: row } = await admin.from('admin_roles').select('role').eq('user_id', data.user.id).maybeSingle();
  if (!row) throw new HttpError(403, 'This account is not an administrator.');
  return { id: data.user.id, role: row.role as 'superadmin' | 'admin' };
}

async function handle(req: Request, b: any, ip: string) {
  const action = str(b.action, 40);
  if (action === 'config') {
    rateLimit('c:' + ip, 60, 60_000);
    const { data: cfg } = await admin.from('adstudio_config').select('enabled, settings, updated_at').eq('id', 1).maybeSingle();
    const { data: rules } = await admin.from('adstudio_rules').select('version, rules, created_at').eq('active', true).order('created_at', { ascending: false }).limit(1).maybeSingle();
    return { enabled: cfg ? cfg.enabled : true, settings: cleanSettings(cfg?.settings ?? {}), rules: rules ? { version: rules.version, ...rules.rules } : null, updated_at: cfg?.updated_at ?? null };
  }
  if (action === 'event') {
    rateLimit('e:' + ip, 120, 10 * 60_000);
    const feature = str(b.feature, 30);
    if (!FEATURES.test(feature)) throw new HttpError(400, 'Unknown feature.');
    const device = ['gpu', 'cpu', 'server', 'none'].includes(b.device) ? b.device : 'none';
    const ms = Math.max(0, Math.min(3_599_999, Math.round(Number(b.ms) || 0)));
    const { error } = await admin.from('adstudio_events').insert({ feature, ok: b.ok === true, ms, model: str(b.model, 80) || null, device, error: str(b.error, 160) || null });
    if (error) { console.error('event', error.message); throw new HttpError(500, 'Could not record the event.'); }
    return { ok: true };
  }
  if (action === 'analyze') {
    const { data: cfg } = await admin.from('adstudio_config').select('enabled, settings').eq('id', 1).maybeSingle();
    if (cfg && !cfg.enabled) throw new HttpError(503, 'AI Ad Studio is switched off by the administrator.');
    const perHour = cleanSettings(cfg?.settings ?? {}).limits.analyses_per_hour;
    rateLimit('a:' + ip, perHour, 60 * 60_000);
    rateLimit('a', 300, 60_000);
    const t0 = Date.now();
    try {
      const u = checkUrl(b.url);
      const page = await safeFetch(u);
      const data = extract(page.html, page.finalUrl);
      if (!data.title && !data.description && data.words < 30) throw new HttpError(422, 'The page has almost no readable text (it may be built with JavaScript only). Paste your business description instead.');
      await admin.from('adstudio_events').insert({ feature: 'analyze', ok: true, ms: Date.now() - t0, device: 'server' });
      return { ...data, truncated: page.truncated, retrieved_at: new Date().toISOString() };
    } catch (e) {
      await admin.from('adstudio_events').insert({ feature: 'analyze', ok: false, ms: Date.now() - t0, device: 'server', error: String((e as Error).message).slice(0, 160) });
      throw e;
    }
  }
  if (action.startsWith('admin.')) {
    const who = await caller(req);
    rateLimit('adm:' + who.id, 60, 60_000);
    if (action === 'admin.get') {
      const days = Math.max(1, Math.min(365, Math.round(Number(b.days) || 7)));
      const [{ data: cfg }, { data: rules }, stats] = await Promise.all([
        admin.from('adstudio_config').select('*').eq('id', 1).maybeSingle(),
        admin.from('adstudio_rules').select('version, notes, active, created_at').order('created_at', { ascending: false }).limit(50),
        admin.rpc('st_adstudio_stats', { p_days: days }),
      ]);
      if (stats.error) throw new HttpError(500, 'Statistics are not available: ' + stats.error.message);
      return { role: who.role, enabled: cfg?.enabled ?? true, settings: cleanSettings(cfg?.settings ?? {}), updated_at: cfg?.updated_at, rules: rules ?? [], stats: stats.data };
    }
    if (who.role !== 'superadmin') throw new HttpError(403, 'Only the superadmin can change AI Ad Studio settings.');
    if (action === 'admin.set') {
      const settings = cleanSettings(b.settings ?? {});
      const { error } = await admin.from('adstudio_config').upsert({ id: 1, enabled: b.enabled !== false, settings, updated_at: new Date().toISOString(), updated_by: who.id });
      if (error) throw new HttpError(500, 'Could not save: ' + error.message);
      return { ok: true, enabled: b.enabled !== false, settings };
    }
    if (action === 'admin.rules.publish') {
      const version = str(b.version, 30);
      if (!/^[0-9A-Za-z.\-]{3,30}$/.test(version)) throw new HttpError(400, 'Version must be 3\u201330 letters, numbers, dots or dashes (for example 2027.01-1).');
      const rules = cleanRules(typeof b.rules === 'string' ? (() => { try { return JSON.parse(b.rules); } catch { throw new HttpError(400, 'Rules are not valid JSON.'); } })() : b.rules);
      const { error: e1 } = await admin.from('adstudio_rules').insert({ version, rules, notes: str(b.notes, 2000) || null, active: false, created_by: who.id });
      if (e1) throw new HttpError(e1.code === '23505' ? 409 : 500, e1.code === '23505' ? 'That version already exists. Use a new version number.' : e1.message);
      await admin.from('adstudio_rules').update({ active: false }).neq('version', version);
      await admin.from('adstudio_rules').update({ active: true }).eq('version', version);
      return { ok: true, version };
    }
    if (action === 'admin.rules.activate') {
      const version = str(b.version, 30);
      await admin.from('adstudio_rules').update({ active: false }).neq('version', version || '__none__');
      if (version) { const { data, error } = await admin.from('adstudio_rules').update({ active: true }).eq('version', version).select('version'); if (error || !data?.length) throw new HttpError(404, 'Version not found.'); }
      return { ok: true, active: version || null };
    }
  }
  throw new HttpError(400, 'Unknown action.');
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const cors = { 'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  // CSRF: browsers always send Origin on cross-site POSTs; only our own pages may call public write actions.
  if (origin && !ORIGINS.includes(origin)) return json(403, { error: 'Requests from this site are not allowed.' });
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  try {
    const raw = await req.text();
    if (raw.length > 300_000) throw new HttpError(413, 'Request too large.');
    let b: unknown; try { b = JSON.parse(raw || '{}'); } catch { throw new HttpError(400, 'Invalid JSON.'); }
    return json(200, await handle(req, b, ip));
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    console.error(e); return json(500, { error: 'Something went wrong on our side. Please try again.' });
  }
});

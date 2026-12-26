// SocialTush: site-status Edge Function (public history for the Website Status Checker).
//  action "board"  -> what every visitor sees: popular websites right now + websites visitors checked recently.
//  action "report" -> a visitor finished a check; our server checks the same domain itself and records the result.
//                     The public status always comes from OUR check, so nobody can post a fake "offline" for a site.
//  action "scan"   -> checks the popular websites (pg_cron every 10 minutes; throttled to once per 8 minutes).
// Only domain names are stored and shown, never paths or query strings. Private, internal and IP addresses are refused.
// Deploy with "Verify JWT" OFF. Secrets: none (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically).

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SALT = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').slice(-24);
const ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8765'];
const UA = 'Mozilla/5.0 (compatible; SocialTushStatus/1.0; +https://socialtush.com/website-status-checker)';
const HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const BLOCKED = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|onion|arpa)$|(^|[.-])(porn|xxx|sex|nude|escort|casino-?free|hentai)/;

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const hits = new Map<string, number[]>();
function rateLimit(key: string, max: number, ms: number) {
  const now = Date.now(); const list = (hits.get(key) ?? []).filter((t) => now - t < ms);
  if (list.length >= max) throw new HttpError(429, 'Too many checks. Please wait a moment.');
  list.push(now); hits.set(key, list);
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) { console.error(fn, error.message); throw new HttpError(500, 'The status history is not available right now.'); }
  return data as T;
}
async function sha(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** "https://WWW.Example.com/path?x" -> "www.example.com"; null when it is not a public domain name */
export function cleanHost(input: unknown): string | null {
  let s = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!s || s.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = 'https://' + s;
  let host = '';
  try { host = new URL(s).hostname.replace(/\.$/, ''); } catch { return null; }
  if (host.length > 253 || !HOST_RE.test(host) || BLOCKED.test(host)) return null;
  return host;
}
function privateIp(ip: string) {
  if (ip.includes(':')) { const x = ip.toLowerCase(); return x === '::1' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('::ffff:') || x === '::'; }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** our own check: a GET of https://host/ (then http:// if https cannot connect). Online = any answer below HTTP 500. */
async function serverCheck(host: string) {
  // addresses from Google Public DNS: a missing domain is offline, private/internal addresses are never fetched
  const ips: string[] = []; let dnsAnswered = false;
  for (const type of ['A', 'AAAA']) {
    try {
      const j = await (await fetch(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`, { signal: AbortSignal.timeout(5000) })).json();
      dnsAnswered = true;
      for (const a of j.Answer ?? []) if (a.type === 1 || a.type === 28) ips.push(String(a.data));
    } catch { /* try the other type */ }
  }
  if (dnsAnswered && !ips.length) return { ok: false, code: 0, ms: null as number | null, error: 'DNS failed' };
  if (ips.length && ips.some(privateIp)) return { ok: false, code: 0, ms: null as number | null, error: 'private address' };
  let last = { ok: false, code: 0, ms: null as number | null, error: 'no answer' };
  for (const scheme of ['https', 'http']) {
    const t0 = performance.now();
    try {
      const r = await fetch(`${scheme}://${host}/`, { method: 'GET', redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'text/html,*/*' }, signal: AbortSignal.timeout(10000) });
      await r.body?.cancel();
      const ms = Math.round(performance.now() - t0);
      return { ok: r.status < 500, code: r.status, ms, error: r.status >= 500 ? 'server error' : null };
    } catch (e) {
      const m = String(e);
      last = { ok: false, code: 0, ms: null, error: /timed? ?out|abort/i.test(m) ? 'timed out' : /certificate|tls|ssl/i.test(m) ? 'TLS error' : /refused/i.test(m) ? 'refused' : /reset/i.test(m) ? 'connection reset' : /dns|lookup|resolve/i.test(m) ? 'DNS failed' : 'no answer' };
      if (last.error === 'timed out') break;   // a timeout on https will time out on http too
    }
  }
  return last;
}

async function scan() {
  const last = await rpc<string | null>('st_ss_last_scan');
  if (last && Date.now() - new Date(last).getTime() < 8 * 60_000) return { skipped: true };
  const hosts = await rpc<string[]>('st_ss_watch');
  let checked = 0;
  for (let i = 0; i < hosts.length; i += 8) {
    await Promise.all(hosts.slice(i, i + 8).map(async (host) => {
      const c = await serverCheck(host);
      await rpc('st_ss_record', { p_host: host, p_source: 'scan', p_ok: c.ok, p_code: c.code || null, p_ms: c.ms, p_error: c.error, p_world_up: null, p_world_total: null, p_ip_hash: null });
      checked++;
    }));
  }
  return { checked };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const cors = { 'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  const reply = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (origin && !ORIGINS.includes(origin)) return reply({ error: 'Forbidden origin' }, 403);
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === 'board') { rateLimit('b:' + ip, 60, 60_000); return reply(await rpc('st_ss_board')); }
    if (b.action === 'scan') { rateLimit('s', 6, 60_000); return reply(await scan()); }
    if (b.action === 'report') {
      rateLimit('r:' + ip, 20, 10 * 60_000);
      const host = cleanHost(b.host);
      if (!host) throw new HttpError(400, 'This address is not a public website, so it is not added to the history.');
      // reuse our own check of this host from the last 2 minutes, otherwise check it now
      const recent = await rpc<{ ok: boolean; code: number | null; ms: number | null; error: string | null } | null>('st_ss_recent', { p_host: host, p_seconds: 120 });
      const c = recent ?? await serverCheck(host);
      // the visitor's worldwide numbers are shown only when they agree with our own check
      const state = String(b.state ?? ''); let up = Number.isInteger(b.up) ? b.up : null, total = Number.isInteger(b.total) ? b.total : null;
      const agrees = (state === 'online' && c.ok) || (state === 'offline' && !c.ok) || (state === 'partial' && c.ok);
      if (!agrees || up === null || total === null) { up = null; total = null; }
      const listed = await rpc<boolean>('st_ss_record', { p_host: host, p_source: 'visitor', p_ok: c.ok, p_code: c.code || null, p_ms: c.ms, p_error: c.error, p_world_up: up, p_world_total: total, p_ip_hash: await sha(SALT + ip) });
      return reply({ host, ok: c.ok, code: c.code, ms: c.ms, error: c.error, listed });
    }
    throw new HttpError(400, 'Unknown action.');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500 && !(e instanceof HttpError)) console.error(e);
    return reply({ error: e instanceof HttpError ? e.message : 'Something went wrong.' }, status);
  }
});

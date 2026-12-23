// SocialTush Internet Speed Test: Edge Function "speedtest" (deploy with JWT verification OFF; it checks tokens itself).
//
// The bandwidth itself never passes through SocialTush: browsers measure against the test servers in the
// configuration (default: Cloudflare's global speed test network, chosen by anycast routing). This function only
//   - starts a test record (rate limited per network, server-side ISP / location lookup, no IP stored),
//   - saves the finished measurements, creates share links, serves shared results,
//   - keeps history for logged-in clients, probes server health, and serves the superadmin statistics.
//
// POST { action, ... }   actions: config, begin, finish, share, shared, history, history.delete, turn, health,
//                                 admin.stats, admin.export, admin.settings.set
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PROXYCHECK_KEY = Deno.env.get('PROXYCHECK_API_KEY') ?? '';
const TURN_KEY_ID = Deno.env.get('CF_TURN_KEY_ID') ?? '';
const TURN_KEY_TOKEN = Deno.env.get('CF_TURN_KEY_API_TOKEN') ?? '';
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://socialtush.com,https://www.socialtush.com,http://localhost:8765')
  .split(',').map((s) => s.trim()).filter(Boolean);
const admin = createClient(SB_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

// ---------------------------------------------------------------- small helpers
async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    const code = (error as { code?: string }).code ?? '';
    const status = code === 'P0429' ? 429 : code === 'P0404' ? 404 : code === 'P0409' ? 409 : code === 'P0401' ? 401 : code === '22023' ? 400 : 500;
    if (status === 500) console.error(fn, error.message);
    throw new HttpError(status, status === 500 ? 'Something went wrong. Please try again.' : error.message);
  }
  return data as T;
}
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
async function sha256(s: string) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
let hmacKey: CryptoKey | null = null;
async function hmac(s: string) {
  hmacKey ??= await crypto.subtle.importKey('raw', new TextEncoder().encode('speedtest:' + SERVICE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(s))).slice(0, 40);
}
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(v: unknown) { if (typeof v !== 'string' || !uuidRe.test(v)) throw new HttpError(400, 'Invalid request.'); return v; }
function key(v: unknown) { if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{32,64}$/.test(v)) throw new HttpError(400, 'Invalid request.'); return v; }
function date(v: unknown) { if (typeof v !== 'string' || !v) return null; const d = new Date(v); return isNaN(+d) ? null : d.toISOString(); }

function isV4(s: string) { const p = s.split('.'); return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255); }
function isV6(s: string) { return s.includes(':') && /^[0-9a-f:.]+$/i.test(s) && s.length <= 45; }
function privateIp(ip: string) {
  if (isV4(ip)) { const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128); }
  const l = ip.toLowerCase(); return l === '::1' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
}
function callerIp(req: Request) {
  const c = [...(req.headers.get('x-forwarded-for') ?? '').split(','), req.headers.get('cf-connecting-ip') ?? '', req.headers.get('x-real-ip') ?? '']
    .map((s) => s.trim().replace(/^\[|\]$/g, ''));
  return c.find((ip) => (isV4(ip) || isV6(ip)) && !privateIp(ip)) ?? '';
}

// in-memory burst limiter (per function instance) on top of the database limit per network
const hits = new Map<string, number[]>();
function burst(k: string, perMin: number) {
  const now = Date.now(), arr = (hits.get(k) ?? []).filter((t) => now - t < 60e3);
  if (arr.length >= perMin) { hits.set(k, arr); return true; }
  arr.push(now); hits.set(k, arr); if (hits.size > 20000) hits.clear(); return false;
}

async function getJson(url: string, ms = 4000, init: RequestInit = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...init, signal: ctl.signal }); return { status: r.status, body: await r.json().catch(() => null) }; }
  catch { return { status: 0, body: null }; } finally { clearTimeout(t); }
}

// ---------------------------------------------------------------- server-side network lookup (stored for statistics)
// Uses the same providers as the IP checker. Nothing is invented: unknown fields stay null.
async function network(ip: string) {
  if (!ip) return {};
  const [ia, pc] = await Promise.all([
    getJson('https://api.ipapi.is/?q=' + encodeURIComponent(ip)),
    PROXYCHECK_KEY ? getJson(`https://proxycheck.io/v2/${encodeURIComponent(ip)}?vpn=1&asn=1&key=${encodeURIComponent(PROXYCHECK_KEY)}`) : Promise.resolve({ status: 0, body: null }),
  ]);
  const a: any = ia.status === 200 && ia.body && !ia.body.error ? ia.body : null;
  const p: any = pc.status === 200 && pc.body && pc.body.status !== 'error' ? pc.body[ip] : null;
  const loc = a?.location ?? {};
  return {
    isp: p?.provider ?? a?.company?.name ?? a?.asn?.org ?? null,
    org: p?.organisation ?? a?.asn?.org ?? null,
    asn: p?.asn ?? (a?.asn?.asn ? 'AS' + a.asn.asn : null),
    country_code: p?.isocode ?? loc.country_code ?? null,
    country: p?.country ?? loc.country ?? null,
    region: p?.region ?? loc.state ?? null,
    city: p?.city ?? loc.city ?? null,
    timezone: p?.timezone ?? loc.timezone ?? null,
    ip_version: isV4(ip) ? 4 : 6,
    conn_type: p?.type ?? null,
    vpn: p ? (p.proxy === 'yes' || p.vpn === 'yes') : (a && typeof a.is_vpn === 'boolean' ? (a.is_vpn || a.is_proxy || a.is_tor) : null),
  };
}

// ---------------------------------------------------------------- config served to the page
async function publicConfig() {
  const c = await rpc<Record<string, any>>('st_speed_cfg', {});
  const servers = (Array.isArray(c.servers) ? c.servers : []).filter((s: any) => s && s.enabled !== false && /^https:\/\//.test(s.download_url ?? '') && /^https:\/\//.test(s.upload_url ?? ''))
    .map((s: any) => ({ id: String(s.id).slice(0, 40), name: String(s.name ?? s.id).slice(0, 80), download_url: s.download_url, upload_url: s.upload_url,
      meta_url: /^https:\/\//.test(s.meta_url ?? '') ? s.meta_url : null, locations_url: /^https:\/\//.test(s.locations_url ?? '') ? s.locations_url : null }));
  return {
    thresholds: c.thresholds, latency: c.latency, jitter: c.jitter, loss: c.loss, bloat: c.bloat, headroom_pct: c.headroom_pct, streams: c.streams,
    data_saver_default: c.data_saver_default === true, retention_days: c.retention_days, servers,
    packet_loss: Boolean(TURN_KEY_ID && TURN_KEY_TOKEN),
  };
}

// ---------------------------------------------------------------- health probe (one per 5 minutes at most)
async function health() {
  const due = await rpc<boolean>('st_speed_health_due', { p_minutes: 5 });
  if (due) {
    const cfg = await publicConfig();
    for (const s of cfg.servers) {
      const t0 = performance.now();
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
      let ok = false, status = 0, err: string | null = null, colo: string | null = null;
      try {
        const u = new URL(s.download_url); u.searchParams.set('bytes', '0');
        const r = await fetch(u, { signal: ctl.signal, headers: { 'Cache-Control': 'no-store' } });
        await r.arrayBuffer(); status = r.status; ok = r.ok;
        colo = (r.headers.get('cf-ray') ?? '').split('-')[1] ?? null;
        if (!ok) err = 'HTTP ' + r.status;
      } catch (e) { err = e instanceof Error && e.name === 'AbortError' ? 'timeout' : 'network error'; } finally { clearTimeout(t); }
      await rpc('st_speed_health_add', { p_server: s.id, p_ok: ok, p_status: status || null, p_rtt: ok ? Math.round((performance.now() - t0) * 10) / 10 : null, p_colo: colo, p_error: err });
    }
  }
  const { data } = await admin.from('speedtest_health').select('checked_at, server_id, ok, status, rtt_ms, colo, error').order('checked_at', { ascending: false }).limit(5);
  return { probed: due, latest: data ?? [] };
}

// ---------------------------------------------------------------- TURN credentials for packet loss (only if configured)
async function turn() {
  if (!TURN_KEY_ID || !TURN_KEY_TOKEN) throw new HttpError(404, 'Packet loss measurement is not configured.');
  const r = await getJson(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(TURN_KEY_ID)}/credentials/generate`, 6000, {
    method: 'POST', headers: { Authorization: 'Bearer ' + TURN_KEY_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 600 }),
  });
  const ice: any = r.body?.iceServers;
  if (r.status !== 201 && r.status !== 200 || !ice?.username) throw new HttpError(502, 'Packet loss measurement is unavailable right now.');
  return { username: ice.username, credential: ice.credential, urls: ice.urls };
}

// ---------------------------------------------------------------- handler
Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, origin);
  const ip = callerIp(req);
  try {
    // read at most 64 KB; anything larger is refused (the rest of the upload is discarded, never buffered)
    const len = Number(req.headers.get('content-length') ?? '0');
    if (len > 65536) { await req.body?.cancel().catch(() => {}); throw new HttpError(413, 'Request too large.'); }
    let raw = '';
    if (req.body) {
      const rd = req.body.getReader(), dec = new TextDecoder(); let total = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        total += value.byteLength;
        if (total > 65536) { await rd.cancel().catch(() => {}); throw new HttpError(413, 'Request too large.'); }
        raw += dec.decode(value, { stream: true });
      }
      raw += dec.decode();
    }
    let b: Record<string, any>;
    try { b = JSON.parse(raw || '{}'); } catch { throw new HttpError(400, 'Invalid request.'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'Invalid request.');
    const action = String(b.action ?? '');
    const rateKey = ip ? await sha256('rl' + ip) : 'noip';
    if (action !== 'health' && burst(rateKey, action.startsWith('admin.') ? 120 : 40)) throw new HttpError(429, 'Too many requests. Please wait a minute.');

    // optional user (history) / required admin
    let me: string | null = null;
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (token && token.split('.').length === 3) {
      const { data } = await admin.auth.getUser(token);
      me = data?.user?.id ?? null;
    }
    let role: string | null = null;
    if (action.startsWith('admin.')) {
      if (!me) throw new HttpError(401, 'Please log in.');
      const { data: r } = await admin.from('admin_roles').select('role').eq('user_id', me).maybeSingle();
      role = r?.role ?? null;
      if (!role) throw new HttpError(403, 'You do not have access to this area.');
    }

    let out: unknown;
    switch (action) {
      case 'config': out = await publicConfig(); break;
      case 'begin': {
        const day = new Date().toISOString().slice(0, 10);
        const ipHash = ip ? await hmac(day + '|' + ip) : null;     // changes every day; erased after 48 h
        const net = await network(ip);
        const r = await rpc<{ id: string; ref: string }>('st_speed_begin', {
          p_ip_hash: ipHash, p_user: me && b.save_history === true ? me : null, p_key_hash: await sha256(key(b.key)),
          p_data: { data_saver: b.data_saver === true, server_id: String(b.server_id ?? '').slice(0, 40), browser: String(b.browser ?? '').slice(0, 40), device: b.device },
          p_net: net,
        });
        out = { ...r, saved_to_history: Boolean(me && b.save_history === true) };
        break;
      }
      case 'finish': out = await rpc('st_speed_finish', { p_id: uuid(b.id), p_key_hash: await sha256(key(b.key)), p_data: b.data ?? {} }); break;
      case 'share': out = await rpc('st_speed_share', { p_id: uuid(b.id), p_key_hash: await sha256(key(b.key)), p_isp: b.isp === true, p_location: b.location === true }); break;
      case 'shared': out = await rpc('st_speed_shared', { p_token: String(b.token ?? '').slice(0, 20) }); break;
      case 'history': if (!me) throw new HttpError(401, 'Please log in to see your history.'); out = await rpc('st_speed_history', { p_user: me }); break;
      case 'history.delete': if (!me) throw new HttpError(401, 'Please log in.'); out = await rpc('st_speed_history_delete', { p_user: me, p_id: b.id == null ? null : uuid(b.id) }); break;
      case 'turn': out = await turn(); break;
      case 'health': out = await health(); break;
      case 'admin.stats': case 'admin.export': {
        const to = date(b.to) ?? new Date().toISOString(), from = date(b.from) ?? new Date(Date.now() - 30 * 864e5).toISOString();
        if (+new Date(to) <= +new Date(from) || +new Date(to) - +new Date(from) > 3660 * 864e5) throw new HttpError(400, 'Choose a valid date range.');
        out = await rpc(action === 'admin.stats' ? 'st_speed_stats' : 'st_speed_export', { p_from: from, p_to: to });
        break;
      }
      case 'admin.settings.set': {
        if (role !== 'superadmin') throw new HttpError(403, 'Only the superadmin can change speed test settings.');
        const v = b.value;
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Invalid settings.');
        const allowed = ['thresholds', 'latency', 'jitter', 'loss', 'bloat', 'headroom_pct', 'streams', 'retention_days', 'data_saver_default', 'rate_hour', 'rate_day', 'servers'];
        const clean: Record<string, unknown> = {};
        for (const k of Object.keys(v)) if (allowed.includes(k)) clean[k] = v[k];
        const t = clean.thresholds as any;
        if (t && !(Number(t.medium_from_mbps) > 0 && Number(t.fast_from_mbps) > Number(t.medium_from_mbps) && Number(t.fast_from_mbps) <= 100000)) throw new HttpError(400, 'The FAST threshold must be higher than the MEDIUM threshold.');
        if (clean.retention_days != null && !(Number(clean.retention_days) >= 7 && Number(clean.retention_days) <= 3650)) throw new HttpError(400, 'Retention must be between 7 and 3650 days.');
        if (clean.headroom_pct != null && !(Number(clean.headroom_pct) >= 20 && Number(clean.headroom_pct) <= 100)) throw new HttpError(400, 'Headroom must be between 20% and 100%.');
        for (const k of ['rate_hour', 'rate_day']) if (clean[k] != null && !(Number.isInteger(clean[k]) && (clean[k] as number) >= 1 && (clean[k] as number) <= 1000)) throw new HttpError(400, 'Rate limits must be whole numbers from 1 to 1000.');
        if (clean.servers != null) {
          if (!Array.isArray(clean.servers) || clean.servers.length < 1 || clean.servers.length > 5) throw new HttpError(400, 'Configure between 1 and 5 test servers.');
          for (const s of clean.servers as any[]) {
            if (!s || !/^[a-z0-9-]{2,40}$/.test(s.id ?? '') || !/^https:\/\/[^\s]+$/.test(s.download_url ?? '') || !/^https:\/\/[^\s]+$/.test(s.upload_url ?? '')) throw new HttpError(400, 'Each server needs an id and HTTPS download and upload URLs.');
          }
          if (!(clean.servers as any[]).some((s) => s.enabled !== false)) throw new HttpError(400, 'At least one server must stay enabled.');
        }
        out = await rpc('st_speed_settings_set', { p_actor: me, p_value: clean, p_ip: ip ? ip.replace(/\.\d+$/, '.x') : null, p_ua: (req.headers.get('user-agent') ?? '').slice(0, 300) });
        break;
      }
      default: throw new HttpError(400, 'Unknown action.');
    }
    return json({ data: out }, 200, origin);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status, origin);
    console.error('speedtest error', e instanceof Error ? e.message : e);
    return json({ error: 'Something went wrong. Please try again.' }, 500, origin);
  }
});

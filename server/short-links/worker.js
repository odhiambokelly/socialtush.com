/* SocialTush short links: a Cloudflare Worker on the route socialtush.com/go/*  (setup: README.md in this folder)
 *
 *   GET  /go/<name>        302 to the saved address (a true redirect, so WhatsApp, Facebook and email previews work)
 *   GET  /go/<name>+       safety page: shows where the link goes, and lets anyone report it
 *   POST /go/api/create    {url, slug?}          -> {slug, short, key}
 *   POST /go/api/stats     {items:[{slug,key}]}  -> {items:[{slug,url,clicks,days,status}]}
 *   POST /go/api/update    {slug, key, url}      POST /go/api/delete {slug, key}      POST /go/api/report {slug, reason}
 *
 * Needs one D1 database bound as DB. Tables are created on first use. No API keys.
 * Turn a link off by hand (D1 -> Console):  UPDATE links SET status='blocked' WHERE slug='name';
 */
const SITE = 'https://socialtush.com';
const PER_HOUR = 15, PER_DAY = 50, MAX_URL = 2048, REPORTS_TO_WARN = 3, RECHECK_MS = 24 * 3600e3;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';                       // no 0/o, 1/l/i
const RESERVED = new Set(['api', 'go', 'admin', 'login', 'signin', 'signup', 'logout', 'account', 'dashboard', 'portal', 'pay', 'support', 'help', 'official', 'socialtush', 'security', 'billing', 'invoice', 'refund', 'status']);
// names scammers use to look like a bank, wallet or login page
const RISKY = /(paypal|m-?pesa|safaricom|airtel-?money|equity-?bank|bank|wallet|metamask|binance|coinbase|crypto-?giveaway|airdrop|log-?in|sign-?in|verif(y|ication)|password|passcode|account-?(update|locked|suspended)|apple-?id|icloud|microsoft|office-?365|netflix|whatsapp-?(gold|web)|gov(ernment)?-?grant|(^|-)(kra|irs|hmrc|kcb|otp)(-|$))/;
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'v.gd', 'buff.ly', 'cutt.ly', 'rebrand.ly', 'rb.gy', 'shorturl.at', 't.ly', 'tiny.cc', 'bl.ink', 'short.io', 'adf.ly', 'shorte.st', 'ouo.io', 'soo.gd', 's.id', 'lnkd.in', 'dub.sh', 'qr.ae', 'u.to', 'urlz.fr', 'tny.im', 'x.gd', 'surl.li', 'clck.ru']);
const FILES = /\.(exe|msi|scr|bat|cmd|com|pif|vbs|js|jar|ps1|hta|lnk|iso|img|dmg|pkg|apk|xapk|ipa)$/i;
const BOTS = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|discord|slack|preview|curl|wget|python|headless|monitor/i;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS links (slug TEXT PRIMARY KEY, url TEXT NOT NULL, key_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', clicks INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, custom INTEGER NOT NULL DEFAULT 0, who TEXT, created INTEGER NOT NULL, checked INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS links_who ON links (who, created)`,
  `CREATE TABLE IF NOT EXISTS clicks (slug TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, day))`,
  `CREATE TABLE IF NOT EXISTS reports (slug TEXT NOT NULL, who TEXT NOT NULL, reason TEXT, created INTEGER NOT NULL, PRIMARY KEY (slug, who))`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
];
let salt = '';
async function setup(db) {
  if (salt) return;
  await db.batch(SCHEMA.map((q) => db.prepare(q)));
  await db.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('salt', ?)`).bind(random(40)).run();
  salt = (await db.prepare(`SELECT v FROM meta WHERE k = 'salt'`).first()).v;
}

const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function random(n) {
  let s = '';
  while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 248 && s.length < n) s += LETTERS[b % 31];
  return s;
}
async function sha(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
class Bad extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }

/* ---------- checks ---------- */
export function cleanUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) throw new Bad('Paste the link you want to shorten.');
  if (s.length > MAX_URL) throw new Bad('That link is too long. The limit is 2,048 characters.');
  if (/[\s\u0000-\u001f\u007f\\]/.test(s)) throw new Bad('That link contains spaces or characters that are not allowed.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[a-z0-9.-]+:\d/i.test(s)) s = 'https://' + s;
  let u; try { u = new URL(s); } catch { throw new Bad('That does not look like a web address. Example: https://example.com/page'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Bad('Only http and https links can be shortened.');
  if (u.username || u.password) throw new Bad('Links that contain a username or password cannot be shortened.');
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (h.includes(':') || /^[\d.]+$/.test(h)) throw new Bad('Links to an IP address cannot be shortened. Use a domain name.');
  if (!h.includes('.') || /\.(local|localhost|internal|lan|home|corp|test|example|invalid|onion)$/.test(h)) throw new Bad('That address is not on the public internet.');
  if ((h === 'socialtush.com' || h === 'www.socialtush.com') && /^\/go(\/|$)/i.test(u.pathname)) throw new Bad('That is already a SocialTush short link.');
  if (SHORTENERS.has(h.replace(/^www\./, ''))) throw new Bad('That is already a short link. Paste the full address it opens instead.');
  return u.href;
}
export function cleanSlug(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) || s.length < 3 || s.length > 40) throw new Bad('Use 3 to 40 letters, numbers or single hyphens for the name. Example: summer-sale');
  if (RESERVED.has(s) || RISKY.test(s)) throw new Bad('That name is reserved to protect people from scams. Please choose another one.');
  return s;
}
/* Cloudflare's public family-safe resolver answers 0.0.0.0 for known malware and phishing domains. */
async function domainState(url) {
  const h = new URL(url).hostname;
  const r = await fetch('https://security.cloudflare-dns.com/dns-query?type=A&name=' + encodeURIComponent(h), { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error('dns ' + r.status);
  const j = await r.json(), a = (j.Answer || []).filter((x) => x.type === 1).map((x) => x.data);
  if (a.includes('0.0.0.0') || /Censored|Blocked|Filtered/i.test(JSON.stringify(j.Comment || ''))) return 'bad';
  return j.Status === 3 ? 'missing' : 'ok';
}
async function checkUrl(raw) {
  const url = cleanUrl(raw);
  let st; try { st = await domainState(url); } catch { throw new Bad('We could not check that link for safety just now. Please try again in a minute.', 503); }
  if (st === 'bad') throw new Bad('That website is on a malware or phishing list, so it cannot be shortened.');
  if (st === 'missing') throw new Bad('That website does not exist. Check the spelling of the address.');
  return url;
}

/* ---------- API ---------- */
const json = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' } });

async function api(name, req, env) {
  if (req.method !== 'POST') throw new Bad('Use POST.', 405);
  const from = req.headers.get('origin');
  if (from && from !== SITE && from !== 'https://www.socialtush.com' && from !== env.DEV_ORIGIN) throw new Bad('Not allowed from this website.', 403);
  if (!/^application\/json/i.test(req.headers.get('content-type') || '')) throw new Bad('Send JSON.', 415);
  const text = await req.text();
  if (text.length > 20000) throw new Bad('That request is too large.', 413);
  let b; try { b = JSON.parse(text); } catch { throw new Bad('Send valid JSON.'); }
  if (!b || typeof b !== 'object') throw new Bad('Send valid JSON.');
  const db = env.DB; await setup(db);
  const ip = req.headers.get('cf-connecting-ip') || 'local', now = Date.now();
  const who = await sha(salt + day() + ip);                                    // changes every day; the address itself is never saved
  const own = async () => {
    const row = await db.prepare('SELECT * FROM links WHERE slug = ?').bind(String(b.slug || '').toLowerCase()).first();
    if (!row || row.key_hash !== await sha(String(b.key || ''))) throw new Bad('This link was not found, or it was made on another device.', 404);
    return row;
  };

  if (name === 'create') {
    const slug = b.slug ? cleanSlug(b.slug) : '';
    const c = await db.prepare('SELECT COUNT(*) d, COALESCE(SUM(created > ?), 0) h FROM links WHERE who = ?').bind(now - 3600e3, who).first();
    if (c.h >= PER_HOUR) throw new Bad('You have made ' + PER_HOUR + ' links in the last hour. Please try again later.', 429);
    if (c.d >= PER_DAY) throw new Bad('You have reached today\u2019s limit of ' + PER_DAY + ' links. Please come back tomorrow.', 429);
    const url = await checkUrl(b.url), key = random(32), kh = await sha(key);
    for (let i = 0; i < 6; i++) {
      const s = slug || random(i < 4 ? 6 : 8);
      if (!slug && RISKY.test(s)) continue;
      const r = await db.prepare('INSERT OR IGNORE INTO links (slug, url, key_hash, custom, who, created, checked) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(s, url, kh, slug ? 1 : 0, who, now, now).run();
      if (r.meta.changes) return json({ slug: s, url, short: SITE + '/go/' + s, key });
      if (slug) throw new Bad('That name is already taken. Try another one.', 409);
    }
    throw new Bad('Please try again.', 503);
  }
  if (name === 'stats') {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50), out = [];
    if (!items.length) return json({ items: out });
    const rows = await db.batch(items.map((i) => db.prepare('SELECT slug, url, key_hash, status, clicks, created FROM links WHERE slug = ?').bind(String(i && i.slug || ''))));
    const since = day(now - 6 * 86400e3);
    for (let i = 0; i < items.length; i++) {
      const r = rows[i].results[0];
      if (r && r.key_hash === await sha(String(items[i].key || ''))) out.push({ slug: r.slug, url: r.url, status: r.status, clicks: r.clicks, created: r.created });
    }
    if (out.length) {
      const d = await db.batch(out.map((o) => db.prepare('SELECT COALESCE(SUM(n), 0) n FROM clicks WHERE slug = ? AND day >= ?').bind(o.slug, since)));
      out.forEach((o, i) => { o.week = d[i].results[0].n; });
    }
    return json({ items: out });
  }
  if (name === 'update') {
    const row = await own();
    if (row.status === 'blocked') throw new Bad('This link was turned off for safety and cannot be changed.', 403);
    const url = await checkUrl(b.url);
    await db.prepare('UPDATE links SET url = ?, checked = ? WHERE slug = ?').bind(url, now, row.slug).run();
    return json({ slug: row.slug, url });
  }
  if (name === 'delete') {
    const row = await own();
    // the name stays reserved, so nobody else can take over a link that is already printed or shared
    await db.batch([db.prepare(`UPDATE links SET status = CASE status WHEN 'blocked' THEN 'blocked' ELSE 'deleted' END, url = '' WHERE slug = ?`).bind(row.slug), db.prepare('DELETE FROM clicks WHERE slug = ?').bind(row.slug)]);
    return json({ slug: row.slug, deleted: true });
  }
  if (name === 'report') {
    const row = await db.prepare('SELECT slug FROM links WHERE slug = ?').bind(String(b.slug || '').toLowerCase()).first();
    if (!row) throw new Bad('That short link does not exist.', 404);
    const r = await db.prepare('INSERT OR IGNORE INTO reports (slug, who, reason, created) VALUES (?, ?, ?, ?)').bind(row.slug, await sha(salt + ip + row.slug), String(b.reason || '').slice(0, 300), now).run();
    if (r.meta.changes) await db.prepare('UPDATE links SET reports = reports + 1 WHERE slug = ?').bind(row.slug).run();
    return json({ ok: true });
  }
  throw new Bad('Not found.', 404);
}

/* ---------- pages ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(code, title, body) {
  const nonce = random(16);
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | SocialTush</title><meta name="robots" content="noindex"><link rel="icon" href="/assets/images/400_640c788b15514-aspect-ratio-1-1-width-48-format-png.png"><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:#f6faf8;color:#3d4b4a;font:16px/1.6 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",sans-serif}main{width:100%;max-width:540px;background:#fff;border:1px solid #e2ebe8;border-radius:16px;padding:28px 24px}
.b{display:flex;align-items:center;gap:.6rem;font-weight:800;color:#14201f;text-decoration:none;margin-bottom:1.4rem}.b img{width:36px;height:36px;border-radius:50%}h1{font-size:1.4rem;line-height:1.3;color:#14201f;margin:0 0 .6rem}p{margin:0 0 1rem}.u{background:#f6faf8;border:1px solid #e2ebe8;border-radius:10px;padding:.7rem .85rem;overflow-wrap:anywhere;color:#14201f}.h{font-weight:700}
.a{display:inline-block;background:#0b7f7c;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:.7rem 1.3rem;margin:0 .5rem .6rem 0}.a.g{background:none;color:#0b7f7c;border:1px solid #0b7f7c}button{font:inherit;background:none;border:0;padding:.4rem 0;color:#b42318;text-decoration:underline;cursor:pointer}a:focus-visible,button:focus-visible{outline:3px solid #f9d51c;outline-offset:2px}
</style></head><body><main><a class="b" href="/"><img src="/assets/images/400_640c7883f383c.png" alt="">SocialTush</a>${body.replace('<script>', `<script nonce="${nonce}">`)}</main></body></html>`, { status: code, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'` } });
}
const HOME = '<a class="a" href="/url-shortener">Make a free short link</a><a class="a g" href="/">Go to SocialTush</a>';
function gate(row, title, text) {
  const u = new URL(row.url);
  return page(200, title, `<h1>${title}</h1><p>${text}</p><p class="u"><span class="h">${esc(u.hostname)}</span><br>${esc(row.url)}</p><p><a class="a" rel="noopener noreferrer nofollow" href="${esc(row.url)}">Continue to ${esc(u.hostname.replace(/^www\./, ''))}</a></p><p>Short links are made by the people who use our free tool, not by SocialTush. Never enter a password or PIN on a page you do not trust.</p><button type="button" id="r">Report this link</button><script>document.getElementById('r').onclick=async function(){this.disabled=true;var ok=false;try{ok=(await fetch('/go/api/report',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({slug:${JSON.stringify(row.slug)}})})).ok}catch(e){}this.disabled=ok;this.textContent=ok?'Thank you. We received your report.':'That did not work. Please try again.'}</script>`);
}

async function follow(path, req, env, ctx) {
  const preview = path.endsWith('+'), slug = path.replace(/\+$/, '').replace(/\/+$/, '').toLowerCase();
  let row = null;
  if (/^[a-z0-9-]{3,40}$/.test(slug)) {
    try { row = await env.DB.prepare('SELECT slug, url, status, reports, checked FROM links WHERE slug = ?').bind(slug).first(); }
    catch (e) { if (!/no such table/i.test(String(e))) throw e; }
  }
  if (!row) return page(404, 'Short link not found', '<h1>This short link does not exist</h1><p>Check the spelling, or ask the person who sent it for a new one.</p>' + HOME);
  if (row.status === 'deleted') return page(410, 'Short link removed', '<h1>This short link was removed</h1><p>The person who made it has deleted it.</p>' + HOME);
  if (row.status === 'blocked') return page(410, 'Short link turned off', '<h1>This short link was turned off</h1><p>It broke our safety rules or leads to a website on a malware or phishing list.</p>' + HOME);
  if (Date.now() - row.checked > RECHECK_MS) ctx.waitUntil((async () => {           // websites can turn bad later: check again once a day
    const bad = await domainState(row.url).then((s) => s === 'bad', () => null);
    if (bad !== null) await env.DB.prepare(`UPDATE links SET checked = ?, status = CASE WHEN ? AND status = 'active' THEN 'blocked' ELSE status END WHERE slug = ? AND url = ?`).bind(Date.now(), bad ? 1 : 0, slug, row.url).run();
  })());
  if (preview) return gate(row, 'Where this link goes', 'This SocialTush short link opens the address below.');
  if (row.reports >= REPORTS_TO_WARN) return gate(row, 'Be careful with this link', 'Several people have reported this short link. Only continue if you trust the person who sent it.');
  if (FILES.test(new URL(row.url).pathname)) return gate(row, 'This link downloads a program', 'It opens an app or program file. Only continue if you trust the person who sent it.');
  if (req.method === 'GET' && !BOTS.test(req.headers.get('user-agent') || 'bot') && !/prefetch|preview/i.test((req.headers.get('sec-purpose') || '') + (req.headers.get('purpose') || '')))
    ctx.waitUntil(env.DB.batch([env.DB.prepare('UPDATE links SET clicks = clicks + 1 WHERE slug = ?').bind(slug), env.DB.prepare('INSERT INTO clicks (slug, day, n) VALUES (?, ?, 1) ON CONFLICT (slug, day) DO UPDATE SET n = n + 1').bind(slug, day())]));
  return new Response(null, { status: 302, headers: { location: row.url, 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer-when-downgrade' } });
}

export default {
  async fetch(req, env, ctx) {
    const p = new URL(req.url).pathname.replace(/^\/go\/?/i, '');
    try {
      if (/^api\//i.test(p)) {
        try { return await api(p.slice(4).replace(/\/+$/, ''), req, env); }
        catch (e) { if (e instanceof Bad) return json({ error: e.message }, e.code); throw e; }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
      if (!p) return Response.redirect(SITE + '/url-shortener', 302);
      let d; try { d = decodeURIComponent(p); } catch { d = p; }
      return await follow(d, req, env, ctx);
    } catch (e) {
      console.error(e && e.stack || e);
      return /^api\//i.test(p) ? json({ error: 'The short link service has a problem right now. Please try again in a minute.' }, 500)
        : page(500, 'Please try again', '<h1>Something went wrong</h1><p>Please try this link again in a minute.</p>' + HOME);
    }
  },
};

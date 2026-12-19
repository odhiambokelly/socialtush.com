/**
 * SocialTush website monitoring: pure logic (no network, no DOM).
 * Used by the Supabase edge function (copied in at build time) and by the unit tests.
 *
 * A "result" is what fetch.php returned: { ok, httpStatus, json }.
 * A snapshot holds the facts we compare between runs. If a check could not be done
 * (our fetcher was busy, the site's firewall blocked us), the run is "inconclusive":
 * the old snapshot is kept and nobody is emailed.
 */

export const SSL_STEPS = [30, 14, 7, 0];

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const attr = (tag, name) => { const m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };

/** title, description, canonical and robots meta from the HTML head */
export function parseHead(html) {
  const head = String(html || '').slice(0, 400000).split(/<body[\s>]/i)[0].replace(/<!--[\s\S]*?-->/g, '');
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  const out = { title: t ? decode(t[1]).slice(0, 300) : null, description: null, canonical: null, robots: '' };
  const robots = [];
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const name = (attr(m[0], 'name') || attr(m[0], 'property') || '').toLowerCase();
    const content = attr(m[0], 'content');
    if (name === 'description' && out.description === null) out.description = decode(content).slice(0, 500);
    if (name === 'robots' || name === 'googlebot') robots.push((content || '').toLowerCase());
  }
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attr(m[0], 'rel') || '').toLowerCase().split(/\s+/);
    if (rel.includes('canonical') && out.canonical === null) out.canonical = decode(attr(m[0], 'href')).slice(0, 2048);
  }
  out.robots = robots.join(', ');
  return out;
}

export function robotsTokens(s) { return String(s || '').toLowerCase().split(/[,\s]+/).map((x) => x.trim()).filter(Boolean); }
export const isNoindex = (s) => { const t = robotsTokens(s); return t.includes('noindex') || t.includes('none'); };

/** Does robots.txt stop Googlebot (or *) from crawling this URL? Longest match wins, Allow wins ties. */
export function robotsBlocks(txt, url) {
  let path;
  try { const u = new URL(url); path = u.pathname + u.search; } catch (e) { return false; }
  const groups = []; let cur = null, lastWasAgent = false;
  for (const raw of String(txt || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push({ allow: k === 'allow', p: v });
  }
  const pick = groups.filter((g) => g.agents.some((a) => a === 'googlebot')); const use = pick.length ? pick : groups.filter((g) => g.agents.includes('*'));
  let best = null;
  for (const g of use) for (const r of g.rules) {
    if (!r.p) continue;
    const re = new RegExp('^' + r.p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || r.p.length > best.p.length || (r.p.length === best.p.length && r.allow))) best = r;
  }
  return !!best && !best.allow;
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
const normRobots = (t) => String(t || '').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !/^sitemap\s*:/i.test(l)).join('\n');

// fetch.php page-mode error codes. Site failures are real (alert after a re-check); the rest mean "could not check".
export const SITE_ERRORS = new Set(['dns', 'connect', 'timeout', 'ssl', 'redirect_loop']);

/** Which firewall answered instead of the page? Same rule as the SEO Checker crawler (seo-audit.js). */
export function firewallName(status, headers, body) {
  if (![401, 403, 429, 503].includes(status)) return null;
  const b = String(body || '').slice(0, 60000), hd = headers || {}, sv = String(hd.server || '').toLowerCase();
  if (hd['cf-mitigated'] || /cloudflare/.test(sv) && status !== 503 || /challenge-platform|cf-error-details|Attention Required/i.test(b)) return 'Cloudflare';
  if (/sucuri/i.test(sv + b)) return 'Sucuri';
  if (/wordfence/i.test(b)) return 'Wordfence';
  if (/imunify|bitninja/i.test(b)) return "the web host's firewall";
  if (/akamai|incapsula|imperva|ddos-guard|mod_security|access denied|blocked/i.test(sv + b)) return 'a firewall';
  return null;
}

/** Was the fetch itself usable? Returns null when usable, or a reason when the run must be inconclusive. */
export function unusable(r) {
  if (!r || !r.httpStatus) return 'our checker did not answer';
  if (r.httpStatus === 429) return 'our checker was busy (hourly limit)';
  if (!r.json) return 'our checker gave no data (HTTP ' + r.httpStatus + ')';
  const j = r.json;
  if (j.error) {
    if (SITE_ERRORS.has(j.error)) return null;
    if (j.error === 'rate_limited' || j.error === 'busy') return 'our checker was busy';
    if (j.error === 'blocked' || j.error === 'invalid') return 'this address cannot be checked: ' + (j.message || j.error);
    return 'our checker refused the request (' + j.error + ')';
  }
  if (typeof j.status !== 'number') return 'our checker gave no status';
  if (j.status === 429) return 'the site asked us to slow down (HTTP 429)';
  const fw = firewallName(j.status, j.headers, j.body);
  if (fw) return fw + ' blocked our checker (HTTP ' + j.status + '). Allow IP 92.249.46.139 to monitor this page';
  return null;
}

/** Is this a real "site is down / broken" answer (needs a second look before alerting)? */
export function looksDown(r) {
  const j = r && r.json;
  if (!j) return false;
  if (j.error) return SITE_ERRORS.has(j.error);
  return typeof j.status === 'number' && (j.status >= 500 || [0, 401, 403, 404, 410].includes(j.status));
}

/** Build a snapshot from fetch.php answers. `ssl` may be null when the SSL check was skipped this run. */
export function snapshot(url, page, robots, ssl, now = Date.now()) {
  const j = page.json || {};
  const s = { checkedAt: new Date(now).toISOString(), url };
  if (j.error && j.status === undefined) { s.status = 0; s.error = j.message || j.error; }
  else {
    s.status = j.status; s.finalUrl = j.finalUrl || url; s.redirects = (j.redirects || []).length;
    s.ms = j.ms ?? null;
    const head = /html/i.test(j.contentType || '') ? parseHead(j.body) : { title: null, description: null, canonical: null, robots: '' };
    const xr = (j.headers && (j.headers['x-robots-tag'] || '')) || '';
    s.title = head.title; s.description = head.description; s.canonical = head.canonical;
    s.noindex = isNoindex(head.robots) || isNoindex(xr);
  }
  const rj = robots && robots.json;
  if (rj && typeof rj.status === 'number') {
    if (rj.status === 200 && /text\/plain/i.test(rj.contentType || 'text/plain')) { s.robotsHash = hash(normRobots(rj.body)); s.blocked = robotsBlocks(rj.body, s.finalUrl || url); }
    else if (rj.status >= 400 && rj.status < 500) { s.robotsHash = 'none'; s.blocked = false; }
  }
  const sj = ssl && ssl.json;
  if (sj && typeof sj.daysLeft === 'number') { s.sslDays = sj.daysLeft; s.sslTrusted = !!sj.trusted && sj.hostnameMatches !== false; s.sslCheckedAt = s.checkedAt; }
  return s;
}

function sslBucket(d) { if (typeof d !== 'number') return null; let b = null; for (const t of SSL_STEPS) if (d <= t) b = t; return b; }

/** Differences worth an email. Each change: { key, label, from, to, severity } */
export function diff(prev, cur) {
  const out = [];
  if (!prev) return out;
  const add = (key, label, from, to, severity) => out.push({ key, label, from: from ?? null, to: to ?? null, severity });
  if (prev.status !== cur.status) {
    const bad = (x) => !x || x >= 400;
    add('status', bad(cur.status) ? 'The page stopped working' : bad(prev.status) ? 'The page is working again' : 'The HTTP status changed', prev.status || prev.error || 'no answer', cur.status || cur.error || 'no answer', bad(cur.status) ? 'error' : 'notice');
  }
  if (cur.status >= 200 && cur.status < 400 && prev.status >= 200 && prev.status < 400) {
    if ((prev.finalUrl || '') !== (cur.finalUrl || '')) add('finalUrl', 'The page now redirects somewhere else', prev.finalUrl, cur.finalUrl, 'warning');
    if (prev.noindex !== cur.noindex) add('noindex', cur.noindex ? 'The page was set to noindex (hidden from Google)' : 'noindex was removed (the page can be indexed)', prev.noindex ? 'noindex' : 'indexable', cur.noindex ? 'noindex' : 'indexable', cur.noindex ? 'error' : 'notice');
    if ((prev.title || '') !== (cur.title || '')) add('title', cur.title ? 'The title changed' : 'The title was removed', prev.title, cur.title, cur.title ? 'notice' : 'error');
    if ((prev.description || '') !== (cur.description || '')) add('description', cur.description ? 'The meta description changed' : 'The meta description was removed', prev.description, cur.description, cur.description ? 'notice' : 'warning');
    if ((prev.canonical || '') !== (cur.canonical || '')) add('canonical', cur.canonical ? 'The canonical URL changed' : 'The canonical tag was removed', prev.canonical, cur.canonical, 'warning');
  }
  if (prev.robotsHash !== undefined && cur.robotsHash !== undefined) {
    if (prev.blocked !== cur.blocked) add('blocked', cur.blocked ? 'robots.txt now blocks Google from this page' : 'robots.txt no longer blocks this page', prev.blocked ? 'blocked' : 'allowed', cur.blocked ? 'blocked' : 'allowed', cur.blocked ? 'error' : 'notice');
    else if (prev.robotsHash !== cur.robotsHash) add('robots', 'robots.txt was edited', null, null, 'notice');
  }
  if (typeof cur.sslDays === 'number') {
    const pb = sslBucket(prev.sslDays), cb = sslBucket(cur.sslDays);
    if (cb !== null && cb !== pb && (pb === null || cb < pb)) add('ssl', cur.sslDays <= 0 ? 'The SSL certificate has expired' : 'The SSL certificate expires in ' + cur.sslDays + ' days', prev.sslDays, cur.sslDays, cur.sslDays <= 7 ? 'error' : 'warning');
    if (prev.sslTrusted === true && cur.sslTrusted === false) add('sslTrust', 'The SSL certificate is no longer trusted for this address', 'trusted', 'not trusted', 'error');
  }
  return out;
}

/** Carry forward SSL facts when this run skipped the SSL check. */
export function merge(prev, cur) {
  if (prev && cur.sslDays === undefined && typeof prev.sslDays === 'number') { cur.sslDays = prev.sslDays; cur.sslTrusted = prev.sslTrusted; cur.sslCheckedAt = prev.sslCheckedAt; }
  if (prev && cur.robotsHash === undefined && prev.robotsHash !== undefined) { cur.robotsHash = prev.robotsHash; cur.blocked = prev.blocked; }
  return cur;
}

/** Decide what to store and whether to email. lastEmailAt: ISO or null. */
export function decide(prev, cur, { lastEmailAt = null, now = Date.now(), minEmailGapHours = 20 } = {}) {
  if (!prev) return { kind: 'baseline', store: cur, changes: [], email: false };
  const changes = diff(prev, cur);
  if (!changes.length) return { kind: 'same', store: cur, changes, email: false };
  const gapOk = !lastEmailAt || (now - Date.parse(lastEmailAt)) >= minEmailGapHours * 3600e3;
  return { kind: 'change', store: cur, changes, email: gapOk };
}

/** Should this run include the (rate-limited) SSL check? Once a day at most. */
export function needSsl(prev, url, now = Date.now()) {
  if (!/^https:/i.test(url)) return false;
  if (!prev || !prev.sslCheckedAt) return true;
  return now - Date.parse(prev.sslCheckedAt) >= 20 * 3600e3;
}


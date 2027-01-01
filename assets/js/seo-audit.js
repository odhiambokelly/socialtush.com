/* SocialTush SEO checker: crawler and audit engine (no UI).
 * Pages are fetched through the SocialTush fetch service (a browser cannot read other websites directly);
 * everything is parsed and analysed here, in the visitor's browser. Every result comes from a real request. */

export const ENDPOINT = 'https://wputilityhub.net/st-seo/fetch.php';

/* Two ways to the same data server: straight to it, or through our relay on socialtush.com (server/seo-relay) for networks
   that cannot reach it, such as some VPNs. The relay has a daily limit, so it is used only when the direct way does not answer. */
const DIRECT = ENDPOINT.replace('fetch.php', ''), KEY = 'st-seo-relay';
const lab = (() => { try { return location.hostname === 'localhost' && JSON.parse(localStorage.getItem('st-lab-ways')); } catch (e) { return null; } })();
const [WAY1, WAY2] = lab || [DIRECT, 'https://socialtush.com/st-data/'];
let way = null;
const saved = { get() { try { return Date.now() - sessionStorage.getItem(KEY) < 9e5; } catch (e) { return false; } }, set(on) { try { on ? sessionStorage.setItem(KEY, Date.now()) : sessionStorage.removeItem(KEY); } catch (e) { /* private mode */ } } };
/** forget the chosen way, so the next request looks for one that works */
export function forgetWay() { way = null; saved.set(false); }
async function answers(base) {
  const c = new AbortController(), timer = setTimeout(() => c.abort(), 12000);
  try { const r = await fetch(base + 'data.php?mode=ping', { signal: c.signal, cache: 'no-store', credentials: 'omit' }); if (r.status >= 500) throw new TypeError('down'); await r.json(); return base; } finally { clearTimeout(timer); }
}
function findWay() {
  if (saved.get()) return Promise.resolve(WAY2);
  return new Promise((ok, no) => {
    let failed = 0, second = false, timer = 0;
    const lost = () => { if (++failed === 2) no(new TypeError('The data server cannot be reached.')); };
    const relay = () => { if (second) return; second = true; clearTimeout(timer); answers(WAY2).then((b) => { ok(b); }, lost); };
    timer = setTimeout(relay, 2500);
    answers(WAY1).then((b) => { clearTimeout(timer); ok(b); }, () => { relay(); lost(); });
  }).then((b) => { saved.set(b === WAY2); return b; });
}
/** a search that found nothing is never remembered, even when nobody waits for it any more */
function look() { const p = findWay(); p.catch(() => { if (way === p) way = null; }); return p; }
/** fetch for the data server; any other address is fetched as usual */
export async function serverFetch(url, opts = {}) {
  if (!url.startsWith(DIRECT)) return fetch(url, opts);
  const mine = way ||= look(), signal = opts.signal, gone = () => { if (way === mine) forgetWay(); };
  let stop; const cancelled = new Promise((_, no) => { stop = () => no(new DOMException('Cancelled', 'AbortError')); if (signal) signal.aborted ? stop() : signal.addEventListener('abort', stop); });
  cancelled.catch(() => {});
  let base; try { base = await Promise.race([mine, cancelled]); } finally { if (signal) signal.removeEventListener('abort', stop); }
  try { return await fetch(base + url.slice(DIRECT.length), opts); } catch (e) { if (e.name !== 'AbortError') gone(); throw e; }
}

export const DEFAULTS = {
  maxPages: 100, maxDepth: 5, concurrency: 4,
  checkExternal: true, maxExternal: 300, checkResources: true, maxResources: 400,
  respectRobots: true, crawlSitemap: true, wwwSame: true, subdomains: false, ignoreQuery: false
};

const FILE_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|heic|pdf|zip|rar|7z|gz|tgz|bz2|xz|tar|mp3|mp4|m4a|m4v|wav|ogg|oga|webm|mov|avi|mkv|flac|aac|woff2?|ttf|otf|eot|css|js|mjs|map|json|xml|txt|csv|tsv|xlsx?|docx?|pptx?|odt|ods|odp|rtf|epub|exe|msi|dmg|apk|ipa|deb|rpm|iso|wasm|psd|ai|eps)$/i;

/* ------------------------------------------------------------------ fetching */

class ServiceError extends Error {}
export class RateLimitError extends ServiceError {}

// When a site answers "too many requests" or a Cloudflare 52x, requests to that host wait a little longer.
// Pace and retries are per host, so one slow external site does not slow the whole audit.
const BUSY = new Set([429, 503, 520, 521, 522, 523, 524]);
export const isBusyStatus = (s) => BUSY.has(s);
const pace = new Map();
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } };
export async function remote(url, mode, signal, busyRetries = 3) {
  const q = ENDPOINT + '?mode=' + mode + '&url=' + encodeURIComponent(url);
  const host = hostOf(url);
  for (let attempt = 0; ; attempt++) {
    const wait = pace.get(host) || 0;
    if (wait) await sleep(wait);
    let r;
    try { r = await serverFetch(q, { signal, cache: 'no-store', credentials: 'omit' }); }
    catch (e) {
      if (signal && signal.aborted) throw e;
      if (attempt < 2) { await sleep(800 * (attempt + 1)); continue; }
      throw new ServiceError('The SEO checking service could not be reached. Check your connection and try again.');
    }
    if (r.status === 429) throw new RateLimitError('The hourly checking limit was reached. Please try again later.');
    let d = null;
    try { d = await r.json(); } catch (e) { /* not JSON */ }
    if (!d) {
      if (attempt < 2) { await sleep(800 * (attempt + 1)); continue; }
      throw new ServiceError('The SEO checking service returned an unexpected answer (HTTP ' + r.status + ').');
    }
    // one slow answer is common on busy hosts: try a timed-out page once more before reporting it
    if (d.error === 'timeout' && attempt < 1) { await sleep(1500); continue; }
    if (r.status >= 400 && d.error !== 'invalid') throw new ServiceError(d.message || 'The SEO checking service refused the request.');
    if (BUSY.has(d.status)) {
      pace.set(host, Math.min(4000, Math.max(600, wait * 2)));
      if (attempt < busyRetries) { const ra = parseInt((d.headers || {})['retry-after'], 10); await sleep(ra > 0 && ra < 30 ? ra * 1000 : 2500 * (attempt + 1)); continue; }
      d.throttled = true;
    } else if (wait) pace.set(host, Math.max(0, wait - 100));
    return d;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ URLs */

export function normalizeStart(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Enter a website address, for example example.com');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch (e) { throw new Error('That does not look like a web address. Try something like example.com'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http:// and https:// websites can be checked.');
  if (!/\./.test(u.hostname) && !/^\[/.test(u.hostname)) throw new Error('Enter a full domain name, for example example.com');
  u.hash = '';
  return u.href;
}

function cleanUrl(u, opts) {
  const x = new URL(u);
  x.hash = '';
  if (opts.ignoreQuery) x.search = '';
  if ((x.protocol === 'https:' && x.port === '443') || (x.protocol === 'http:' && x.port === '80')) x.port = '';
  return x.href;
}
const bareHost = (h) => h.toLowerCase().replace(/^www\./, '');

function resolveLink(href, base) {
  if (href == null) return null;
  href = String(href).trim();
  if (!href || /^(#|mailto:|tel:|sms:|javascript:|data:|blob:|about:|whatsapp:|skype:|callto:|fax:|geo:|ftp:)/i.test(href)) return null;
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    return u;
  } catch (e) { return null; }
}

/* ------------------------------------------------------------------ robots.txt */

export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'sitemap') { if (val) sitemaps.push(val); continue; }
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') cur.rules.push({ allow: key === 'allow', path: val });
    else if (key === 'crawl-delay') cur.crawlDelay = +val || 0;
  }
  return { groups, sitemaps };
}

function robotsGroup(robots, agent) {
  if (!robots) return null;
  const a = agent.toLowerCase();
  return robots.groups.find((g) => g.agents.some((x) => x !== '*' && a.includes(x))) || robots.groups.find((g) => g.agents.includes('*')) || null;
}

function ruleMatches(path, rule) {
  if (!rule) return false;
  let re = '^';
  for (const ch of rule) re += ch === '*' ? '.*' : ch === '$' ? '$' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try { return new RegExp(re).test(path); } catch (e) { return path.startsWith(rule); }
}

/** Google's rules: the most specific (longest) matching rule wins; Allow wins a tie. */
export function robotsAllowed(robots, url, agent = 'googlebot') {
  const g = robotsGroup(robots, agent);
  if (!g) return true;
  const u = new URL(url), path = u.pathname + u.search;
  let best = null;
  for (const r of g.rules) {
    if (r.path === '') continue;
    if (ruleMatches(path, r.path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return !best || best.allow;
}

/* ------------------------------------------------------------------ sitemaps */

function parseSitemap(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return { error: 'The sitemap is not valid XML.' };
  const root = doc.documentElement && doc.documentElement.localName;
  const locs = (sel) => Array.from(doc.getElementsByTagNameNS('*', sel)).map((n) => {
    const l = Array.from(n.children).find((c) => c.localName === 'loc');
    return l ? l.textContent.trim() : '';
  }).filter(Boolean);
  if (root === 'sitemapindex') return { index: locs('sitemap') };
  if (root === 'urlset') return { urls: locs('url') };
  if (root === 'rss' || root === 'feed') return { error: 'This is an RSS/Atom feed, not an XML sitemap.' };
  return { error: 'The file is not an XML sitemap (no <urlset> or <sitemapindex>).' };
}

/* ------------------------------------------------------------------ page analysis */

function textOf(n) { return n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
function metaContent(doc, sel) { const m = doc.querySelector(sel); return m ? (m.getAttribute('content') || '').trim() : null; }

function hashText(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}

function analyzeHtml(html, pageUrl) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const baseEl = doc.querySelector('base[href]');
  let base = pageUrl;
  if (baseEl) { try { base = new URL(baseEl.getAttribute('href'), pageUrl).href; } catch (e) { /* ignore */ } }
  const head = doc.head || doc;
  const titles = doc.querySelectorAll('head title, title');
  const descs = doc.querySelectorAll('meta[name="description" i]');
  const canon = Array.from(doc.querySelectorAll('link[rel~="canonical" i]'));
  const robotsMeta = Array.from(doc.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')).map((m) => (m.getAttribute('content') || '').toLowerCase()).join(', ');
  const og = {};
  doc.querySelectorAll('meta[property^="og:" i]').forEach((m) => { og[m.getAttribute('property').toLowerCase()] = (m.getAttribute('content') || '').trim(); });
  const jsonld = { types: [], errors: 0, count: 0 };
  doc.querySelectorAll('script[type="application/ld+json" i]').forEach((s) => {
    jsonld.count++;
    try {
      const d = JSON.parse(s.textContent);
      const walk = (o) => {
        if (Array.isArray(o)) return o.forEach(walk);
        if (!o || typeof o !== 'object') return;
        if (o['@type']) [].concat(o['@type']).forEach((t) => { if (!jsonld.types.includes(t)) jsonld.types.push(t); });
        if (o['@graph']) walk(o['@graph']);
      };
      walk(d);
    } catch (e) { jsonld.errors++; }
  });
  const microdata = doc.querySelectorAll('[itemscope][itemtype]').length;

  const links = [];
  doc.querySelectorAll('a[href], area[href]').forEach((a) => {
    const u = resolveLink(a.getAttribute('href'), base);
    if (!u) return;
    const rel = (a.getAttribute('rel') || '').toLowerCase();
    const img = a.querySelector('img[alt]');
    links.push({ url: u.href, text: (textOf(a) || (img ? img.getAttribute('alt') : '') || a.getAttribute('aria-label') || a.getAttribute('title') || '').slice(0, 120), nofollow: /\bnofollow\b/.test(rel) });
  });

  const images = [];
  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || (img.getAttribute('srcset') || '').split(/\s+/)[0] || img.getAttribute('data-src') || '';
    const u = resolveLink(src, base);
    images.push({ src: u ? u.href : src, hasAlt: img.hasAttribute('alt'), alt: (img.getAttribute('alt') || '').trim(), sized: img.hasAttribute('width') && img.hasAttribute('height'), lazy: (img.getAttribute('loading') || '').toLowerCase() === 'lazy' });
  });

  const resources = [];
  const addRes = (el, attr, kind) => { const u = resolveLink(el.getAttribute(attr), base); if (u) resources.push({ url: u.href, kind }); };
  doc.querySelectorAll('script[src]').forEach((s) => addRes(s, 'src', 'script'));
  doc.querySelectorAll('link[rel~="stylesheet" i][href]').forEach((s) => addRes(s, 'href', 'stylesheet'));
  doc.querySelectorAll('link[rel~="icon" i][href], link[rel="apple-touch-icon" i][href]').forEach((s) => addRes(s, 'href', 'icon'));
  images.forEach((i) => { if (/^https?:/.test(i.src)) resources.push({ url: i.src, kind: 'image' }); });
  doc.querySelectorAll('iframe[src], video[src], audio[src], source[src]').forEach((s) => addRes(s, 'src', 'media'));

  const hreflang = Array.from(doc.querySelectorAll('link[rel~="alternate" i][hreflang]')).map((l) => ({ lang: l.getAttribute('hreflang'), href: l.getAttribute('href') }));
  const icon = doc.querySelector('link[rel~="icon" i]');
  const h1 = Array.from(doc.querySelectorAll('h1')).map(textOf);
  const headingOrder = Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((h) => +h.tagName[1]);
  let skipped = false;
  for (let i = 1; i < headingOrder.length; i++) if (headingOrder[i] > headingOrder[i - 1] + 1) { skipped = true; break; }

  // visible text (the document is inert: nothing in it runs or loads)
  doc.querySelectorAll('script, style, noscript, template, svg, iframe').forEach((n) => n.remove());
  const bodyText = textOf(doc.body);
  const words = bodyText ? bodyText.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;

  return {
    title: titles.length ? textOf(titles[0]) : null, titleCount: titles.length,
    description: descs.length ? (descs[0].getAttribute('content') || '').trim() : null, descriptionCount: descs.length,
    canonical: canon.length ? (resolveLink(canon[0].getAttribute('href'), base) || { href: canon[0].getAttribute('href') }).href : null, canonicalCount: canon.length,
    robotsMeta,
    lang: (doc.documentElement.getAttribute('lang') || '').trim(),
    viewport: metaContent(doc, 'meta[name="viewport" i]'),
    charset: !!(doc.querySelector('meta[charset]') || doc.querySelector('meta[http-equiv="content-type" i]')),
    og, twitterCard: metaContent(doc, 'meta[name="twitter:card" i]'),
    jsonld, microdata, hreflang, hasIcon: !!icon,
    h1, h2Count: doc.querySelectorAll('h2').length, headingSkip: skipped,
    links, images, resources, words, textHash: words > 30 ? hashText(bodyText.toLowerCase()) : null,
    metaRefresh: !!head.querySelector('meta[http-equiv="refresh" i]'),
    inlineStyleCss: doc.querySelectorAll('style').length
  };
}

/* ------------------------------------------------------------------ crawl */

/**
 * Crawl a site. `onProgress(state)` is called often. Returns the full report.
 * opts: see DEFAULTS. signal: AbortSignal for Stop.
 */
export async function crawl(startInput, options, onProgress, signal) {
  const opts = Object.assign({}, DEFAULTS, options || {});
  const t0 = Date.now();
  pace.clear();
  const report = {
    start: normalizeStart(startInput), startedAt: new Date().toISOString(), options: opts,
    site: {}, pages: new Map(), links: new Map(), stopped: false, stopReason: null, sitemapUrls: new Set(), robotsBlocked: new Set()
  };
  const progress = { phase: 'Starting', pages: 0, queued: 0, checked: 0, toCheck: 0, current: '' };
  const tell = (p) => { Object.assign(progress, p); if (onProgress) onProgress(Object.assign({}, progress)); };
  const aborted = () => signal && signal.aborted;

  /* ---- 1. the start page decides the site's real address ---- */
  tell({ phase: 'Opening the website', current: report.start });
  let first = await remote(report.start, 'page', signal);
  if (first.error && ['ssl', 'connect', 'timeout'].includes(first.error) && !/^\s*https?:\/\//i.test(String(startInput)) && report.start.startsWith('https:')) {
    // No scheme was typed and HTTPS does not work: try the plain http:// site
    const alt = await remote(report.start.replace(/^https:/, 'http:'), 'page', signal);
    if (!alt.error) { report.httpsFailure = first.message; report.start = report.start.replace(/^https:/, 'http:'); first = alt; }
  }
  if (!first.error && [401, 403, 429, 503].includes(first.status)) {
    // A firewall answered instead of the website: say so rather than scoring a block page.
    const b = String(first.body || '').slice(0, 60000), hd = first.headers || {}, sv = String(hd.server || '').toLowerCase();
    const who = /cloudflare/.test(sv) || /challenge-platform|cf-error-details|Attention Required/i.test(b) ? 'Cloudflare'
      : /sucuri/i.test(sv + b) ? 'Sucuri' : /wordfence/i.test(b) ? 'Wordfence' : /imunify|bitninja/i.test(b) ? 'the web host\'s firewall'
      : /akamai|incapsula|imperva|ddos-guard|mod_security|access denied|blocked/i.test(sv + b) ? 'a firewall' : null;
    if (who) first = { error: 'firewall', firewall: who, status: first.status, message: who + ' blocked our scanner (HTTP ' + first.status + '), so the real website could not be read.' };
  }
  if (first.error) {
    report.site.fatal = first;
    report.finishedAt = new Date().toISOString();
    report.seconds = Math.round((Date.now() - t0) / 1000);
    report.issues = buildIssues(report, report.start);
    report.score = 0;
    return report;
  }
  const home = new URL(first.finalUrl);
  report.home = home.href;
  report.origin = home.origin;
  const siteBase = bareHost(home.hostname);
  const isInternal = (u) => {
    const h = u.hostname.toLowerCase();
    if (h === home.hostname.toLowerCase()) return true;
    if (opts.wwwSame && bareHost(h) === siteBase) return true;
    if (opts.subdomains && (h === siteBase || h.endsWith('.' + siteBase))) return true;
    return false;
  };

  const site = report.site;
  let robots = null;
  site.headers = first.headers || {};
  try {
    /* ---- 2. site-wide checks (robots.txt, sitemap, HTTPS, www, 404 handling) ---- */
    tell({ phase: 'Checking robots.txt, sitemap and site settings' });
    site.firstResponse = { status: first.status, redirects: first.redirects, headers: first.headers, http: first.http, ttfb: first.ttfb_ms };
    site.tls = (first.tls || []).slice();
    const robotsUrl = home.origin + '/robots.txt';
    const rb = await remote(robotsUrl, 'page', signal);
    site.robots = { url: robotsUrl, status: rb.status || null, error: rb.error ? rb.message : null };
    if (rb.status === 200 && typeof rb.body === 'string' && !/<html/i.test(rb.body.slice(0, 500))) {
      robots = parseRobots(rb.body);
      site.robots.text = rb.body.slice(0, 20000);
      site.robots.sitemaps = robots.sitemaps;
      site.robots.blocksAll = !robotsAllowed(robots, home.origin + '/', 'googlebot');
      site.robots.groups = robots.groups.length;
    } else if (rb.status === 200) {
      site.robots.notText = true;
    }

    // sitemaps: from robots.txt, otherwise the usual locations
    const smCandidates = (robots && robots.sitemaps.length) ? robots.sitemaps.slice(0, 10) : [home.origin + '/sitemap.xml', home.origin + '/sitemap_index.xml', home.origin + '/wp-sitemap.xml'];
    site.sitemaps = [];
    const smSeen = new Set();
    const smQueue = smCandidates.map((u) => ({ url: u, fromRobots: !!(robots && robots.sitemaps.length) }));
    while (smQueue.length && site.sitemaps.length < 25 && !aborted()) {
      const s = smQueue.shift();
      if (smSeen.has(s.url)) continue;
      smSeen.add(s.url);
      tell({ current: s.url });
      const r = await remote(s.url, 'page', signal);
      const entry = { url: s.url, status: r.status || null, error: r.error ? r.message : null, fromRobots: s.fromRobots, urls: 0 };
      if (r.status === 200 && typeof r.body === 'string') {
        const p = parseSitemap(r.body);
        if (p.error) entry.error = p.error;
        else if (p.index) { entry.index = p.index.length; p.index.forEach((u) => smQueue.push({ url: u, fromRobots: s.fromRobots, child: true })); }
        else { entry.urls = p.urls.length; p.urls.slice(0, 50000).forEach((u) => { try { report.sitemapUrls.add(cleanUrl(u, opts)); } catch (e) { /* bad loc */ } }); }
      } else if (r.status === 200) entry.error = 'The sitemap could not be read (compressed or not XML).';
      // The usual-location guesses that do not exist are not worth reporting individually
      if (entry.fromRobots || s.child || (entry.status === 200 && !entry.error)) site.sitemaps.push(entry);
      else if (entry.status === 200) (site.sitemapGuesses = site.sitemapGuesses || []).push(entry);
      if (!s.fromRobots && !s.child && entry.status === 200 && !entry.error) break;
    }

    // HTTPS: does http:// redirect to https://?
    const httpUrl = 'http://' + home.host + '/';
    const hr = await remote(httpUrl, 'status', signal);
    site.https = {
      usesHttps: home.protocol === 'https:',
      httpStatus: hr.status || null, httpError: hr.error ? hr.message : null,
      httpRedirectsToHttps: !!(hr.finalUrl && hr.finalUrl.startsWith('https:')),
      httpFinal: hr.finalUrl || null, redirects: hr.redirects || []
    };
    if (home.protocol === 'https:') {
      // certificate check happened implicitly: an invalid certificate makes the first request fail with error "ssl"
      site.https.certificateValid = true;
    }
    // www vs non-www
    const otherHost = home.hostname.startsWith('www.') ? home.hostname.slice(4) : 'www.' + home.hostname;
    const wr = await remote(home.protocol + '//' + otherHost + '/', 'status', signal);
    site.www = { other: otherHost, status: wr.status || null, error: wr.error ? wr.message : null, errorKind: wr.error || null, finalUrl: wr.finalUrl || null,
      redirectsToMain: !!(wr.finalUrl && new URL(wr.finalUrl).hostname === home.hostname) };
    // custom 404 handling
    const probe = home.origin + '/this-page-should-not-exist-' + Math.random().toString(36).slice(2, 10);
    const nr = await remote(probe, 'status', signal);
    site.notFound = { url: probe, status: nr.status || null, finalUrl: nr.finalUrl || null, error: nr.error ? nr.message : null };
  } catch (e) {
    // Stop pressed during the site checks: keep what was collected
    if (!aborted()) throw e;
  }

  /* ---- 3. crawl pages ---- */
  const seen = new Set();
  const queue = [];
  const smQueueUrls = [];
  const link = (url, kind) => {
    let l = report.links.get(url);
    if (!l) { l = { url, kind, foundOn: new Map(), nofollow: false, internal: kind !== 'external' && kind !== 'external-resource' }; report.links.set(url, l); }
    return l;
  };
  const enqueue = (url, depth, from) => {
    if (seen.has(url)) return;
    seen.add(url);
    if (opts.respectRobots && robots && !robotsAllowed(robots, url, 'googlebot')) { report.robotsBlocked.add(url); return; }
    queue.push({ url, depth, from });
  };
  const startClean = cleanUrl(report.start, opts);
  const homeClean = cleanUrl(home.href, opts);
  link(startClean, 'page');
  enqueue(startClean, 0, null);
  if (opts.crawlSitemap) report.sitemapUrls.forEach((u) => { try { if (isInternal(new URL(u))) smQueueUrls.push(u); } catch (e) { /* skip */ } });

  let fetched = 0, active = 0;
  let stopError = null;
  const cache = new Map([[startClean, first]]);

  async function crawlOne(item) {
    const res = cache.get(item.url) || await remote(item.url, 'page', signal);
    cache.delete(item.url);
    const page = {
      url: item.url, depth: item.depth, status: res.status || null, error: res.error || null, errorMessage: res.message || null,
      finalUrl: res.finalUrl || item.url, redirects: res.redirects || [], ttfb: res.ttfb_ms || null, ms: res.ms || null,
      size: res.size || null, type: res.contentType || '', headers: res.headers || {}, http: res.http || null, truncated: !!res.truncated,
      inSitemap: report.sitemapUrls.has(item.url), fromSitemapOnly: item.depth === null
    };
    report.pages.set(item.url, page);
    const l = link(item.url, 'page');
    l.status = page.status; l.error = page.error; l.errorMessage = page.errorMessage; l.finalUrl = page.finalUrl; l.redirects = page.redirects;

    // followed a redirect to another internal URL: crawl the target as its own page
    if (page.redirects.length) {
      page.redirected = true;
      try {
        const fu = new URL(page.finalUrl);
        if (isInternal(fu)) enqueue(cleanUrl(fu.href, opts), item.depth === null ? null : item.depth, item.url);
        else page.redirectsOffsite = true;
      } catch (e) { /* ignore */ }
      return;
    }
    if (page.error || page.status !== 200 || !/html/.test(page.type) || typeof res.body !== 'string') return;

    const a = analyzeHtml(res.body, page.finalUrl);
    Object.assign(page, a);
    const xr = (page.headers['x-robots-tag'] || '').toLowerCase();
    page.noindex = /noindex|none/.test(page.robotsMeta) || /noindex|none/.test(xr);
    page.nofollowAll = /nofollow|none/.test(page.robotsMeta) || /nofollow|none/.test(xr);
    page.compressed = !!page.headers['content-encoding'];
    // the canonical address must work too: check it with the other links
    if (page.canonical) {
      try {
        const cu = new URL(page.canonical);
        const cc = cleanUrl(cu.href, { ignoreQuery: false });
        page.canonical = cc;
        if (cc !== cleanUrl(page.finalUrl, { ignoreQuery: false })) {
          const L = link(cc, isInternal(cu) ? 'page' : 'external');
          if (L.foundOn.size < 100 && !L.foundOn.has(item.url)) L.foundOn.set(item.url, 'canonical tag');
        }
      } catch (e) { /* invalid canonical: reported below */ }
    }

    // links
    const outInternal = new Set(), outExternal = new Set();
    for (const ln of a.links) {
      let u;
      try { u = new URL(ln.url); } catch (e) { continue; }
      const internal = isInternal(u);
      const clean = cleanUrl(u.href, opts);
      const isFile = FILE_EXT.test(u.pathname);
      const L = link(clean, internal ? (isFile ? 'file' : 'page') : 'external');
      if (L.foundOn.size < 100 && !L.foundOn.has(item.url)) L.foundOn.set(item.url, ln.text);
      if (ln.nofollow) L.nofollow = true;
      if (internal) {
        outInternal.add(clean);
        if (!isFile && !page.nofollowAll && (item.depth === null || item.depth < opts.maxDepth)) enqueue(clean, item.depth === null ? null : item.depth + 1, item.url);
      } else outExternal.add(clean);
    }
    page.internalLinks = outInternal.size;
    page.externalLinks = outExternal.size;
    page.nofollowInternal = a.links.filter((x) => { try { return x.nofollow && isInternal(new URL(x.url)); } catch (e) { return false; } }).length;
    // resources (images, scripts, styles)
    for (const r of a.resources) {
      let u;
      try { u = new URL(r.url); } catch (e) { continue; }
      const internal = isInternal(u);
      const L = link(cleanUrl(u.href, { ignoreQuery: false }), internal ? 'resource' : 'external-resource');
      L.resKind = r.kind;
      if (L.foundOn.size < 100 && !L.foundOn.has(item.url)) L.foundOn.set(item.url, r.kind);
    }
    page.mixed = page.finalUrl.startsWith('https:') ? a.resources.filter((r) => r.url.startsWith('http:')).map((r) => r.url) : [];
    page.insecureLinks = page.finalUrl.startsWith('https:') ? a.links.filter((x) => { try { const u = new URL(x.url); return u.protocol === 'http:' && isInternal(u); } catch (e) { return false; } }).length : 0;
    delete page.links;
    delete page.resources;
  }

  await new Promise((done) => {
    const pump = () => {
      if (aborted() || stopError) { if (!active) done(); return; }
      if (!queue.length && smQueueUrls.length && fetched < opts.maxPages) {
        // links are exhausted: crawl sitemap pages nobody links to (possible orphans)
        while (smQueueUrls.length && !queue.length) enqueue(smQueueUrls.shift(), null, 'sitemap');
      }
      while (active < opts.concurrency && queue.length && fetched < opts.maxPages) {
        const it = queue.shift();
        fetched++;
        active++;
        tell({ phase: 'Crawling pages', pages: fetched, queued: queue.length, current: it.url });
        crawlOne(it).catch((e) => {
          if (e instanceof ServiceError) stopError = e;
          else if (!(signal && signal.aborted)) report.pages.set(it.url, { url: it.url, depth: it.depth, error: 'internal', errorMessage: String(e && e.message || e) });
        }).finally(() => { active--; tell({ queued: queue.length }); pump(); });
      }
      if (!active && (!queue.length || fetched >= opts.maxPages) && (!smQueueUrls.length || fetched >= opts.maxPages)) done();
    };
    pump();
  });
  report.notCrawled = queue.length + (opts.crawlSitemap ? smQueueUrls.filter((u) => !seen.has(u)).length : 0);
  if (stopError) { report.stopped = true; report.stopReason = stopError.message; }
  if (aborted()) { report.stopped = true; report.stopReason = 'Stopped by you.'; }

  /* ---- 4. check links that were not crawled: files, resources, external links ---- */
  if (!report.stopped) {
    const toCheck = [];
    let ext = 0, res = 0;
    for (const L of report.links.values()) {
      if (report.pages.has(L.url) || L.status != null) continue;
      if ((L.kind === 'page' || L.kind === 'file') && opts.checkInternalLinks === false) continue;
      if (L.kind === 'page') {
        if (report.robotsBlocked.has(L.url)) continue;
        toCheck.push(L);  // internal pages beyond the page limit or depth: status only
      } else if (L.kind === 'file') toCheck.push(L);
      else if (L.kind === 'external' && opts.checkExternal && ext < opts.maxExternal) { ext++; toCheck.push(L); }
      else if ((L.kind === 'resource' || L.kind === 'external-resource') && opts.checkResources && res < opts.maxResources) { res++; toCheck.push(L); }
    }
    // keep the internal-page status checks within reason
    const limitInternal = Math.max(200, opts.maxPages * 2);
    let internalCount = 0;
    const list = toCheck.filter((L) => L.kind !== 'page' || ++internalCount <= limitInternal);
    tell({ phase: 'Checking links, images and files', toCheck: list.length, checked: 0 });
    let i = 0, n = 0;
    const conc = Math.min(8, opts.concurrency + 2);
    await Promise.all(Array.from({ length: conc }, async () => {
      while (i < list.length && !aborted() && !stopError) {
        const L = list[i++];
        try {
          const r = await remote(L.url, 'status', signal, L.internal ? 3 : 1);
          L.status = r.status || null; L.error = r.error || null; L.errorMessage = r.message || null;
          L.finalUrl = r.finalUrl || L.url; L.redirects = r.redirects || []; L.ms = r.ms || null;
          L.type = r.contentType || ''; L.size = r.size || null;
        } catch (e) {
          if (e instanceof ServiceError) stopError = e;
          else if (!aborted()) { L.error = 'internal'; L.errorMessage = String(e && e.message || e); }
        }
        tell({ checked: ++n, current: L.url });
      }
    }));
    if (stopError) { report.stopped = true; report.stopReason = stopError.message; }
    if (aborted()) { report.stopped = true; report.stopReason = 'Stopped by you.'; }
    report.uncheckedExternal = Array.from(report.links.values()).filter((L) => L.kind === 'external' && L.status == null && !L.error).length;
  }

  report.finishedAt = new Date().toISOString();
  report.seconds = Math.round((Date.now() - t0) / 1000);
  tell({ phase: 'Building the report' });
  report.issues = buildIssues(report, homeClean);
  report.score = score(report);
  return report;
}

/* ------------------------------------------------------------------ issues */

export const SEV = { error: 'Error', warning: 'Warning', notice: 'Notice' };
const WEIGHT = { error: 12, warning: 5, notice: 1 };

/** Link status classification shared by the issues and the UI. */
export function linkState(L) {
  if (L.status == null && !L.error) return 'unchecked';
  if (L.error === 'internal') return 'unchecked';
  if (L.error) return 'broken';
  const s = L.status;
  if (s >= 200 && s < 300) return (L.redirects && L.redirects.length) ? 'redirect' : 'ok';
  if (BUSY.has(s)) return 'blocked';
  if (s === 401 || s === 403 || s === 405 || s === 406 || s === 429 || s === 451 || s === 999 || s === 503 && !L.internal) return L.internal ? 'broken' : 'blocked';
  if (s >= 400) return 'broken';
  return 'other';
}

function buildIssues(rep, homeUrl) {
  const issues = new Map();
  const add = (id, sev, cat, title, why, fix, url, detail) => {
    let it = issues.get(id);
    if (!it) { it = { id, severity: sev, category: cat, title, why, fix, items: [] }; issues.set(id, it); }
    if (url !== undefined) it.items.push({ url, detail: detail || '' });
    return it;
  };
  const site = rep.site;
  const pages = Array.from(rep.pages.values());
  const html = pages.filter((p) => p.status === 200 && !p.redirected && /html/.test(p.type || '') && p.title !== undefined);
  const indexable = html.filter((p) => !p.noindex && (!p.canonical || sameUrl(p.canonical, p.finalUrl)));
  const foundOn = (url) => { const L = rep.links.get(url); return L ? Array.from(L.foundOn.keys()).slice(0, 5) : []; };

  if (site.fatal) {
    add('fatal', 'error', 'Broken', 'The website could not be opened', 'Nothing else can be checked until the home page answers.', 'Check that the domain is spelled correctly, that its DNS points to your server and that the HTTPS certificate is valid.', rep.start, site.fatal.message);
    return Array.from(issues.values());
  }

  /* --- site settings --- */
  const https = site.https || {};
  if (site.https && !https.usesHttps) add('no-https', 'error', 'Security', 'The website does not use HTTPS', 'Google marks http:// sites as "Not secure" and prefers HTTPS pages in its results.', 'Install a free SSL certificate (Let\'s Encrypt, or your host\'s one-click SSL) and redirect every http:// address to https://.', rep.home, rep.httpsFailure ? 'https:// failed: ' + rep.httpsFailure : '');
  else if (https.httpStatus && !https.httpRedirectsToHttps) add('http-no-redirect', 'error', 'Security', 'http:// does not redirect to https://', 'The site answers on both http:// and https://, so visitors can land on the insecure version and search engines see two copies of every page.', 'Turn on a permanent (301) redirect from http:// to https://. On GitHub Pages tick "Enforce HTTPS" in Settings → Pages; on Apache/Hostinger use "Force HTTPS"; on Cloudflare enable "Always Use HTTPS".', 'http://' + new URL(rep.home).host + '/', 'answers with HTTP ' + https.httpStatus + ' instead of redirecting');
  (site.tls || []).forEach((t) => add('tls-chain', 'error', 'Security', 'Incomplete SSL certificate chain', 'The server sends its certificate without the intermediate certificate. Desktop browsers often repair this on their own, but many phones, apps, payment and social-media bots and search tools fail with a security error.', 'Install the full chain: on most servers use fullchain.pem (not cert.pem), or reinstall the SSL certificate from your hosting panel. Test again at ssllabs.com/ssltest.', t.url, t.message));
  const firstRedirects = (site.firstResponse && site.firstResponse.redirects) || [];
  if (firstRedirects.length > 1) add('start-chain', 'warning', 'Technical', 'The home address goes through a redirect chain', 'Each extra redirect slows the first visit and wastes crawl budget.', 'Redirect straight to the final address in one step.', rep.start, firstRedirects.map((r) => r.status + ' → ' + r.location).join('  ·  '));
  const www = site.www || {};
  if (site.www && www.status && www.status < 400 && !www.redirectsToMain) add('www-dup', 'warning', 'Technical', 'Both www and non-www versions show the website', 'The same pages are available under two host names, which splits ranking signals between duplicates.', 'Pick one version (with or without www) and 301-redirect the other to it. Also set the preferred address in your canonical tags.', 'https://' + www.other + '/', 'answers with HTTP ' + www.status + ' without redirecting to ' + new URL(rep.home).hostname);
  if (www.errorKind === 'ssl' || www.errorKind === 'connect' || www.errorKind === 'timeout') add('www-broken', 'error', 'Security', (www.errorKind === 'ssl' ? 'The ' + www.other + ' address has an invalid HTTPS certificate' : www.other + ' exists but does not answer'), 'The domain name exists in DNS, so people who type it (and links that use it) get a security warning or an error instead of your site.', www.errorKind === 'ssl' ? 'Add ' + www.other + ' to your SSL certificate and redirect it to ' + new URL(rep.home).hostname + '. On GitHub Pages: point www with a CNAME record to <user>.github.io, then the certificate covers both names. Or delete the DNS record if www is not used.' : 'Point ' + www.other + ' to your web server and redirect it to the main address, or delete its DNS record.', 'https://' + www.other + '/', www.error);
  const r = site.robots || {};
  if (site.robots && (!r.status || r.status >= 400)) add('no-robots', 'warning', 'Technical', 'robots.txt is missing', 'robots.txt tells search engines what to crawl and where your sitemap is. Without it crawlers guess.', 'Create /robots.txt with at least:\nUser-agent: *\nAllow: /\nSitemap: ' + new URL(rep.home).origin + '/sitemap.xml', r.url, r.error || ('HTTP ' + r.status));
  else if (r.notText) add('robots-html', 'warning', 'Technical', 'robots.txt returns a web page instead of rules', 'Search engines cannot read rules from an HTML page.', 'Serve a plain-text robots.txt file.', r.url);
  if (r.blocksAll) add('robots-blocks-all', 'error', 'Technical', 'robots.txt blocks search engines from the whole site', 'Google cannot crawl any page, so the site will drop out of search results.', 'Remove "Disallow: /" for User-agent: * (or Googlebot) unless the site really must stay hidden.', r.url);
  const sms = site.sitemaps || [];
  const goodSm = sms.filter((s) => s.status === 200 && !s.error);
  if (site.sitemaps && site.www && !goodSm.length) add('no-sitemap', 'warning', 'Technical', 'No XML sitemap found', 'A sitemap helps search engines find every page, especially new and deep ones.', 'Create /sitemap.xml listing your pages (most CMS plugins and site builders can do this), add "Sitemap: <address>" to robots.txt and submit it in Google Search Console.', rep.home, sms.length ? sms.map((s) => s.url + ' → ' + (s.error || 'HTTP ' + s.status)).join('  ·  ') : 'Tried robots.txt, /sitemap.xml, /sitemap_index.xml and /wp-sitemap.xml' + ((site.sitemapGuesses || []).length ? ' (they answer with a normal web page, not a sitemap)' : ''));
  sms.filter((s) => s.error || (s.status && s.status !== 200)).forEach((s) => add('bad-sitemap', 'error', 'Technical', 'Sitemap cannot be read', 'Search engines ignore a sitemap they cannot fetch or parse.', 'Fix the address in robots.txt or the XML errors in the file.', s.url, s.error || ('HTTP ' + s.status)));
  if (goodSm.length && r.status === 200 && !(r.sitemaps || []).length) add('sitemap-not-in-robots', 'notice', 'Technical', 'robots.txt does not mention the sitemap', 'Listing the sitemap in robots.txt lets every search engine find it without Search Console.', 'Add a line such as "Sitemap: ' + goodSm[0].url + '" to robots.txt.', r.url);
  const nf = site.notFound || {};
  if (nf.status && nf.status < 400) add('soft-404', 'warning', 'Technical', 'Missing pages do not return a 404 error (soft 404)', 'Addresses that do not exist answer as if they were real pages, so search engines may index error pages and keep dead links alive.', 'Make the server return HTTP 404 (or 410) for pages that do not exist, while still showing your friendly error page.', nf.url, 'answered HTTP ' + nf.status + (nf.finalUrl && nf.finalUrl !== nf.url ? ' after redirecting to ' + nf.finalUrl : ''));

  // security / response headers on the home page
  const h = site.headers || {};
  const secHeaders = [
    ['strict-transport-security', 'Strict-Transport-Security (HSTS)', 'warning', 'Forces browsers to always use HTTPS for your domain.', 'Strict-Transport-Security: max-age=31536000; includeSubDomains'],
    ['x-content-type-options', 'X-Content-Type-Options', 'notice', 'Stops browsers from guessing file types, which blocks some attacks.', 'X-Content-Type-Options: nosniff'],
    ['content-security-policy', 'Content-Security-Policy', 'notice', 'Limits which scripts and resources may run, reducing cross-site scripting risk.', "Content-Security-Policy: default-src 'self'; (then allow the domains your site really uses)"],
    ['referrer-policy', 'Referrer-Policy', 'notice', 'Controls how much of your page address is shared with other sites.', 'Referrer-Policy: strict-origin-when-cross-origin'],
    ['permissions-policy', 'Permissions-Policy', 'notice', 'Turns off browser features (camera, microphone, location) your site does not use.', 'Permissions-Policy: camera=(), microphone=(), geolocation=()']
  ];
  const hsts = h['strict-transport-security'];
  if (/^https:/.test(rep.home) && hsts) {
    const ma = /max-age\s*=\s*"?(\d+)/i.exec(hsts);
    if (!ma || +ma[1] < 15552000) add('hsts-short', 'warning', 'Settings', 'HSTS is set but too short to protect visitors', 'A max-age under 6 months (or max-age=0, which switches HSTS off) gives little protection and is not accepted for the browser preload list.', 'Use Strict-Transport-Security: max-age=31536000; includeSubDomains', rep.home, 'Strict-Transport-Security: ' + hsts);
  }
  const hasFrameProtection = h['x-frame-options'] || /frame-ancestors/i.test(h['content-security-policy'] || '');
  if (https.usesHttps || /^https:/.test(rep.home)) secHeaders.forEach(([k, name, sev, why, example]) => {
    if (!h[k]) add('hdr-' + k, sev, 'Settings', 'Missing security header: ' + name, why, 'Add this response header in your server, CDN or host settings:\n' + example + (/github/i.test(h.server || '') ? '\nGitHub Pages cannot set headers: put the site behind a CDN such as Cloudflare to add them.' : ''), rep.home);
  });
  if (/^https:/.test(rep.home) && !hasFrameProtection) add('hdr-frame', 'notice', 'Settings', 'Missing clickjacking protection (X-Frame-Options)', 'Other sites could show your pages inside a frame to trick visitors.', 'Add X-Frame-Options: SAMEORIGIN (or Content-Security-Policy: frame-ancestors \'self\').', rep.home);
  if (h['x-powered-by']) add('hdr-powered', 'notice', 'Settings', 'The server reveals its software version', 'The X-Powered-By header tells attackers which software and version you run.', 'Remove the X-Powered-By header (for PHP set expose_php = Off).', rep.home, 'X-Powered-By: ' + h['x-powered-by']);
  const httpV = site.firstResponse && site.firstResponse.http;
  if (httpV && httpV <= 2) add('http1', 'notice', 'Performance', 'The server uses HTTP/1.1', 'HTTP/2 and HTTP/3 load pages with many files noticeably faster.', 'Enable HTTP/2 (or HTTP/3) at your host or CDN; it needs HTTPS.', rep.home);

  /* --- crawled pages --- */
  // pages that a linked page names as its canonical version count as linked
  const canonTargets = new Set(pages.filter((q) => q.depth !== null && q.canonical).map((q) => String(q.canonical).replace(/#.*$/, '')));
  for (const p of pages) {
    if (p.error && p.error !== 'internal') {
      add('page-error', 'error', 'Broken', 'Pages that cannot be loaded', 'Visitors and search engines get no page at all.', 'Fix the server or DNS problem, or remove links to these addresses.', p.url, p.errorMessage);
      continue;
    }
    if (BUSY.has(p.status)) add('page-busy', 'warning', 'Technical', 'Pages the server refused during the scan', 'The server answered "too many requests" or a temporary error (HTTP ' + p.status + ') even after the checker slowed down and retried. Visitors may not be affected, but Googlebot can be refused the same way.', 'Check your host or security plugin for rate limits (Wordfence, LiteSpeed, Imunify, Cloudflare rate limiting) and allow search-engine crawlers; then run the audit again with Speed set to Gentle.', p.url, 'HTTP ' + p.status);
    else if (p.status >= 500) add('page-5xx', 'error', 'Broken', 'Pages with server errors (5xx)', 'The server crashes or times out on these pages, so they cannot be indexed.', 'Check the server error log for these addresses and fix the code or configuration.', p.url, 'HTTP ' + p.status + ' · linked from ' + (foundOn(p.url).join(', ') || 'sitemap'));
    else if (p.status >= 400) add('page-4xx', 'error', 'Broken', 'Broken internal pages (4xx)', 'Links on your own site lead to pages that do not exist. This wastes link value and frustrates visitors.', 'Update or remove the links shown under "Found on", or 301-redirect the old address to the best matching page.', p.url, 'HTTP ' + p.status + ' · found on ' + (foundOn(p.url).join(', ') || (p.inSitemap ? 'the sitemap' : 'the start address')));
    if (p.redirects && p.redirects.length) {
      const links = foundOn(p.url);
      if (links.length) add('link-to-redirect', 'notice', 'Links', 'Internal links point to redirects', 'Every redirect adds a delay and loses a little link value.', 'Change these links to point straight to the final address.', p.url, '→ ' + p.finalUrl + ' · found on ' + links.join(', '));
      if (p.redirects.length > 1) add('redirect-chain', 'warning', 'Links', 'Redirect chains', 'Several redirects in a row slow visitors down and Google may stop following them.', 'Redirect the first address straight to the final one.', p.url, p.redirects.map((x) => x.status).join(' → ') + ' → ' + p.finalUrl);
      if (p.redirects.some((x) => x.status === 302 || x.status === 307) && !p.redirectsOffsite) add('temp-redirect', 'notice', 'Links', 'Temporary (302/307) redirects', 'A temporary redirect tells search engines the old address will come back, so ranking is not moved to the new page.', 'Use a permanent 301 (or 308) redirect when the move is permanent.', p.url, p.redirects.map((x) => x.status + ' → ' + x.location).join(' · '));
    }
    if (p.inSitemap && (p.status !== 200 || (p.redirects && p.redirects.length) || p.noindex)) add('sitemap-bad-url', 'warning', 'Technical', 'Sitemap lists pages that should not be there', 'A sitemap should only list working, indexable pages. Redirects, errors and noindex pages waste crawl budget.', 'Remove these addresses from the sitemap or fix the pages.', p.url, p.noindex ? 'noindex' : (p.redirects && p.redirects.length ? 'redirects to ' + p.finalUrl : 'HTTP ' + (p.status || p.errorMessage)));
  }

  for (const p of html) {
    const url = p.url;
    // titles
    if (!p.title) add('no-title', 'error', 'SEO', 'Pages without a title', 'The title is the clickable headline in Google results and the strongest on-page signal.', 'Add a unique <title> of 30–60 characters describing the page, with the main keyword near the start.', url);
    else if (p.title.length > 60) add('long-title', 'warning', 'SEO', 'Titles too long (over 60 characters)', 'Google cuts long titles off with "…" in the results.', 'Shorten the title to about 50–60 characters; keep the important words first.', url, p.title.length + ' chars: ' + p.title);
    else if (p.title.length < 30) add('short-title', 'notice', 'SEO', 'Titles too short (under 30 characters)', 'Short titles miss the chance to describe the page and include keywords.', 'Expand the title to 30–60 characters.', url, p.title.length + ' chars: ' + p.title);
    if (p.titleCount > 1) add('multi-title', 'warning', 'SEO', 'Pages with more than one title tag', 'Search engines may pick the wrong one.', 'Keep exactly one <title> in the <head>.', url, p.titleCount + ' title tags');
    // descriptions
    if (p.description === null || p.description === '') add('no-desc', 'warning', 'SEO', 'Pages without a meta description', 'Google then writes its own snippet from page text, which is often less convincing and lowers clicks.', 'Add <meta name="description" content="…"> with 70–160 characters that summarise the page and invite the click.', url);
    else if (p.description.length > 160) add('long-desc', 'notice', 'SEO', 'Meta descriptions too long (over 160 characters)', 'The end of the description is cut off in search results.', 'Shorten it to about 120–160 characters.', url, p.description.length + ' chars');
    else if (p.description.length < 70) add('short-desc', 'notice', 'SEO', 'Meta descriptions too short (under 70 characters)', 'A short description wastes space in search results.', 'Write 70–160 characters.', url, p.description.length + ' chars: ' + p.description);
    if (p.descriptionCount > 1) add('multi-desc', 'warning', 'SEO', 'Pages with more than one meta description', 'Search engines may pick the wrong one.', 'Keep exactly one description tag.', url, p.descriptionCount + ' description tags');
    // headings
    if (!p.h1.length) add('no-h1', 'warning', 'Content', 'Pages without an H1 heading', 'The H1 tells visitors and search engines what the page is about.', 'Add one <h1> with the page\'s main topic.', url);
    else if (p.h1.length > 1) add('multi-h1', 'notice', 'Content', 'Pages with several H1 headings', 'More than one main heading blurs the page topic.', 'Use one <h1> and turn the others into <h2>.', url, p.h1.length + ' × H1: ' + p.h1.slice(0, 3).join(' | '));
    else if (!p.h1[0]) add('empty-h1', 'warning', 'Content', 'Empty H1 headings', 'The H1 has no text (often a logo image without alt text).', 'Put readable text in the H1.', url);
    if (p.headingSkip) add('heading-skip', 'notice', 'Content', 'Heading levels are skipped', 'Jumping from H1 to H3 (for example) makes the page structure harder to follow for screen readers and crawlers.', 'Use headings in order: H1, then H2, then H3.', url);
    // content
    if (p.words < 200 && !p.noindex) add('thin', 'warning', 'Content', 'Thin content (under 200 words)', 'Pages with very little text rarely rank for anything.', 'Add useful text: explain the topic, answer common questions, describe the product or service.', url, p.words + ' words');
    // canonical
    if (!p.canonical) add('no-canonical', 'notice', 'SEO', 'Pages without a canonical tag', 'A canonical tag tells search engines the preferred address and prevents duplicates (e.g. with tracking parameters).', 'Add <link rel="canonical" href="' + p.finalUrl + '"> to the <head> (self-referencing).', url);
    else if (!sameUrl(p.canonical, p.finalUrl)) {
      const target = rep.pages.get(p.canonical) || rep.links.get(p.canonical);
      const bad = target && (target.status >= 300 || target.error || (target.redirects && target.redirects.length));
      add(bad ? 'canonical-bad' : 'canonicalised', bad ? 'error' : 'notice', 'SEO', bad ? 'Canonical points to a broken or redirected address' : 'Pages that point their canonical to another address', bad ? 'Search engines ignore a canonical that does not lead to a working page.' : 'These pages ask search engines to index a different address instead; make sure that is intended.', bad ? 'Point the canonical to the final, working address.' : 'If each page should rank on its own, make the canonical point to the page itself.', url, '→ ' + p.canonical + (bad ? ' (' + (target.error ? target.errorMessage : 'HTTP ' + target.status + (target.redirects && target.redirects.length ? ', redirects' : '')) + ')' : ''));
    }
    if (p.canonicalCount > 1) add('multi-canonical', 'warning', 'SEO', 'Pages with more than one canonical tag', 'Google ignores all of them when they disagree.', 'Keep exactly one canonical tag.', url);
    if (p.noindex) add('noindex', 'notice', 'SEO', 'Pages blocked from Google (noindex)', 'These pages will not appear in search results.', 'Check that each one really should be hidden; otherwise remove "noindex" from the robots meta tag or X-Robots-Tag header.', url, p.robotsMeta || 'X-Robots-Tag');
    // mobile & technical
    if (!p.viewport) add('no-viewport', 'warning', 'Settings', 'Pages without a mobile viewport tag', 'Without it phones show the desktop layout zoomed out; Google ranks pages by their mobile version.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the <head>.', url);
    if (!p.lang) add('no-lang', 'warning', 'Settings', 'Pages without a language (lang attribute)', 'Search engines and screen readers use it to know the page language.', 'Add the language to the html tag, e.g. <html lang="en">.', url);
    if (!p.charset) add('no-charset', 'notice', 'Settings', 'Pages without a character set declaration', 'Without it some characters can display wrongly.', 'Add <meta charset="utf-8"> as the first tag in <head>.', url);
    if (p.metaRefresh) add('meta-refresh', 'warning', 'Technical', 'Pages using meta refresh redirects', 'Meta refresh is slow and not treated like a proper redirect.', 'Replace it with a server-side 301 redirect.', url);
    if (p.mixed && p.mixed.length) add('mixed', 'error', 'Security', 'Mixed content (http:// files on https:// pages)', 'Browsers block or warn about insecure files on secure pages; the padlock can disappear.', 'Change these file addresses to https:// (or relative paths).', url, p.mixed.slice(0, 5).join(', ') + (p.mixed.length > 5 ? ' … +' + (p.mixed.length - 5) : ''));
    if (p.insecureLinks) add('http-links', 'notice', 'Security', 'Internal links that use http://', 'Each one sends visitors through an extra redirect (or to the insecure version).', 'Change internal links to https:// or relative addresses.', url, p.insecureLinks + ' link(s)');
    // social & structured data
    const missOg = ['og:title', 'og:description', 'og:image'].filter((k) => !p.og[k]);
    if (missOg.length) add('og', 'notice', 'Social', 'Missing Open Graph tags', 'When the page is shared on Facebook, WhatsApp, LinkedIn or X, these tags control the title, text and picture.', 'Add <meta property="og:title">, og:description and og:image (1200×630 px) to the <head>.', url, 'missing ' + missOg.join(', '));
    if (!p.twitterCard) add('twitter', 'notice', 'Social', 'Missing Twitter/X card tag', 'Without it links on X show as plain text.', 'Add <meta name="twitter:card" content="summary_large_image">.', url);
    if (!p.jsonld.count && !p.microdata && !p.noindex) add('no-schema', 'notice', 'SEO', 'No structured data (schema.org)', 'Structured data can earn rich results (stars, FAQs, breadcrumbs, prices) in Google.', 'Add JSON-LD for your business (Organization/LocalBusiness), articles, products or FAQs. Test it with Google\'s Rich Results Test.', url);
    if (p.jsonld.errors) add('bad-schema', 'warning', 'SEO', 'Invalid structured data (JSON-LD that cannot be read)', 'Google ignores structured data that is not valid JSON.', 'Fix the JSON syntax (missing commas, quotes or brackets).', url, p.jsonld.errors + ' broken block(s)');
    // images
    const noAlt = p.images.filter((i) => !i.hasAlt);
    if (noAlt.length) add('img-alt', 'warning', 'Content', 'Images without alt text', 'Alt text describes images to blind visitors and to Google Images.', 'Add alt="…" describing each image (use alt="" only for purely decorative images).', url, noAlt.length + ' of ' + p.images.length + ' images: ' + noAlt.slice(0, 3).map((i) => i.src.split('/').pop()).join(', '));
    const unsized = p.images.filter((i) => !i.sized);
    if (unsized.length >= 3) add('img-size', 'notice', 'Performance', 'Images without width and height', 'Without dimensions the layout jumps while images load (Cumulative Layout Shift).', 'Add width and height attributes to <img> tags.', url, unsized.length + ' images');
    // links
    if (p.internalLinks === 0) add('no-internal-links', 'warning', 'Links', 'Pages with no internal links (dead ends)', 'Visitors and crawlers cannot continue to other pages from here.', 'Link to related pages, your menu and your home page.', url);
    if (p.nofollowInternal) add('nofollow-internal', 'notice', 'Links', 'Internal links marked nofollow', 'nofollow on your own links stops link value flowing to your pages.', 'Remove rel="nofollow" from internal links.', url, p.nofollowInternal + ' link(s)');
    // performance
    if (p.ttfb > 1500) add('slow', 'warning', 'Performance', 'Slow server response (over 1.5 s)', 'Slow pages rank lower and lose visitors; Google recommends answering within about 0.8 s.', 'Use page caching, a CDN, a faster host or fewer heavy plugins.', url, (p.ttfb / 1000).toFixed(1) + ' s to first byte');
    else if (p.ttfb > 800) add('slowish', 'notice', 'Performance', 'Server response could be faster (0.8–1.5 s)', 'Faster responses improve Core Web Vitals.', 'Enable caching or a CDN.', url, (p.ttfb / 1000).toFixed(2) + ' s to first byte');
    if (p.size > 1048576) add('big-html', 'warning', 'Performance', 'Very large HTML (over 1 MB)', 'Big pages are slow on phones and may be cut off by crawlers.', 'Remove inline data, huge inline styles or scripts, and long lists; paginate.', url, (p.size / 1048576).toFixed(1) + ' MB');
    if (!p.compressed && p.size > 2000) add('no-gzip', 'warning', 'Performance', 'Pages sent without compression', 'Compressing HTML (gzip or Brotli) makes it 3–10 times smaller to download.', 'Turn on gzip or Brotli compression on the server or CDN.', url);
    // URLs
    let u;
    try { u = new URL(url); } catch (e) { u = null; }
    if (u) {
      if (/[A-Z]/.test(u.pathname)) add('url-case', 'notice', 'SEO', 'Addresses with capital letters', 'Addresses are case-sensitive; mixed case causes duplicate and broken links.', 'Use lowercase addresses and 301-redirect the old ones.', url);
      if (/_/.test(u.pathname)) add('url-underscore', 'notice', 'SEO', 'Addresses with underscores', 'Google treats hyphens as word separators but not underscores.', 'Use hyphens (my-page) instead of underscores (my_page) in new addresses.', url);
      if (url.length > 115) add('url-long', 'notice', 'SEO', 'Very long addresses (over 115 characters)', 'Long addresses are hard to share and are cut off in results.', 'Use short, descriptive addresses.', url, url.length + ' chars');
    }
    if (p.depth !== null && p.depth > 3) add('deep', 'notice', 'Links', 'Pages more than 3 clicks from the home page', 'Deep pages are crawled less often and get less link value.', 'Link to important pages from the menu, home page or category pages.', url, p.depth + ' clicks');
    if (p.depth === null && !p.redirected && !canonTargets.has(p.url) && !canonTargets.has(p.finalUrl)) add('orphan', 'warning', 'Links', 'Orphan pages (in the sitemap but not linked)', 'No page on the site links here, so visitors cannot find it and Google gives it little weight.', 'Link to these pages from relevant pages or the menu, or remove them from the sitemap if they are obsolete.', url);
    if (rep.sitemapUrls.size && !p.inSitemap && !p.noindex && p.status === 200 && (!p.canonical || sameUrl(p.canonical, p.finalUrl))) add('not-in-sitemap', 'notice', 'Technical', 'Indexable pages missing from the sitemap', 'Pages not listed in the sitemap may be discovered and indexed later.', 'Add these pages to your XML sitemap.', url);
    if (!p.hasIcon && url === homeUrl) add('no-favicon', 'notice', 'Settings', 'No favicon declared', 'The small site icon shows in browser tabs and next to your site in Google mobile results.', 'Add <link rel="icon" href="/favicon.png"> (at least 48×48 px).', url);
  }

  // duplicates
  const dup = (key, id, sev, title, why, fix) => {
    const groups = new Map();
    for (const p of indexable) { const v = key(p); if (!v) continue; if (!groups.has(v)) groups.set(v, []); groups.get(v).push(p.url); }
    for (const [v, urls] of groups) if (urls.length > 1) urls.forEach((u) => add(id, sev, 'SEO', title, why, fix, u, '"' + String(v).slice(0, 90) + '" · shared by ' + urls.length + ' pages'));
  };
  dup((p) => p.title, 'dup-title', 'warning', 'Duplicate titles', 'Several pages compete for the same search and Google cannot tell them apart.', 'Write a unique title for every page.');
  dup((p) => p.description, 'dup-desc', 'warning', 'Duplicate meta descriptions', 'Identical descriptions make pages look the same in search results.', 'Write a unique description for every page.');
  dup((p) => p.textHash, 'dup-content', 'warning', 'Duplicate content (identical page text)', 'Pages with the same text compete with each other; usually only one gets ranked.', 'Merge the pages, make each one unique, or point duplicates to the main page with a canonical tag.');

  // links that were not crawled: files, resources, external
  for (const L of rep.links.values()) {
    if (rep.pages.has(L.url)) continue;
    const st = linkState(L);
    const on = Array.from(L.foundOn.keys()).slice(0, 5).join(', ');
    const what = L.error ? L.errorMessage : 'HTTP ' + L.status;
    if (st === 'broken') {
      if (L.kind === 'external') add('broken-external', 'error', 'Broken', 'Broken external links', 'Links to other websites that no longer work look neglected to visitors and search engines.', 'Update each link to the new address or remove it. "Found on" shows where to edit.', L.url, what + ' · found on ' + on);
      else if (L.kind === 'resource' || L.kind === 'external-resource') add('broken-resource', 'error', 'Broken', 'Broken images, scripts or styles', 'Missing files break the look or the function of the page.', 'Upload the missing file or correct its address in the pages listed.', L.url, (L.resKind || 'file') + ' · ' + what + ' · used on ' + on);
      else add('broken-internal', 'error', 'Broken', 'Broken internal links (pages and files)', 'Your own links lead nowhere.', 'Fix or remove these links, or redirect the old address.', L.url, what + ' · found on ' + on);
    } else if (st === 'blocked' && L.kind === 'external') add('blocked-external', 'notice', 'Links', 'External links that refuse automatic checks', 'These sites block robots (HTTP ' + '403/429/999), so the link could not be verified. Most still work in a browser.', 'Open them once by hand to confirm.', L.url, what + ' · found on ' + on);
    if (st === 'ok' && (L.kind === 'resource' || L.kind === 'external-resource') && L.size) {
      const kb = Math.round(L.size / 1024), on1 = Array.from(L.foundOn.keys()).slice(0, 3).join(', ');
      if (L.resKind === 'image' && L.size > 300 * 1024) add('big-image', 'warning', 'Performance', 'Oversized images (over 300 KB)', 'Large images are the most common cause of slow pages and a poor Largest Contentful Paint.', 'Compress them and serve WebP/AVIF at the size they are shown (try the SocialTush Image Compressor).', L.url, kb + ' KB · used on ' + on1);
      else if ((L.resKind === 'script' || L.resKind === 'stylesheet') && L.size > 500 * 1024) add('big-asset', 'notice', 'Performance', 'Very large scripts or stylesheets (over 500 KB)', 'Big scripts and styles delay the first render and make the page slow to respond.', 'Minify them, remove unused code and load non-essential scripts later (defer/async).', L.url, kb + ' KB · used on ' + on1);
    }
    else if (st === 'redirect' && L.internal && L.kind !== 'page') add('link-to-redirect', 'notice', 'Links', 'Internal links point to redirects', 'Every redirect adds a delay and loses a little link value.', 'Change these links to point straight to the final address.', L.url, '→ ' + L.finalUrl + ' · found on ' + on);
  }
  rep.robotsBlocked.forEach((u) => add('robots-blocked', 'notice', 'Technical', 'Linked pages blocked by robots.txt', 'Google cannot crawl these pages, so it cannot read their content.', 'If they should rank, remove the matching Disallow rule from robots.txt.', u));

  const order = { error: 0, warning: 1, notice: 2 };
  return Array.from(issues.values()).sort((a, b) => order[a.severity] - order[b.severity] || b.items.length - a.items.length);
}

/** Exact comparison (as search engines do): only the fragment and default ports are ignored. */
function sameUrl(a, b) {
  try {
    const n = (s) => { const u = new URL(s); u.hash = ''; return u.href; };
    return n(a) === n(b);
  } catch (e) { return a === b; }
}

function score(rep) {
  if (rep.site.fatal) return 0;
  const total = Math.max(1, Array.from(rep.pages.values()).filter((p) => p.status === 200 && !p.redirected).length);
  let pen = 0;
  for (const it of rep.issues) {
    const pageIssue = it.items.length && it.items.every((x) => rep.pages.has(x.url));
    const share = pageIssue ? Math.min(1, it.items.length / total) : 1;
    const linkCount = it.category === 'Broken' && !pageIssue ? Math.min(1, it.items.length / 5) : null;
    pen += WEIGHT[it.severity] * (linkCount != null ? 0.4 + 0.6 * linkCount : 0.4 + 0.6 * share);
  }
  return Math.max(0, Math.min(100, Math.round(100 - pen)));
}

/* ------------------------------------------------------------------ exports */

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // keep spreadsheets from running formulas
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function toCsv(rows) { return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'); }

export function pagesCsv(rep) {
  const rows = [['URL', 'Status', 'Final URL', 'Depth', 'In sitemap', 'Title', 'Title length', 'Meta description', 'Description length', 'H1', 'Words', 'Canonical', 'Indexable', 'Internal links', 'External links', 'Images', 'Images without alt', 'Response (ms)', 'Size (bytes)', 'Issues']];
  const per = issuesPerUrl(rep);
  for (const p of rep.pages.values()) rows.push([p.url, p.error ? p.errorMessage : p.status, p.finalUrl, p.depth == null ? 'sitemap only' : p.depth, p.inSitemap ? 'yes' : 'no', p.title || '', p.title ? p.title.length : '', p.description || '', p.description ? p.description.length : '', (p.h1 || []).join(' | '), p.words != null ? p.words : '', p.canonical || '', p.title !== undefined ? (p.noindex ? 'no (noindex)' : 'yes') : '', p.internalLinks != null ? p.internalLinks : '', p.externalLinks != null ? p.externalLinks : '', p.images ? p.images.length : '', p.images ? p.images.filter((i) => !i.hasAlt).length : '', p.ttfb || '', p.size || '', (per.get(p.url) || []).join('; ')]);
  return toCsv(rows);
}

export function linksCsv(rep) {
  const rows = [['URL', 'Type', 'Status', 'Result', 'Final URL', 'Found on (first pages)', 'Anchor text', 'Nofollow']];
  for (const L of rep.links.values()) {
    const p = rep.pages.get(L.url);
    const st = p ? linkState({ status: p.status, error: p.error, redirects: p.redirects, internal: true }) : linkState(L);
    const status = p ? (p.error ? p.errorMessage : p.status) : (L.error ? L.errorMessage : L.status);
    rows.push([L.url, kindLabel(L), status == null ? '' : status, st, (p ? p.finalUrl : L.finalUrl) || '', Array.from(L.foundOn.keys()).slice(0, 5).join(' '), Array.from(L.foundOn.values()).filter((x) => x && x !== L.resKind).slice(0, 1).join(''), L.nofollow ? 'yes' : '']);
  }
  return toCsv(rows);
}

export function issuesCsv(rep) {
  const rows = [['Severity', 'Category', 'Issue', 'URL', 'Detail', 'How to fix']];
  for (const it of rep.issues) for (const x of it.items) rows.push([SEV[it.severity], it.category, it.title, x.url, x.detail, it.fix]);
  return toCsv(rows);
}

export function kindLabel(L) {
  return { page: 'Internal page', file: 'Internal file', external: 'External link', resource: 'Image/script/style', 'external-resource': 'External image/script/style' }[L.kind] || L.kind;
}

export function issuesPerUrl(rep) {
  const m = new Map();
  for (const it of rep.issues) for (const x of it.items) { if (!m.has(x.url)) m.set(x.url, []); m.get(x.url).push(it.title); }
  return m;
}

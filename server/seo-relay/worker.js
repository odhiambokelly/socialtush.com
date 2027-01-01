/* SocialTush SEO relay: a Cloudflare Worker on the route socialtush.com/st-data/*  (setup: README.md in this folder)
 *
 *   GET /st-data/fetch.php?...  and  GET /st-data/data.php?...
 *
 * Passes a lookup to the SEO data server for visitors who cannot reach it directly, for example on some VPNs. Only these
 * two addresses, only GET, only for the SocialTush website. The paid service (dfs.php) is never relayed. Nothing is stored
 * or logged. The visitor's address goes along so the data server's per-visitor limits keep working.
 */
const UPSTREAM = 'https://wputilityhub.net/st-seo/', SITE = 'https://socialtush.com';
const ORIGINS = [SITE, 'https://www.socialtush.com', 'http://localhost:8771'];

export default {
  async fetch(req) {
    const url = new URL(req.url), origin = req.headers.get('origin'), site = req.headers.get('sec-fetch-site');
    const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' };
    const say = (status, error, message) => new Response(JSON.stringify({ error, message }), { status, headers: h });
    // browsers leave Origin out of same-site GETs; older ones also leave out Sec-Fetch-Site, so their Referer is checked
    const ours = origin ? ORIGINS.includes(origin) : site ? site === 'same-origin' : (req.headers.get('referer') || '').startsWith(SITE + '/');
    if (!ours) return say(403, 'forbidden', 'This service only answers the SocialTush website.');
    if (origin) h['Access-Control-Allow-Origin'] = origin;
    if (req.method !== 'GET') return say(405, 'method', 'Use GET.');
    const file = { '/st-data/fetch.php': 'fetch.php', '/st-data/data.php': 'data.php' }[url.pathname];
    if (!file) return say(404, 'not_found', 'Not found.');
    try {
      const r = await fetch(UPSTREAM + file + url.search, {
        redirect: 'manual', signal: req.signal,
        headers: { 'Origin': SITE, 'Accept': 'application/json', 'User-Agent': 'SocialTush-Relay/1.0', 'X-ST-Visitor': req.headers.get('cf-connecting-ip') || '' },
      });
      if (!/json/.test(r.headers.get('content-type') || '')) return say(502, 'upstream', 'The data server is not answering right now.');
      const wait = r.headers.get('retry-after'); if (wait) h['Retry-After'] = wait;
      return new Response(r.body, { status: r.status, headers: h });
    } catch { return say(502, 'upstream', 'The data server is not answering right now.'); }
  },
};

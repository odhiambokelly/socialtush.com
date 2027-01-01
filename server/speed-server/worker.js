/* SocialTush speed test server: a Cloudflare Worker on the route socialtush.com/st-speed/*  (setup: README.md in this folder)
 *
 *   GET  /st-speed/__down?bytes=N   N random bytes (at most 20 MB)
 *   POST /st-speed/__up             reads the whole body (at most 10 MB), then answers
 *
 * The speed test page uses it when speed.cloudflare.com refuses a test. Nothing is stored or logged. Only the SocialTush
 * website may use it. No database, no API keys.
 */
const ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8765'];
const MAX_DOWN = 20e6, MAX_UP = 10e6, MB = 1 << 20;
let chunk = null;                                   // 1 MB of random bytes, so nothing on the way can compress them

function randomChunk() {
  if (!chunk) { chunk = new Uint8Array(MB); for (let o = 0; o < MB; o += 65536) crypto.getRandomValues(chunk.subarray(o, o + 65536)); }
  return chunk;
}

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('origin'), site = req.headers.get('sec-fetch-site');
    const h = { 'Cache-Control': 'no-store, no-transform', 'X-Robots-Tag': 'noindex', 'Vary': 'Origin' };
    if ((origin && !ORIGINS.includes(origin)) || (!origin && site && site !== 'same-origin')) return new Response('Not allowed', { status: 403, headers: h });
    if (origin) Object.assign(h, { 'Access-Control-Allow-Origin': origin, 'Timing-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/st-speed/__down') {
      const n = Math.max(0, Math.min(MAX_DOWN, parseInt(url.searchParams.get('bytes') || '0', 10) || 0));
      h['Content-Type'] = 'application/octet-stream';
      if (!n) return new Response(null, { headers: h });
      const { readable, writable } = new FixedLengthStream(n), data = randomChunk();
      ctx.waitUntil((async () => {
        const w = writable.getWriter();
        try { for (let left = n; left > 0; left -= MB) await w.write(left >= MB ? data : data.subarray(0, left)); await w.close(); } catch { /* the visitor stopped the download */ }
      })());
      return new Response(readable, { headers: h });
    }
    if (req.method === 'POST' && url.pathname === '/st-speed/__up') {
      if (Number(req.headers.get('content-length') || 0) > MAX_UP) return new Response('Too large', { status: 413, headers: h });
      const got = (await req.arrayBuffer()).byteLength;      // answers only after every byte has arrived
      return new Response(String(got), { headers: { ...h, 'Content-Type': 'text/plain' } });
    }
    return new Response('Not found', { status: 404, headers: h });
  },
};

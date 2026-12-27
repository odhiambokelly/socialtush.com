// SocialTush backup speed test server: Edge Function "speedtest-server" (deploy with JWT verification OFF).
//
// Used only when the browser cannot reach speed.cloudflare.com (ad blocker, private DNS, VPN or firewall).
// It speaks the same small protocol as speed.cloudflare.com, so the same measuring engine works against it:
//   GET  /speedtest-server/__down?bytes=N   N bytes of data (capped)
//   POST /speedtest-server/__up             reads and discards the body
//   GET  /speedtest-server/meta             {} (no extra network details)
//   GET  /speedtest-server/locations        []
// Nothing is stored. Requests are only answered for the SocialTush website.

const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://socialtush.com,https://www.socialtush.com,http://localhost:8765')
  .split(',').map((s) => s.trim()).filter(Boolean);
const MAX_DOWN = 30_000_000;          // largest single download
const MAX_UP = 30_000_000;            // largest single upload
const CHUNK = new Uint8Array(1024 * 1024);
for (let o = 0; o < CHUNK.length; o += 65536) crypto.getRandomValues(CHUNK.subarray(o, o + 65536)); // random bytes so nothing on the path can compress them

function headers(origin: string | null, extra: Record<string, string> = {}) {
  const o = origin && ORIGINS.includes(origin) ? origin : ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': o,
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Expose-Headers': '*',
    'Access-Control-Max-Age': '86400',
    'Timing-Allow-Origin': o,
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    ...extra,
  };
}

function download(n: number): ReadableStream<Uint8Array> {
  let left = n;
  return new ReadableStream({
    pull(c) {
      if (left <= 0) { c.close(); return; }
      const k = Math.min(left, CHUNK.length);
      c.enqueue(k === CHUNK.length ? CHUNK : CHUNK.subarray(0, k));
      left -= k;
    },
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (origin && !ORIGINS.includes(origin)) return new Response('Not allowed', { status: 403 });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/speedtest-server/, '') || '/';

  if (req.method === 'GET' && path === '/__down') {
    const n = Math.max(0, Math.min(MAX_DOWN, parseInt(url.searchParams.get('bytes') ?? '0', 10) || 0));
    return new Response(n ? download(n) : null, {
      headers: headers(origin, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(n), 'Server-Timing': 'dur=0' }),
    });
  }
  if (req.method === 'POST' && path === '/__up') {
    let total = 0;
    if (req.body) {
      const r = req.body.getReader();
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_UP) { try { await r.cancel(); } catch { /* ignore */ } return new Response('Too large', { status: 413, headers: headers(origin) }); }
      }
    }
    return new Response('ok', { headers: headers(origin, { 'Content-Type': 'text/plain', 'Server-Timing': 'dur=0' }) });
  }
  if (req.method === 'GET' && path === '/meta') return new Response('{}', { headers: headers(origin, { 'Content-Type': 'application/json' }) });
  if (req.method === 'GET' && path === '/locations') return new Response('[]', { headers: headers(origin, { 'Content-Type': 'application/json' }) });
  return new Response('Not found', { status: 404, headers: headers(origin) });
});

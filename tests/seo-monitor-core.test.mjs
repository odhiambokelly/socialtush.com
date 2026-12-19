import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHead, robotsBlocks, unusable, looksDown, snapshot, diff, decide, merge, needSsl } from '../assets/js/seo-monitor-core.js';

const html = (t, d, extra = '') => `<!doctype html><html><head><title>${t}</title><meta name="description" content="${d}">${extra}</head><body><h1>x</h1></body></html>`;
const page = (status, body, more = {}) => ({ httpStatus: 200, json: { status, finalUrl: 'https://ex.com/', redirects: [], contentType: 'text/html', headers: {}, body, ms: 100, ...more } });
const robots = (body, status = 200) => ({ httpStatus: 200, json: { status, contentType: 'text/plain', body } });
const ssl = (daysLeft, trusted = true) => ({ httpStatus: 200, json: { daysLeft, trusted, hostnameMatches: true } });
const T0 = Date.parse('2026-12-01T00:00:00Z');

test('parseHead reads title, description, canonical, robots and entities', () => {
  const h = parseHead(html('A &amp; B', 'Desc &quot;q&quot;', '<link rel="canonical" href="https://ex.com/a"><meta name="robots" content="noindex, follow"><!-- <title>no</title> -->'));
  assert.equal(h.title, 'A & B'); assert.equal(h.description, 'Desc "q"'); assert.equal(h.canonical, 'https://ex.com/a'); assert.equal(h.robots, 'noindex, follow');
  assert.deepEqual(parseHead('<html><body>no head</body>'), { title: null, description: null, canonical: null, robots: '' });
});

test('robotsBlocks: longest match, allow wins ties, googlebot group preferred', () => {
  const txt = 'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: Googlebot\nDisallow: /g-only';
  assert.equal(robotsBlocks(txt, 'https://ex.com/private/x'), false, 'googlebot group replaces *');
  assert.equal(robotsBlocks(txt, 'https://ex.com/g-only/1'), true);
  const star = 'User-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.pdf$';
  assert.equal(robotsBlocks(star, 'https://ex.com/private/x'), true);
  assert.equal(robotsBlocks(star, 'https://ex.com/private/ok/1'), false);
  assert.equal(robotsBlocks(star, 'https://ex.com/a.pdf'), true);
  assert.equal(robotsBlocks(star, 'https://ex.com/a.pdf?x=1'), false);
  assert.equal(robotsBlocks('User-agent: *\nDisallow:', 'https://ex.com/'), false);
  assert.equal(robotsBlocks('User-agent: *\nDisallow: /', 'https://ex.com/'), true);
});

test('fetcher failures are inconclusive, real outages are not', () => {
  assert.match(unusable({ httpStatus: 429, json: { error: 'rate_limited' } }), /busy/);
  assert.match(unusable(page(429, '')), /slow down/);
  assert.match(unusable(page(403, '', { headers: { 'cf-mitigated': 'challenge' } })), /firewall/);
  assert.equal(unusable(page(200, html('a', 'b'))), null);
  assert.equal(unusable(page(500, 'oops')), null, 'a 500 from the site is a real answer');
  assert.equal(unusable({ httpStatus: 200, json: { error: 'dns', message: 'not found' } }), null);
  assert.equal(looksDown(page(500, '')), true); assert.equal(looksDown(page(404, '')), true);
  assert.equal(looksDown({ httpStatus: 200, json: { error: 'connect' } }), true); assert.equal(looksDown(page(200, '')), false);
});

const snap = (p, r = robots('User-agent: *\nDisallow: /admin'), s = ssl(80), t = T0) => snapshot('https://ex.com/', p, r, s, t);

test('first run is a baseline and sends no email', () => {
  const d = decide(null, snap(page(200, html('Title', 'Desc'))));
  assert.equal(d.kind, 'baseline'); assert.equal(d.email, false);
});

test('no change: no email', () => {
  const a = snap(page(200, html('Title', 'Desc'))), b = snap(page(200, html('Title', 'Desc')));
  const d = decide(a, b); assert.equal(d.kind, 'same'); assert.equal(d.email, false);
});

test('title change and noindex added are reported with severities', () => {
  const a = snap(page(200, html('Title', 'Desc')));
  const b = snap(page(200, html('New title', 'Desc', '<meta name="robots" content="noindex">')));
  const d = decide(a, b); const keys = d.changes.map((c) => c.key).sort();
  assert.deepEqual(keys, ['noindex', 'title']); assert.equal(d.email, true);
  assert.equal(d.changes.find((c) => c.key === 'noindex').severity, 'error');
  const x = snap(page(200, html('Title', 'Desc'), { headers: { 'x-robots-tag': 'noindex' } }));
  assert.ok(diff(a, x).some((c) => c.key === 'noindex'), 'X-Robots-Tag header counts');
  const img = snap(page(200, html('Title', 'Desc', '<meta name="robots" content="max-image-preview:none">')));
  assert.equal(img.noindex, false, 'max-image-preview:none is not noindex');
});

test('site down then back up', () => {
  const a = snap(page(200, html('T', 'D'))); const down = snap(page(503, 'err'));
  const c1 = diff(a, down); assert.equal(c1.length, 1); assert.equal(c1[0].key, 'status'); assert.equal(c1[0].severity, 'error');
  assert.ok(!c1.some((c) => c.key === 'title'), 'no title noise while down');
  const up = snap(page(200, html('T', 'D'))); const c2 = diff(down, up);
  assert.equal(c2[0].label, 'The page is working again');
  const dns = snapshot('https://ex.com/', { httpStatus: 200, json: { error: 'dns', message: 'not found' } }, null, null, T0);
  assert.equal(dns.status, 0); assert.equal(diff(a, dns)[0].severity, 'error');
});

test('robots.txt: blocking change is an error, other edits a notice, sitemap lines ignored', () => {
  const a = snap(page(200, html('T', 'D')), robots('User-agent: *\nDisallow: /admin\nSitemap: https://ex.com/a.xml'));
  const same = snap(page(200, html('T', 'D')), robots('User-agent: *\nDisallow: /admin # note\nSitemap: https://ex.com/b.xml'));
  assert.deepEqual(diff(a, same), []);
  const edit = snap(page(200, html('T', 'D')), robots('User-agent: *\nDisallow: /admin\nDisallow: /tmp'));
  assert.deepEqual(diff(a, edit).map((c) => [c.key, c.severity]), [['robots', 'notice']]);
  const block = snap(page(200, html('T', 'D')), robots('User-agent: *\nDisallow: /'));
  assert.deepEqual(diff(a, block).map((c) => [c.key, c.severity]), [['blocked', 'error']]);
});

test('SSL expiry alerts once per threshold, not every day', () => {
  const at = (d) => snap(page(200, html('T', 'D')), robots(''), ssl(d));
  assert.deepEqual(diff(at(40), at(31)), []);
  assert.deepEqual(diff(at(31), at(30)).map((c) => c.key), ['ssl']);
  assert.deepEqual(diff(at(30), at(29)), [], 'same bucket: quiet');
  assert.deepEqual(diff(at(15), at(14)).map((c) => c.severity), ['warning']);
  assert.deepEqual(diff(at(8), at(6)).map((c) => c.severity), ['error']);
  assert.deepEqual(diff(at(6), at(89)), [], 'renewal is quiet');
  assert.deepEqual(diff(at(80), at(80, false).sslTrusted === undefined ? at(80) : snap(page(200, html('T', 'D')), robots(''), ssl(80, false))).map((c) => c.key), ['sslTrust']);
});

test('merge carries SSL forward when the check is skipped; needSsl once a day', () => {
  const a = snap(page(200, html('T', 'D')), robots(''), ssl(50));
  const b = merge(a, snapshot('https://ex.com/', page(200, html('T', 'D')), robots(''), null, T0 + 3600e3));
  assert.equal(b.sslDays, 50); assert.deepEqual(diff(a, b), []);
  assert.equal(needSsl(a, 'https://ex.com/', T0 + 3600e3), false);
  assert.equal(needSsl(a, 'https://ex.com/', T0 + 21 * 3600e3), true);
  assert.equal(needSsl(null, 'http://ex.com/'), false);
});

test('email limited to one per 20 hours', () => {
  const a = snap(page(200, html('A', 'D'))), b = snap(page(200, html('B', 'D')));
  assert.equal(decide(a, b, { lastEmailAt: new Date(T0 - 3600e3).toISOString(), now: T0 }).email, false);
  assert.equal(decide(a, b, { lastEmailAt: new Date(T0 - 21 * 3600e3).toISOString(), now: T0 }).email, true);
});

// Run: node tests/seo-keywords.test.mjs   (pure functions only; no network)
import test from 'node:test';
import { research } from '../assets/js/seo-keywords.js';
import assert from 'node:assert/strict';
import { intentOf, isQuestion, placeOf, cluster, pagesFor, tokens, topicWords, compareTopics } from '../assets/js/seo-keywords.js';
import { parseRobots, robotsAllowed } from '../assets/js/seo-audit.js';

let n = 0; const t = (name, fn) => { fn(); n++; };
t('intent', () => {
  assert.equal(intentOf('seo services near me'), 'local');
  assert.equal(intentOf('seo services price'), 'transactional');
  assert.equal(intentOf('best seo agency'), 'commercial');
  assert.equal(intentOf('how does seo work'), 'informational');
  assert.equal(intentOf('google search console login'), 'navigational');
  assert.equal(intentOf('seo services wikipedia'), 'navigational');
  assert.equal(intentOf('seo services meaning'), 'informational');
  assert.equal(intentOf('what are the best seo services'), 'informational');
});
t('question/place', () => {
  assert.ok(isQuestion('what is seo'));
  assert.ok(!isQuestion('seo what'));
  assert.equal(placeOf('seo services in nairobi'), 'nairobi');
  assert.equal(placeOf('seo services'), null);
});
t('cluster', () => {
  const c = cluster(['seo services price', 'seo services prices list', 'seo services in kenya', 'what are seo services', 'seo services company', 'seo services companies'], 'seo services');
  const names = c.map((x) => x.name);
  assert.ok(names.includes('locations') && names.includes('questions'));
  assert.equal(c.reduce((s, x) => s + x.keywords.length, 0), 6);
});
t('pagesFor + cannibalisation', () => {
  const pages = [
    { url: 'https://a.test/seo', finalUrl: 'https://a.test/seo', status: 200, title: 'SEO Services in Kenya', h1: ['SEO services'] },
    { url: 'https://a.test/seo2', finalUrl: 'https://a.test/seo2', status: 200, title: 'Affordable SEO service', h1: [] },
    { url: 'https://a.test/x', finalUrl: 'https://a.test/x', status: 200, title: 'SEO services', noindex: true, h1: [] },
    { url: 'https://a.test/seo.html', finalUrl: 'https://a.test/seo.html', status: 200, title: 'SEO services', canonical: 'https://a.test/seo', h1: [] },
  ];
  assert.deepEqual(pagesFor('seo services', pages), ['https://a.test/seo', 'https://a.test/seo2']);
  assert.deepEqual(pagesFor('seo services in kenya', pages), ['https://a.test/seo']);
  assert.deepEqual(pagesFor('web design', pages), []);
});
t('tokens unicode', () => assert.deepEqual(tokens('Café-Bar  Nairobi!'), ['café', 'bar', 'nairobi']));
t('robots longest match', () => {
  const r = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\n');
  assert.equal(robotsAllowed(r, 'https://a.test/private/x'), false);
  assert.equal(robotsAllowed(r, 'https://a.test/private/ok/1'), true);
  assert.equal(robotsAllowed(r, 'https://a.test/public'), true);
});
t('topic words drop brand', () => {
  assert.deepEqual(topicWords({ title: 'Free Image Compressor – JPG, PNG & WebP | SocialTush', h1: [] }), ['image', 'compressor', 'jpg', 'png', 'webp']);
  assert.deepEqual(topicWords({ title: 'SocialTush | Social Media Marketing Kenya', h1: ['Social media marketing'] }), ['social', 'media', 'marketing', 'kenya']);
});
t('compare topics: gaps vs shared, generic pages skipped', () => {
  const P = (url, title, extra = {}) => ({ url, finalUrl: url, status: 200, type: 'text/html', title, h1: [], depth: 1, ...extra });
  const yours = [P('https://me.test/seo', 'SEO Services in Kenya | Me'), P('https://me.test/web', 'Website Design | Me')];
  const theirs = [P('https://c.test/seo-kenya', 'Affordable SEO Services Kenya | C'), P('https://c.test/google-ads', 'Google Ads Management | C'),
    P('https://c.test/contact-us', 'Contact Us Today Please | C'), P('https://c.test/old', 'Old Page Topic', { noindex: true })];
  const r = compareTopics(yours, theirs);
  assert.deepEqual(r.gaps.map((x) => x.url), ['https://c.test/google-ads']);
  assert.deepEqual(r.shared.map((x) => x.match), ['https://me.test/seo']);
});
t('topic words drop the site name', () => {
  assert.deepEqual(topicWords({ url: 'https://tinypng.com/', title: 'TinyPNG – Image Compressor: WebP, PNG', h1: [] }), ['image', 'compressor', 'webp', 'png']);
});
t('long competitor titles still match a shorter page of yours', () => {
  const P = (url, title) => ({ url, finalUrl: url, status: 200, type: 'text/html', title, h1: [], depth: 1 });
  const r = compareTopics([P('https://me.test/ic', 'Free Image Compressor – JPG, PNG & WebP | Me'), P('https://me.test/blog', 'Marketing Blog | Me')],
    [P('https://tinypng.com/', 'TinyPNG – Image Compressor: AVIF, JPEG XL, WebP, PNG, Smart Compression'), P('https://tinypng.com/bg', 'Background Remover – Remove Image Backgrounds')]);
  assert.deepEqual(r.shared.map((x) => x.match), ['https://me.test/ic']);
  assert.deepEqual(r.gaps.map((x) => x.url), ['https://tinypng.com/bg']);
});
console.log('ok', n, 'tests');
test('research gives up quickly when the server is gone, and keeps what it already has', async () => {
  const real = globalThis.fetch; let n = 0;
  try {
    globalThis.fetch = async () => { n++; throw new TypeError('down'); };
    await assert.rejects(research('seo agency'), /not answering/); assert.ok(n < 9, 'asked ' + n);
    await new Promise((r) => setTimeout(r, 50)); // lets the last look for a working way finish
    n = 0; globalThis.fetch = async (u) => { if (/mode=ping/.test(u)) return new Response('{}'); if (n++ < 10) return new Response(JSON.stringify({ suggestions: ['seo agency ' + n] })); throw new TypeError('down'); };
    const r = await research('seo agency'); assert.equal(r.rows.length, 10); assert.equal(r.failed, r.queries - 10); assert.ok(n < 24, 'asked ' + n);
    globalThis.fetch = async () => new Response(JSON.stringify({ suggestions: ['seo agency kenya'] }));
    assert.equal((await research('seo agency')).failed, 0);
  } finally { globalThis.fetch = real; }
});

// Run: node tests/seo-keywords.test.mjs   (pure functions only; no network)
import assert from 'node:assert/strict';
import { intentOf, isQuestion, placeOf, cluster, pagesFor, tokens } from '../assets/js/seo-keywords.js';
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
console.log('ok', n, 'tests');

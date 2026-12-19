import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../assets/js/seo-tools-core.js';

test('words handles unicode, apostrophes and hyphens', () => {
  assert.deepEqual(C.words("Don't stop: café-bar, 2026 Ünïcode!"), ["don't", 'stop', 'café-bar', '2026', 'ünïcode']);
});
test('keyword density counts phrases and percentages', () => {
  const t = 'Red shoes are great. Buy red shoes today. Red shoes for running.';
  const d = C.keywordDensity(t, { minCount: 2 });
  assert.equal(d.total, 12);
  const one = Object.fromEntries(d.phrases[1].map((r) => [r.phrase, r]));
  assert.equal(one.red.count, 3); assert.equal(one.red.pct, 25);
  const two = d.phrases[2].find((r) => r.phrase === 'red shoes');
  assert.equal(two.count, 3); assert.equal(two.pct, 50);
  assert.equal(C.keywordDensity(t, { focus: 'red shoes' }).focus.count, 3);
  assert.ok(!d.phrases[1].some((r) => r.phrase === 'are'), 'stop words skipped');
});
test('empty text gives zero totals, not errors', () => {
  assert.equal(C.keywordDensity('').total, 0);
  assert.equal(C.readability(''), null);
  assert.equal(C.similarity('', 'abc'), null);
});
test('keyword combinations: cartesian product, match types, cap', () => {
  const r = C.combineKeywords(['buy\ncheap', 'red\nblue', 'shoes'], {});
  assert.deepEqual(r.items, ['buy red shoes', 'buy blue shoes', 'cheap red shoes', 'cheap blue shoes']);
  assert.equal(C.combineKeywords([['a'], ['b']], { match: 'exact' }).items[0], '[a b]');
  assert.equal(C.combineKeywords([['a'], ['b']], { match: 'phrase' }).items[0], '"a b"');
  const big = C.combineKeywords([Array.from({ length: 200 }, (_, i) => 'a' + i), Array.from({ length: 200 }, (_, i) => 'b' + i)], { max: 1000 });
  assert.equal(big.items.length, 1000); assert.equal(big.total, 40000); assert.ok(big.truncated);
  assert.equal(C.combineKeywords(['', ''], {}).items.length, 0);
});
test('keyword clustering groups shared stems', () => {
  const c = C.clusterKeywords('running shoes\nrunning shoe\nbest running shoes\nchocolate cake recipe\neasy chocolate cake\nseo tools');
  const find = (k) => c.find((x) => x.keywords.includes(k));
  assert.equal(find('running shoe'), find('best running shoes'));
  assert.equal(find('easy chocolate cake'), find('chocolate cake recipe'));
  assert.notEqual(find('seo tools'), find('running shoe'));
});
test('stemmer basics', () => { assert.equal(C.stem('shoes'), 'shoe'); assert.equal(C.stem('stories'), 'story'); assert.equal(C.stem('running'), 'run'); assert.equal(C.stem('class'), 'class'); });
test('readability: known Flesch range and long sentences', () => {
  const easy = C.readability('The cat sat on the mat. The dog ran to the cat. It was fun.');
  assert.ok(easy.fleschReadingEase > 90, String(easy.fleschReadingEase));
  assert.equal(easy.sentences, 3);
  const hard = C.readability('Notwithstanding considerable organisational complexity, institutional stakeholders systematically underestimated the interdependencies characterising multinational regulatory harmonisation initiatives and consequently misallocated substantial implementation resources across numerous heterogeneous jurisdictions and territories.');
  assert.ok(hard.fleschReadingEase < 10); assert.equal(hard.longSentences.length, 1);
});
test('similarity detects copied passages', () => {
  const a = 'Our company builds fast websites for small businesses in Kenya and across East Africa with friendly support.';
  const b = 'We are proud that our company builds fast websites for small businesses in Kenya and beyond.';
  const s = C.similarity(a, b);
  assert.ok(s.overlapPct > 20 && s.passages[0].text.includes('builds fast websites for small businesses in kenya'));
  assert.equal(C.similarity(a, a).overlapPct, 100);
  assert.equal(C.similarity('alpha beta gamma delta epsilon zeta', 'one two three four five six').overlapPct, 0);
});
test('UTM builder validates and warns', () => {
  const r = C.buildUtm('https://example.com/page?x=1#top', { source: 'Newsletter', medium: 'email', campaign: 'dec sale' });
  assert.equal(r.url, 'https://example.com/page?x=1&utm_source=Newsletter&utm_medium=email&utm_campaign=dec+sale#top');
  assert.ok(r.warnings.some((w) => /capital/.test(w)) && r.warnings.some((w) => /spaces/.test(w)));
  assert.ok(C.buildUtm('example', { source: 'a', medium: 'b', campaign: 'c' }).error);
  assert.ok(/utm_campaign/.test(C.buildUtm('https://a.com', { source: 'a', medium: 'b' }).error));
  assert.ok(C.buildUtm('javascript:alert(1)', { source: 'a', medium: 'b', campaign: 'c' }).error);
});
test('sitemap XML escapes and validates', () => {
  const x = C.sitemapXml([{ loc: 'https://a.com/?a=1&b=<2>', lastmod: '2026-12-01', priority: 0.8 }]);
  assert.ok(x.includes('<loc>https://a.com/?a=1&amp;b=&lt;2&gt;</loc>') && x.includes('<priority>0.8</priority>'));
  const p = C.validateSitemapEntries('urlset', [
    { loc: 'https://a.com/' }, { loc: 'https://a.com/' }, { loc: '/relative' }, { loc: 'https://b.com/x' },
    { loc: 'https://a.com/d', lastmod: '19/12/2026' }, { loc: 'https://a.com/e', priority: '2' }, { loc: 'https://a.com/f', changefreq: 'often' }
  ], { sitemapUrl: 'https://a.com/sitemap.xml' });
  const msgs = p.map((x) => x.msg).join('\n');
  for (const re of [/Duplicate/, /not a full URL/, /different host/, /W3C date/, /between 0.0 and 1.0/, /changefreq/]) assert.match(msgs, re);
  assert.ok(C.validateSitemapEntries('urlset', []).some((x) => x.sev === 'error'));
});
test('snippet width and advice', () => {
  const f = C.snippetFit('Short title', 'x'.repeat(300));
  assert.ok(f.title.fits && !f.description.fits && f.description.shown.endsWith('…'));
  assert.equal(C.titleAdvice('')[0].sev, 'error');
  assert.ok(C.titleAdvice('A'.repeat(70)).some((a) => /Long/.test(a.msg)));
  assert.equal(C.descriptionAdvice('d'.repeat(120))[0].sev, 'good');
});
test('hreflang codes', () => {
  assert.equal(C.checkHreflangCode('en-GB'), null); assert.equal(C.checkHreflangCode('x-default'), null); assert.equal(C.checkHreflangCode('zh-Hant-TW'), null);
  assert.match(C.checkHreflangCode('en-UK'), /GB/); assert.match(C.checkHreflangCode('us'), /country code/); assert.ok(C.checkHreflangCode('english'));
});
test('hreflang return links and self reference', () => {
  const pages = new Map([
    ['https://a.com/en/', { status: 200, entries: [{ lang: 'en', href: 'https://a.com/en/' }, { lang: 'fr', href: 'https://a.com/fr/' }, { lang: 'de', href: 'https://a.com/de/' }] }],
    ['https://a.com/fr/', { status: 200, entries: [{ lang: 'fr', href: 'https://a.com/fr/' }, { lang: 'en', href: 'https://a.com/en/' }] }],
    ['https://a.com/de/', { status: 200, entries: [{ lang: 'de', href: 'https://a.com/de/' }] }]
  ]);
  const msgs = C.validateHreflang('https://a.com/en/', pages).map((p) => p.msg).join('\n');
  assert.match(msgs, /No return link: https:\/\/a.com\/de\//); assert.doesNotMatch(msgs, /No return link: https:\/\/a.com\/fr\//); assert.match(msgs, /x-default/);
});
test('JSON-LD validation finds missing required fields', () => {
  const n = C.validateJsonLd({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'Product', name: 'Shoe' },
    { '@type': 'Event', name: 'Gig', startDate: 'tomorrow' },
    { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Q?', acceptedAnswer: { '@type': 'Answer', text: 'A.' } }] },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home' }, { '@type': 'ListItem', position: 2, name: 'X' }] },
    { '@type': 'Bakery', name: 'Bun' }
  ] });
  const by = (t) => n.find((x) => x.type === t);
  assert.ok(by('Product').errors.some((e) => /offers, review, aggregateRating/.test(e)));
  assert.ok(by('Event').errors.some((e) => /location/.test(e)) && by('Event').errors.some((e) => /ISO 8601/.test(e)));
  assert.equal(by('FAQPage').errors.length, 0); assert.equal(by('Question').errors.length, 0);
  assert.ok(by('BreadcrumbList').errors.some((e) => /item 1 has no "item"/.test(e)));
  assert.ok(by('Bakery').errors.some((e) => /address/.test(e)));
  assert.ok(C.validateJsonLd({ '@type': 'Person', name: 'X' })[0].errors.some((e) => /@context/.test(e)));
});
test('URL list parsing', () => {
  const r = C.parseUrlList('example.com\nhttps://a.com/x, https://a.com/x  not a url  ftp://x.com', 10);
  assert.deepEqual(r.urls, ['https://example.com/', 'https://a.com/x']); assert.ok(r.invalid.length >= 1);
});
test('robots verdict: most specific agent, longest rule, allow wins tie', () => {
  const txt = 'User-agent: *\nDisallow: /private/\nAllow: /private/public-page\n\nUser-agent: Googlebot-Image\nDisallow: /photos/\n\nSitemap: https://a.com/sitemap.xml';
  const v = (p, a) => C.robotsVerdict(txt, 'https://a.com' + p, a);
  assert.equal(v('/private/x', 'Googlebot').allowed, false);
  assert.equal(v('/private/public-page', 'Googlebot').allowed, true);
  assert.equal(v('/private/x', 'Googlebot-Image').allowed, true, 'image bot uses its own group only');
  assert.equal(v('/photos/a.jpg', 'Googlebot-Image').allowed, false);
  assert.equal(v('/photos/a.jpg', 'Googlebot-Image').agentGroup, 'googlebot-image');
  assert.equal(C.robotsVerdict('User-agent: *\nDisallow: /*.pdf$', 'https://a.com/x.pdf').allowed, false);
  assert.equal(C.robotsVerdict('User-agent: *\nDisallow: /*.pdf$', 'https://a.com/x.pdf?y=1').allowed, true);
  assert.equal(C.robotsVerdict('User-agent: *\nDisallow: /p\nAllow: /p', 'https://a.com/p').allowed, true);
  assert.equal(C.robotsVerdict('User-agent: *\nDisallow:', 'https://a.com/anything').allowed, true);
  assert.equal(C.robotsVerdict('', 'https://a.com/x').allowed, true);
});
test('robots lint', () => {
  const msgs = C.lintRobots('Disallow: /x\nUser-agent: *\nDisallow: /\nNoindex: /y\nCrawl-delay: 5\nSitemap: /sitemap.xml\nrubbish').map((x) => x.msg).join('\n');
  for (const re of [/before any User-agent/, /blocks the whole site/, /noindex/i, /Crawl-delay/, /full URL/, /not "field: value"/]) assert.match(msgs, re);
});

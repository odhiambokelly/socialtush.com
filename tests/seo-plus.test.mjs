import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../assets/js/seo-plus-core.js';
test('plain text', () => { assert.equal(C.plain('<b>A &amp; B</b> &#8217;x&#x27; &unknown;'), 'A & B ’x\' &unknown;'); assert.equal(C.plain('&#99999999999;'), '&#99999999999;'); });
test('site tree counts a page once per folder', () => {
  const t = C.siteTree([{ url: 'https://www.a.com/', d: '20260101' }, { url: 'http://a.com/blog/x/', d: '20260301' }, { url: 'https://a.com/blog/x?y=1' }, { url: 'https://a.com/blog/z', status: '404' }, { url: 'https://shop.a.com/p/1' }, { url: 'https://nota.com/q' }, { url: 'bad' }, { url: 'https://a.com/caf%C3%A9' }, { url: 'https://a.com/%E0%A4%A' }], 'a.com');
  assert.equal(t.pages, 5); assert.equal(t.broken, 1); assert.equal(t.last, '20260301'); const b = t.kids.get('blog'); assert.equal(b.pages, 1); assert.equal(b.broken, 1); assert.equal(t.kids.get('shop.a.com/').pages, 1); assert.equal(t.kids.get('caf%C3%A9').name, '/café'); assert.equal(b.kids.get('x').url, 'http://a.com/blog/x'); });
test('search console pages and weighted position', () => { const p = C.parseGscPages({ 'Queries.csv': 'Top queries,Clicks,Impressions,CTR,Position\nseo,1,2,3%,4\n', 'Pages.csv': 'Top pages,Clicks,Impressions,CTR,Position\nhttps://a.com/b/1,10,100,10%,2\nhttps://a.com/b/2,0,"1,900",0%,12\n' }); assert.equal(p.length, 2); const b = C.siteTree(p, 'a.com').kids.get('b'); assert.equal(b.clicks, 10); assert.equal(b.impr, 2000); assert.equal(C.avgPos(b), 11.5); assert.equal(C.avgPos(C.siteTree([], 'a.com')), null); });
test('page state', () => { const s = (r, u = 'https://a.com/x') => C.pageState(r, u), R = [{ status: 301 }];
  assert.equal(s({ status: 404 }), 'dead'); assert.equal(s({ status: 410 }), 'dead'); assert.equal(s({ status: 403 }), 'unknown'); assert.equal(s({ status: 429 }), 'unknown'); assert.equal(s({ status: 503 }), 'unknown'); assert.equal(s({ status: 500 }), 'down'); assert.equal(s({ error: 'dns' }), 'down'); assert.equal(s({ error: 'blocked' }), 'unknown');
  assert.equal(s({ status: 200, redirects: [] }), 'ok'); assert.equal(s({ status: 200, redirects: R, finalUrl: 'https://a.com/' }), 'home'); assert.equal(s({ status: 200, redirects: R, finalUrl: 'https://www.a.com/' }, 'http://a.com/'), 'moved'); assert.equal(s({ status: 200, redirects: R, finalUrl: 'https://a.com/y' }), 'moved'); });
test('redirect suggestion', () => { assert.equal(C.bestMatch('https://a.com/blog/best-seo-tools-2020', ['https://a.com/contact', 'https://a.com/best-seo-tools']), 'https://a.com/best-seo-tools'); assert.equal(C.bestMatch('https://a.com/blog/red-shoes', ['https://a.com/blog/blue-hats-for-men']), null); assert.equal(C.bestMatch('https://a.com/', ['https://a.com/x']), null); });
test('readers keep only real links', () => {
  assert.equal(C.readHn({ hits: [{ objectID: '1', url: 'https://x.a.com/p', title: 'T', author: 'bo', created_at: '2026-02-03T00:00:00Z', points: 5 }, { objectID: '2', url: 'https://nota.com/?u=a.com', title: 'N', author: 'z', created_at: '2026-02-03T00:00:00Z' }] }, 'a.com').length, 1);
  const se = C.readSe({ items: [{ link: 'https://s.com/q', title: 'Q &amp; A', owner: { display_name: 'J', link: 'https://s.com/u' }, creation_date: 1700000000, score: 2, body: '<a href="https://a.com/1">x</a>' }, { link: 'https://s.com/r', title: 'R', owner: { display_name: 'K' }, creation_date: 1700000000, body: 'nothing' }] }, 'a.com', 'Stack Overflow');
  assert.equal(se[0].target, 'https://a.com/1'); assert.equal(se[1].target, null); assert.equal(se[1].author, null, 'the asker did not add a link that stands in an answer');
  const wp = C.readWp({ posts: [{ URL: 'https://b.com/p', title: 'P', date: '2026-01-02T00:00:00', author: { name: 'W' }, content: '<a rel="nofollow" href="https://a.com/z">z</a>' }, { URL: 'https://c.com/p', title: 'only named', date: '2026-01-02', content: 'a.com is nice' }, { URL: 'https://a.com/own', title: 'own', date: '2026-01-02', content: '<a href="https://a.com/">me</a>' }] }, 'a.com');
  assert.equal(wp.length, 1); assert.equal(wp[0].nofollow, true);
  const au = C.linkAuthors([...wp, ...wp, ...se]); assert.equal(au.length, 2); assert.equal(au[0].count, 1); assert.equal(C.readWiki({ query: { exturlusage: [{ title: 'A b', url: 'https://a.com/' }] } }, 'en')[0].page, 'https://en.wikipedia.org/wiki/A_b'); });
test('result overlap and changes', () => { const a = [1, 2, 3, 4, 5].map((i) => ({ pos: i, link: `https://s${i}.com/p` })), b = [{ pos: 1, link: 'https://www.s2.com/p/' }, { pos: 2, link: 'https://s1.com/other' }, { pos: 3, link: 'https://n1.com/' }, { pos: 4, link: 'https://s5.com/p' }, { pos: 5, link: 'https://n2.com/' }]; const o = C.overlap(a, b); assert.equal(o.pct, 40); assert.deepEqual(o.shared.map((x) => [x.a, x.b]), [[2, 1], [5, 4]]); assert.deepEqual(o.sites, ['s1.com', 's2.com', 's5.com']); assert.equal(C.overlap([], b).pct, 0);
  const d = C.serpDiff(a, b); assert.equal(d.rows[0].change, 1); assert.equal(d.rows[2].was, null); assert.equal(d.gone.length, 3); });
test('keyword lists and groups', () => { assert.deepEqual(C.parseList('A b\n a  B,"c"\n\n'), ['a b', 'c']); const g = C.clusterVectors(['a', 'b', 'c'], [[1, 0], [.96, .28], [0, 1]]); assert.equal(g.length, 2); assert.deepEqual(g[0].keywords, ['a', 'b']); assert.deepEqual(C.confirmed('Café pas cher', ['cafe pas cher paris', 'thé']), ['cafe pas cher paris']); });
test('AI answers', () => { const r = C.readAnswer('Try Bluehost first. Hostinger (hostinger.com) is cheap. Hostingers is not it. Hostinger wins.', [{ name: 'Hostinger', domain: 'hostinger.com' }, { name: 'Bluehost', domain: 'bluehost.com' }, { name: 'C++ Host', domain: '' }]); assert.equal(r[0].count, 3); assert.equal(r[0].place, 2); assert.equal(r[0].linked, true); assert.equal(r[1].place, 1); assert.equal(r[1].linked, false); assert.equal(r[1].share, 25); assert.equal(r[2].count, 0); assert.equal(r[2].place, null); assert.equal(C.readAnswer('看看SocialTush。', [{ name: 'SocialTush' }])[0].count, 1); });
test('calendar', () => { const g = C.monthGrid(2027, 0); assert.equal(g[0][4], '2027-01-01'); assert.equal(g.flat().filter(Boolean).length, 31); assert.equal(C.monthGrid(2028, 1).flat().filter(Boolean).length, 29); });
test('portfolio totals', () => assert.deepEqual(C.folioTotals([{ score: 40, in: 3 }, { score: null, in: null }, { score: 61, in: 7 }]), { sites: 3, known: 2, score: 51, links: 10 }));

test('translations: rated answers first, loose and broken ones dropped', () => {
  const j = { responseData: { translatedText: 'accueil bon marché de web.' }, matches: [{ translation: 'Accueil bon marché de Web.', match: 0.98, quality: 0 }, { translation: 'hébergement Web pas cher', match: 0.85, quality: '70' }, { translation: 'bread', match: 0.3, quality: 90 }, { translation: 'caf\uFFFD', match: 1, quality: 100 }] };
  assert.deepEqual(C.translations(j, 'cheap web hosting'), ['hébergement web pas cher', 'accueil bon marché de web']);
  assert.deepEqual(C.translations({ responseData: { translatedText: 'SEO' }, matches: [] }, 'seo'), ['seo']);
  assert.deepEqual(C.translations({}, 'x'), []);
});

test('saved work of two devices is joined, nothing lost', () => {
  const inner = { sites: ['a.com', 'b.com'], snaps: [{ d: '2027-01-02', s: 1 }] }, mine = { Mine: inner, Same: { sites: [], snaps: [] } };
  const out = C.mergeSaved(mine, { Mine: { sites: ['b.com', 'c.com'], snaps: [{ d: '2026-12-01', s: 2 }, { d: '2027-01-02', s: 9 }] }, Other: { sites: ['x.com'], snaps: [] } });
  assert.equal(out, mine); assert.equal(out.Mine, inner); assert.deepEqual(inner.sites, ['a.com', 'b.com', 'c.com']);
  assert.deepEqual(inner.snaps, [{ d: '2026-12-01', s: 2 }, { d: '2027-01-02', s: 1 }]); assert.deepEqual(Object.keys(out), ['Mine', 'Same', 'Other']);
  assert.deepEqual(C.mergeSaved(['a'], ['b', 'a']), ['a', 'b']); assert.deepEqual(C.mergeSaved({ k: 1 }, { k: 2 }), { k: 1 }); assert.deepEqual(C.mergeSaved([{ url: 'x' }], [{ url: 'y' }]), [{ url: 'x' }]);
  assert.equal(C.mergeSaved([{ d: '2027-01-02', s: 'gsc', p: 3 }], [{ d: '2027-01-02', s: 'serp', p: 4 }]).length, 2);
  C.mergeSaved({}, JSON.parse('{"__proto__":{"bad":1}}')); assert.equal({}.bad, undefined);
});

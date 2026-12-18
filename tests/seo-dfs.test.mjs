// Run: node tests/seo-dfs.test.mjs   (fixtures follow the DataForSEO v3 documented response shapes; no network)
import assert from 'node:assert/strict';
import { parseVolume, parseRanked, parseGap, parseSerp, parseBacklinks, hostMatches, trendOf, fmtN } from '../assets/js/seo-dfs.js';

const months = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: 12 - i, search_volume: i < 3 ? 200 : 100 }));
const vol = { results: { 'dataforseo_labs/google/keyword_overview/live': [{ items: [
  { keyword: 'SEO Services', keyword_info: { search_volume: 1900, cpc: 3.21, competition: 0.42, competition_level: 'MEDIUM', monthly_searches: months },
    keyword_properties: { keyword_difficulty: 37 }, search_intent_info: { main_intent: 'commercial' } },
  { keyword: 'seo nairobi', keyword_info: { search_volume: null } }, null ] }] } };
const v = parseVolume(vol);
assert.equal(v.size, 2);
assert.deepEqual([v.get('seo services').volume, v.get('seo services').difficulty, v.get('seo services').intent, v.get('seo services').competitionLevel], [1900, 37, 'commercial', 'MEDIUM']);
assert.equal(v.get('seo nairobi').volume, null);
assert.equal(v.get('seo services').monthly[0].month, 1);
assert.equal(trendOf(v.get('seo services').monthly), 100); // last 3 months 200 vs 100
assert.equal(trendOf([]), null);

const ranked = parseRanked({ results: { 'dataforseo_labs/google/ranked_keywords/live': [{ total_count: 523,
  metrics: { organic: { pos_1: 3, pos_2_3: 5, pos_4_10: 12, count: 523, etv: 840.5 } },
  items: [{ keyword_data: { keyword: 'web design kenya', keyword_info: { search_volume: 880, cpc: 1.1 } },
    ranked_serp_element: { serp_item: { rank_group: 4, url: 'https://x.co.ke/web', etv: 55.2 } } }, { keyword_data: {} }] }] } });
assert.equal(ranked.total, 523); assert.equal(ranked.rows.length, 1); assert.equal(ranked.rows[0].position, 4);
assert.deepEqual([ranked.metrics.top3, ranked.metrics.top10], [8, 20]);

const gap = parseGap({ results: { 'dataforseo_labs/google/domain_intersection/live': [{ total_count: 2, items: [
  { keyword_data: { keyword: 'seo agency nairobi', keyword_info: { search_volume: 320, cpc: 2 } }, first_domain_serp_element: { rank_group: 2, url: 'https://c.com/seo' }, second_domain_serp_element: null }] }] } });
assert.deepEqual([gap.rows[0].keyword, gap.rows[0].competitorPosition], ['seo agency nairobi', 2]);

const serp = parseSerp({ results: { 'serp/google/organic/live/advanced': [{ se_results_count: 1000, item_types: ['featured_snippet', 'organic', 'people_also_ask'], items: [
  { type: 'featured_snippet', domain: 'other.com' },
  { type: 'organic', rank_group: 1, rank_absolute: 2, domain: 'other.com', url: 'https://other.com/', title: 'Other' },
  { type: 'people_also_ask' },
  { type: 'organic', rank_group: 2, rank_absolute: 4, domain: 'www.socialtush.com', url: 'https://www.socialtush.com/seo', title: 'Us' }] }] } }, 'socialtush.com');
assert.deepEqual([serp.position, serp.absolute, serp.snippetOwned], [2, 4, false]);
assert.deepEqual(serp.features, ['featured_snippet', 'people_also_ask']);
assert.equal(parseSerp({ results: {} }, 'a.com').position, null);
assert.ok(hostMatches('blog.socialtush.com', 'socialtush.com'));
assert.ok(!hostMatches('notsocialtush.com', 'socialtush.com'));

const bl = parseBacklinks({ results: {
  'backlinks/summary/live': [{ rank: 12, backlinks: 340, referring_domains: 41, referring_domains_nofollow: 9, broken_backlinks: 3, backlinks_spam_score: 4 }],
  'backlinks/referring_domains/live': [{ items: [{ domain: 'a.com', rank: 30, backlinks: 12, first_seen: '2025-01-01 00:00:00 +00:00' }] }],
  'backlinks/anchors/live': [{ items: [{ anchor: 'SocialTush', backlinks: 50, referring_domains: 10 }, { anchor: null, backlinks: 1 }] }] } });
assert.deepEqual([bl.summary.backlinks, bl.summary.referringDomains, bl.domains[0].domain, bl.anchors.length, bl.anchors[1].anchor], [340, 41, 'a.com', 2, '']);
assert.equal(fmtN(15300), '15K'); assert.equal(fmtN(null), '–');
console.log('ok dfs parsers');

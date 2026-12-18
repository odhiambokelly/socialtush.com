/* SocialTush SEO checker: DataForSEO data (third-party estimates, clearly labelled in the UI).
   The server proxy (dfs.php) holds the credentials and the spending caps; this file calls it and
   turns DataForSEO responses into plain rows. Field paths follow the DataForSEO v3 documentation. */

export const DFS_ENDPOINT = 'https://wputilityhub.net/st-seo/dfs.php';
export const COUNTRY_NAMES = { ke: 'Kenya', ug: 'Uganda', tz: 'Tanzania', rw: 'Rwanda', ng: 'Nigeria', gh: 'Ghana', za: 'South Africa', eg: 'Egypt',
  us: 'United States', gb: 'United Kingdom', ca: 'Canada', au: 'Australia', in: 'India', pk: 'Pakistan', ae: 'United Arab Emirates',
  de: 'Germany', fr: 'France', es: 'Spain', br: 'Brazil' };

export class DfsError extends Error { constructor(code, message) { super(message); this.code = code; } }

export async function dfs(action, body, signal) {
  let r;
  try {
    r = await fetch(DFS_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }), signal, cache: 'no-store' });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new DfsError('network', 'The SEO data service could not be reached. Please try again.'); }
  let d;
  try { d = await r.json(); } catch (e) { throw new DfsError('bad', 'The SEO data service sent an unreadable answer (HTTP ' + r.status + ').'); }
  if (d.error) throw new DfsError(d.error, d.message || 'Request failed.');
  return d;
}

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const res0 = (d, path) => ((d.results || {})[path] || [])[0] || null;
const itemsOf = (d, path) => { const r = res0(d, path); return (r && Array.isArray(r.items)) ? r.items : []; };

/** keyword_overview -> Map(keyword -> metrics) */
export function parseVolume(d) {
  const out = new Map();
  for (const it of itemsOf(d, 'dataforseo_labs/google/keyword_overview/live')) {
    if (!it || !it.keyword) continue;
    const ki = it.keyword_info || {}, kp = it.keyword_properties || {}, si = it.search_intent_info || {};
    const monthly = Array.isArray(ki.monthly_searches) ? ki.monthly_searches.filter((m) => m && num(m.search_volume) != null)
      .map((m) => ({ year: m.year, month: m.month, volume: m.search_volume })).sort((a, b) => a.year - b.year || a.month - b.month) : [];
    out.set(String(it.keyword).toLowerCase(), {
      volume: num(ki.search_volume), cpc: num(ki.cpc), competition: num(ki.competition), competitionLevel: ki.competition_level || null,
      difficulty: num(kp.keyword_difficulty), intent: si.main_intent || null, monthly,
    });
  }
  return out;
}

/** trend over the last 12 months: % change of the last 3 months vs the 3 before them */
export function trendOf(monthly) {
  if (!monthly || monthly.length < 6) return null;
  const last = monthly.slice(-3).reduce((s, m) => s + m.volume, 0), prev = monthly.slice(-6, -3).reduce((s, m) => s + m.volume, 0);
  return prev ? Math.round(((last - prev) / prev) * 100) : null;
}

/** ranked_keywords -> {total, metrics, rows} */
export function parseRanked(d) {
  const r = res0(d, 'dataforseo_labs/google/ranked_keywords/live') || {};
  const rows = (r.items || []).map((it) => {
    const kd = it.keyword_data || {}, ki = kd.keyword_info || {}, se = (it.ranked_serp_element || {}).serp_item || {};
    return { keyword: kd.keyword, volume: num(ki.search_volume), cpc: num(ki.cpc), position: num(se.rank_group), url: se.url || '', etv: num(se.etv) };
  }).filter((x) => x.keyword);
  const m = (r.metrics || {}).organic || {};
  return { total: num(r.total_count), rows, metrics: { top3: (m.pos_1 || 0) + (m.pos_2_3 || 0), top10: (m.pos_1 || 0) + (m.pos_2_3 || 0) + (m.pos_4_10 || 0), count: num(m.count), etv: num(m.etv) } };
}

/** domain_intersection with intersections=false -> keywords the competitor ranks for and you do not */
export function parseGap(d) {
  const r = res0(d, 'dataforseo_labs/google/domain_intersection/live') || {};
  const rows = (r.items || []).map((it) => {
    const kd = it.keyword_data || {}, ki = kd.keyword_info || {}, a = it.first_domain_serp_element || {};
    return { keyword: kd.keyword, volume: num(ki.search_volume), cpc: num(ki.cpc), competitorPosition: num(a.rank_group), competitorUrl: a.url || '' };
  }).filter((x) => x.keyword);
  return { total: num(r.total_count), rows };
}

export function hostMatches(host, domain) {
  host = String(host || '').toLowerCase().replace(/^www\./, ''); domain = String(domain || '').toLowerCase().replace(/^www\./, '');
  return !!host && (host === domain || host.endsWith('.' + domain));
}

/** SERP organic advanced -> your position, SERP features, top results */
export function parseSerp(d, domain) {
  const r = res0(d, 'serp/google/organic/live/advanced') || {};
  const items = Array.isArray(r.items) ? r.items : [];
  const organic = items.filter((i) => i && i.type === 'organic');
  const mine = organic.find((i) => hostMatches(i.domain, domain));
  const features = Array.from(new Set((Array.isArray(r.item_types) ? r.item_types : items.map((i) => i.type)).filter((t) => t && t !== 'organic')));
  const snippet = items.find((i) => i.type === 'featured_snippet');
  return {
    position: mine ? num(mine.rank_group) : null, absolute: mine ? num(mine.rank_absolute) : null, url: mine ? mine.url : null,
    features, snippetOwned: !!(snippet && hostMatches(snippet.domain, domain)), checkUrl: r.check_url || null,
    top: organic.slice(0, 10).map((i) => ({ position: num(i.rank_group), domain: i.domain, url: i.url, title: i.title || '' })),
    resultsCount: num(r.se_results_count),
  };
}

/** backlinks summary + referring domains + anchors */
export function parseBacklinks(d) {
  const s = res0(d, 'backlinks/summary/live') || {};
  const pick = (o, k) => num(o[k]);
  return {
    summary: { rank: pick(s, 'rank'), backlinks: pick(s, 'backlinks'), referringDomains: pick(s, 'referring_domains'), referringMainDomains: pick(s, 'referring_main_domains'),
      nofollowDomains: pick(s, 'referring_domains_nofollow'), referringIps: pick(s, 'referring_ips'), brokenBacklinks: pick(s, 'broken_backlinks'),
      brokenPages: pick(s, 'broken_pages'), spamScore: pick(s, 'backlinks_spam_score'), firstSeen: s.first_seen || null },
    domains: itemsOf(d, 'backlinks/referring_domains/live').map((i) => ({ domain: i.domain, rank: num(i.rank), backlinks: num(i.backlinks), spam: num(i.backlinks_spam_score), firstSeen: i.first_seen || null })).filter((x) => x.domain),
    anchors: itemsOf(d, 'backlinks/anchors/live').map((i) => ({ anchor: i.anchor == null ? '' : String(i.anchor), backlinks: num(i.backlinks), domains: num(i.referring_domains) })),
  };
}

export const fmtN = (n) => (n == null ? '–' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n.toLocaleString('en'));
export const fmtUsd = (n) => (n == null ? '–' : '$' + n.toFixed(2));

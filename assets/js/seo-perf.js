/* PageSpeed Insights display, shared by the SEO checker and the standalone speed and mobile tools. */
import { ENDPOINT, serverFetch } from './seo-audit.js?v=10';
import { h, svgEl } from './seo-dom.js?v=1';

export const psiCache = new Map();
const CAT = { FAST: ['Good', 'c-good'], AVERAGE: ['Needs improvement', 'c-warning'], SLOW: ['Poor', 'c-error'] };
// Google's published Core Web Vitals thresholds: [good up to, poor from], ms except CLS.
export const LIMITS = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], FCP: [1800, 3000], TTFB: [800, 1800], TBT: [200, 600], SI: [3400, 5800] };
const METRIC_NAME = { LCP: 'Largest Contentful Paint', INP: 'Interaction to Next Paint', CLS: 'Cumulative Layout Shift', FCP: 'First Contentful Paint', TTFB: 'Time to First Byte', TBT: 'Total Blocking Time', SI: 'Speed Index' };
const METRIC_HELP = { LCP: 'when the main content shows', INP: 'how fast the page reacts to taps', CLS: 'how much the layout jumps', FCP: 'when anything first shows', TTFB: 'how fast the server answers', TBT: 'how long scripts block taps', SI: 'how fast the page fills in' };
export function fmtMetric(k, v) {
  if (v == null) return '–';
  if (k === 'CLS') return Number(v).toFixed(2);
  return v >= 1000 ? (v / 1000).toFixed(1) + ' s' : Math.round(v) + ' ms';
}
export function grade(k, v) {
  const l = LIMITS[k];
  if (!l || v == null) return null;
  return v <= l[0] ? 'good' : v <= l[1] ? 'warning' : 'error';
}
const GRADE_TEXT = { good: 'Good', warning: 'Needs improvement', error: 'Poor' };
export function scoreRing(label, v) {
  const g = v == null ? 'none' : v >= 90 ? 'good' : v >= 50 ? 'warning' : 'error';
  const s = svgEl('svg', { viewBox: '0 0 80 80', class: 'psi-ring-svg', 'aria-hidden': 'true' });
  s.append(svgEl('circle', { cx: 40, cy: 40, r: 34, class: 'psi-ring-bg' }));
  if (v != null) s.append(svgEl('circle', { cx: 40, cy: 40, r: 34, class: 'psi-ring-fg', 'stroke-dasharray': (2.136 * v).toFixed(1) + ' 999', transform: 'rotate(-90 40 40)' }));
  return h('div', { class: 'psi-ring g-' + g, role: 'img', 'aria-label': label + ': ' + (v == null ? 'no score' : v + ' out of 100') },
    h('div', { class: 'psi-ring-box' }, s, h('span', { class: 'psi-ring-n', text: v == null ? '–' : String(v) })), h('span', { class: 'psi-ring-l', text: label }));
}
export function metricCard(k, v, g) {
  const l = LIMITS[k];
  let pos = null;
  if (l && v != null) { // 0–33% good, 33–66% needs improvement, 66–100% poor
    pos = v <= l[0] ? v / l[0] * 33.3 : v <= l[1] ? 33.3 + (v - l[0]) / (l[1] - l[0]) * 33.3 : Math.min(98, 66.6 + (v - l[1]) / l[1] * 33.3);
  }
  return h('div', { class: 'psi-metric g-' + (g || 'none') },
    h('dt', null, h('abbr', { title: METRIC_NAME[k] || k, text: k }), h('span', { class: 'psi-help', text: METRIC_HELP[k] || '' })),
    h('dd', { text: fmtMetric(k, v) }),
    pos == null ? null : h('div', { class: 'psi-bar', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('b', { style: 'left:' + pos.toFixed(1) + '%' })),
    h('span', { class: 'psi-tag c-' + (g || 'none'), text: g ? GRADE_TEXT[g] : '–' }));
}
export function psiError(d, retry) {
  const title = { setup: 'Speed tests are being set up', busy: 'Google is busy right now', page: 'Google could not open this page', rate_limited: 'Too many tests this hour', blocked: 'This address cannot be tested', invalid: 'This address cannot be tested', dns: 'This domain was not found', connect: 'Google could not open this page' }[d.error] || 'The speed test did not finish';
  return h('div', { class: 'psi-alert', role: 'alert' },
    h('span', { class: 'psi-alert-i', 'aria-hidden': 'true', text: '!' }),
    h('div', null, h('b', { text: title }), h('p', { text: d.message || 'Please try again in a minute.' }),
      retry ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Try again', onclick: retry }) : null));
}
export function psiLoading(url, strategy) {
  const sec = h('span', { text: '0' });
  const t0 = Date.now();
  const timer = setInterval(() => { if (!sec.isConnected) return clearInterval(timer); sec.textContent = Math.round((Date.now() - t0) / 1000); }, 1000);
  return h('div', { class: 'psi-loading' }, h('div', { class: 'psi-progress', 'aria-hidden': 'true' }, h('i')),
    h('p', null, 'Google is loading ', h('b', { text: url }), ' on a simulated ' + strategy + ' device… ', sec, ' s (usually 15–60 s)'));
}
export function psiResult(d) {
  const field = d.fieldPage || d.fieldOrigin;
  const fieldNote = d.fieldPage ? 'Real visitors to this page, last 28 days (75% of visits were this fast or faster).' :
    d.fieldOrigin ? 'This page has too few visitors on its own, so these are real visitors to the whole site, last 28 days.' : null;
  const names = { performance: 'Performance', seo: 'SEO', accessibility: 'Accessibility', 'best-practices': 'Best practices' };
  const rings = ['performance', 'seo', 'accessibility', 'best-practices'].filter((k) => k in (d.scores || {})).map((k) => scoreRing(names[k], d.scores[k]));
  const fieldCards = field ? Object.entries(field.metrics).map(([k, m]) => {
    const v = m.p75 != null && k === 'CLS' ? m.p75 / 100 : m.p75;
    const g = { FAST: 'good', AVERAGE: 'warning', SLOW: 'error' }[m.category] || grade(k, v);
    return metricCard(k, v, g);
  }) : [];
  const labCards = Object.entries(d.lab || {}).map(([k, m]) => {
    const v = k === 'CLS' ? m.value : m.value;
    return metricCard(k, v, grade(k, v) || (m.score >= 0.9 ? 'good' : m.score >= 0.5 ? 'warning' : 'error'));
  });
  const verdict = field && field.overall ? { FAST: ['good', 'Passes Google\'s Core Web Vitals'], AVERAGE: ['warning', 'Core Web Vitals need improvement'], SLOW: ['error', 'Fails Google\'s Core Web Vitals'] }[field.overall] : null;
  const maxSave = Math.max(1, ...(d.opportunities || []).map((o) => o.savingsMs));
  return h('div', { class: 'psi-result' },
    h('div', { class: 'psi-head' }, h('div', { class: 'psi-rings' }, rings),
      h('p', { class: 'seo-muted psi-legend' }, h('i', { class: 'g-error' }), '0–49 ', h('i', { class: 'g-warning' }), '50–89 ', h('i', { class: 'g-good' }), '90–100 · ', d.strategy === 'mobile' ? 'Mobile' : 'Desktop', ' test of ', h('a', { href: d.finalUrl || d.url, target: '_blank', rel: 'noopener', text: d.finalUrl || d.url }))),
    h('h3', { class: 'psi-h' }, 'Real visitors (what Google ranks on)', verdict ? h('span', { class: 'psi-verdict c-' + verdict[0], text: verdict[1] }) : null),
    field ? h('div', null, h('p', { class: 'seo-muted', text: fieldNote }), h('dl', { class: 'psi-grid' }, fieldCards))
      : h('p', { class: 'psi-note', text: 'Google has no real-visitor data for this site yet; it needs more Chrome visitors. Until then, Google uses other signals, and the lab test below is your best guide.' }),
    h('h3', { class: 'psi-h', text: 'Lab test: one simulated ' + d.strategy + ' load' }),
    h('dl', { class: 'psi-grid' }, labCards),
    d.opportunities && d.opportunities.length ? h('div', null, h('h3', { class: 'psi-h', text: 'Fix these first (biggest time savings)' }),
      h('ol', { class: 'psi-opps' }, d.opportunities.map((o) => h('li', null,
        h('div', { class: 'psi-opp-t' }, h('b', { text: o.title }), h('span', { text: '≈ ' + (o.savingsMs / 1000).toFixed(1) + ' s faster' })),
        h('div', { class: 'psi-opp-bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.max(4, o.savingsMs / maxSave * 100).toFixed(0) + '%' })),
        o.display ? h('small', { class: 'seo-muted', text: o.display }) : null)))) : h('p', { class: 'psi-note good', text: 'Google found no big speed fixes for this page.' }),
    h('p', { class: 'seo-muted psi-src', text: 'Source: Google PageSpeed Insights' + (d.lighthouse ? ' (Lighthouse ' + d.lighthouse + ')' : '') + (d.fetchTime ? ', tested ' + new Date(d.fetchTime).toLocaleString() : '') + (d.cached ? '. Saved result from the last 6 hours.' : '.') }));
}
/* How to rank higher: a plan built from this test, then the rest of what Google ranks on. */
export function rankGuide(d) {
  const todo = [];
  if (d) {
    const field = (d.fieldPage || d.fieldOrigin || {}).metrics || {};
    const val = (k) => field[k] ? (k === 'CLS' ? field[k].p75 / 100 : field[k].p75) : d.lab && d.lab[k] ? d.lab[k].value : null;
    const bad = (k) => { const g = grade(k, val(k)); return g === 'warning' || g === 'error'; };
    if (bad('LCP')) todo.push(['Show the main content sooner (LCP ' + fmtMetric('LCP', val('LCP')) + ', aim under 2.5 s)', 'Compress and resize the biggest image at the top and serve it as WebP or AVIF; add fetchpriority="high" to it and never lazy-load it; inline the CSS needed for the first screen.']);
    if (field.INP ? bad('INP') : bad('TBT')) todo.push(['Make taps respond faster (' + (field.INP ? 'INP ' + fmtMetric('INP', val('INP')) : 'TBT ' + fmtMetric('TBT', val('TBT'))) + ', aim under 200 ms)', 'Remove scripts you do not need (chat widgets, extra trackers), load the rest with defer, and split long JavaScript tasks.']);
    if (bad('CLS')) todo.push(['Stop the layout jumping (CLS ' + fmtMetric('CLS', val('CLS')) + ', aim under 0.1)', 'Give every image, video, ad and embed a width and height, and do not insert banners above content after the page loads.']);
    if (bad('TTFB')) todo.push(['Make the server answer faster (TTFB ' + fmtMetric('TTFB', val('TTFB')) + ', aim under 0.8 s)', 'Cache pages at a CDN such as Cloudflare, use page caching on the server, and host close to your visitors.']);
    if (d.scores && d.scores.seo != null && d.scores.seo < 100) todo.push(['Fix the SEO basics Lighthouse flagged (SEO score ' + d.scores.seo + ')', 'Open the "Issues to fix" tab: missing titles, descriptions, link text, crawlable links and tap targets are listed there per page.']);
    if (d.scores && d.scores.accessibility != null && d.scores.accessibility < 90) todo.push(['Improve accessibility (score ' + d.scores.accessibility + ')', 'Add alt text to images, labels to form fields and enough colour contrast. Google rewards pages people can use.']);
    (d.opportunities || []).slice(0, 2).forEach((o) => todo.push([o.title + ' (≈ ' + (o.savingsMs / 1000).toFixed(1) + ' s)', 'Google\'s own top suggestion for this page.']));
  }
  const groups = [
    ['Match search intent', ['Find what people actually type with the Keywords tool above, and write one page per topic that answers it better than the current top 3 results.',
      'Put the main keyword in the title, the H1, the first paragraph and the URL; write the title for clicks (under 60 characters).',
      'Answer the question near the top, then go deeper: steps, examples, prices, comparisons and FAQs.',
      'Use the "Rising related searches" in Keywords to write about topics before competitors do.']],
    ['Show real expertise (E-E-A-T)', ['Add an author name and bio on articles, with real experience and credentials.',
      'Use your own photos, data, screenshots and case studies instead of generic text.',
      'Keep an About page, contact details and policies; update old articles and show the date.']],
    ['Earn links and mentions', ['Get listed in trusted directories and local or industry associations.',
      'Publish data, tools or guides others want to cite, and tell the sites that would link to them.',
      'Use the Domain overview to see which competitors people compare you with, then get mentioned where they are.']],
    ['Link your own pages', ['Link from your strongest pages (home, popular posts) to the pages you want to rank, using descriptive link text.',
      'Group articles into topic hubs: one main guide that links to every related post, and each post links back.',
      'Fix broken links and redirect chains shown in the "All URLs" tab.']],
    ['Technical health', ['Submit your sitemap in Google Search Console and check Pages > Indexing for excluded pages.',
      'One canonical URL per page, HTTPS everywhere, no accidental noindex, and a mobile-friendly layout.',
      'Add structured data (Article, Product, FAQ, LocalBusiness, Breadcrumb) so results can show rich snippets.']],
    ['Local and brand', ['Create and complete a Google Business Profile with the same name, address and phone as your site.',
      'Ask happy customers for Google reviews and reply to every review.',
      'Grow searches for your brand name: social profiles, newsletters and YouTube all help Google trust the site.']],
    ['Measure and repeat', ['In Search Console > Performance, find queries where you rank 5–20 and improve those pages first: they move fastest.',
      'Rewrite titles of pages with many impressions but low clicks.',
      'Re-run this checker monthly and after every big change.']]];
  return h('div', { class: 'seo-card rank-guide' },
    h('h2', { class: 'psi-h', text: 'How to rank higher on Google' }),
    todo.length ? h('div', { class: 'rank-todo' }, h('h3', { text: 'Your action plan from this test' }),
      h('ol', null, todo.map(([t, x]) => h('li', null, h('b', { text: t }), h('span', { text: x })))))
      : h('p', { class: 'seo-muted', text: d ? 'This page passes the speed checks. Focus on content, links and the steps below.' : 'Run a speed test above to get a personal action plan. Speed is one of many signals; these are the others Google uses.' }),
    h('div', { class: 'rank-grid' }, groups.map(([t, items], i) => h('details', { class: 'rank-item', open: i < 2 ? true : null },
      h('summary', { text: t }), h('ul', null, items.map((x) => h('li', { text: x })))))));
}


/** Runs (or reuses) one PageSpeed test. Resolves to the fetcher's JSON, which has .error on failure. */
export async function runPsi(url, strategy) {
  const key = strategy + '|' + url;
  if (psiCache.has(key)) return psiCache.get(key);
  const r = await serverFetch(ENDPOINT + '?mode=psi&strategy=' + strategy + '&url=' + encodeURIComponent(url), { cache: 'no-store' });
  const d = await r.json();
  if (!d.error) psiCache.set(key, d);
  return d;
}

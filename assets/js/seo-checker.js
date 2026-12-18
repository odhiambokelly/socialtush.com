/* SocialTush SEO checker: page UI. All text from crawled sites is inserted with textContent, never as HTML. */
import { crawl, DEFAULTS, SEV, linkState, kindLabel, pagesCsv, linksCsv, issuesCsv, issuesPerUrl, normalizeStart, toCsv, ENDPOINT, isBusyStatus } from './seo-audit.js?v=8';
import { research, pagesFor, compareTopics, ENGINES } from './seo-keywords.js?v=8';
import { dfs, parseVolume, parseRanked, parseGap, parseSerp, parseBacklinks, trendOf, fmtN, fmtUsd, COUNTRY_NAMES } from './seo-dfs.js?v=1';
import { fixListMarkdown, fixListJson, auditSummary } from './seo-fixlist.js?v=1';

const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}

const form = $('seo-form'), input = $('seo-url'), btn = $('seo-go'), err = $('seo-err');
const prog = $('seo-progress'), out = $('seo-result');
const SETTINGS_KEY = 'st-seo-settings';
let controller = null, report = null;

/* ---------------- settings ---------------- */
const fields = ['maxPages', 'maxDepth', 'concurrency', 'checkExternal', 'checkResources', 'respectRobots', 'crawlSitemap', 'wwwSame', 'subdomains', 'ignoreQuery'];
function readSettings() {
  const o = {};
  for (const f of fields) {
    const el = form.elements[f];
    if (!el) continue;
    o[f] = el.type === 'checkbox' ? el.checked : +el.value;
  }
  return o;
}
function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) { /* ignore */ }
  const s = Object.assign({}, DEFAULTS, saved);
  for (const f of fields) {
    const el = form.elements[f];
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!s[f]; else el.value = String(s[f]);
  }
}
form.addEventListener('change', (e) => {
  if (e.target.name && fields.includes(e.target.name)) try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(readSettings())); } catch (x) { /* ignore */ }
});
$('seo-reset').addEventListener('click', () => { try { localStorage.removeItem(SETTINGS_KEY); } catch (x) { /* ignore */ } loadSettings(); });
loadSettings();

const qs = new URLSearchParams(location.search);
const qp = qs.get('url');
if (qp) input.value = qp;
// from the dashboard: "Audit again" (&run=1) and "Research again" (?kw=)
if (qp && qs.get('run') === '1') setTimeout(() => form.requestSubmit(), 0);
if (qs.get('kw') && $('kw-seed')) { $('kw-seed').value = qs.get('kw').slice(0, 80); }

// The fetcher's outgoing address (Hostinger), for firewall allow lists.
const SCANNER_IP = '92.249.46.139';

/* ---------------- run ---------------- */
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (controller) { controller.abort(); return; }
  err.textContent = '';
  const typed = input.value.trim();
  try { normalizeStart(typed); } catch (x) { err.textContent = x.message; input.focus(); return; }
  const opts = readSettings();
  controller = new AbortController();
  btn.textContent = 'Stop';
  btn.classList.add('is-stop');
  out.textContent = '';
  prog.hidden = false;
  renderProgress({ phase: 'Starting', pages: 0 }, opts);
  try {
    report = await crawl(typed, opts, (p) => renderProgress(p, opts), controller.signal);
    if (report.home) input.value = report.home;
    renderReport(report);
  } catch (x) {
    if (x && x.name === 'AbortError') err.textContent = 'Stopped before the first page was loaded.';
    else err.textContent = (x && x.message) || 'The check failed. Please try again.';
  } finally {
    controller = null;
    btn.textContent = 'Start SEO audit';
    btn.classList.remove('is-stop');
    prog.hidden = true;
  }
});

function renderProgress(p, opts) {
  prog.textContent = '';
  const pct = p.toCheck ? Math.round((p.checked || 0) / p.toCheck * 100) : Math.min(99, Math.round((p.pages || 0) / opts.maxPages * 100));
  prog.append(
    h('div', { class: 'seo-prog-top' }, h('strong', { text: p.phase || 'Working' }), h('span', { text: p.toCheck ? (p.checked || 0) + ' / ' + p.toCheck + ' links checked' : (p.pages || 0) + ' pages crawled' + (p.queued ? ' · ' + p.queued + ' waiting' : '') })),
    h('div', { class: 'seo-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': 'Audit progress' }, h('span', { style: 'width:' + pct + '%' })),
    h('div', { class: 'seo-current', text: p.current || '' })
  );
}

/* ---------------- report ---------------- */
function renderReport(rep) {
  out.textContent = '';
  if (rep.site.fatal) {
    const f = rep.site.fatal;
    if (f.error === 'firewall') {
      const host = (() => { try { return new URL(rep.start).hostname; } catch (e) { return rep.start; } })();
      out.append(h('div', { class: 'seo-card seo-fatal' },
        h('h2', { text: host + ' is blocking the scanner' }),
        h('p', null, 'The website is online, but ', h('b', { text: f.firewall }), ' answered with "blocked" (HTTP ' + f.status + ') instead of the page. Visitors in a normal browser can still see it; automated tools like this checker, and sometimes search-engine tools, are stopped.'),
        h('h3', { class: 'psi-h', text: 'If this is your website, allow the scanner' }),
        f.firewall === 'Cloudflare' ? h('ol', null,
          h('li', null, 'In Cloudflare, open the site, then ', h('b', { text: 'Security → WAF → Custom rules → Create rule' }), '.'),
          h('li', null, 'Name it "Allow SocialTush SEO checker". Field ', h('b', { text: 'IP Source Address' }), ', operator ', h('b', { text: 'equals' }), ', value ', h('code', { text: SCANNER_IP }), '.'),
          h('li', null, 'Action ', h('b', { text: 'Skip' }), ', tick all remaining custom rules, rate limiting, managed rules and Super Bot Fight Mode, then ', h('b', { text: 'Deploy' }), '.'),
          h('li', null, 'If Bot Fight Mode is on (Security → Bots), it cannot be skipped by a rule: turn it off, or use Super Bot Fight Mode instead.'),
          h('li', { text: 'Run the audit again.' }))
          : h('p', null, 'Add ', h('code', { text: SCANNER_IP }), ' to the allow list of ' + f.firewall + ' (or your hosting firewall), then run the audit again.'),
        h('p', { class: 'seo-muted', text: 'Our scanner identifies itself as "SocialTushSEOChecker" and reads pages only; it never logs in or submits forms.' })));
      return;
    }
    out.append(h('div', { class: 'seo-card seo-fatal' }, h('h2', { text: 'The website could not be opened' }), h('p', { text: f.message }), h('p', { class: 'seo-muted', text: rep.start })));
    return;
  }
  const pages = Array.from(rep.pages.values());
  const okPages = pages.filter((p) => p.status === 200 && !p.redirected && p.title !== undefined);
  const counts = { error: 0, warning: 0, notice: 0 };
  rep.issues.forEach((it) => { counts[it.severity] += it.items.length || 1; });
  const links = Array.from(rep.links.values());
  const broken = links.filter((L) => { const p = rep.pages.get(L.url); return p ? (p.error || (p.status >= 400 && !isBusyStatus(p.status))) : linkState(L) === 'broken'; });

  // header
  const head = h('div', { class: 'seo-card seo-summary' },
    h('div', { class: 'seo-score ' + (rep.score >= 80 ? 'good' : rep.score >= 50 ? 'mid' : 'bad'), role: 'img', 'aria-label': 'SEO score ' + rep.score + ' out of 100' },
      h('span', { class: 'seo-score-n', text: String(rep.score) }), h('span', { class: 'seo-score-l', text: 'SEO score' })),
    h('div', { class: 'seo-sum-main' },
      h('h2', { text: new URL(rep.home).hostname }),
      h('p', { class: 'seo-muted' }, 'Audited ', h('a', { href: rep.home, target: '_blank', rel: 'noopener nofollow', text: rep.home }), ' · ' + new Date(rep.finishedAt).toLocaleString() + ' · ' + rep.seconds + ' s'),
      rep.stopped ? h('p', { class: 'seo-warn-line', text: 'Partial results: ' + rep.stopReason }) : null,
      rep.notCrawled ? h('p', { class: 'seo-muted', text: rep.notCrawled + ' more page(s) were found but not crawled because of the page limit (' + rep.options.maxPages + '). Raise it in Settings to audit them too.' }) : null,
      h('ul', { class: 'seo-counts' },
        h('li', { class: 'c-error' }, h('b', { text: String(counts.error) }), counts.error === 1 ? ' error' : ' errors'),
        h('li', { class: 'c-warning' }, h('b', { text: String(counts.warning) }), counts.warning === 1 ? ' warning' : ' warnings'),
        h('li', { class: 'c-notice' }, h('b', { text: String(counts.notice) }), counts.notice === 1 ? ' notice' : ' notices'))),
    h('dl', { class: 'seo-stats' },
      stat('Pages crawled', okPages.length + ' / ' + pages.length),
      stat('URLs found', String(links.length)),
      stat('Broken links', String(broken.length)),
      stat('Avg. response', avg(okPages.map((p) => p.ttfb)) + ' ms'),
      stat('Sitemap URLs', String(rep.sitemapUrls.size)),
      stat('Blocked by robots', String(rep.robotsBlocked.size)),
      (() => { const el = stat('Popularity (Tranco rank)', '…'); tranco(new URL(rep.home).hostname).then((t) => { el.querySelector('dd').textContent = trancoText(t); }); return el; })()));
  out.append(head, domainPanel(new URL(rep.home).hostname));

  // export bar
  const host = new URL(rep.home).hostname.replace(/[^a-z0-9.-]/gi, '_');
  out.append(h('div', { class: 'seo-export' },
    h('span', { text: 'Download:' }),
    h('button', { type: 'button', class: 'btn btn-primary', title: 'Every issue with how to fix it and each affected page, ready to give to an AI assistant or developer',
      onclick: () => download(fixListMarkdown(rep), 'seo-fix-list-' + host + '.md', 'text/markdown;charset=utf-8') }, 'Fix list for AI (.md)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(fixListJson(rep), 'seo-fix-list-' + host + '.json', 'application/json;charset=utf-8') }, 'Fix list (JSON)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(issuesCsv(rep), 'seo-issues-' + host + '.csv') }, 'Issues (CSV)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(pagesCsv(rep), 'seo-pages-' + host + '.csv') }, 'Pages (CSV)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(linksCsv(rep), 'all-urls-' + host + '.csv') }, 'All URLs (CSV)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: (e) => copyUrls(rep, e.currentTarget) }, 'Copy page URLs'),
    ...saveButton('Save to my dashboard', (store) => store.saveAudit(auditSummary(rep)))));

  // tabs
  const tabs = [['Issues to fix', () => issuesView(rep)], ['Site settings', () => siteView(rep)], ['Pages', () => pagesView(rep)], ['All URLs', () => linksView(rep)], ['Performance', () => perfView(rep)]];
  const list = h('div', { class: 'seo-tabs', role: 'tablist', 'aria-label': 'Report sections' });
  const panel = h('div', { class: 'seo-panel', role: 'tabpanel', tabindex: '0', id: 'seo-panel' });
  const buttons = tabs.map(([name, fn], i) => h('button', { type: 'button', role: 'tab', id: 'seo-tab-' + i, 'aria-controls': 'seo-panel', 'aria-selected': i === 0 ? 'true' : 'false', tabindex: i === 0 ? '0' : '-1',
    onclick: () => select(i), onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length; select(n); buttons[n].focus(); } } }, name));
  function select(i) {
    buttons.forEach((b, k) => { b.setAttribute('aria-selected', k === i ? 'true' : 'false'); b.tabIndex = k === i ? 0 : -1; });
    panel.setAttribute('aria-labelledby', 'seo-tab-' + i);
    panel.textContent = '';
    panel.append(tabs[i][1]());
  }
  buttons.forEach((b) => list.append(b));
  out.append(list, panel);
  select(0);
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function stat(k, v) { return h('div', null, h('dt', { text: k }), h('dd', { text: v })); }
function avg(a) { const x = a.filter((n) => n > 0); return x.length ? Math.round(x.reduce((s, n) => s + n, 0) / x.length) : 0; }
function extLink(url, text) { return h('a', { href: url, target: '_blank', rel: 'noopener nofollow ugc', text: text || url }); }

/* --- issues --- */
function issuesView(rep) {
  const wrap = h('div');
  if (!rep.issues.length) { wrap.append(h('p', { class: 'seo-ok-line', text: 'No issues found. Excellent work!' })); return wrap; }
  const cats = Array.from(new Set(rep.issues.map((i) => i.category)));
  const filter = h('div', { class: 'seo-filter' },
    h('label', null, 'Show ', sel('sev', [['', 'all severities'], ['error', 'errors only'], ['warning', 'warnings only'], ['notice', 'notices only']])),
    h('label', null, ' in ', sel('cat', [['', 'all categories']].concat(cats.map((c) => [c, c])))));
  const list = h('div', { class: 'seo-issues' });
  const draw = () => {
    const sv = filter.querySelector('[name=sev]').value, cv = filter.querySelector('[name=cat]').value;
    list.textContent = '';
    rep.issues.filter((it) => (!sv || it.severity === sv) && (!cv || it.category === cv)).forEach((it) => list.append(issueCard(it, rep)));
    if (!list.children.length) list.append(h('p', { class: 'seo-muted', text: 'Nothing in this filter.' }));
  };
  filter.addEventListener('change', draw);
  wrap.append(filter, list);
  draw();
  return wrap;
}
function sel(name, opts) { return h('select', { name }, opts.map(([v, t]) => h('option', { value: v, text: t }))); }

function issueCard(it, rep) {
  const n = it.items.length;
  const d = h('details', { class: 'seo-issue sev-' + it.severity });
  d.append(h('summary', null,
    h('span', { class: 'seo-sev', text: SEV[it.severity] }),
    h('span', { class: 'seo-issue-t', text: it.title }),
    h('span', { class: 'seo-cat', text: it.category }),
    n ? h('span', { class: 'seo-n', text: String(n) }) : null));
  const host = new URL(rep.home).hostname.replace(/[^a-z0-9.-]/gi, '_');
  const body = h('div', { class: 'seo-issue-b' },
    h('p', null, h('strong', { text: 'Why it matters: ' }), it.why),
    h('div', { class: 'seo-fix' }, h('strong', { text: 'How to fix: ' }), h('span', { class: 'seo-pre', text: it.fix })),
    h('p', { class: 'seo-issue-dl' }, h('button', { type: 'button', class: 'btn btn-ghost',
      onclick: () => download(fixListMarkdown(rep, [it]), 'seo-fix-' + it.id + '-' + host + '.md', 'text/markdown;charset=utf-8') }, 'Download this fix for AI (.md)')));
  if (n) {
    const ul = h('ul', { class: 'seo-urls' });
    let shown = 0;
    const more = () => {
      it.items.slice(shown, shown + 50).forEach((x) => ul.append(h('li', null, extLink(x.url), x.detail ? h('span', { class: 'seo-detail', text: x.detail }) : null)));
      shown += 50;
      if (shown >= n && moreBtn) moreBtn.remove();
    };
    const moreBtn = n > 50 ? h('button', { type: 'button', class: 'btn btn-ghost seo-more', onclick: () => more() }, 'Show more') : null;
    more();
    body.append(ul);
    if (moreBtn && shown < n) body.append(moreBtn);
  }
  d.append(body);
  return d;
}

/* --- site settings --- */
function siteView(rep) {
  const s = rep.site, hd = s.headers || {}, home = new URL(rep.home);
  if (!s.https || !s.www || !s.notFound) return h('p', { class: 'seo-warn-line', text: 'The site-wide checks were stopped before they finished. Run the audit again to see them.' });
  const rows = [];
  const row = (label, ok, value, note) => rows.push(h('tr', { class: ok === true ? 'ok' : ok === false ? 'bad' : 'info' },
    h('th', { scope: 'row', text: label }), h('td', null, h('span', { class: 'seo-mark', 'aria-label': ok === true ? 'OK' : ok === false ? 'Needs attention' : 'Information', text: ok === true ? '✓' : ok === false ? '✗' : 'i' })),
    h('td', null, value, note ? h('div', { class: 'seo-muted', text: note }) : null)));
  row('HTTPS', s.https.usesHttps, s.https.usesHttps ? 'The site uses HTTPS with a valid certificate.' : 'The site is served over insecure http://.');
  row('http:// → https:// redirect', s.https.httpRedirectsToHttps, s.https.httpRedirectsToHttps ? 'http:// redirects to https:// (' + (s.https.redirects[0] ? s.https.redirects[0].status : '') + ').' : (s.https.httpError ? s.https.httpError : 'http://' + home.host + '/ answers with HTTP ' + s.https.httpStatus + ' and does not redirect.'));
  const wk = s.www.errorKind;
  row('www / non-www', wk ? wk === 'dns' : !!(s.www.redirectsToMain || s.www.status >= 400), wk === 'dns' ? s.www.other + ' is not set up in DNS (fine).' : wk ? s.www.other + ' exists but fails: ' + s.www.error : s.www.redirectsToMain ? s.www.other + ' redirects to ' + home.hostname + '.' : s.www.status >= 400 ? s.www.other + ' answers HTTP ' + s.www.status + '.' : s.www.other + ' answers HTTP ' + s.www.status + ' without redirecting (duplicate site).');
  const r = s.robots;
  row('robots.txt', r.status === 200 && !r.notText && !r.blocksAll, r.status === 200 ? (r.blocksAll ? 'Blocks the whole site from Google!' : r.groups + ' rule group(s), ' + (r.sitemaps || []).length + ' sitemap line(s).') : 'Not found (' + (r.error || 'HTTP ' + r.status) + ').', r.text ? null : null);
  const goodSm = (s.sitemaps || []).filter((x) => x.status === 200 && !x.error);
  row('XML sitemap', goodSm.length > 0, goodSm.length ? goodSm.map((x) => x.url + (x.index ? ' (index of ' + x.index + ')' : ' (' + x.urls + ' URLs)')).join(' · ') : 'No readable sitemap found.');
  row('404 page', s.notFound.status >= 400, 'A made-up address returned HTTP ' + (s.notFound.status || s.notFound.error) + (s.notFound.status >= 400 ? ' (correct).' : ' (should be 404).'));
  const fr = s.firstResponse;
  row('Server response time', fr.ttfb < 800, fr.ttfb + ' ms to first byte on the home page.');
  row('HTTP version', fr.http >= 3, fr.http >= 30 ? 'HTTP/3' : fr.http === 3 ? 'HTTP/2' : 'HTTP/1.x');
  row('Compression', !!hd['content-encoding'], hd['content-encoding'] ? hd['content-encoding'] + ' compression' : 'Not compressed');
  row('Caching', hd['cache-control'] ? true : null, hd['cache-control'] ? 'Cache-Control: ' + hd['cache-control'] : 'No Cache-Control header on the home page.');
  [['strict-transport-security', 'HSTS'], ['content-security-policy', 'Content-Security-Policy'], ['x-content-type-options', 'X-Content-Type-Options'], ['x-frame-options', 'X-Frame-Options'], ['referrer-policy', 'Referrer-Policy'], ['permissions-policy', 'Permissions-Policy']]
    .forEach(([k, name]) => row('Header: ' + name, !!hd[k], hd[k] ? hd[k] : 'Missing'));
  row('Server', null, (hd.server || 'not disclosed') + (hd['x-powered-by'] ? ' · X-Powered-By: ' + hd['x-powered-by'] : ''));
  const wrap = h('div');
  wrap.append(h('div', { class: 'fc-table-wrap' }, h('table', { class: 'fc-table seo-site' }, h('caption', { text: 'Site-wide settings for ' + home.origin }), h('tbody', null, rows))));
  if (r.text) wrap.append(h('details', { class: 'seo-robots' }, h('summary', { text: 'Show robots.txt' }), h('pre', { text: r.text })));
  return wrap;
}

/* --- pages --- */
function pagesView(rep) {
  const per = issuesPerUrl(rep);
  const pages = Array.from(rep.pages.values());
  const q = h('input', { type: 'search', placeholder: 'Filter by address or title', 'aria-label': 'Filter pages' });
  const tbody = h('tbody');
  const draw = () => {
    const f = q.value.trim().toLowerCase();
    tbody.textContent = '';
    pages.filter((p) => !f || p.url.toLowerCase().includes(f) || (p.title || '').toLowerCase().includes(f)).forEach((p) => {
      const st = p.error ? p.errorMessage : p.redirected ? p.status + ' → ' + p.finalUrl : String(p.status);
      const cls = p.error || p.status >= 400 ? 'bad' : p.redirected ? 'warn' : '';
      tbody.append(h('tr', { class: cls },
        h('td', { class: 'seo-url-cell' }, extLink(p.url, p.url.replace(/^https?:\/\/[^/]+/, '') || '/'), p.title ? h('div', { class: 'seo-muted', text: p.title }) : null),
        h('td', { text: st }),
        h('td', { text: p.depth == null ? 'sitemap' : String(p.depth) }),
        h('td', { text: p.words != null ? String(p.words) : '' }),
        h('td', { text: p.ttfb ? p.ttfb + ' ms' : '' }),
        h('td', { text: String((per.get(p.url) || []).length) })));
    });
  };
  q.addEventListener('input', draw);
  draw();
  return h('div', null, h('div', { class: 'seo-filter' }, q),
    h('div', { class: 'fc-table-wrap' }, h('table', { class: 'fc-table seo-table' }, h('caption', { text: pages.length + ' crawled addresses' }),
      h('thead', null, h('tr', null, ['Page', 'Status', 'Depth', 'Words', 'Response', 'Issues'].map((t) => h('th', { scope: 'col', text: t })))), tbody)));
}

/* --- all URLs (the URL extractor) --- */
function linksView(rep) {
  const links = Array.from(rep.links.values()).map((L) => {
    const p = rep.pages.get(L.url);
    const state = p ? (p.error || p.status >= 400 ? 'broken' : p.redirected ? 'redirect' : 'ok') : linkState(L);
    const status = p ? (p.error ? p.errorMessage : p.status) : (L.error ? L.errorMessage : L.status);
    return { L, state, status };
  });
  const order = { broken: 0, blocked: 1, redirect: 2, other: 3, unchecked: 4, ok: 5 };
  links.sort((a, b) => order[a.state] - order[b.state] || a.L.url.localeCompare(b.L.url));
  const kinds = Array.from(new Set(links.map((x) => x.L.kind)));
  const q = h('input', { type: 'search', placeholder: 'Filter URLs', 'aria-label': 'Filter URLs' });
  const kindSel = sel('kind', [['', 'All types']].concat(kinds.map((k) => [k, kindLabel({ kind: k })])));
  const stSel = sel('state', [['', 'Any status'], ['broken', 'Broken'], ['blocked', 'Could not verify'], ['redirect', 'Redirects'], ['ok', 'OK'], ['unchecked', 'Not checked']]);
  const tbody = h('tbody'), cap = h('caption');
  const label = { broken: 'Broken', blocked: 'Could not verify', redirect: 'Redirect', ok: 'OK', unchecked: 'Not checked', other: 'Other' };
  const draw = () => {
    const f = q.value.trim().toLowerCase(), k = kindSel.value, s = stSel.value;
    const rows = links.filter((x) => (!f || x.L.url.toLowerCase().includes(f)) && (!k || x.L.kind === k) && (!s || x.state === s));
    tbody.textContent = '';
    cap.textContent = rows.length + ' of ' + links.length + ' URLs';
    rows.slice(0, 1500).forEach((x) => {
      const on = Array.from(x.L.foundOn.keys());
      tbody.append(h('tr', { class: x.state === 'broken' ? 'bad' : x.state === 'redirect' || x.state === 'blocked' ? 'warn' : '' },
        h('td', { class: 'seo-url-cell' }, extLink(x.L.url), x.L.nofollow ? h('span', { class: 'seo-tag', text: 'nofollow' }) : null),
        h('td', { text: kindLabel(x.L) }),
        h('td', { text: label[x.state] + (x.status != null ? ' · ' + x.status : '') }),
        h('td', { class: 'seo-found' }, on.length ? [extLink(on[0], on[0].replace(/^https?:\/\/[^/]+/, '') || '/'), on.length > 1 ? ' +' + (on.length - 1) : ''] : (rep.sitemapUrls.has(x.L.url) ? 'sitemap' : 'start'))));
    });
    if (rows.length > 1500) tbody.append(h('tr', null, h('td', { colspan: '4', class: 'seo-muted', text: 'Showing the first 1,500. Download "All URLs (CSV)" for the full list.' })));
  };
  [q, kindSel, stSel].forEach((el) => el.addEventListener(el === q ? 'input' : 'change', draw));
  draw();
  return h('div', null, h('div', { class: 'seo-filter' }, q, kindSel, stSel),
    h('div', { class: 'fc-table-wrap' }, h('table', { class: 'fc-table seo-table' }, cap,
      h('thead', null, h('tr', null, ['URL', 'Type', 'Status', 'Found on'].map((t) => h('th', { scope: 'col', text: t })))), tbody)));
}

/* --- helpers --- */
/** "Save to my dashboard": loads the account library only when pressed */
function saveButton(label, save) {
  const msg = h('span', { class: 'seo-save-msg', role: 'status' });
  const btn = h('button', { type: 'button', class: 'btn btn-ghost seo-save', onclick: async () => {
    btn.disabled = true; msg.textContent = 'Saving…';
    try {
      const store = await import('./st-store.js?v=1');
      const r = await save(store);
      msg.textContent = '';
      if (r.where === 'account') msg.append('Saved. ', h('a', { href: 'dashboard.html', text: 'Open my dashboard' }));
      else if (r.reason === 'logged-out') msg.append('Saved on this device. ', h('a', { href: 'login.html?next=dashboard.html', text: 'Log in' }), ' or ', h('a', { href: 'signup.html', text: 'create a free account' }), ' to track it in your dashboard.');
      else msg.append('Saved on this device (account sync is not switched on yet). ', h('a', { href: 'dashboard.html', text: 'Open my dashboard' }));
      btn.textContent = 'Saved ✓';
    } catch (x) { msg.textContent = 'Could not save: ' + x.message; btn.disabled = false; }
  } }, label);
  return [btn, msg];
}
function download(text, name, type = 'text/csv;charset=utf-8') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function copyUrls(rep, b) {
  const urls = Array.from(rep.links.values()).filter((L) => L.kind === 'page').map((L) => L.url).join('\n');
  try { await navigator.clipboard.writeText(urls); b.textContent = 'Copied!'; } catch (e) { b.textContent = 'Copy failed'; }
  setTimeout(() => { b.textContent = 'Copy page URLs'; }, 2000);
}

/* ---------------- Performance (Google PageSpeed Insights) ---------------- */
const psiCache = new Map();
const CAT = { FAST: ['Good', 'c-good'], AVERAGE: ['Needs improvement', 'c-warning'], SLOW: ['Poor', 'c-error'] };
// Google's published Core Web Vitals thresholds: [good up to, poor from], ms except CLS.
const LIMITS = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], FCP: [1800, 3000], TTFB: [800, 1800], TBT: [200, 600], SI: [3400, 5800] };
const METRIC_NAME = { LCP: 'Largest Contentful Paint', INP: 'Interaction to Next Paint', CLS: 'Cumulative Layout Shift', FCP: 'First Contentful Paint', TTFB: 'Time to First Byte', TBT: 'Total Blocking Time', SI: 'Speed Index' };
const METRIC_HELP = { LCP: 'when the main content shows', INP: 'how fast the page reacts to taps', CLS: 'how much the layout jumps', FCP: 'when anything first shows', TTFB: 'how fast the server answers', TBT: 'how long scripts block taps', SI: 'how fast the page fills in' };
function fmtMetric(k, v) {
  if (v == null) return '–';
  if (k === 'CLS') return Number(v).toFixed(2);
  return v >= 1000 ? (v / 1000).toFixed(1) + ' s' : Math.round(v) + ' ms';
}
function grade(k, v) {
  const l = LIMITS[k];
  if (!l || v == null) return null;
  return v <= l[0] ? 'good' : v <= l[1] ? 'warning' : 'error';
}
const GRADE_TEXT = { good: 'Good', warning: 'Needs improvement', error: 'Poor' };
function scoreRing(label, v) {
  const g = v == null ? 'none' : v >= 90 ? 'good' : v >= 50 ? 'warning' : 'error';
  const s = svgEl('svg', { viewBox: '0 0 80 80', class: 'psi-ring-svg', 'aria-hidden': 'true' });
  s.append(svgEl('circle', { cx: 40, cy: 40, r: 34, class: 'psi-ring-bg' }));
  if (v != null) s.append(svgEl('circle', { cx: 40, cy: 40, r: 34, class: 'psi-ring-fg', 'stroke-dasharray': (2.136 * v).toFixed(1) + ' 999', transform: 'rotate(-90 40 40)' }));
  return h('div', { class: 'psi-ring g-' + g, role: 'img', 'aria-label': label + ': ' + (v == null ? 'no score' : v + ' out of 100') },
    h('div', { class: 'psi-ring-box' }, s, h('span', { class: 'psi-ring-n', text: v == null ? '–' : String(v) })), h('span', { class: 'psi-ring-l', text: label }));
}
function metricCard(k, v, g) {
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
function psiError(d, retry) {
  const title = { setup: 'Speed tests are being set up', busy: 'Google is busy right now', page: 'Google could not open this page', rate_limited: 'Too many tests this hour', blocked: 'This address cannot be tested', invalid: 'This address cannot be tested' }[d.error] || 'The speed test did not finish';
  return h('div', { class: 'psi-alert', role: 'alert' },
    h('span', { class: 'psi-alert-i', 'aria-hidden': 'true', text: '!' }),
    h('div', null, h('b', { text: title }), h('p', { text: d.message || 'Please try again in a minute.' }),
      retry ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Try again', onclick: retry }) : null));
}
function psiLoading(url, strategy) {
  const sec = h('span', { text: '0' });
  const t0 = Date.now();
  const timer = setInterval(() => { if (!sec.isConnected) return clearInterval(timer); sec.textContent = Math.round((Date.now() - t0) / 1000); }, 1000);
  return h('div', { class: 'psi-loading' }, h('div', { class: 'psi-progress', 'aria-hidden': 'true' }, h('i')),
    h('p', null, 'Google is loading ', h('b', { text: url }), ' on a simulated ' + strategy + ' device… ', sec, ' s (usually 15–60 s)'));
}
function perfView(rep) {
  const urls = Array.from(rep.pages.values()).filter((p) => p.status === 200 && /html/.test(p.type || 'html') && !p.redirected).map((p) => p.finalUrl || p.url);
  const list = Array.from(new Set([rep.home, ...urls])).slice(0, 300);
  const pageSel = h('select', { 'aria-label': 'Page to test' }, list.map((u) => h('option', { value: u, text: u })));
  const stratSel = sel('strategy', [['mobile', 'Mobile'], ['desktop', 'Desktop']]);
  stratSel.setAttribute('aria-label', 'Device');
  const go = h('button', { type: 'button', class: 'btn btn-primary', text: 'Test speed' });
  const box = h('div', { 'aria-live': 'polite' });
  const plan = h('div', null, rankGuide(null));
  const run = async () => {
    const url = pageSel.value, strategy = stratSel.value, key = strategy + '|' + url;
    go.disabled = true; box.replaceChildren(psiLoading(url, strategy));
    try {
      let d = psiCache.get(key);
      if (!d) {
        const r = await fetch(ENDPOINT + '?mode=psi&strategy=' + strategy + '&url=' + encodeURIComponent(url), { cache: 'no-store' });
        d = await r.json();
        if (!d.error) psiCache.set(key, d);
      }
      box.replaceChildren(d.error ? psiError(d, run) : psiResult(d));
      if (!d.error) plan.replaceChildren(rankGuide(d));
    } catch (e) { box.replaceChildren(psiError({ error: 'busy', message: 'The speed service could not be reached. Check your connection and try again.' }, run)); }
    go.disabled = false;
  };
  go.addEventListener('click', run);
  return h('div', null,
    h('p', { class: 'seo-muted', text: 'Speed and Core Web Vitals measured by Google PageSpeed Insights. "Real visitors" is what Chrome users actually experienced over 28 days, and is what Google uses for ranking; "Lab test" is one simulated load that shows what to fix.' }),
    h('div', { class: 'seo-filter' }, pageSel, stratSel, go), box, plan);
}
function psiResult(d) {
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
function rankGuide(d) {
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

/* ---------------- Keyword research ---------------- */
const INTENT = { informational: 'Informational', commercial: 'Commercial', transactional: 'Transactional', local: 'Local', navigational: 'Navigational' };
let kwController = null, kwData = null;
const kwForm = $('kw-form');
if (kwForm) kwForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (kwController) { kwController.abort(); return; }
  const kwErr = $('kw-err'), kwProg = $('kw-progress'), kwOut = $('kw-result'), kwBtn = $('kw-go');
  kwErr.textContent = '';
  const seed = $('kw-seed').value.trim();
  if (!seed) { kwErr.textContent = 'Enter a keyword.'; $('kw-seed').focus(); return; }
  kwController = new AbortController(); kwBtn.textContent = 'Stop'; kwBtn.classList.add('is-stop');
  kwProg.hidden = false; kwProg.textContent = 'Asking Google for suggestions…'; kwOut.replaceChildren();
  try {
    kwData = await research(seed, { gl: $('kw-gl').value, hl: $('kw-hl').value },
      (p) => { kwProg.textContent = 'Asking Google for suggestions: ' + p.done + ' of ' + p.total + ' lookups, ' + p.found + ' keywords found…'; }, kwController.signal);
    kwData.trendsGeo = ($('kw-gl').value || '').toUpperCase();
    kwOut.replaceChildren(kwView(kwData), trendsPanel(kwData));
  } catch (x) { if (x.name !== 'AbortError') kwErr.textContent = x.message; }
  kwController = null; kwBtn.textContent = 'Find keywords'; kwBtn.classList.remove('is-stop'); kwProg.hidden = true;
});
function kwView(d) {
  const pages = report ? Array.from(report.pages.values()) : [];
  const site = report ? new URL(report.home).hostname : null;
  d.rows.forEach((r) => { r.pages = site ? pagesFor(r.keyword, pages) : []; });
  const counts = {}; d.rows.forEach((r) => { counts[r.intent] = (counts[r.intent] || 0) + 1; });
  const cannibal = d.rows.filter((r) => r.pages.length > 1);
  const covered = d.rows.filter((r) => r.pages.length === 1).length;
  const q = h('input', { type: 'search', placeholder: 'Filter keywords', 'aria-label': 'Filter keywords' });
  const intentSel = sel('intent', [['', 'All intents'], ...Object.entries(INTENT)]);
  const typeSel = sel('type', [['', 'All types'], ['multi', 'Suggested by 2+ engines'], ['question', 'Questions'], ['local', 'Local / place'], ['long', 'Long-tail (4+ words)'], ...(site ? [['gap', 'No page on your site'], ['cannibal', 'Several of your pages compete']] : [])]);
  const clusterSel = sel('cluster', [['', 'All topics'], ...d.clusters.map((c) => [c.name, c.name + ' (' + c.keywords.length + ')'])]);
  const inCluster = new Map(); d.clusters.forEach((c) => c.keywords.forEach((k) => inCluster.set(k, c.name)));
  const M = d.metrics || null;
  const m = (r) => (M ? M.get(r.keyword) : null) || {};
  if (M) d.rows.sort((a, b) => (m(b).volume || -1) - (m(a).volume || -1));
  const tbody = h('tbody'); const cap = h('caption');
  const draw = () => {
    const f = q.value.trim().toLowerCase();
    const rows = d.rows.filter((r) => (!f || r.keyword.includes(f)) && (!intentSel.value || r.intent === intentSel.value) && (!clusterSel.value || inCluster.get(r.keyword) === clusterSel.value) &&
      (!typeSel.value || (typeSel.value === 'multi' && (r.engines || []).length > 1) || (typeSel.value === 'question' && r.question) || (typeSel.value === 'local' && (r.place || r.intent === 'local')) || (typeSel.value === 'long' && r.words >= 4) || (typeSel.value === 'gap' && !r.pages.length) || (typeSel.value === 'cannibal' && r.pages.length > 1)));
    if (d.pop && d.pop.size) { const pv = (r) => norm(r.keyword) === norm(d.seed) ? 1e9 : (d.pop.get(r.keyword) ?? -1); rows.sort((a, b) => pv(b) - pv(a)); }
    cap.textContent = rows.length + ' of ' + d.rows.length + ' keywords' + (d.pop && d.pop.size ? ', most searched first' : '');
    tbody.replaceChildren(...rows.map((r) => h('tr', null, h('td', { text: r.keyword }), h('td', { text: INTENT[r.intent] }),
      h('td', { text: [r.question ? 'Question' : null, r.place ? 'Place: ' + r.place : null, r.words >= 4 ? 'Long-tail' : null].filter(Boolean).join(', ') || '–' }),
      h('td', { text: inCluster.get(r.keyword) || '' }),
      h('td', { text: (r.engines || []).map((e) => ENGINES[e]).join(', '), title: 'Search engines that suggest this keyword' }),
      popCell(d, r),
      ...(M ? [h('td', { class: 'num', text: fmtN(m(r).volume) }), h('td', { class: 'num', text: fmtUsd(m(r).cpc) }),
        h('td', { class: 'num', text: m(r).difficulty == null ? '–' : String(m(r).difficulty) }),
        h('td', { class: 'num', text: (() => { const t = trendOf(m(r).monthly); return t == null ? '–' : (t > 0 ? '+' : '') + t + '%'; })() })] : []),
      site ? h('td', null, r.pages.length ? (r.pages.length > 1 ? h('span', { class: 'seo-warn-line', text: r.pages.length + ' pages compete: ' }) : null) : h('span', { class: 'seo-muted', text: 'No page yet' }),
        ...r.pages.slice(0, 3).map((u) => h('div', null, extLink(u, u.replace(/^https?:\/\/[^/]+/, '') || '/')))) : null)));
  };
  [q].forEach((el) => el.addEventListener('input', draw)); [intentSel, typeSel, clusterSel].forEach((el) => el.addEventListener('change', draw));
  draw();
  d.redraw = draw;
  const csv = () => download(toCsv([['Keyword', 'Intent (rule-based)', 'Question', 'Place', 'Words', 'Topic', 'Suggested by', 'Found by searching', 'Google search interest (% of "' + d.seed + '", ' + (d.trendsGeo || 'worldwide') + ', 12 months)',
    ...(M ? ['Monthly searches (DataForSEO)', 'CPC USD', 'Competition', 'Keyword difficulty', 'Intent (DataForSEO)'] : []), ...(site ? ['Your pages'] : [])],
    ...d.rows.map((r) => [r.keyword, INTENT[r.intent], r.question ? 'yes' : '', r.place || '', r.words, inCluster.get(r.keyword) || '', (r.engines || []).map((e) => ENGINES[e]).join(' + '), r.from, popValue(d, r),
      ...(M ? [m(r).volume ?? '', m(r).cpc ?? '', m(r).competitionLevel || '', m(r).difficulty ?? '', m(r).intent || ''] : []), ...(site ? [r.pages.join(' ')] : [])])]), 'keywords-' + d.seed.replace(/[^\w]+/g, '-') + '.csv');
  return h('div', { class: 'seo-card' },
    h('h2', { class: 'psi-h', text: d.rows.length + ' keywords for "' + d.seed + '"' }),
    h('p', { class: 'seo-muted', text: 'Source: ' + (d.gl ? 'Google and YouTube autocomplete (DuckDuckGo is used only for worldwide searches, as it does not localise by country)' : 'Google, DuckDuckGo and YouTube autocomplete') + (d.gl ? ', country ' + d.gl.toUpperCase() : '') + ', language ' + d.hl + ', ' + d.queries + ' lookups' + (d.failed ? ' (' + d.failed + ' failed)' : '') + ', ' + new Date(d.fetchedAt).toLocaleString() + '. These are real searches people make; keywords suggested by several engines are listed first and are the strongest signals. Autocomplete shows what people search for, not how often: exact monthly search counts, difficulty and cost per click are not shown because no free source provides them accurately, and we do not guess them. "Google search interest" is Google Trends\' own figure for the last 12 months, shown as a percentage of the searches for "' + d.seed + '" in the same place: 50% means half as many searches, 0% means too few searches for Google to report. Intent and topics are rule-based labels.' }),
    h('ul', { class: 'seo-counts' }, Object.entries(INTENT).filter(([k]) => counts[k]).map(([k, t]) => h('li', { class: 'c-notice' }, h('b', { text: String(counts[k]) }), ' ' + t))),
    site ? h('p', { class: cannibal.length ? 'seo-warn-line' : 'seo-muted', text: 'Compared with the audit of ' + site + ': ' + covered + ' keywords have one matching page, ' + (d.rows.length - covered - cannibal.length) + ' have no page yet' + (cannibal.length ? ', and ' + cannibal.length + ' are targeted by several pages at once (possible keyword cannibalisation).' : '.') })
      : h('p', { class: 'seo-muted', text: 'Tip: run a website audit above first, then search again to see which keywords your pages already target and where you have gaps.' }),
    h('div', { class: 'seo-export' }, h('button', { type: 'button', class: 'btn btn-ghost', text: 'Download keywords CSV', onclick: csv }), M ? null : volumeButton(d),
      ...saveButton('Save to my dashboard', (store) => store.saveKeywordList(d))),
    M ? h('p', { class: 'seo-muted', text: 'Monthly searches, CPC, difficulty and trend: DataForSEO estimates from Google Ads and its own index for ' + d.metricsInfo.location + ' (' + d.metricsInfo.matched + ' of ' + d.metricsInfo.asked + ' keywords had data; "–" means no data, not zero). Difficulty is 0–100.' }) : null,
    h('div', { class: 'seo-filter' }, q, intentSel, typeSel, clusterSel),
    h('div', { class: 'fc-table-wrap' }, h('table', { class: 'fc-table seo-table' }, cap,
      h('thead', null, h('tr', null, ['Keyword', 'Intent', 'Type', 'Topic', 'Suggested by', 'Google search interest', ...(M ? ['Monthly searches', 'CPC', 'Difficulty', '3-month trend'] : []), ...(site ? ['Your page'] : [])].map((t) => h('th', { scope: 'col', text: t })))), tbody)));
}

/* ---------------- Google Trends (free, real, relative interest) ---------------- */
const trendsCache = new Map();
function trends(params) {
  const k = new URLSearchParams(params).toString();
  if (!trendsCache.has(k)) trendsCache.set(k, fetch(ENDPOINT + '?' + k, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({ error: 'network', message: 'Google Trends could not be reached.' })));
  return trendsCache.get(k);
}
const placeName = (geo) => geo ? (($('kw-gl') && $('kw-gl').selectedOptions[0] && $('kw-gl').value.toUpperCase() === geo) ? $('kw-gl').selectedOptions[0].textContent : geo) : 'worldwide';
function popValue(d, r) { const v = d.pop && d.pop.get(r.keyword); return v == null ? '' : v; }
function popCell(d, r) {
  if (norm(r.keyword) === norm(d.seed)) return h('td', null, h('div', { class: 'gt-pop' }, h('span', { class: 'gt-pop-bar' }, h('i', { style: 'width:100%' })), h('b', { text: '100%' })), h('small', { class: 'seo-muted', text: 'reference' }));
  const v = d.pop ? d.pop.get(r.keyword) : undefined;
  if (v === undefined) return h('td', { class: 'seo-muted', text: d.popBusy && d.popBusy.has(r.keyword) ? 'measuring…' : '–', title: 'Not measured yet' });
  if (v === null) return h('td', { class: 'seo-muted', text: 'not available' });
  const w = Math.min(100, v);
  return h('td', { title: v + '% as many Google searches as "' + d.seed + '" (' + placeName(d.trendsGeo) + ', last 12 months, Google Trends)' },
    h('div', { class: 'gt-pop' }, h('span', { class: 'gt-pop-bar' }, h('i', { style: 'width:' + Math.max(w, v > 0 ? 2 : 0) + '%' })), h('b', { text: v === 0 ? '<1%' : v + '%' })));
}
function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
async function measurePopularity(d, count) {
  d.pop = d.pop || new Map(); d.popBusy = d.popBusy || new Set();
  const seed = norm(d.seed);
  // shorter keywords first: they are the ones with enough searches for Google Trends to measure; then Google's own top related searches
  const related = new Set(((d.trendsTop || [])).map(norm));
  const todo = d.rows.map((r, i) => ({ k: r.keyword, i, w: r.words || r.keyword.split(' ').length, rel: related.has(norm(r.keyword)) }))
    .filter((x) => norm(x.k) !== seed && !d.pop.has(x.k) && !d.popBusy.has(x.k) && x.k.length <= 100)
    .sort((a, b) => (b.rel - a.rel) || (a.w - b.w) || (a.i - b.i)).slice(0, count).map((x) => x.k);
  todo.forEach((k) => d.popBusy.add(k)); d.redraw && d.redraw();
  for (let i = 0; i < todo.length; i += 4) {
    const batch = todo.slice(i, i + 4);
    const res = await trends({ mode: 'trendscmp', kws: [seed, ...batch].join('|'), geo: d.trendsGeo || '' });
    batch.forEach((k, j) => {
      d.popBusy.delete(k);
      if (res.error || !res.average || !(res.average[0] > 0)) { d.pop.set(k, null); d.popError = res.message || d.popError; return; }
      const idx = res.keywords.indexOf(norm(k));
      d.pop.set(k, idx < 0 ? null : Math.round(res.average[idx] / res.average[0] * 100));
    });
    d.redraw && d.redraw();
    if (res.error === 'busy' || res.error === 'rate_limited') { todo.slice(i + 4).forEach((k) => d.popBusy.delete(k)); d.redraw && d.redraw(); break; }
  }
  const more = $('gt-more');
  if (more) { const left = d.rows.filter((r) => norm(r.keyword) !== seed && !d.pop.has(r.keyword)).length; more.hidden = !left; more.textContent = 'Measure 16 more keywords (' + left + ' left)'; more.disabled = false; }
  const msg = $('gt-pop-msg'); if (msg) msg.textContent = d.popError ? 'Some keywords could not be measured: ' + d.popError : '';
}
function svgEl(tag, attrs) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; }
function trendChart(points) {
  const W = 600, H = 120, n = points.length;
  const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'gt-chart', role: 'img', 'aria-label': 'Search interest over the last 12 months' });
  if (n < 2) return svg;
  const xy = points.map((p, i) => [i / (n - 1) * W, H - 6 - p.v / 100 * (H - 12)]);
  svg.append(svgEl('path', { d: 'M0,' + H + ' L' + xy.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L') + ' L' + W + ',' + H + ' Z', class: 'gt-area' }),
    svgEl('polyline', { points: xy.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '), class: 'gt-line' }));
  return svg;
}
function barList(items, label) {
  return h('ol', { class: 'gt-bars' }, items.map((it) => h('li', null, h('span', { class: 'gt-name', text: it.name }),
    h('span', { class: 'gt-pop-bar' }, h('i', { style: 'width:' + Math.max(2, it.v) + '%' })), h('b', { text: String(it.v), title: label }))));
}
function trendsPanel(d) {
  const box = h('div', { class: 'seo-card gt-card', 'aria-live': 'polite' }, h('h2', { class: 'psi-h', text: 'Google search interest for "' + d.seed + '"' }), h('p', { class: 'seo-muted', text: 'Loading Google Trends…' }));
  trends({ mode: 'trends', kw: norm(d.seed), geo: d.trendsGeo || '' }).then((t) => {
    const where = placeName(d.trendsGeo);
    d.trendsTop = t.error ? [] : t.related.top.map((x) => x.q);
    measurePopularity(d, 16);
    if (t.error) { box.replaceChildren(box.firstChild, h('p', { class: 'seo-warn-line', text: t.message || 'Google Trends is not available right now.' })); return; }
    const research = (q) => h('button', { type: 'button', class: 'gt-link', text: q, title: 'Research this keyword', onclick: () => { $('kw-seed').value = q; kwForm.requestSubmit(); window.scrollTo({ top: kwForm.getBoundingClientRect().top + scrollY - 90, behavior: 'smooth' }); } });
    const relList = (list, rising) => list.length ? h('ol', { class: 'gt-rel' }, list.slice(0, 10).map((x) => h('li', null, research(x.q), h('span', { class: 'seo-muted', text: ' ' + (rising ? x.label : x.v) })))) : h('p', { class: 'seo-muted', text: 'Not enough data.' });
    const more = h('button', { type: 'button', id: 'gt-more', class: 'btn btn-ghost', hidden: true, text: 'Measure 16 more keywords', onclick: () => { more.disabled = true; more.textContent = 'Measuring…'; measurePopularity(d, 16); } });
    box.replaceChildren(
      h('h2', { class: 'psi-h', text: 'Google search interest for "' + d.seed + '" (' + where + ')' }),
      h('ul', { class: 'seo-counts' },
        h('li', { class: 'c-notice' }, h('b', { text: String(t.average) }), ' / 100 average interest, last 12 months'),
        t.change == null ? null : h('li', { class: t.change >= 10 ? 'c-good' : t.change <= -10 ? 'c-warning' : 'c-notice' }, h('b', { text: (t.change > 0 ? '+' : '') + t.change + '%' }), ' last 6 months vs the 6 before')),
      trendChart(t.timeline),
      h('p', { class: 'seo-muted gt-axis', text: (t.timeline[0] || {}).label + ' – ' + (t.timeline[t.timeline.length - 1] || {}).label }),
      h('div', { class: 'gt-grid' },
        h('div', null, h('h3', { class: 'psi-h', text: t.placeType === 'country' ? 'Top countries searching for it' : 'Top regions in ' + where }),
          t.places.length ? barList(t.places.slice(0, 10), '100 = the place where it is most searched, relative to all searches there') : h('p', { class: 'seo-muted', text: 'Google has not enough data to compare places for this keyword.' })),
        h('div', null, h('h3', { class: 'psi-h', text: 'Top related searches' }), relList(t.related.top, false)),
        h('div', null, h('h3', { class: 'psi-h', text: 'Rising related searches' }), relList(t.related.rising, true))),
      h('p', { class: 'seo-muted', text: 'What these numbers mean: Google Trends scores interest from 0 to 100, where 100 is the busiest week (chart) or the place with the highest share of searches for this keyword (places, adjusted for population of searchers). They are real Google data but relative, not search counts. Rising: % growth over the period; "Breakout" means more than +5000%. The "Google search interest" column in the table compares each keyword with "' + d.seed + '" in the same place.' }),
      h('div', { class: 'seo-export' }, more, h('a', { class: 'btn btn-ghost', href: t.source.url, target: '_blank', rel: 'noopener', text: 'Open in Google Trends' }), h('span', { id: 'gt-pop-msg', class: 'seo-muted' })));
    const left = d.rows.filter((r) => norm(r.keyword) !== norm(d.seed) && !(d.pop && d.pop.has(r.keyword)) && !(d.popBusy && d.popBusy.has(r.keyword))).length;
    more.hidden = !left; more.textContent = 'Measure 16 more keywords (' + left + ' left)';
  });
  return box;
}

let paidReady = false;
fetch('https://wputilityhub.net/st-seo/dfs.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"status"}', cache: 'no-store' })
  .then((r) => r.json()).then((d) => { paidReady = !!d.configured; const el = $('pro-paid'); if (el) el.hidden = !paidReady; }).catch(() => {});
function volumeButton(d) {
  if (!paidReady) return null;
  const loc = COUNTRY_NAMES[d.gl];
  const b = h('button', { type: 'button', class: 'btn btn-primary', text: loc ? 'Add monthly searches, CPC & difficulty' : 'Pick a country to add search volumes' });
  if (!loc) { b.disabled = true; return b; }
  const note = h('span', { class: 'seo-muted', 'aria-live': 'polite' });
  b.addEventListener('click', async () => {
    b.disabled = true; note.textContent = 'Getting data from DataForSEO…';
    const asked = d.rows.slice(0, 300).map((r) => r.keyword).filter((k) => k.length <= 80 && k.split(' ').length <= 10);
    try {
      const res = await dfs('volume', { keywords: asked, location: loc, language: d.hl });
      d.metrics = parseVolume(res);
      d.metricsInfo = { location: loc, asked: asked.length, matched: Array.from(d.metrics.values()).filter((x) => x.volume != null).length };
      $('kw-result').replaceChildren(kwView(d));
    } catch (e) { note.textContent = e.message; b.disabled = false; }
  });
  return h('span', { class: 'seo-inline' }, b, ' ', note);
}

/* ---------------- Competitors, rank check, backlinks (DataForSEO) ---------------- */
function proBox(id) { return $(id); }
function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }
function table(cols, rows, caption) {
  return h('div', { class: 'fc-table-wrap' }, h('table', { class: 'fc-table seo-table' }, caption ? h('caption', { text: caption }) : null,
    h('thead', null, h('tr', null, cols.map((c) => h('th', { scope: 'col', text: c })))), h('tbody', null, rows.map((r) => h('tr', null, r.map((c) => h('td', null, c)))))));
}
const srcLine = (res, extra) => h('p', { class: 'seo-muted', text: 'Source: DataForSEO' + (extra ? ' (' + extra + ')' : '') + ', ' + res.location + (res.fetchedAt ? ', ' + new Date(res.fetchedAt).toLocaleString() : '') + (res.cached ? ', saved result' : '') + '. Third-party estimates, not Google Search Console data.' });
const errBox = (e) => h('p', { class: 'seo-warn-line', text: e.message });
const cleanDomain = (v) => v.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '');
const proForm = $('pro-comp-form');
if (proForm) {
  proForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('pro-comp-go'), out = $('pro-comp-out'), comp = cleanDomain($('pro-comp').value), mine = cleanDomain($('pro-mine').value), loc = $('pro-comp-loc').value;
    if (!comp) { out.replaceChildren(errBox(new Error('Enter a competitor domain.'))); return; }
    busy(btn, true, 'Loading…'); out.replaceChildren(h('p', { class: 'seo-muted', text: 'Getting ' + comp + '\'s Google rankings…' }));
    try {
      const res = await dfs('ranked', { domain: comp, location: loc, language: 'en' });
      const R = parseRanked(res);
      const parts = [h('h3', { class: 'psi-h', text: comp + ' ranks for ' + fmtN(R.total) + ' keywords in ' + loc }),
        h('dl', { class: 'seo-stats' }, stat('Top 3 positions', fmtN(R.metrics.top3)), stat('Top 10 positions', fmtN(R.metrics.top10)), stat('Estimated monthly visits', fmtN(R.metrics.etv == null ? null : Math.round(R.metrics.etv)))),
        table(['Keyword', 'Position', 'Monthly searches', 'CPC', 'Page'], R.rows.map((r) => [r.keyword, String(r.position ?? '–'), fmtN(r.volume), fmtUsd(r.cpc), r.url ? extLink(r.url, r.url.replace(/^https?:\/\/[^/]+/, '') || '/') : '']), 'Top ' + R.rows.length + ' by search volume'),
        srcLine(res, 'organic rankings, estimated visits')];
      if (mine) {
        const g = parseGap(await dfs('gap', { domain: mine, competitor: comp, location: loc, language: 'en' }));
        parts.push(h('h3', { class: 'psi-h', text: 'Keyword gap: ' + fmtN(g.total) + ' keywords where ' + comp + ' ranks and ' + mine + ' does not' }),
          table(['Keyword', 'Monthly searches', 'CPC', comp + ' position', 'Their page'], g.rows.map((r) => [r.keyword, fmtN(r.volume), fmtUsd(r.cpc), String(r.competitorPosition ?? '–'), r.competitorUrl ? extLink(r.competitorUrl, r.competitorUrl.replace(/^https?:\/\/[^/]+/, '') || '/') : '']), 'Biggest opportunities first'));
      }
      out.replaceChildren(...parts);
    } catch (x) { out.replaceChildren(errBox(x)); }
    busy(btn, false, 'Analyse competitor');
  });
  $('pro-rank-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('pro-rank-go'), out = $('pro-rank-out'), kw = $('pro-rank-kw').value.trim(), dom = cleanDomain($('pro-rank-dom').value), loc = $('pro-rank-loc').value, dev = $('pro-rank-dev').value;
    if (!kw || !dom) { out.replaceChildren(errBox(new Error('Enter a keyword and your domain.'))); return; }
    busy(btn, true, 'Checking…'); out.replaceChildren(h('p', { class: 'seo-muted', text: 'Searching Google (' + loc + ', ' + dev + ') for "' + kw + '"…' }));
    try {
      const res = await dfs('serp', { keyword: kw, domain: dom, location: loc, language: 'en', device: dev });
      const S = parseSerp(res, dom);
      out.replaceChildren(
        h('p', { class: S.position ? 'seo-ok-line' : 'seo-warn-line', text: S.position ? dom + ' is #' + S.position + ' in the organic results' + (S.absolute && S.absolute !== S.position ? ' (#' + S.absolute + ' counting ads, maps and other boxes)' : '') + '.' : dom + ' is not in the top 100 organic results.' }),
        S.url ? h('p', null, 'Ranking page: ', extLink(S.url)) : null,
        S.features.length ? h('p', { class: 'seo-muted', text: 'Search features on this page: ' + S.features.map((f) => f.replace(/_/g, ' ')).join(', ') + (S.features.includes('featured_snippet') ? (S.snippetOwned ? ' (you own the featured snippet)' : ' (the featured snippet belongs to someone else)') : '') + '.' }) : null,
        table(['#', 'Site', 'Title'], S.top.map((t) => [String(t.position), hostMatchesUi(t.domain, dom) ? h('b', { text: t.domain }) : t.domain, t.url ? extLink(t.url, t.title || t.url) : t.title]), 'Top 10 organic results'),
        srcLine(res, 'live Google results'));
    } catch (x) { out.replaceChildren(errBox(x)); }
    busy(btn, false, 'Check ranking');
  });
  $('pro-bl-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('pro-bl-go'), out = $('pro-bl-out'), dom = cleanDomain($('pro-bl-dom').value);
    if (!dom) { out.replaceChildren(errBox(new Error('Enter a domain.'))); return; }
    busy(btn, true, 'Loading…'); out.replaceChildren(h('p', { class: 'seo-muted', text: 'Getting backlinks for ' + dom + '…' }));
    try {
      const res = await dfs('backlinks', { domain: dom });
      const B = parseBacklinks(res), s = B.summary;
      out.replaceChildren(
        h('dl', { class: 'seo-stats' }, stat('Backlinks', fmtN(s.backlinks)), stat('Referring domains', fmtN(s.referringDomains)), stat('Nofollow domains', fmtN(s.nofollowDomains)),
          stat('Referring IPs', fmtN(s.referringIps)), stat('Broken backlinks', fmtN(s.brokenBacklinks)), stat('Domain rank (0–100)', s.rank == null ? '–' : String(s.rank)), stat('Spam score', s.spamScore == null ? '–' : s.spamScore + '%')),
        s.brokenBacklinks ? h('p', { class: 'seo-warn-line', text: s.brokenBacklinks + ' links from other sites point to pages that no longer work on ' + dom + '. Redirect those pages (301) to win the links back.' }) : null,
        table(['Referring domain', 'Rank', 'Backlinks', 'Spam score', 'First seen'], B.domains.map((r) => [r.domain, String(r.rank ?? '–'), fmtN(r.backlinks), r.spam == null ? '–' : r.spam + '%', r.firstSeen ? r.firstSeen.slice(0, 10) : '–']), 'Strongest ' + B.domains.length + ' referring domains'),
        table(['Anchor text', 'Backlinks', 'Domains'], B.anchors.map((a) => [a.anchor || '(no text / image)', fmtN(a.backlinks), fmtN(a.domains)]), 'Most used anchor texts'),
        h('p', { class: 'seo-muted', text: 'Source: DataForSEO Backlinks index' + (res.fetchedAt ? ', ' + new Date(res.fetchedAt).toLocaleString() : '') + (res.cached ? ', saved result' : '') + '. Rank and spam score are DataForSEO metrics, not Google\'s.' }));
    } catch (x) { out.replaceChildren(errBox(x)); }
    busy(btn, false, 'Show backlinks');
  });
}
/* ---------------- free competitor comparison ---------------- */
const trancoCache = new Map();
function tranco(domain) {
  domain = cleanDomain(domain);
  if (!trancoCache.has(domain)) trancoCache.set(domain, fetch(ENDPOINT + '?mode=tranco&domain=' + encodeURIComponent(domain), { cache: 'no-store' }).then((r) => r.json()).catch(() => ({ error: 'network' })));
  return trancoCache.get(domain);
}
const trancoText = (t) => !t || t.error ? 'unavailable' : t.listed ? '#' + t.rank.toLocaleString('en') : 'not in top 1M';
/* ---------------- Domain overview (free, real sources) ---------------- */
function brandOf(host) {
  const l = cleanDomain(host).split('.');
  if (l.length < 2) return l[0];
  return l.length > 2 && l[l.length - 2].length <= 3 && l[l.length - 1].length === 2 ? l[l.length - 3] : l[l.length - 2];
}
async function suggestList(q) {
  try { const r = await (await fetch(ENDPOINT + '?mode=suggest&engine=google&hl=en&gl=us&q=' + encodeURIComponent(q), { cache: 'no-store' })).json(); return r.suggestions || []; } catch (e) { return []; }
}
function competitorsFrom(brand, list) {
  const stop = /\b(reddit|fees?|review|reviews|which is better|better|cheaper|comparison|price|app|wallet|2\d{3})\b.*$/;
  const out = new Map();
  for (const s of list) {
    const m = s.toLowerCase().match(/\bvs\.? (.+)$/); if (!m) continue;
    let n = m[1].replace(stop, '').replace(/\bvs\b.*$/, '').trim().split(' ').slice(0, 3).join(' ');
    if (!n || n === brand || n.startsWith(brand + ' ') || n.length < 2) continue;
    if (!out.has(n)) out.set(n, s);
  }
  return Array.from(out.entries()).map(([name, from]) => ({ name, from }));
}
const bucketText = (b) => { const n = +b; return n ? 'Top ' + n.toLocaleString('en') + ' worldwide' : b; };
function domainPanel(host) {
  const domain = cleanDomain(host), brand = brandOf(domain);
  const rankBox = h('div', { class: 'gt-cell' }, h('h3', { class: 'psi-h', text: 'Global rank' }), h('p', { class: 'seo-muted', text: 'Loading…' }));
  const radarBox = h('div', { class: 'gt-cell' }, h('h3', { class: 'psi-h', text: 'Category and rank by country' }), h('p', { class: 'seo-muted', text: 'Loading…' }));
  const brandBox = h('div', { class: 'gt-cell' }, h('h3', { class: 'psi-h', text: 'Where people search for "' + brand + '"' }), h('p', { class: 'seo-muted', text: 'Loading…' }));
  const compBox = h('div', { class: 'gt-cell' }, h('h3', { class: 'psi-h', text: 'Competitors people compare it with' }), h('p', { class: 'seo-muted', text: 'Loading…' }));
  const kwBox = h('div', { class: 'gt-cell' }, h('h3', { class: 'psi-h', text: 'What people search about "' + brand + '"' }), h('p', { class: 'seo-muted', text: 'Loading…' }));
  const setBody = (box, ...kids) => box.replaceChildren(box.firstChild, ...kids);

  tranco(domain).then((t) => {
    if (!t || t.error) return setBody(rankBox, h('p', { class: 'seo-muted', text: 'The Tranco ranking is not available right now.' }));
    if (!t.listed) return setBody(rankBox, h('p', { class: 'gt-big', text: 'Not in the top 1 million' }), h('p', { class: 'seo-muted', text: 'Tranco lists the 1 million most popular websites; smaller sites are not ranked.' }));
    const old = (t.history || [])[t.history.length - 1];
    const diff = old ? old.rank - t.rank : 0;
    setBody(rankBox, h('p', { class: 'gt-big', text: '#' + t.rank.toLocaleString('en') }),
      h('p', { class: diff > 0 ? 'seo-ok-line' : diff < 0 ? 'seo-warn-line' : 'seo-muted', text: old && old.date !== t.date ? (diff === 0 ? 'Same as on ' + old.date : (diff > 0 ? 'Up ' : 'Down ') + Math.abs(diff).toLocaleString('en') + ' places since ' + old.date) : '' }),
      h('p', { class: 'seo-muted', text: 'Tranco research ranking of ' + t.date + ', built from several traffic and DNS lists (lower is more popular).' }));
  });

  fetch(ENDPOINT + '?mode=radar&domain=' + encodeURIComponent(domain), { cache: 'no-store' }).then((r) => r.json()).catch(() => ({ error: 'network' })).then((d) => {
    if (d.error === 'not_configured') return setBody(radarBox, h('p', { class: 'seo-muted', text: 'Not available yet: this needs Cloudflare Radar to be connected to the checker.' }));
    if (d.error) return setBody(radarBox, h('p', { class: 'seo-muted', text: d.message || 'Cloudflare Radar is not available right now.' }));
    if (!d.listed) return setBody(radarBox, h('p', { class: 'seo-muted', text: 'Cloudflare Radar does not rank this domain yet (it ranks the most visited domains seen by its 1.1.1.1 resolver).' }),
      d.categories.length ? h('p', null, h('b', { text: 'Category: ' }), d.categories.join(', ')) : null);
    setBody(radarBox,
      h('p', null, h('b', { text: 'Worldwide: ' }), d.rank ? '#' + d.rank : d.bucket ? (d.bucket.startsWith('>') ? 'beyond the top ' + (+d.bucket.slice(1)).toLocaleString('en') : bucketText(d.bucket)) : 'not ranked'),
      d.categories.length ? h('p', null, h('b', { text: 'Category: ' }), d.categories.join(', ')) : null,
      d.locations.length ? h('ol', { class: 'gt-rel' }, d.locations.map((l) => h('li', null, h('b', { text: '#' + l.rank.toLocaleString('en') }), ' in ' + l.name)))
        : h('p', { class: 'seo-muted', text: 'Cloudflare publishes the category and the rank in each country only for the top 100 domains in the world, so they are not available for this one.' }),
      h('p', { class: 'seo-muted', text: 'Source: Cloudflare Radar domain ranking' + (d.date ? ', ' + d.date.slice(0, 10) : '') + '. Ranks are by number of visitors\' DNS lookups; "#5 in Kenya" means the 5th most popular domain there.' }));
  });

  trends({ mode: 'trends', kw: brand, geo: '' }).then((t) => {
    if (t.error) return setBody(brandBox, h('p', { class: 'seo-muted', text: t.message || 'Google Trends is not available right now.' }));
    if (!t.places.length) return setBody(brandBox, h('p', { class: 'seo-muted', text: 'Too few Google searches for "' + brand + '" for Google Trends to compare countries.' }));
    setBody(brandBox, barList(t.places.slice(0, 10), 'Google Trends: 100 = the country where this name takes the largest share of all searches'),
      h('p', { class: 'seo-muted', text: 'Google Trends, last 12 months, top 10 countries. 100 = the country where "' + brand + '" is the biggest share of all searches. This shows where the name is searched most, not visitor counts; a common word may also match other meanings.' }));
  });

  Promise.all([suggestList(brand + ' vs'), suggestList(brand + ' vs '), suggestList(brand + ' alternative'), suggestList(brand + ' ')]).then(([a, b, c, all]) => {
    const comps = competitorsFrom(brand, [...a, ...b, ...c]);
    const pick = (name) => {
      const mine = $('free-mine'), comp = $('free-comp'); if (!mine || !comp) return;
      mine.value = domain; comp.value = name.includes('.') ? name : name.replace(/\s+/g, '') + '.com';
      comp.focus(); comp.select(); comp.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    setBody(compBox, comps.length ? h('ul', { class: 'gt-chips' }, comps.slice(0, 10).map((c) => h('li', null,
      h('button', { type: 'button', class: 'gt-link', text: c.name, title: 'People search: "' + c.from + '". Click to compare their pages with yours.', onclick: () => pick(c.name) }))))
      : h('p', { class: 'seo-muted', text: 'Google has no "' + brand + ' vs …" searches yet, so no competitors could be found this way.' }),
      h('p', { class: 'seo-muted', text: 'From real Google searches in the United States such as "' + brand + ' vs …". Click one to fill in the competitor comparison below, check its address, then press Compare to see the topics they have pages for and you do not.' }));
    const rest = all.filter((s) => s.toLowerCase() !== brand);
    setBody(kwBox, rest.length ? h('ol', { class: 'gt-rel' }, rest.slice(0, 10).map((s) => h('li', { text: s }))) : h('p', { class: 'seo-muted', text: 'Google has no searches that start with "' + brand + '" yet.' }),
      h('p', { class: 'seo-muted', text: 'Google autocomplete for the United States. These are searches people type with the brand name.' }));
  });

  return h('div', { class: 'seo-card gt-card' },
    h('h2', { class: 'psi-h', text: 'Domain overview: ' + domain }),
    h('div', { class: 'gt-grid gt-grid-wide' }, rankBox, radarBox, brandBox, compBox, kwBox),
    h('details', { class: 'gt-howto' }, h('summary', { text: 'How to use this, and what free data cannot show' }),
      h('ul', null,
        h('li', { text: 'Countries: if the countries where people search for you, or rank you, are not the ones you sell to, write pages and ads for your real markets (prices, places, language).' }),
        h('li', { text: 'Competitors: compare with each one below. Every topic they have a page about and you do not is a keyword you can win with a better page.' }),
        h('li', { text: 'Brand searches: answer each common question (for example "' + brand + ' fees", "' + brand + ' login") on its own page, so Google sends those searches to you instead of to forums or competitors.' }),
        h('li', { text: 'Not shown: exact visitor numbers per country, the exact Google position of every keyword, and a competitor\'s full list of ranking keywords. Only the site owner\'s Google Search Console and Analytics have the real numbers; paid tools (Semrush, Ahrefs, Similarweb) sell estimates. We show only real data.' }))));
}

let freeCtl = null;
const freeForm = $('free-comp-form');
if (freeForm) freeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('free-comp-go'), out = $('free-comp-out');
  if (freeCtl) { freeCtl.abort(); return; }
  const mine = cleanDomain($('free-mine').value), comp = cleanDomain($('free-comp').value), max = +$('free-pages').value;
  if (!mine || !comp) { out.replaceChildren(errBox(new Error('Enter both websites.'))); return; }
  if (mine === comp) { out.replaceChildren(errBox(new Error('Enter two different websites.'))); return; }
  freeCtl = new AbortController(); btn.textContent = 'Stop'; btn.classList.add('is-stop');
  const line = h('p', { class: 'seo-muted' }); out.replaceChildren(line);
  const opts = Object.assign({}, DEFAULTS, { maxPages: max, maxDepth: 5, checkExternal: false, checkResources: false, checkInternalLinks: false });
  try {
    const mineMax = Math.min(500, max * 4);
    const reuse = report && cleanDomain(new URL(report.home).hostname) === mine && report.pages.size >= mineMax ? report : null;
    const yours = reuse || await crawl(mine, Object.assign({}, opts, { maxPages: mineMax, crawlSitemap: true, ignoreQuery: true }), (p) => { line.textContent = mine + ': ' + p.phase + ' (' + (p.pages || 0) + ' pages)…'; }, freeCtl.signal);
    const theirs = await crawl(comp, opts, (p) => { line.textContent = comp + ': ' + p.phase + ' (' + (p.pages || 0) + ' pages)…'; }, freeCtl.signal);
    if (yours.site.fatal || theirs.site.fatal) throw new Error((yours.site.fatal ? mine : comp) + ' could not be opened: ' + (yours.site.fatal || theirs.site.fatal).message);
    const [ty, tc] = await Promise.all([tranco(mine), tranco(comp)]);
    const cmp = compareTopics(Array.from(yours.pages.values()), Array.from(theirs.pages.values()));
    const count = (r) => Array.from(r.pages.values()).filter((p) => p.status === 200 && !p.noindex).length;
    const cmpRow = (label, a, b) => [label, a, b];
    out.replaceChildren(
      table(['', mine, comp], [
        cmpRow('Pages crawled', String(yours.pages.size), String(theirs.pages.size)),
        cmpRow('Technical SEO score (our audit)', String(yours.score), String(theirs.score)),
        cmpRow('Indexable pages found', String(count(yours)) + (yours.pages.size >= max ? '+' : ''), String(count(theirs)) + (theirs.pages.size >= max ? '+' : '')),
        cmpRow('Errors found', String(yours.issues.filter((i) => i.severity === 'error').reduce((s, i) => s + i.items.length, 0)), String(theirs.issues.filter((i) => i.severity === 'error').reduce((s, i) => s + i.items.length, 0))),
        cmpRow('Average server response', avg(Array.from(yours.pages.values()).map((p) => p.ttfb)) + ' ms', avg(Array.from(theirs.pages.values()).map((p) => p.ttfb)) + ' ms'),
        cmpRow('Popularity rank (Tranco top 1M)', trancoText(ty), trancoText(tc)),
      ], 'Side by side'),
      h('h3', { class: 'psi-h', text: cmp.gaps.length + ' topics ' + comp + ' has pages about and ' + mine + ' does not' }),
      cmp.gaps.length ? table(['Their page', 'Topic words'], cmp.gaps.slice(0, 150).map((g) => [extLink(g.url, g.title), g.words.slice(0, 8).join(', ')]), 'Content ideas: consider writing your own, better page on these topics')
        : h('p', { class: 'seo-ok-line', text: 'You already cover every topic we found on their crawled pages.' }),
      h('details', null, h('summary', { text: 'Topics you both cover (' + cmp.shared.length + ')' }),
        table(['Their page', 'Your closest page', 'Topic match'], cmp.shared.slice(0, 150).map((g) => [extLink(g.url, g.title), extLink(g.match, g.match.replace(/^https?:\/\/[^/]+/, '') || '/'), g.score + '%']))),
      h('p', { class: 'seo-muted', text: 'How this works: we crawled ' + yours.pages.size + ' pages of ' + mine + ' (including its sitemap) and ' + theirs.pages.size + ' pages of ' + comp + ', and compared the main words of each page title and H1. This is a page-topic comparison, not ranking or traffic data. Tranco ranks the most popular million websites from several traffic lists; "not in top 1M" means a smaller site.' }));
  } catch (x) { if (x.name !== 'AbortError') out.replaceChildren(errBox(x)); else line.textContent = 'Stopped.'; }
  freeCtl = null; btn.textContent = 'Compare websites'; btn.classList.remove('is-stop');
});

function hostMatchesUi(host, dom) { host = String(host || '').replace(/^www\./, ''); return host === dom || host.endsWith('.' + dom); }

window.SEOCheckerUI = { get report() { return report; }, get keywords() { return kwData; } };

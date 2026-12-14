/* SocialTush SEO checker: page UI. All text from crawled sites is inserted with textContent, never as HTML. */
import { crawl, DEFAULTS, SEV, linkState, kindLabel, pagesCsv, linksCsv, issuesCsv, issuesPerUrl, normalizeStart } from './seo-audit.js?v=2';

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

const qp = new URLSearchParams(location.search).get('url');
if (qp) input.value = qp;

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
    out.append(h('div', { class: 'seo-card seo-fatal' }, h('h2', { text: 'The website could not be opened' }), h('p', { text: rep.site.fatal.message }), h('p', { class: 'seo-muted', text: rep.start })));
    return;
  }
  const pages = Array.from(rep.pages.values());
  const okPages = pages.filter((p) => p.status === 200 && !p.redirected && p.title !== undefined);
  const counts = { error: 0, warning: 0, notice: 0 };
  rep.issues.forEach((it) => { counts[it.severity] += it.items.length || 1; });
  const links = Array.from(rep.links.values());
  const broken = links.filter((L) => { const p = rep.pages.get(L.url); return p ? (p.error || p.status >= 400) : linkState(L) === 'broken'; });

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
      stat('Blocked by robots', String(rep.robotsBlocked.size))));
  out.append(head);

  // export bar
  const host = new URL(rep.home).hostname.replace(/[^a-z0-9.-]/gi, '_');
  out.append(h('div', { class: 'seo-export' },
    h('span', { text: 'Download:' }),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(issuesCsv(rep), 'seo-issues-' + host + '.csv') }, 'Issues (CSV)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(pagesCsv(rep), 'seo-pages-' + host + '.csv') }, 'Pages (CSV)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download(linksCsv(rep), 'all-urls-' + host + '.csv') }, 'All URLs (CSV)'),
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: (e) => copyUrls(rep, e.currentTarget) }, 'Copy page URLs')));

  // tabs
  const tabs = [['Issues to fix', () => issuesView(rep)], ['Site settings', () => siteView(rep)], ['Pages', () => pagesView(rep)], ['All URLs', () => linksView(rep)]];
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
  const body = h('div', { class: 'seo-issue-b' },
    h('p', null, h('strong', { text: 'Why it matters: ' }), it.why),
    h('div', { class: 'seo-fix' }, h('strong', { text: 'How to fix: ' }), h('span', { class: 'seo-pre', text: it.fix })));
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
function download(text, name) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function copyUrls(rep, b) {
  const urls = Array.from(rep.links.values()).filter((L) => L.kind === 'page').map((L) => L.url).join('\n');
  try { await navigator.clipboard.writeText(urls); b.textContent = 'Copied!'; } catch (e) { b.textContent = 'Copy failed'; }
  setTimeout(() => { b.textContent = 'Copy page URLs'; }, 2000);
}

window.SEOCheckerUI = { get report() { return report; } };

/**
 * SocialTush SEO checker: printable report.
 * Builds a self-contained, branded HTML report from an audit. It opens in a new tab and the browser's
 * "Save as PDF" turns it into a PDF, which keeps every language and symbol intact (the built-in PDF fonts
 * only cover basic Latin). Text from the audited site is escaped, and the page runs no code except print.
 */
const SEV_ORDER = { error: 0, warning: 1, notice: 2 };
const SEV_NAME = { error: 'Error', warning: 'Warning', notice: 'Notice' };
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (v, n) => { const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const LOGO = 'https://socialtush.com/assets/images/400_640c7883f383c.png';

export function reportHtml(rep, { maxPerIssue = 25, maxPages = 150 } = {}) {
  const host = new URL(rep.home).hostname;
  const pages = Array.from(rep.pages.values());
  const ok = pages.filter((p) => p.status === 200 && !p.redirected && p.title !== undefined);
  const counts = { error: 0, warning: 0, notice: 0 };
  rep.issues.forEach((it) => { counts[it.severity] += it.items.length || 1; });
  const issues = rep.issues.slice().sort((a, b) => (SEV_ORDER[a.severity] - SEV_ORDER[b.severity]) || (b.items.length - a.items.length));
  const grade = rep.score >= 80 ? 'good' : rep.score >= 50 ? 'mid' : 'bad';
  const when = new Date(rep.finishedAt || Date.now());
  const ttfb = ok.map((p) => p.ttfb).filter((x) => typeof x === 'number');
  const avg = ttfb.length ? Math.round(ttfb.reduce((a, b) => a + b, 0) / ttfb.length) : '–';

  const summaryRows = issues.map((it, i) => `<tr><td>${i + 1}</td><td><span class="sev ${it.severity}">${SEV_NAME[it.severity]}</span></td><td>${esc(it.title)}</td><td>${esc(it.category)}</td><td class="n">${it.items.length || 'site'}</td></tr>`).join('');

  const details = issues.map((it, i) => {
    const items = it.items.slice(0, maxPerIssue).map((x) => `<li><span class="url">${esc(cut(x.url, 160))}</span>${x.detail ? `<span class="det">${esc(cut(x.detail, 220))}</span>` : ''}</li>`).join('');
    const more = it.items.length > maxPerIssue ? `<p class="more">…and ${it.items.length - maxPerIssue} more. The full list is in the CSV and fix-list downloads.</p>` : '';
    return `<section class="issue"><h3><span class="sev ${it.severity}">${SEV_NAME[it.severity]}</span> ${i + 1}. ${esc(it.title)}</h3>
<p><b>Why it matters:</b> ${esc(it.why)}</p>
<p class="fix"><b>How to fix:</b> ${esc(it.fix).replace(/\n/g, '<br>')}</p>
${items ? `<ul class="items">${items}</ul>` : ''}${more}</section>`;
  }).join('\n');

  const pageRows = ok.slice(0, maxPages).map((p) => `<tr><td class="url">${esc(cut(p.url, 90))}</td><td>${esc(cut(p.title || '(missing)', 70))}</td><td class="n">${p.title ? p.title.length : 0}</td><td class="n">${p.description ? p.description.length : 0}</td><td class="n">${p.words != null ? p.words : ''}</td><td class="n">${p.noindex ? 'noindex' : 'yes'}</td></tr>`).join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>SEO report: ${esc(host)} (${when.toISOString().slice(0, 10)})</title>
<style>
@page { size: A4; margin: 14mm 12mm 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 13px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif; color: #14201f; background: #eef3f1; }
.page { max-width: 860px; margin: 0 auto; background: #fff; padding: 28px 34px 40px; }
.bar { position: sticky; top: 0; z-index: 2; background: #053f3e; color: #fff; padding: 10px 16px; display: flex; gap: 12px; align-items: center; justify-content: center; flex-wrap: wrap; }
.bar button { font: inherit; font-weight: 700; background: #f9d51c; color: #14201f; border: 0; border-radius: 999px; padding: 8px 18px; cursor: pointer; }
.bar span { font-size: 12px; opacity: .85; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0b7f7c; padding-bottom: 12px; margin-bottom: 18px; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 18px; color: #053f3e; }
.brand img { width: 34px; height: 34px; }
.meta { text-align: right; font-size: 12px; color: #5b6b6a; }
h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 26px 0 10px; color: #053f3e; border-bottom: 1px solid #e2ebe8; padding-bottom: 4px; }
h3 { font-size: 14px; margin: 0 0 6px; }
.top { display: flex; gap: 22px; align-items: center; }
.score { width: 112px; height: 112px; border-radius: 50%; display: grid; place-items: center; text-align: center; border: 8px solid; flex: none; }
.score b { font-size: 34px; line-height: 1; display: block; } .score span { font-size: 11px; color: #5b6b6a; }
.score.good { border-color: #1f9d55; } .score.mid { border-color: #e0a100; } .score.bad { border-color: #d93025; }
.counts { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0 0; padding: 0; list-style: none; }
.counts li { padding: 3px 10px; border-radius: 999px; font-weight: 700; font-size: 12px; }
.c-error { background: #fdecea; color: #a1241b; } .c-warning { background: #fff4d6; color: #7a5600; } .c-notice { background: #eef2f1; color: #3d4b4a; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 16px; }
.stats div { border: 1px solid #e2ebe8; border-radius: 10px; padding: 8px 10px; } .stats b { display: block; font-size: 17px; } .stats span { font-size: 11px; color: #5b6b6a; }
table { width: 100%; border-collapse: collapse; font-size: 12px; } th { text-align: left; background: #f3f7f6; padding: 6px 8px; } td { padding: 5px 8px; border-top: 1px solid #e2ebe8; vertical-align: top; }
td.n, th.n { text-align: right; white-space: nowrap; } .url { overflow-wrap: anywhere; word-break: break-word; }
.sev { display: inline-block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; padding: 1px 7px; border-radius: 999px; vertical-align: 1px; }
.sev.error { background: #d93025; color: #fff; } .sev.warning { background: #e0a100; color: #fff; } .sev.notice { background: #6a7877; color: #fff; }
.issue { border: 1px solid #e2ebe8; border-radius: 10px; padding: 12px 14px; margin: 0 0 10px; break-inside: avoid-page; }
.issue p { margin: 4px 0; } .fix { background: #eaf5f1; border-radius: 8px; padding: 6px 9px; }
.items { margin: 8px 0 0; padding-left: 18px; font-size: 11.5px; } .items li { margin: 2px 0; } .det { display: block; color: #5b6b6a; overflow-wrap: anywhere; }
.more, .note { font-size: 11.5px; color: #5b6b6a; }
footer { margin-top: 28px; padding-top: 10px; border-top: 1px solid #e2ebe8; font-size: 11px; color: #5b6b6a; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
@media print { body { background: #fff; } .bar { display: none; } .page { padding: 0; max-width: none; } h2 { break-after: avoid-page; } tr { break-inside: avoid; } }
@media (max-width: 640px) { .page { padding: 18px; } .stats { grid-template-columns: repeat(2, 1fr); } .top { flex-direction: column; align-items: flex-start; } header { flex-direction: column; align-items: flex-start; gap: 6px; } .meta { text-align: left; } }
</style></head>
<body>
<div class="bar"><button type="button" onclick="window.print()">Save as PDF / Print</button><span>In the print window, choose “Save as PDF” as the printer.</span></div>
<div class="page">
<header><div class="brand"><img src="${LOGO}" alt="">SocialTush</div><div class="meta">Website SEO report<br>${esc(when.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }))}</div></header>
<div class="top">
  <div class="score ${grade}"><div><b>${rep.score}</b><span>SEO score</span></div></div>
  <div><h1>${esc(host)}</h1><div class="note">Audited ${esc(rep.home)} · ${ok.length} pages · ${rep.seconds} s</div>
  <ul class="counts"><li class="c-error">${counts.error} errors</li><li class="c-warning">${counts.warning} warnings</li><li class="c-notice">${counts.notice} notices</li></ul>
  ${rep.stopped ? `<p class="note">Partial results: ${esc(rep.stopReason)}</p>` : ''}${rep.notCrawled ? `<p class="note">${rep.notCrawled} more page(s) were found but not crawled (page limit ${rep.options.maxPages}).</p>` : ''}</div>
</div>
<div class="stats">
  <div><b>${ok.length} / ${pages.length}</b><span>Pages crawled</span></div>
  <div><b>${rep.links.size}</b><span>URLs found</span></div>
  <div><b>${avg} ms</b><span>Avg. response</span></div>
  <div><b>${rep.sitemapUrls.size}</b><span>Sitemap URLs</span></div>
</div>
<h2>Issues at a glance</h2>
${issues.length ? `<table><thead><tr><th>#</th><th>Severity</th><th>Issue</th><th>Area</th><th class="n">Affected</th></tr></thead><tbody>${summaryRows}</tbody></table>` : '<p>No issues found. Well done.</p>'}
${issues.length ? `<h2>What to fix, and how</h2>${details}` : ''}
<h2>Pages</h2>
${pageRows ? `<table><thead><tr><th>URL</th><th>Title</th><th class="n">Title chars</th><th class="n">Desc. chars</th><th class="n">Words</th><th class="n">Indexable</th></tr></thead><tbody>${pageRows}</tbody></table>${ok.length > maxPages ? `<p class="more">Showing ${maxPages} of ${ok.length} pages.</p>` : ''}` : '<p>No pages answered with HTML.</p>'}
<h2>How this report was made</h2>
<p class="note">The SocialTush SEO Checker crawled the site like a search engine, following links and the XML sitemap and obeying robots.txt, from a server in India. It checked every page's status, titles, descriptions, headings, canonicals, indexing rules, links, images and security headers. The score starts at 100 and drops for each problem, weighted by how serious it is and how many pages it affects. Results reflect the site at the time of the audit.</p>
<footer><span>Free SEO tools: socialtush.com/seo-tools</span><span>Need help fixing this? support@socialtush.com</span></footer>
</div>
</body></html>`;
}

/** Opens the report in a new tab. Call from a click handler so pop-up blockers allow it. */
export function openReport(rep) {
  const url = URL.createObjectURL(new Blob([reportHtml(rep)], { type: 'text/html;charset=utf-8' }));
  const w = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  if (!w) { const a = document.createElement('a'); a.href = url; a.download = 'seo-report-' + new URL(rep.home).hostname + '.html'; document.body.append(a); a.click(); a.remove(); }
}

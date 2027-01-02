/* SocialTush free SEO tools: one module renders whichever tool the page names in <div id="tool-root" data-tool="…">.
   Pages are downloaded through the SocialTush fetcher (public addresses only, rate-limited); text tools run in the browser. */
import * as C from './seo-tools-core.js?v=3';
import { remote, crawl, normalizeStart, ENDPOINT, serverFetch } from './seo-audit.js?v=10';
import { h } from './seo-dom.js?v=1';
import { psiResult, psiError, psiLoading, rankGuide, runPsi } from './seo-perf.js?v=3';

const root = document.getElementById('tool-root');
const TOOL = root && root.dataset.tool;

/* ============================================================ shared helpers */
const sevIcon = { error: '✕', warning: '!', notice: 'i', good: '✓' };
function issues(list, empty = 'No problems found.') {
  if (!list.length) return h('p', { class: 'stt-ok', text: '✓ ' + empty });
  const order = { error: 0, warning: 1, notice: 2, good: 3 };
  return h('ul', { class: 'stt-issues' }, list.slice().sort((a, b) => order[a.sev] - order[b.sev]).map((x) =>
    h('li', { class: 'sev-' + x.sev }, h('span', { class: 'stt-sev', 'aria-label': x.sev, text: sevIcon[x.sev] || '•' }),
      h('div', null, h('span', { text: x.msg }), x.where ? h('small', { class: 'stt-where', text: x.where }) : null))));
}
function card(title, ...kids) { return h('section', { class: 'stt-card' }, title ? h('h2', { class: 'stt-h', text: title }) : null, ...kids); }
function table(head, rows, cls = '') {
  return h('div', { class: 'stt-table-wrap' }, h('table', { class: 'stt-table ' + cls },
    h('thead', null, h('tr', null, head.map((x) => h('th', { scope: 'col', text: x })))),
    h('tbody', null, rows.map((r) => h('tr', null, r.map((c) => h('td', null, c)))))));
}
function stat(label, value, sev) { return h('div', { class: 'stt-stat' + (sev ? ' sev-' + sev : '') }, h('span', { class: 'stt-stat-v', text: String(value) }), h('span', { class: 'stt-stat-l', text: label })); }
function stats(...s) { return h('div', { class: 'stt-stats' }, s); }
function link(u, text) { return /^https?:\/\//i.test(String(u || '')) ? h('a', { href: u, target: '_blank', rel: 'noopener nofollow', class: 'stt-url', text: text || u }) : h('span', { class: 'stt-url', text: text || String(u || '') }); }
function code(t) { return h('code', { text: t }); }
function statusBadge(s, err) {
  if (err) return h('span', { class: 'stt-badge sev-error', text: err });
  const cls = !s ? 'error' : s < 300 ? 'good' : s < 400 ? 'warning' : 'error';
  return h('span', { class: 'stt-badge sev-' + cls, text: String(s || '—') });
}
function download(name, text, mime) {
  if (GENERATED) ran(firstLine(), { el: null, text });
  const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const csv = (rows) => '\uFEFF' + rows.map((r) => r.map((c) => { const s = String(c == null ? '' : c); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
function actions(...btns) { return h('div', { class: 'stt-actions' }, btns); }
const GENERATED = ['keyword-combinations', 'utm', 'schema-generator'].includes(TOOL); // these have no "run": taking the result away is the use
const firstLine = () => { const f = root.querySelector('textarea:not([readonly])'); return f ? f.value.trim().split('\n')[0] : ''; };
function btn(text, onclick, cls = 'btn btn-ghost') {
  if (!/btn-primary/.test(cls) || /^Download/.test(text)) return h('button', { type: 'button', class: cls, text, onclick });
  return h('button', { type: 'button', class: cls, text, onclick: async (e) => { const before = out.firstChild; await onclick(e); if (out.firstChild && out.firstChild !== before && !out.querySelector(':scope > .stt-err, :scope > .stt-alert, :scope > .stt-busy')) ran(firstLine()); } });
}
function copyBtn(getText, label = 'Copy') {
  const b = btn(label, async () => { if (GENERATED) ran(firstLine() || getText().split('\n')[0], { el: null, text: getText() }); try { await navigator.clipboard.writeText(getText()); b.textContent = 'Copied'; } catch (e) { b.textContent = 'Select and press Ctrl+C'; } setTimeout(() => { b.textContent = label; }, 1800); });
  return b;
}
const out = h('div', { class: 'stt-out', 'aria-live': 'polite' });
out.replaceChildren = (...kids) => Element.prototype.replaceChildren.apply(out, kids.flat().filter((k) => k != null && k !== false));
const ran = (label, extra) => document.dispatchEvent(new CustomEvent('st-ran', { detail: { label, el: out, ...extra } })); // logged-in customers keep the result (st-track.js)
function busy(msg) { out.replaceChildren(h('div', { class: 'stt-busy' }, h('div', { class: 'stt-spin', 'aria-hidden': 'true' }), h('p', { text: msg }))); }
function fail(e) { out.replaceChildren(h('div', { class: 'stt-alert', role: 'alert' }, h('b', { text: 'Could not finish' }), h('p', { text: (e && e.message) || String(e) }))); }
async function pool(items, n, fn, onEach) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { await fn(items[k], k); } catch (e) { /* recorded by fn */ } done++; if (onEach) onEach(done, items.length); }
  }));
}
function absUrl(href, base) { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? u.href : null; } catch (e) { return null; } }
function normInput(v) { return normalizeStart(v); } // throws a friendly Error

/** Downloads a page through the fetcher and parses it. Throws on network/DNS/blocked errors. */
async function getPage(url, { allowNonHtml = false } = {}) {
  const d = await remote(url, 'page', null, 2);
  if (d.error) throw new Error(d.message || 'The page could not be opened.');
  if (d.status >= 400) throw new Error('The page answered HTTP ' + d.status + (d.status === 403 ? ' (access denied; a firewall may be blocking automated checks)' : '') + '.');
  if (!allowNonHtml && !/html/.test(d.contentType || '')) throw new Error('That address is not an HTML page (' + (d.contentType || 'unknown type') + ').');
  const doc = d.body != null ? new DOMParser().parseFromString(d.body, /xml/.test(d.contentType) && !/html/.test(d.contentType) ? 'application/xml' : 'text/html') : null;
  return { d, doc, base: d.finalUrl || url };
}
function meta(doc, base) {
  const q = (s) => doc.querySelector(s);
  const all = (s) => Array.from(doc.querySelectorAll(s));
  const prop = (p) => { const e = q('meta[property="' + p + '" i]') || q('meta[name="' + p + '" i]'); return e ? (e.getAttribute('content') || '').trim() : ''; };
  return {
    titles: all('head title, title').map((t) => t.textContent.replace(/\s+/g, ' ').trim()).filter((x, i, a) => a.indexOf(x) === i || true),
    title: (q('title') ? q('title').textContent.replace(/\s+/g, ' ').trim() : ''),
    descriptions: all('meta[name="description" i]').map((m) => (m.getAttribute('content') || '').replace(/\s+/g, ' ').trim()),
    robots: all('meta[name="robots" i], meta[name="googlebot" i]').map((m) => (m.getAttribute('content') || '').toLowerCase()).join(', '),
    viewport: q('meta[name="viewport" i]') ? q('meta[name="viewport" i]').getAttribute('content') || '' : null,
    lang: doc.documentElement.getAttribute('lang') || '',
    canonicals: all('link[rel~="canonical" i]').map((l) => ({ href: absUrl(l.getAttribute('href') || '', base) || l.getAttribute('href'), inBody: !!l.closest('body') })),
    prop
  };
}
function mainText(doc) {
  const body = doc.body ? doc.body.cloneNode(true) : doc.createElement('body');
  body.querySelectorAll('script,style,noscript,svg,template,iframe,nav,header,footer,aside,form,[hidden],[aria-hidden="true"]').forEach((e) => e.remove());
  const main = body.querySelector('main, article, [role="main"]');
  const pick = main && C.words(main.textContent).length > 150 ? main : body;
  pick.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th,div,br,blockquote').forEach((e) => e.append(doc.createTextNode('. ')));
  return pick.textContent.replace(/\s*\.\s*(\.\s*)+/g, '. ').replace(/\s+/g, ' ').replace(/(^[.\s]+)/, '').trim();
}
function linkHeader(headers) {
  const v = (headers && (headers.link || headers.Link)) || '';
  return v.split(/,(?=\s*<)/).map((p) => { const m = /<([^>]+)>\s*;(.*)/.exec(p.trim()); if (!m) return null; const o = { href: m[1] }; m[2].replace(/(\w+)\s*=\s*"?([^";]+)"?/g, (_, k, val) => { o[k.toLowerCase()] = val; }); return o; }).filter(Boolean);
}
/** Measures an image's real pixel size by loading it in this browser (the image is requested from its own server). */
function measureImage(src, ms = 10000) {
  return new Promise((res) => {
    const im = new Image(); let done = false;
    const end = (v) => { if (!done) { done = true; res(v); } };
    im.onload = () => end({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => end(null);
    im.referrerPolicy = 'no-referrer'; im.src = src; setTimeout(() => end(null), ms);
  });
}

/* ---------- input widgets ---------- */
function urlForm({ placeholder = 'example.com', button = 'Check', extra = [], value = '', label = 'Website address' }, onRun) {
  const id = 'stt-url-' + TOOL;
  const input = h('input', { id, type: 'text', inputmode: 'url', autocomplete: 'url', placeholder, required: true, value, spellcheck: 'false' });
  const go = h('button', { type: 'submit', class: 'btn btn-primary', text: button });
  const err = h('p', { class: 'stt-err', role: 'alert' });
  const f = h('form', { class: 'stt-form', novalidate: true }, h('label', { for: id, class: 'stt-label', text: label }), h('div', { class: 'stt-row' }, input, go), ...extra, err);
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    let u; try { u = normInput(input.value); } catch (x) { err.textContent = x.message; input.focus(); return; }
    go.disabled = true;
    const path = '/' + location.pathname.split('/').pop().replace(/\.html$/, '') + '?url=' + encodeURIComponent(input.value.trim());
    try { await onRun(u, input.value.trim()); ran(input.value.trim(), { path, el: TOOL === 'robots' || TOOL === 'meta-tags' ? root : out }); } catch (x) { fail(x); ran(input.value.trim(), { path, status: 'failed' }); } finally { go.disabled = false; }
  });
  const qp = new URLSearchParams(location.search).get('url');
  if (qp) { input.value = qp.slice(0, 2048); setTimeout(() => f.requestSubmit(), 0); }
  return f;
}
function textOrUrl({ textLabel = 'Paste text', urlLabel = 'Or check a web page', min = 1 } = {}, onRun) {
  const ta = h('textarea', { id: 'stt-text', rows: 9, placeholder: 'Paste or type your text here…', spellcheck: 'true' });
  const url = h('input', { id: 'stt-u', type: 'text', inputmode: 'url', placeholder: 'https://example.com/page', spellcheck: 'false' });
  const err = h('p', { class: 'stt-err', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'btn btn-primary', text: 'Analyse' });
  const f = h('form', { class: 'stt-form', novalidate: true },
    h('label', { for: 'stt-text', class: 'stt-label', text: textLabel }), ta,
    h('label', { for: 'stt-u', class: 'stt-label', text: urlLabel }), h('div', { class: 'stt-row' }, url, go), err);
  f.extra = (el) => { f.insertBefore(el, err); return f; };
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = ''; go.disabled = true;
    try {
      if (url.value.trim()) {
        const u = normInput(url.value);
        busy('Downloading ' + u + '…');
        const { doc, base } = await getPage(u);
        const text = mainText(doc);
        if (C.words(text).length < min) throw new Error('The page has almost no readable text (it may be built with JavaScript).');
        ta.value = text.slice(0, 200000);
        await onRun(text, { url: base, doc }); ran(u);
      } else {
        if (C.words(ta.value).length < min) { err.textContent = 'Enter some text or a web address.'; ta.focus(); return; }
        await onRun(ta.value, {}); ran(ta.value.trim().slice(0, 80));
      }
    } catch (x) { fail(x); } finally { go.disabled = false; }
  });
  return f;
}
function limitNote(t) { return h('p', { class: 'stt-limit', text: t }); }

/* ============================================================ tools */
const TOOLS = {};

/* ---- 2/3/4 Meta title + description + SERP preview ---- */
TOOLS['meta-tags'] = () => {
  const tIn = h('input', { id: 'stt-title', type: 'text', maxlength: 300 });
  const dIn = h('textarea', { id: 'stt-desc', rows: 3, maxlength: 600 });
  const uIn = h('input', { id: 'stt-purl', type: 'text', value: 'https://example.com/page' });
  const preview = h('div');
  const draw = () => {
    const fit = C.snippetFit(tIn.value, dIn.value);
    let host = 'example.com', crumbs = '';
    try { const u = new URL(uIn.value); host = u.hostname.replace(/^www\./, ''); crumbs = u.pathname.split('/').filter(Boolean).slice(0, 3).join(' › '); } catch (e) { /* keep */ }
    const serp = (mobile) => h('div', { class: 'stt-serp' + (mobile ? ' mobile' : '') },
      h('div', { class: 'stt-serp-site' }, h('span', { class: 'stt-serp-fav', 'aria-hidden': 'true', text: host.charAt(0).toUpperCase() }), h('div', null, h('div', { class: 'stt-serp-name', text: host }), h('div', { class: 'stt-serp-url', text: 'https://' + host + (crumbs ? ' › ' + crumbs : '') }))),
      h('div', { class: 'stt-serp-title', text: fit.title.shown || 'Your page title' }),
      h('div', { class: 'stt-serp-desc', text: fit.description.shown || 'Google will write its own snippet from the page text when there is no description.' }));
    const meter = (lbl, f) => h('div', { class: 'stt-meter' }, h('div', { class: 'stt-meter-top' }, h('b', { text: lbl }), h('span', { text: f.unit === 'px' ? f.chars + ' characters · ≈' + f.px + ' of ' + f.max + ' px' : f.chars + ' of about ' + f.max + ' characters' })),
      h('div', { class: 'stt-meter-bar' + (f.fits ? '' : ' over') }, h('i', { style: 'width:' + Math.min(100, (f.unit === 'px' ? f.px : f.chars) / f.max * 100).toFixed(0) + '%' })));
    preview.replaceChildren(
      h('h3', { class: 'stt-h3', text: 'Desktop result' }), serp(false), h('h3', { class: 'stt-h3', text: 'Mobile result' }), serp(true),
      meter('Title', fit.title), issues(C.titleAdvice(tIn.value)), meter('Description', fit.description), issues(C.descriptionAdvice(dIn.value)),
      h('p', { class: 'stt-limit', text: 'Title width is estimated in pixels (Arial 20 px, about 600 px shown). Descriptions are cut at about 155–160 characters on desktop. Google may also rewrite titles and snippets.' }));
  };
  [tIn, dIn, uIn].forEach((x) => x.addEventListener('input', draw));
  const editor = card('Edit and preview', h('label', { for: 'stt-title', class: 'stt-label', text: 'Title' }), tIn,
    h('label', { for: 'stt-desc', class: 'stt-label', text: 'Meta description' }), dIn,
    h('label', { for: 'stt-purl', class: 'stt-label', text: 'Page address (for the green URL line)' }), uIn, preview);
  const found = h('div');
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Fetch title & description', label: 'Load a live page (optional)' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { d, doc, base } = await getPage(u);
    const m = meta(doc, base);
    const list = [];
    if (m.titles.length > 1) list.push({ sev: 'warning', msg: 'The page has ' + m.titles.length + ' <title> tags. Keep exactly one.' });
    if (m.descriptions.length > 1) list.push({ sev: 'warning', msg: 'The page has ' + m.descriptions.length + ' meta descriptions. Google uses one; remove the extras.' });
    if (/noindex|none/.test(m.robots + ' ' + (d.headers['x-robots-tag'] || ''))) list.push({ sev: 'error', msg: 'The page is set to noindex, so it will not appear in Google at all.' });
    tIn.value = m.title; dIn.value = m.descriptions[0] || ''; uIn.value = base; draw();
    found.replaceChildren(card('What the page has now', table(['Tag', 'Value'], [['URL', link(base)], ['Title', m.title || '(none)'], ['Meta description', m.descriptions[0] || '(none)'], ['Robots', m.robots || '(not set: indexable)'], ['Canonical', m.canonicals[0] ? m.canonicals[0].href : '(none)']]), issues(list, 'One title and one description, and the page is indexable.')));
    out.replaceChildren();
  }), found, out, editor);
  tIn.value = 'Free Meta Title & Description Checker | SERP Preview'; dIn.value = 'See how your page looks in Google before you publish. Check title and description length in characters and pixels, with desktop and mobile previews.'; draw();
};

/* ---- 5 Keyword density ---- */
TOOLS['keyword-density'] = () => {
  const focus = h('input', { id: 'stt-focus', type: 'text', placeholder: 'e.g. running shoes' });
  const stop = h('input', { id: 'stt-stop', type: 'checkbox', checked: true });
  const f = textOrUrl({ min: 20 }, (text) => {
    const r = C.keywordDensity(text, { skipStop: stop.checked, focus: focus.value, minCount: 2, limit: 30 });
    const tbl = (n) => r.phrases[n].length ? table(['Phrase', 'Times', 'Density'], r.phrases[n].map((x) => [x.phrase, String(x.count), h('span', { class: 'stt-bar-cell' }, h('i', { style: 'width:' + Math.min(100, x.pct * 10) + '%' }), x.pct + '%')])) : h('p', { class: 'stt-muted', text: 'No phrase appears twice.' });
    const fs = r.focus;
    out.replaceChildren(
      stats(stat('Words', r.total), stat('Unique words', r.unique), fs ? stat('"' + fs.phrase + '"', fs.count + '× · ' + fs.pct + '%', fs.count === 0 ? 'error' : fs.pct > 3 ? 'warning' : 'good') : null),
      fs ? issues([fs.count === 0 ? { sev: 'error', msg: 'The focus keyword does not appear in the text.' } : fs.pct > 3 ? { sev: 'warning', msg: 'The focus keyword makes up ' + fs.pct + '% of the words. There is no ideal density, but above about 3% text usually reads as stuffed. Use synonyms and related terms.' } : { sev: 'good', msg: 'The focus keyword appears ' + fs.count + ' time(s), ' + fs.pct + '% of the words.' }]) : null,
      card('Single words', tbl(1)), card('Two-word phrases', tbl(2)), card('Three-word phrases', tbl(3)),
      actions(btn('Download CSV', () => download('keyword-density.csv', csv([['Phrase', 'Words', 'Times', 'Density %'], ...[1, 2, 3].flatMap((n) => r.phrases[n].map((x) => [x.phrase, n, x.count, x.pct]))]), 'text/csv'))));
  });
  f.extra(h('div', { class: 'stt-opts' }, h('label', { for: 'stt-focus', class: 'stt-label', text: 'Focus keyword (optional)' }), focus,
    h('label', { class: 'stt-check' }, stop, ' Ignore common words (the, and, of…)')));
  root.append(f, out);
};

/* ---- 6 Keyword combinations ---- */
TOOLS['keyword-combinations'] = () => {
  const lists = [1, 2, 3].map((i) => h('textarea', { id: 'stt-l' + i, rows: 6, placeholder: ['buy\ncheap\nbest', 'running shoes\ntrainers', 'nairobi\nonline'][i - 1] }));
  const sep = h('select', { id: 'stt-sep' }, [[' ', 'Space'], ['', 'No space'], ['-', 'Hyphen'], ['+', 'Plus']].map(([v, t]) => h('option', { value: v, text: t })));
  const match = h('select', { id: 'stt-match' }, [['broad', 'Broad (plain)'], ['phrase', '"Phrase" match'], ['exact', '[Exact] match']].map(([v, t]) => h('option', { value: v, text: t })));
  const res = h('textarea', { id: 'stt-res', rows: 10, readonly: true, 'aria-label': 'Generated keywords' });
  const info = h('p', { class: 'stt-muted' });
  const run = () => {
    const r = C.combineKeywords(lists.map((l) => l.value), { separator: sep.value, match: match.value, max: 20000 });
    res.value = r.items.join('\n');
    info.textContent = r.items.length ? r.items.length.toLocaleString() + ' keywords' + (r.truncated ? ' (first 20,000 of ' + r.total.toLocaleString() + ')' : '') : 'Type one keyword per line in at least one list.';
  };
  lists.concat([sep, match]).forEach((x) => x.addEventListener('input', run));
  root.append(card(null,
    h('div', { class: 'stt-cols3' }, lists.map((l, i) => h('div', null, h('label', { for: l.id, class: 'stt-label', text: 'List ' + (i + 1) + (i ? ' (optional)' : '') }), l))),
    h('div', { class: 'stt-opts' }, h('label', { for: 'stt-sep', class: 'stt-label', text: 'Join with' }), sep, h('label', { for: 'stt-match', class: 'stt-label', text: 'Match type' }), match),
    h('label', { for: 'stt-res', class: 'stt-label', text: 'Combinations' }), res, info,
    actions(copyBtn(() => res.value), btn('Download CSV', () => download('keyword-combinations.csv', csv([['Keyword'], ...res.value.split('\n').filter(Boolean).map((x) => [x])]), 'text/csv')))));
  lists[0].value = 'buy\ncheap\nbest'; lists[1].value = 'running shoes\ntrainers'; lists[2].value = 'nairobi\nonline'; run();
};

/* ---- 7 Keyword clustering ---- */
TOOLS['keyword-clustering'] = () => {
  const ta = h('textarea', { id: 'stt-kws', rows: 10, placeholder: 'One keyword per line (up to 2,000)' });
  const thr = h('select', { id: 'stt-thr' }, [['0.34', 'Loose (bigger groups)'], ['0.5', 'Balanced'], ['0.67', 'Strict (smaller groups)']].map(([v, t]) => h('option', { value: v, text: t, selected: v === '0.5' ? true : null })));
  const go = btn('Group keywords', () => {
    const list = ta.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (list.length < 2) { out.replaceChildren(h('p', { class: 'stt-err', text: 'Enter at least two keywords, one per line.' })); return; }
    if (list.length > 2000) { out.replaceChildren(h('p', { class: 'stt-err', text: 'Up to 2,000 keywords at a time (you entered ' + list.length + ').' })); return; }
    const cl = C.clusterKeywords(list, { threshold: +thr.value });
    out.replaceChildren(stats(stat('Keywords', new Set(list.map((x) => x.toLowerCase())).size), stat('Groups', cl.length), stat('Single-keyword groups', cl.filter((c) => c.size === 1).length)),
      h('div', { class: 'stt-clusters' }, cl.map((c) => h('div', { class: 'stt-cluster' }, h('h3', null, c.name, h('span', { class: 'stt-count', text: String(c.size) })), h('ul', null, c.keywords.map((k) => h('li', { text: k })))))),
      actions(btn('Download CSV', () => download('keyword-clusters.csv', csv([['Group', 'Keyword'], ...cl.flatMap((c) => c.keywords.map((k) => [c.name, k]))]), 'text/csv'))));
  }, 'btn btn-primary');
  root.append(card(null, h('label', { for: 'stt-kws', class: 'stt-label', text: 'Keywords' }), ta, h('div', { class: 'stt-opts' }, h('label', { for: 'stt-thr', class: 'stt-label', text: 'Grouping' }), thr), actions(go),
    limitNote('Groups keywords that share meaningful words (after removing words like "the" and plural endings). It does not know synonyms, so "car" and "auto" stay apart.')), out);
  ta.value = 'running shoes\nbest running shoes\nrunning shoes for women\ntrail running shoe\nchocolate cake recipe\neasy chocolate cake\nvegan chocolate cake\nseo checker\nfree seo checker tool\nwebsite seo audit';
};

/* ---- 8 Heading structure ---- */
TOOLS['headings'] = () => {
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Analyse headings' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const hs = Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((e) => ({ level: +e.tagName[1], text: e.textContent.replace(/\s+/g, ' ').trim(), hidden: !!e.closest('[hidden],[aria-hidden="true"]') }));
    const list = [];
    const h1 = hs.filter((x) => x.level === 1);
    if (!h1.length) list.push({ sev: 'error', msg: 'No H1. Give every page one main heading that says what it is about.' });
    if (h1.length > 1) list.push({ sev: 'warning', msg: h1.length + ' H1 headings. One is clearest for readers and search engines.', where: h1.map((x) => x.text).join(' | ').slice(0, 300) });
    if (hs.length && hs[0].level !== 1) list.push({ sev: 'notice', msg: 'The first heading is an H' + hs[0].level + ', not the H1.' });
    let prev = 0;
    hs.forEach((x) => { if (prev && x.level > prev + 1) list.push({ sev: 'notice', msg: 'Skips from H' + prev + ' to H' + x.level + '. Screen-reader users navigate by heading level.', where: x.text.slice(0, 120) }); prev = x.level; });
    hs.filter((x) => !x.text).forEach(() => list.push({ sev: 'warning', msg: 'An empty heading (no text).' }));
    hs.filter((x) => x.text.length > 70).forEach((x) => list.push({ sev: 'notice', msg: 'Long heading (' + x.text.length + ' characters).', where: x.text.slice(0, 140) }));
    const dup = hs.map((x) => x.text.toLowerCase()).filter((t, i, a) => t && a.indexOf(t) !== i);
    if (dup.length) list.push({ sev: 'notice', msg: 'Repeated headings: ' + Array.from(new Set(dup)).slice(0, 5).join(', ') });
    const counts = [1, 2, 3, 4, 5, 6].map((l) => hs.filter((x) => x.level === l).length);
    out.replaceChildren(stats(...counts.map((c, i) => stat('H' + (i + 1), c, i === 0 ? (c === 1 ? 'good' : c ? 'warning' : 'error') : null))),
      card('Problems', issues(list, 'The heading structure is clean.')),
      card('Outline of ' + base, hs.length ? h('ol', { class: 'stt-outline' }, hs.map((x) => h('li', { class: 'lv' + x.level, style: 'margin-left:' + (x.level - 1) * 1.2 + 'rem' }, h('span', { class: 'stt-tag', text: 'H' + x.level }), x.text || h('em', { text: '(empty)' }), x.hidden ? h('small', { text: ' (hidden)' }) : null))) : h('p', { text: 'No headings found.' })),
      actions(btn('Download CSV', () => download('headings.csv', csv([['Level', 'Text'], ...hs.map((x) => ['H' + x.level, x.text])]), 'text/csv'))));
  }), out);
};

/* ---- 10 Redirect checker ---- */
TOOLS['redirects'] = () => {
  const ta = h('textarea', { id: 'stt-urls', rows: 5, placeholder: 'One address per line (up to 20)' });
  const vars = h('input', { type: 'checkbox', id: 'stt-vars', checked: true });
  const go = btn('Check redirects', async () => {
    const p = C.parseUrlList(ta.value, 20);
    if (!p.urls.length) { out.replaceChildren(h('p', { class: 'stt-err', text: 'Enter at least one web address.' })); return; }
    let urls = p.urls;
    if (vars.checked && urls.length <= 5) {
      const more = [];
      for (const u of urls) { const x = new URL(u); const host = x.hostname.startsWith('www.') ? x.hostname.slice(4) : 'www.' + x.hostname; more.push('http://' + x.hostname + x.pathname, 'https://' + host + x.pathname, 'http://' + host + x.pathname); }
      urls = Array.from(new Set(urls.concat(more))).slice(0, 20);
    }
    go.disabled = true; busy('Following redirects for ' + urls.length + ' address(es)…');
    const res = [];
    await pool(urls, 4, async (u) => { try { res.push({ u, d: await remote(u, 'status', null, 1) }); } catch (e) { res.push({ u, d: { error: 'service', message: e.message } }); } });
    res.sort((a, b) => urls.indexOf(a.u) - urls.indexOf(b.u));
    out.replaceChildren(...res.map(({ u, d }) => {
      const hops = (d.redirects || []).map((r) => [statusBadge(r.status), link(r.url), '→ ' + r.location]);
      const list = [];
      if (d.error) list.push({ sev: 'error', msg: d.message });
      const n = (d.redirects || []).length;
      if (n > 1) list.push({ sev: 'warning', msg: n + ' redirects in a row (a chain). Link straight to the final address and make the first URL redirect there in one step.' });
      (d.redirects || []).filter((r) => r.status === 302 || r.status === 307).forEach((r) => list.push({ sev: 'notice', msg: 'HTTP ' + r.status + ' is a temporary redirect. For a page that has moved for good, use 301 or 308.', where: r.url }));
      if ((d.redirects || []).some((r) => /^https:/.test(r.url) && /^http:/.test(r.location))) list.push({ sev: 'error', msg: 'Redirects from HTTPS down to HTTP.' });
      if (!d.error && d.status >= 400) list.push({ sev: 'error', msg: 'The final address answers HTTP ' + d.status + '.' });
      if (!d.error && !n) list.push({ sev: 'good', msg: 'No redirect: the address answers directly (HTTP ' + d.status + ').' });
      return card(null, h('h3', { class: 'stt-h3' }, link(u)),
        hops.length ? table(['Status', 'From', 'To'], hops) : null,
        d.error ? null : h('p', null, 'Final: ', statusBadge(d.status), ' ', link(d.finalUrl || u), ' · ' + (d.ms != null ? d.ms + ' ms' : '')),
        issues(list));
    }), actions(btn('Download CSV', () => download('redirects.csv', csv([['URL', 'Hops', 'Chain', 'Final status', 'Final URL'], ...res.map(({ u, d }) => [u, (d.redirects || []).length, (d.redirects || []).map((r) => r.status + ' ' + r.url).join(' > '), d.error ? d.message : d.status, d.finalUrl || ''])]), 'text/csv'))));
    go.disabled = false;
  }, 'btn btn-primary');
  root.append(card(null, h('label', { for: 'stt-urls', class: 'stt-label', text: 'Addresses' }), ta, h('label', { class: 'stt-check' }, vars, ' Also test the http:// and www / non-www versions (for up to 5 addresses)'), actions(go), limitNote('Up to 20 addresses per check.')), out);
  const qp = new URLSearchParams(location.search).get('url'); if (qp) { ta.value = qp; setTimeout(() => go.click(), 0); }
};

/* ---- 11 Canonical ---- */
TOOLS['canonical'] = () => {
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Check canonical' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { d, doc, base } = await getPage(u);
    const m = meta(doc, base);
    const hdr = linkHeader(d.headers).filter((l) => /canonical/i.test(l.rel || '')).map((l) => absUrl(l.href, base));
    const list = [], head = m.canonicals.filter((c) => !c.inBody), body = m.canonicals.filter((c) => c.inBody);
    const all = head.map((c) => c.href).concat(hdr);
    const target = all[0];
    if (!all.length) list.push({ sev: 'warning', msg: 'No canonical tag. Google will choose the main version itself; add <link rel="canonical" href="…"> to say which URL to index.' });
    if (new Set(all).size > 1) list.push({ sev: 'error', msg: 'Several different canonicals (' + new Set(all).size + '). Google ignores all of them when they conflict.' });
    if (body.length) list.push({ sev: 'error', msg: 'A canonical tag is inside <body>; Google only reads it in <head>.' });
    m.canonicals.forEach((c) => { if (c.href && !/^https?:\/\//.test(c.href)) list.push({ sev: 'warning', msg: 'Relative canonical "' + c.href + '". Use the full https:// address.' }); });
    let tStatus = null;
    if (target) {
      const same = target.replace(/#.*$/, '') === base.replace(/#.*$/, '');
      if (same) list.push({ sev: 'good', msg: 'Self-referencing canonical: the page names itself as the main version.' });
      else list.push({ sev: 'notice', msg: 'The canonical points to another URL, so this page asks Google to index ' + target + ' instead.' });
      if (/^http:/.test(target) && /^https:/.test(base)) list.push({ sev: 'error', msg: 'The page is HTTPS but its canonical is HTTP.' });
      if (!same) {
        const t = await remote(target, 'status', null, 1);
        tStatus = t;
        if (t.error) list.push({ sev: 'error', msg: 'The canonical URL cannot be opened: ' + t.message });
        else if ((t.redirects || []).length) list.push({ sev: 'error', msg: 'The canonical URL redirects to ' + t.finalUrl + '. Point the canonical at the final address.' });
        else if (t.status !== 200) list.push({ sev: 'error', msg: 'The canonical URL answers HTTP ' + t.status + '. It must answer 200.' });
      }
    }
    if (/noindex/.test(m.robots)) list.push({ sev: 'warning', msg: 'The page is noindex and also has a canonical. These send mixed signals; use one or the other.' });
    const og = m.prop('og:url');
    if (og && target && og.replace(/\/$/, '') !== target.replace(/\/$/, '')) list.push({ sev: 'notice', msg: 'og:url (' + og + ') differs from the canonical.' });
    out.replaceChildren(card('Result for ' + base, table(['Source', 'Canonical URL'], [...head.map((c) => ['<link> in <head>', link(c.href)]), ...body.map((c) => ['<link> in <body> (ignored)', link(c.href)]), ...hdr.map((x) => ['HTTP Link header', link(x)])].concat(all.length || body.length ? [] : [['—', '(none)']])),
      tStatus && !tStatus.error ? h('p', null, 'Canonical target answers ', statusBadge(tStatus.status)) : null, issues(list)));
  }), out);
};

/* ---- 12 Robots.txt tester ---- */
TOOLS['robots'] = () => {
  const ta = h('textarea', { id: 'stt-robots', rows: 12, spellcheck: 'false', class: 'stt-mono' });
  const path = h('input', { id: 'stt-path', type: 'text', value: '/', spellcheck: 'false' });
  const ua = h('select', { id: 'stt-ua' }, ['Googlebot', 'Googlebot-Image', 'Googlebot-News', 'Bingbot', 'GPTBot', 'ClaudeBot', 'CCBot', 'Applebot', 'DuckDuckBot', 'YandexBot', '*'].map((x) => h('option', { value: x, text: x })));
  let origin = 'https://example.com';
  const verdict = h('div', { 'aria-live': 'polite' }), lint = h('div');
  const test = () => {
    let target = path.value.trim() || '/';
    if (!/^https?:\/\//i.test(target)) target = origin + (target.startsWith('/') ? '' : '/') + target;
    const v = C.robotsVerdict(ta.value, target, ua.value);
    if (v.error) { verdict.replaceChildren(h('p', { class: 'stt-err', text: v.error })); return; }
    verdict.replaceChildren(h('div', { class: 'stt-verdict ' + (v.allowed ? 'ok' : 'bad') }, h('b', { text: v.allowed ? 'Allowed' : 'Blocked' }), h('span', { text: ' for ' + ua.value + ': ' + (v.path || target) }),
      h('p', { text: v.note || (v.rule ? 'Decided by line ' + v.rule.line + ': ' + v.rule.text + (v.agentGroup ? ' (group User-agent: ' + v.agentGroup + ')' : '') : v.agentGroup ? 'No rule in the "' + v.agentGroup + '" group matches, so it is allowed.' : 'No group applies to this crawler, so everything is allowed.') })));
    lint.replaceChildren(h('h3', { class: 'stt-h3', text: 'File check' }), issues(C.lintRobots(ta.value, { bytes: new TextEncoder().encode(ta.value).length }).map((x) => ({ ...x, where: x.line ? 'line ' + x.line : '' })), 'No syntax problems.'));
  };
  [ta, path, ua].forEach((x) => x.addEventListener('input', test));
  const tester = card('Test a URL', h('div', { class: 'stt-opts' }, h('label', { for: 'stt-path', class: 'stt-label', text: 'Path or URL' }), path, h('label', { for: 'stt-ua', class: 'stt-label', text: 'Crawler' }), ua), verdict,
    h('label', { for: 'stt-robots', class: 'stt-label', text: 'robots.txt (edit to try changes; nothing is saved to your site)' }), ta, lint);
  root.append(urlForm({ placeholder: 'example.com', button: 'Fetch robots.txt' }, async (u) => {
    const o = new URL(u).origin; busy('Downloading ' + o + '/robots.txt…');
    const d = await remote(o + '/robots.txt', 'page', null, 2);
    if (d.error) throw new Error(d.message);
    origin = new URL(d.finalUrl || o).origin;
    if (d.status === 404 || d.status === 410) { ta.value = ''; out.replaceChildren(issues([{ sev: 'notice', msg: 'There is no robots.txt (HTTP ' + d.status + '). Crawlers treat that as "everything allowed".' }])); }
    else if (d.status >= 500) { ta.value = ''; out.replaceChildren(issues([{ sev: 'error', msg: 'robots.txt answers HTTP ' + d.status + '. Google pauses crawling the whole site while robots.txt returns server errors.' }])); }
    else if (d.status !== 200 || /html/.test(d.contentType)) { ta.value = d.body && !/html/.test(d.contentType) ? d.body : ''; out.replaceChildren(issues([{ sev: 'warning', msg: 'robots.txt answered HTTP ' + d.status + ' with ' + (d.contentType || 'no type') + '. It should be plain text with status 200.' }])); }
    else { ta.value = d.body || ''; out.replaceChildren(h('p', { class: 'stt-muted' }, 'Loaded ', link(origin + '/robots.txt'), ' (' + C.words(ta.value).length + ' words, ' + (d.size || 0) + ' bytes). Change the path or crawler below.')); }
    test();
  }), out, tester);
  ta.value = 'User-agent: *\nDisallow: /admin/\nAllow: /admin/public/\n\nSitemap: https://example.com/sitemap.xml'; test();
};

/* ---- 13 Sitemap generator ---- */
TOOLS['sitemap-generator'] = () => {
  const max = h('select', { id: 'stt-max' }, ['50', '100', '250', '500'].map((v) => h('option', { value: v, text: v + ' pages', selected: v === '100' ? true : null })));
  const lm = h('input', { type: 'checkbox', id: 'stt-lm', checked: true });
  let ctrl = null;
  root.append(urlForm({ placeholder: 'example.com', button: 'Generate sitemap', extra: [h('div', { class: 'stt-opts' }, h('label', { for: 'stt-max', class: 'stt-label', text: 'Crawl up to' }), max, h('label', { class: 'stt-check' }, lm, ' Add <lastmod> from the server\'s Last-Modified header'))] }, async (u) => {
    if (ctrl) ctrl.abort(); ctrl = new AbortController();
    const prog = h('p', { text: 'Starting…' });
    out.replaceChildren(h('div', { class: 'stt-busy' }, h('div', { class: 'stt-spin', 'aria-hidden': 'true' }), prog));
    const rep = await crawl(u, { maxPages: +max.value, maxDepth: 10, checkExternal: false, checkResources: false, crawlSitemap: true, respectRobots: true }, (p) => { prog.textContent = (p.phase || 'Working') + ' · ' + (p.pages || 0) + ' pages'; }, ctrl.signal);
    if (rep.site.fatal) throw new Error(rep.site.fatal.message);
    const pages = Array.from(rep.pages.values());
    const keep = pages.filter((p) => p.status === 200 && !p.redirected && !(p.redirects && p.redirects.length) && /html/.test(p.type || '') && !p.noindex && (!p.canonical || p.canonical.replace(/#.*$/, '') === (p.finalUrl || p.url).replace(/#.*$/, '')));
    const skipped = pages.length - keep.length;
    const entries = keep.map((p) => { const l = p.headers && p.headers['last-modified']; const t = l ? Date.parse(l) : NaN; return { loc: p.finalUrl || p.url, lastmod: lm.checked && !isNaN(t) ? new Date(t).toISOString().slice(0, 10) : null }; }).sort((a, b) => a.loc.localeCompare(b.loc));
    const xml = C.sitemapXml(entries);
    const ta = h('textarea', { rows: 14, readonly: true, class: 'stt-mono', 'aria-label': 'Sitemap XML' }); ta.value = xml;
    out.replaceChildren(stats(stat('Pages in sitemap', entries.length, entries.length ? 'good' : 'error'), stat('Pages left out', skipped), stat('Crawled', pages.length)),
      skipped ? limitNote('Left out: redirects, errors, non-HTML files, noindex pages and pages whose canonical points elsewhere, because search engines should only be given indexable URLs.') : null,
      rep.stopped || pages.length >= +max.value ? limitNote('The crawl stopped at the page limit; larger sites may have more pages.') : null,
      card('sitemap.xml', ta, actions(btn('Download sitemap.xml', () => download('sitemap.xml', xml, 'application/xml'), 'btn btn-primary'), copyBtn(() => xml)),
        h('p', { class: 'stt-muted', text: 'Upload it to your site root as /sitemap.xml, add "Sitemap: https://your-site/sitemap.xml" to robots.txt and submit it in Google Search Console.' })));
  }), out, limitNote('Crawls up to 500 pages, follows robots.txt, and only lists pages that answer 200, are not noindex and are their own canonical.'));
};

/* ---- 14 Sitemap validator ---- */
function parseSitemapDoc(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pe = doc.querySelector('parsererror');
  if (pe) return { error: 'Not valid XML: ' + pe.textContent.replace(/\s+/g, ' ').slice(0, 300) };
  const rootEl = doc.documentElement, kind = rootEl.localName;
  if (kind !== 'urlset' && kind !== 'sitemapindex') return { error: 'The root element is <' + kind + '>, not <urlset> or <sitemapindex>.' + (kind === 'rss' || kind === 'feed' ? ' This is a feed; Google accepts feeds, but it is not an XML sitemap.' : '') };
  const ns = rootEl.namespaceURI;
  const items = Array.from(rootEl.children).filter((c) => c.localName === (kind === 'urlset' ? 'url' : 'sitemap')).map((el) => {
    const g = (n) => { const c = Array.from(el.children).find((x) => x.localName === n); return c ? c.textContent.trim() : null; };
    return { loc: g('loc'), lastmod: g('lastmod'), changefreq: g('changefreq'), priority: g('priority') };
  });
  return { kind: kind === 'urlset' ? 'urlset' : 'index', ns, items, images: doc.getElementsByTagNameNS('*', 'image').length, hreflang: doc.getElementsByTagNameNS('*', 'link').length };
}
TOOLS['sitemap-validator'] = () => {
  root.append(urlForm({ placeholder: 'example.com/sitemap.xml', button: 'Validate sitemap', label: 'Sitemap address (or just the domain to find it)' }, async (u) => {
    let target = u;
    if (new URL(u).pathname === '/') {
      busy('Looking for the sitemap in robots.txt…');
      const rb = await remote(new URL(u).origin + '/robots.txt', 'page', null, 1);
      const sm = rb.status === 200 && rb.body ? C.parseRobotsFull(rb.body).sitemaps.map((s) => s.url) : [];
      target = sm[0] || new URL(u).origin + '/sitemap.xml';
    }
    busy('Downloading ' + target + '…');
    const d = await remote(target, 'page', null, 2);
    if (d.error) throw new Error(d.message);
    if (d.status !== 200) throw new Error(target + ' answered HTTP ' + d.status + '.');
    if (d.body == null) throw new Error('The file is ' + (d.contentType || 'binary') + '. Compressed .xml.gz sitemaps cannot be read here; test the uncompressed file.');
    const p = parseSitemapDoc(d.body);
    const list = [];
    if (p.error) { out.replaceChildren(card('Result', issues([{ sev: 'error', msg: p.error }]))); return; }
    if (p.ns !== 'http://www.sitemaps.org/schemas/sitemap/0.9') list.push({ sev: 'error', msg: 'Wrong or missing namespace. Use xmlns="http://www.sitemaps.org/schemas/sitemap/0.9".' });
    if (!/xml/.test(d.contentType || '')) list.push({ sev: 'warning', msg: 'Served as ' + (d.contentType || 'no content type') + '; use application/xml or text/xml.' });
    if (d.truncated) list.push({ sev: 'warning', msg: 'The file is larger than 3 MB, so only the first 3 MB were checked.' });
    list.push(...C.validateSitemapEntries(p.kind, p.items, { sitemapUrl: d.finalUrl || target, byteSize: d.size || 0 }).slice(0, 300).map((x) => ({ ...x, sev: x.sev })));
    const statusBox = h('div');
    const checkN = Math.min(50, p.items.length);
    const checkBtn = btn('Check the status of the first ' + checkN + ' URLs', async () => {
      checkBtn.disabled = true; const rows = [];
      await pool(p.items.slice(0, checkN).map((x) => x.loc).filter(Boolean), 4, async (loc) => { const r = await remote(loc, 'status', null, 1); rows.push([loc, r]); }, (n, t) => { checkBtn.textContent = 'Checked ' + n + ' / ' + t; });
      const bad = rows.filter(([, r]) => r.error || r.status !== 200 || (r.redirects || []).length);
      statusBox.replaceChildren(issues(bad.map(([loc, r]) => ({ sev: 'error', msg: r.error ? r.message : (r.redirects || []).length ? 'Redirects to ' + r.finalUrl + ' (list the final URL instead)' : 'HTTP ' + r.status, where: loc })), 'All ' + rows.length + ' checked URLs answer 200 without redirects.'));
    });
    out.replaceChildren(stats(stat('Type', p.kind === 'index' ? 'Sitemap index' : 'URL set'), stat(p.kind === 'index' ? 'Sitemaps listed' : 'URLs', p.items.length), stat('Errors', list.filter((x) => x.sev === 'error').length, list.some((x) => x.sev === 'error') ? 'error' : 'good'), stat('Warnings', list.filter((x) => x.sev === 'warning').length)),
      card('Checked ' + (d.finalUrl || target), issues(list, 'The sitemap follows the sitemaps.org rules.'), p.items.length ? actions(checkBtn) : null, statusBox),
      card(p.kind === 'index' ? 'Sitemaps in this index' : 'First 100 URLs', table(['URL', 'lastmod'], p.items.slice(0, 100).map((x) => [p.kind === 'index' ? h('a', { href: '?url=' + encodeURIComponent(x.loc), text: x.loc }) : link(x.loc), x.lastmod || '—']))));
  }), out, limitNote('Reads uncompressed sitemaps up to 3 MB. Status checks are limited to 50 URLs per run.'));
};

/* ---- 15 Schema generator ---- */
const SCHEMA_FORMS = {
  Organization: [['name', 'Name'], ['url', 'Website URL'], ['logo', 'Logo image URL'], ['description', 'Description', 'area'], ['email', 'Email'], ['telephone', 'Phone'], ['sameAs', 'Social profile URLs (one per line)', 'list']],
  LocalBusiness: [['@subtype', 'Business type', 'select', ['LocalBusiness', 'Store', 'Restaurant', 'ProfessionalService', 'MedicalBusiness', 'AutoRepair', 'BeautySalon', 'LegalService', 'RealEstateAgent', 'TravelAgency', 'LodgingBusiness']], ['name', 'Business name'], ['url', 'Website URL'], ['image', 'Photo URL'], ['telephone', 'Phone'], ['priceRange', 'Price range (e.g. $$)'], ['street', 'Street address'], ['city', 'Town / city'], ['region', 'Region / county'], ['postal', 'Postal code'], ['country', 'Country code (e.g. KE)'], ['lat', 'Latitude'], ['lng', 'Longitude'], ['hours', 'Opening hours, e.g. Mo-Fr 08:00-17:00 (one per line)', 'list']],
  Article: [['@subtype', 'Article type', 'select', ['Article', 'BlogPosting', 'NewsArticle']], ['headline', 'Headline'], ['image', 'Image URL'], ['author', 'Author name'], ['authorUrl', 'Author profile URL'], ['datePublished', 'Date published', 'date'], ['dateModified', 'Date modified', 'date'], ['publisher', 'Publisher name'], ['publisherLogo', 'Publisher logo URL']],
  Product: [['name', 'Product name'], ['image', 'Image URL'], ['description', 'Description', 'area'], ['brand', 'Brand'], ['sku', 'SKU'], ['price', 'Price (number only)'], ['priceCurrency', 'Currency (e.g. USD, KES)'], ['availability', 'Availability', 'select', ['InStock', 'OutOfStock', 'PreOrder', 'BackOrder', 'Discontinued']], ['url', 'Product page URL'], ['ratingValue', 'Average rating (optional)'], ['reviewCount', 'Number of reviews (optional)']],
  FAQPage: [['faq', 'Questions and answers: a question line, then its answer, then a blank line', 'area']],
  BreadcrumbList: [['crumbs', 'One crumb per line: Name | URL (last one may omit the URL)', 'area']],
  Event: [['name', 'Event name'], ['startDate', 'Start (date and time)', 'datetime-local'], ['endDate', 'End (date and time)', 'datetime-local'], ['mode', 'Attendance', 'select', ['OfflineEventAttendanceMode', 'OnlineEventAttendanceMode', 'MixedEventAttendanceMode']], ['venue', 'Venue name'], ['address', 'Venue address'], ['onlineUrl', 'Online event URL'], ['image', 'Image URL'], ['description', 'Description', 'area'], ['price', 'Ticket price (number)'], ['priceCurrency', 'Currency'], ['ticketUrl', 'Ticket URL'], ['organizer', 'Organizer name']],
  Person: [['name', 'Name'], ['jobTitle', 'Job title'], ['url', 'Website URL'], ['image', 'Photo URL'], ['worksFor', 'Organisation'], ['sameAs', 'Profile URLs (one per line)', 'list']],
  WebSite: [['name', 'Site name'], ['url', 'Home page URL'], ['search', 'Site search URL with {search_term_string} (optional)']]
};
function buildSchema(type, v) {
  const s = (k) => (v[k] || '').trim(), L = (k) => s(k).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const o = { '@context': 'https://schema.org', '@type': type };
  const put = (k, val) => { if (val != null && val !== '' && !(Array.isArray(val) && !val.length)) o[k] = val; };
  if (type === 'Organization') { ['name', 'url', 'logo', 'description', 'email', 'telephone'].forEach((k) => put(k, s(k))); put('sameAs', L('sameAs')); }
  if (type === 'LocalBusiness') {
    o['@type'] = s('@subtype') || 'LocalBusiness'; ['name', 'url', 'image', 'telephone', 'priceRange'].forEach((k) => put(k, s(k)));
    const a = { '@type': 'PostalAddress' }; [['streetAddress', 'street'], ['addressLocality', 'city'], ['addressRegion', 'region'], ['postalCode', 'postal'], ['addressCountry', 'country']].forEach(([k, f]) => { if (s(f)) a[k] = s(f); });
    if (Object.keys(a).length > 1) o.address = a;
    if (s('lat') && s('lng')) o.geo = { '@type': 'GeoCoordinates', latitude: +s('lat'), longitude: +s('lng') };
    put('openingHours', L('hours'));
  }
  if (type === 'Article') {
    o['@type'] = s('@subtype') || 'Article'; put('headline', s('headline')); put('image', s('image') ? [s('image')] : null);
    if (s('author')) o.author = [{ '@type': 'Person', name: s('author'), ...(s('authorUrl') ? { url: s('authorUrl') } : {}) }];
    put('datePublished', s('datePublished')); put('dateModified', s('dateModified'));
    if (s('publisher')) o.publisher = { '@type': 'Organization', name: s('publisher'), ...(s('publisherLogo') ? { logo: { '@type': 'ImageObject', url: s('publisherLogo') } } : {}) };
  }
  if (type === 'Product') {
    ['name', 'description', 'sku'].forEach((k) => put(k, s(k))); put('image', s('image') ? [s('image')] : null);
    if (s('brand')) o.brand = { '@type': 'Brand', name: s('brand') };
    if (s('price')) o.offers = { '@type': 'Offer', price: s('price').replace(/[^\d.]/g, ''), priceCurrency: s('priceCurrency').toUpperCase() || undefined, availability: 'https://schema.org/' + (s('availability') || 'InStock'), url: s('url') || undefined };
    if (s('ratingValue') && s('reviewCount')) o.aggregateRating = { '@type': 'AggregateRating', ratingValue: s('ratingValue'), reviewCount: s('reviewCount') };
  }
  if (type === 'FAQPage') o.mainEntity = s('faq').split(/\n\s*\n/).map((b) => b.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)).filter((b) => b.length >= 2).map((b) => ({ '@type': 'Question', name: b[0], acceptedAnswer: { '@type': 'Answer', text: b.slice(1).join(' ') } }));
  if (type === 'BreadcrumbList') o.itemListElement = L('crumbs').map((line, i) => { const [n, u] = line.split('|').map((x) => (x || '').trim()); return { '@type': 'ListItem', position: i + 1, name: n, ...(u ? { item: u } : {}) }; });
  if (type === 'Event') {
    ['name', 'description', 'image'].forEach((k) => put(k, s(k))); put('startDate', s('startDate')); put('endDate', s('endDate'));
    o.eventAttendanceMode = 'https://schema.org/' + (s('mode') || 'OfflineEventAttendanceMode'); o.eventStatus = 'https://schema.org/EventScheduled';
    const places = []; if (s('venue') || s('address')) places.push({ '@type': 'Place', name: s('venue') || undefined, address: s('address') || undefined }); if (s('onlineUrl')) places.push({ '@type': 'VirtualLocation', url: s('onlineUrl') });
    if (places.length) o.location = places.length === 1 ? places[0] : places;
    if (s('price')) o.offers = { '@type': 'Offer', price: s('price').replace(/[^\d.]/g, ''), priceCurrency: s('priceCurrency').toUpperCase() || undefined, url: s('ticketUrl') || undefined, availability: 'https://schema.org/InStock' };
    if (s('organizer')) o.organizer = { '@type': 'Organization', name: s('organizer') };
  }
  if (type === 'Person') { ['name', 'jobTitle', 'url', 'image'].forEach((k) => put(k, s(k))); if (s('worksFor')) o.worksFor = { '@type': 'Organization', name: s('worksFor') }; put('sameAs', L('sameAs')); }
  if (type === 'WebSite') { put('name', s('name')); put('url', s('url')); if (s('search')) o.potentialAction = { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: s('search') }, 'query-input': 'required name=search_term_string' }; }
  return JSON.parse(JSON.stringify(o));
}
TOOLS['schema-generator'] = () => {
  const type = h('select', { id: 'stt-type' }, Object.keys(SCHEMA_FORMS).map((t) => h('option', { value: t, text: t === 'FAQPage' ? 'FAQ page' : t === 'BreadcrumbList' ? 'Breadcrumbs' : t === 'LocalBusiness' ? 'Local business' : t === 'WebSite' ? 'Website' : t })));
  const fields = h('div', { class: 'stt-fields' }), code = h('textarea', { rows: 16, readonly: true, class: 'stt-mono', 'aria-label': 'Generated JSON-LD' }), check = h('div');
  let inputs = {};
  const gen = () => {
    const v = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
    const obj = buildSchema(type.value, v);
    code.value = '<script type="application/ld+json">\n' + JSON.stringify(obj, null, 2) + '\n</script>';
    const nodes = C.validateJsonLd(obj);
    check.replaceChildren(issues(nodes.flatMap((n) => n.errors.map((e) => ({ sev: 'error', msg: n.type + ': ' + e })).concat(n.warnings.map((w) => ({ sev: 'notice', msg: n.type + ': ' + w })))), 'All required fields Google lists for this type are filled.'));
  };
  const build = () => {
    inputs = {};
    fields.replaceChildren(...SCHEMA_FORMS[type.value].map(([k, label, kind, opts]) => {
      const id = 'stt-f-' + k.replace(/\W/g, '');
      const el = kind === 'area' || kind === 'list' ? h('textarea', { id, rows: kind === 'area' ? 5 : 3 }) : kind === 'select' ? h('select', { id }, opts.map((x) => h('option', { value: x, text: x }))) : h('input', { id, type: kind === 'date' ? 'date' : kind === 'datetime-local' ? 'datetime-local' : 'text' });
      el.addEventListener('input', gen); inputs[k] = el;
      return h('div', { class: 'stt-field' }, h('label', { for: id, class: 'stt-label', text: label }), el);
    }));
    gen();
  };
  type.addEventListener('change', build);
  root.append(card(null, h('label', { for: 'stt-type', class: 'stt-label', text: 'Schema type' }), type, fields),
    card('Your JSON-LD', code, actions(copyBtn(() => code.value, 'Copy code')), h('h3', { class: 'stt-h3', text: 'Field check' }), check,
      limitNote('Paste the code into the page\'s <head> (or anywhere in the HTML). The field check uses Google\'s documented required properties; confirm with Google\'s Rich Results Test after publishing.')));
  build();
};

/* ---- 16 Schema validator ---- */
function schemaReport(blocks, microdata, srcUrl) {
  const allNodes = [];
  const cards = blocks.map((b, i) => {
    let data;
    try { data = JSON.parse(b.replace(/^\s*<!--|-->\s*$/g, '')); } catch (e) {
      return card('Block ' + (i + 1) + ': JSON error', issues([{ sev: 'error', msg: 'This JSON-LD block cannot be parsed, so search engines ignore it entirely: ' + e.message }]), h('pre', { class: 'stt-pre', text: b.slice(0, 2000) }));
    }
    const nodes = C.validateJsonLd(data); allNodes.push(...nodes);
    return card('Block ' + (i + 1) + ': ' + (nodes.map((n) => n.type).filter((t, k, a) => a.indexOf(t) === k).join(', ') || 'no @type'),
      nodes.length ? table(['Type', 'Required', 'Recommended'], nodes.map((n) => [h('span', null, h('b', { text: n.type }), n.known ? null : h('small', { text: ' (no Google rich result rules)' })), !n.known ? '—' : n.errors.length ? h('ul', { class: 'stt-mini bad' }, n.errors.map((e) => h('li', { text: e }))) : h('span', { class: 'stt-okt', text: '✓ complete' }), n.warnings.length ? h('ul', { class: 'stt-mini' }, n.warnings.map((e) => h('li', { text: e }))) : '—'])) : issues([{ sev: 'warning', msg: 'No @type found in this block.' }]),
      h('details', null, h('summary', { text: 'Show code' }), h('pre', { class: 'stt-pre', text: JSON.stringify(data, null, 2).slice(0, 20000) })));
  });
  const errs = allNodes.reduce((a, n) => a + n.errors.length, 0);
  return [stats(stat('JSON-LD blocks', blocks.length, blocks.length ? null : 'warning'), stat('Typed items', allNodes.length), stat('Missing required', errs, errs ? 'error' : 'good'), stat('Microdata / RDFa items', microdata)),
    !blocks.length ? issues([{ sev: microdata ? 'notice' : 'warning', msg: microdata ? 'No JSON-LD, but ' + microdata + ' microdata/RDFa item(s) are present. This tool validates JSON-LD only.' : 'No structured data found.' }]) : null,
    ...cards,
    srcUrl ? actions(h('a', { class: 'btn btn-ghost', href: 'https://search.google.com/test/rich-results?url=' + encodeURIComponent(srcUrl), target: '_blank', rel: 'noopener', text: 'Open in Google Rich Results Test' }), h('a', { class: 'btn btn-ghost', href: 'https://validator.schema.org/#url=' + encodeURIComponent(srcUrl), target: '_blank', rel: 'noopener', text: 'Open in Schema.org validator' })) : null];
}
TOOLS['schema-validator'] = () => {
  const ta = h('textarea', { id: 'stt-code', rows: 8, class: 'stt-mono', placeholder: 'Or paste JSON-LD (with or without the <script> tag) or a whole HTML page' });
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Validate page' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const blocks = Array.from(doc.querySelectorAll('script[type="application/ld+json" i]')).map((s) => s.textContent);
    out.replaceChildren(...schemaReport(blocks, doc.querySelectorAll('[itemscope][itemtype], [typeof]').length, base));
  }), card(null, h('label', { for: 'stt-code', class: 'stt-label', text: 'Validate code instead' }), ta, actions(btn('Validate code', () => {
    const t = ta.value.trim(); if (!t) return;
    let blocks;
    if (/<script/i.test(t) || /<html|<head|<body/i.test(t)) { const d = new DOMParser().parseFromString(t, 'text/html'); blocks = Array.from(d.querySelectorAll('script[type="application/ld+json" i]')).map((s) => s.textContent); out.replaceChildren(...schemaReport(blocks, d.querySelectorAll('[itemscope][itemtype], [typeof]').length, null)); }
    else out.replaceChildren(...schemaReport([t], 0, null));
  }, 'btn btn-primary')), limitNote('Checks JSON syntax and the properties Google documents as required or recommended for common rich-result types. It is not Google\'s official verdict; use the Rich Results Test link to confirm.')), out);
};

/* ---- 17 Open Graph ---- */
TOOLS['open-graph'] = () => {
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Preview social cards' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const m = meta(doc, base), P = m.prop;
    const og = { title: P('og:title'), description: P('og:description'), image: absUrl(P('og:image') || P('og:image:url'), base), url: P('og:url'), type: P('og:type'), site: P('og:site_name') };
    const tw = { card: P('twitter:card'), title: P('twitter:title'), description: P('twitter:description'), image: absUrl(P('twitter:image') || P('twitter:image:src'), base) };
    const title = og.title || m.title, desc = og.description || m.descriptions[0] || '', img = og.image || tw.image;
    const list = [];
    for (const [k, v] of [['og:title', og.title], ['og:description', og.description], ['og:image', og.image], ['og:url', og.url]]) if (!v) list.push({ sev: k === 'og:url' ? 'notice' : 'warning', msg: 'Missing ' + k + '.' + (k === 'og:title' && m.title ? ' Networks will fall back to the <title>.' : '') });
    if (P('og:image') && !/^https?:\/\//.test(P('og:image'))) list.push({ sev: 'error', msg: 'og:image is a relative URL ("' + P('og:image') + '"). Facebook and LinkedIn need a full https:// address.' });
    if (!tw.card) list.push({ sev: 'notice', msg: 'No twitter:card. X uses Open Graph tags but shows a small card; add <meta name="twitter:card" content="summary_large_image">.' });
    let dims = null, imgInfo = null;
    if (img) {
      busy('Checking the share image…');
      [dims, imgInfo] = await Promise.all([measureImage(img), remote(img, 'status', null, 1).catch(() => null)]);
      if (!imgInfo || imgInfo.error || imgInfo.status !== 200) list.push({ sev: 'error', msg: 'The share image cannot be downloaded (' + (imgInfo ? imgInfo.message || 'HTTP ' + imgInfo.status : 'no answer') + ').' });
      else if (!/^image\//.test(imgInfo.contentType || '')) list.push({ sev: 'error', msg: 'The share image URL returns ' + imgInfo.contentType + ', not an image.' });
      if (imgInfo && imgInfo.size > 8 * 1048576) list.push({ sev: 'warning', msg: 'The image is ' + (imgInfo.size / 1048576).toFixed(1) + ' MB; Facebook allows up to 8 MB.' });
      if (dims && (dims.w < 600 || dims.h < 315)) list.push({ sev: 'warning', msg: 'The image is ' + dims.w + '×' + dims.h + ' px. Use at least 1200×630 for large link previews.' });
      else if (dims && Math.abs(dims.w / dims.h - 1.91) > 0.35) list.push({ sev: 'notice', msg: 'The image is ' + dims.w + '×' + dims.h + ' px; large previews are 1.91:1 (e.g. 1200×630), so it will be cropped.' });
    }
    let host = ''; try { host = new URL(og.url || base).hostname.replace(/^www\./, ''); } catch (e) { /* none */ }
    const pv = (cls, name) => h('div', { class: 'stt-og ' + cls }, h('div', { class: 'stt-og-name', text: name }), img ? h('div', { class: 'stt-og-img' }, h('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })) : h('div', { class: 'stt-og-img empty', text: 'No image' }),
      h('div', { class: 'stt-og-body' }, h('div', { class: 'stt-og-host', text: host.toUpperCase() }), h('div', { class: 'stt-og-title', text: title || '(no title)' }), cls !== 'x' ? h('div', { class: 'stt-og-desc', text: desc }) : null));
    out.replaceChildren(card('Previews', h('div', { class: 'stt-og-grid' }, pv('fb', 'Facebook / WhatsApp'), pv('li', 'LinkedIn'), pv('x', 'X (Twitter)')), limitNote('Approximate layouts; each network crops and caches differently. After changing tags, refresh the cache with Facebook\'s Sharing Debugger or LinkedIn\'s Post Inspector.')),
      card('Problems', issues(list, 'All key Open Graph tags are present and the image works.')),
      card('Tags found', table(['Tag', 'Value'], [...Object.entries(og).map(([k, v]) => ['og:' + (k === 'site' ? 'site_name' : k), v || '—']), ...Object.entries(tw).map(([k, v]) => ['twitter:' + k, v || '—']), ['Image size', dims ? dims.w + '×' + dims.h + ' px' + (imgInfo && imgInfo.size ? ' · ' + (imgInfo.size / 1024).toFixed(0) + ' KB' : '') : '—']])));
  }), out);
};

/* ---- 18 Favicon ---- */
TOOLS['favicon'] = () => {
  root.append(urlForm({ placeholder: 'example.com', button: 'Check favicon' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const found = Array.from(doc.querySelectorAll('link[rel~="icon" i], link[rel="shortcut icon" i], link[rel~="apple-touch-icon" i], link[rel~="mask-icon" i], link[rel="manifest" i]')).map((l) => ({ rel: l.getAttribute('rel'), href: absUrl(l.getAttribute('href') || '', base), sizes: l.getAttribute('sizes') || '', type: l.getAttribute('type') || '' })).filter((x) => x.href);
    const icons = found.filter((x) => !/manifest/i.test(x.rel));
    const fav = new URL('/favicon.ico', base).href;
    if (!icons.some((x) => x.href === fav)) icons.push({ rel: '(default) /favicon.ico', href: fav, sizes: '', type: '' });
    const man = found.find((x) => /manifest/i.test(x.rel));
    busy('Checking ' + icons.length + ' icon(s)…');
    await pool(icons, 4, async (x) => { const [st, dm] = await Promise.all([remote(x.href, 'status', null, 1).catch((e) => ({ error: 'x', message: e.message })), /\.svg(\?|$)/i.test(x.href) ? Promise.resolve(null) : measureImage(x.href)]); x.st = st; x.dim = dm; });
    let manIcons = [];
    if (man) { try { const md = await remote(man.href, 'page', null, 1); const j = JSON.parse(md.body || '{}'); manIcons = (j.icons || []).map((i) => ({ src: absUrl(i.src, man.href), sizes: i.sizes || '', purpose: i.purpose || '' })); } catch (e) { manIcons = null; } }
    const list = [];
    const declared = icons.filter((x) => !/default/.test(x.rel));
    const working = icons.filter((x) => x.st && !x.st.error && x.st.status === 200 && /image|icon|svg|octet/.test(x.st.contentType || ''));
    if (!declared.length) list.push({ sev: 'warning', msg: 'No <link rel="icon"> in the page. Google looks for it to show your icon next to search results.' });
    if (!working.length) list.push({ sev: 'error', msg: 'No working favicon was found.' });
    icons.forEach((x) => { if (x.st && (x.st.error || x.st.status !== 200)) list.push({ sev: /default/.test(x.rel) && declared.length ? 'notice' : 'error', msg: 'Icon does not load (' + (x.st.error ? x.st.message : 'HTTP ' + x.st.status) + ').', where: x.href }); });
    const okSize = working.some((x) => x.dim && x.dim.w === x.dim.h && x.dim.w >= 48 && x.dim.w % 48 === 0) || working.some((x) => /svg/.test(x.st.contentType || ''));
    if (working.length && !okSize) list.push({ sev: 'warning', msg: 'Google asks for a square icon that is a multiple of 48 px (48×48, 96×96, 144×144…) or an SVG. None of the working icons meets that.' });
    if (!icons.some((x) => /apple-touch-icon/i.test(x.rel))) list.push({ sev: 'notice', msg: 'No apple-touch-icon (180×180 PNG) for iPhone and iPad home screens.' });
    if (!man) list.push({ sev: 'notice', msg: 'No web app manifest. Optional; it adds icons for Android home screens.' });
    out.replaceChildren(card('Icons on ' + base, h('div', { class: 'stt-icons' }, icons.map((x) => h('div', { class: 'stt-icon' }, h('div', { class: 'stt-icon-img' }, x.st && x.st.status === 200 ? h('img', { src: x.href, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { text: '✕' })),
      h('b', { text: x.rel }), h('small', { text: (x.dim ? x.dim.w + '×' + x.dim.h + ' px' : x.sizes || '') + (x.st && x.st.contentType ? ' · ' + x.st.contentType : '') }), statusBadge(x.st && x.st.status, x.st && x.st.error ? 'error' : null), link(x.href, x.href.replace(/^https?:\/\/[^/]+/, '') || '/'))))),
      card('Problems', issues(list, 'The favicon is set up the way Google recommends.')),
      man ? card('Web app manifest', manIcons === null ? issues([{ sev: 'error', msg: 'The manifest could not be read as JSON.', where: man.href }]) : manIcons.length ? table(['Icon', 'Sizes', 'Purpose'], manIcons.map((i) => [link(i.src || ''), i.sizes, i.purpose || 'any'])) : issues([{ sev: 'warning', msg: 'The manifest lists no icons.' }])) : null);
  }), out);
};

/* ---- 19 Image SEO ---- */
TOOLS['images'] = () => {
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Analyse images' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const imgs = [];
    doc.querySelectorAll('img').forEach((im) => {
      const raw = im.getAttribute('src') || im.getAttribute('data-src') || im.getAttribute('data-lazy-src') || (im.getAttribute('srcset') || '').split(',')[0].trim().split(/\s+/)[0];
      const src = raw && !/^data:/.test(raw) ? absUrl(raw, base) : null;
      imgs.push({ src, raw: raw || '', alt: im.hasAttribute('alt') ? im.getAttribute('alt') : null, w: im.getAttribute('width'), h: im.getAttribute('height'), lazy: im.getAttribute('loading') === 'lazy' || im.hasAttribute('data-src'), inLink: !!im.closest('a'), linkNamed: (() => { const a = im.closest('a'); if (!a) return true; if ((a.getAttribute('aria-label') || a.getAttribute('title') || '').trim()) return true; const c = a.cloneNode(true); c.querySelectorAll('img,svg,script,style').forEach((e) => e.remove()); return !!c.textContent.trim() || Array.from(a.querySelectorAll('img')).some((x) => (x.getAttribute('alt') || '').trim()); })(), dataUri: /^data:/.test(raw || '') });
    });
    const list = imgs.slice(0, 100);
    const check = list.filter((x) => x.src).slice(0, 60);
    busy('Checking ' + check.length + ' image file(s)…');
    await pool(check, 4, async (x) => { const [st, dm] = await Promise.all([remote(x.src, 'status', null, 1).catch((e) => ({ error: 'x', message: e.message })), measureImage(x.src)]); x.st = st; x.dim = dm; });
    const prob = [];
    const noAlt = list.filter((x) => x.alt === null), emptyAlt = list.filter((x) => x.alt === '');
    if (noAlt.length) prob.push({ sev: 'warning', msg: noAlt.length + ' image(s) have no alt attribute. Describe informative images; use alt="" for decorative ones.' });
    const unnamed = list.filter((x) => x.inLink && !x.linkNamed && x.alt !== null);
    if (unnamed.length) prob.push({ sev: 'warning', msg: unnamed.length + ' image link(s) have no text and empty alt text, so the link has no name for screen readers or search engines.' });
    const big = check.filter((x) => x.st && x.st.size > 200 * 1024);
    if (big.length) prob.push({ sev: 'warning', msg: big.length + ' image file(s) are over 200 KB. Compress or resize them.' });
    const broken = check.filter((x) => x.st && (x.st.error || x.st.status >= 400));
    if (broken.length) prob.push({ sev: 'error', msg: broken.length + ' image(s) do not load.' });
    const old = check.filter((x) => x.st && /image\/(jpeg|png|gif|bmp)/.test(x.st.contentType || '') && x.st.size > 50 * 1024);
    if (old.length) prob.push({ sev: 'notice', msg: old.length + ' JPEG/PNG/GIF file(s) over 50 KB could be smaller as WebP or AVIF.' });
    const noDims = list.filter((x) => !x.w || !x.h);
    if (noDims.length) prob.push({ sev: 'notice', msg: noDims.length + ' image(s) have no width and height attributes, which can make the layout jump while loading (CLS).' });
    const badName = list.filter((x) => x.src && /\/(img|image|dsc|pxl|screenshot|photo)?[_-]?\d{3,}[^/]*$|\/[a-f0-9]{16,}\.[a-z]+$/i.test(x.src.split('?')[0]));
    if (badName.length) prob.push({ sev: 'notice', msg: badName.length + ' file name(s) look generated (e.g. IMG_1234.jpg). Descriptive names like red-running-shoes.jpg help image search.' });
    const oversized = check.filter((x) => x.dim && x.w && x.dim.w > +x.w * 2.5);
    if (oversized.length) prob.push({ sev: 'notice', msg: oversized.length + ' image(s) are more than 2.5× wider than their width attribute; serve smaller versions.' });
    const totalKb = check.reduce((a, x) => a + ((x.st && x.st.size) || 0), 0) / 1024;
    out.replaceChildren(stats(stat('Images', imgs.length), stat('Missing alt', noAlt.length, noAlt.length ? 'warning' : 'good'), stat('Over 200 KB', big.length, big.length ? 'warning' : 'good'), stat('Total size (checked)', totalKb >= 1024 ? (totalKb / 1024).toFixed(1) + ' MB' : totalKb.toFixed(0) + ' KB')),
      card('Problems', issues(prob, 'The images follow good image-SEO practice.')),
      card('Images', table(['Image', 'Alt text', 'File', 'Pixels', 'Attributes'], list.map((x) => [
        x.src && x.st && x.st.status === 200 ? h('img', { src: x.src, alt: '', class: 'stt-thumb', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'stt-muted', text: x.dataUri ? 'inline data' : '—' }),
        x.alt === null ? h('span', { class: 'stt-badge sev-warning', text: 'missing' }) : x.alt === '' ? h('span', { class: 'stt-badge sev-notice', text: 'empty (decorative)' }) : x.alt,
        x.src ? h('span', null, link(x.src, decodeURIComponent(x.src.split('?')[0].split('/').pop() || x.src).slice(0, 50)), h('br'), h('small', { text: x.st ? (x.st.error ? x.st.message : (x.st.contentType || '?') + (x.st.size ? ' · ' + (x.st.size / 1024).toFixed(0) + ' KB' : '')) : 'not checked' })) : '—',
        x.dim ? x.dim.w + '×' + x.dim.h : '—',
        [(x.w && x.h ? 'width/height ✓' : 'no width/height'), x.lazy ? 'lazy' : ''].filter(Boolean).join(' · ')]), 'stt-img-table')),
      imgs.length > 100 || check.length < list.filter((x) => x.src).length ? limitNote('Shows the first 100 images and checks file size and pixels for the first 60.') : null,
      actions(btn('Download CSV', () => download('images.csv', csv([['Image URL', 'Alt', 'Type', 'Bytes', 'Width px', 'Height px', 'width attr', 'height attr', 'Lazy'], ...list.map((x) => [x.src || x.raw, x.alt === null ? '(missing)' : x.alt, x.st && x.st.contentType || '', x.st && x.st.size || '', x.dim ? x.dim.w : '', x.dim ? x.dim.h : '', x.w || '', x.h || '', x.lazy ? 'yes' : ''])]), 'text/csv'))));
  }), out, limitNote('Pixel sizes are measured by loading each image in your browser; file sizes come from the image server\'s headers.'));
};

/* ---- 20 SSL ---- */
TOOLS['ssl'] = () => {
  root.append(urlForm({ placeholder: 'example.com', button: 'Check SSL' }, async (u) => {
    const host = new URL(u).hostname;
    busy('Connecting to ' + host + ' on port 443…');
    const [c, http, https] = await Promise.all([
      remote('https://' + host + '/', 'ssl', null, 0),
      remote('http://' + host + '/', 'status', null, 1).catch((e) => ({ error: 'x', message: e.message })),
      remote('https://' + host + '/', 'status', null, 1).catch((e) => ({ error: 'x', message: e.message }))]);
    if (c.error) throw new Error(c.message);
    const list = [];
    if (!c.trusted) list.push({ sev: 'error', msg: 'Browsers will show a security warning: the certificate is not trusted' + (c.daysLeft < 0 ? ' (it has expired)' : !c.hostnameMatches ? ' (it does not cover ' + host + ')' : ' (self-signed, unknown issuer or incomplete chain)') + '.', where: c.trustError || '' });
    else list.push({ sev: 'good', msg: 'Trusted certificate, issued by ' + c.issuer + '.' });
    if (!c.hostnameMatches) list.push({ sev: 'error', msg: 'The certificate is for ' + (c.san.slice(0, 5).join(', ') || c.subject) + ', not ' + host + '.' });
    if (c.daysLeft < 0) list.push({ sev: 'error', msg: 'Expired ' + -c.daysLeft + ' day(s) ago.' });
    else if (c.daysLeft < 14) list.push({ sev: 'warning', msg: 'Expires in ' + c.daysLeft + ' day(s). Renew it now.' });
    else list.push({ sev: 'good', msg: 'Valid for ' + c.daysLeft + ' more days.' });
    if (/TLSv1(\.0|\.1)?$/.test(c.protocol || '')) list.push({ sev: 'warning', msg: c.protocol + ' is outdated; browsers require TLS 1.2 or 1.3.' });
    if (http.error) list.push({ sev: 'notice', msg: 'http://' + host + ' could not be opened (' + http.message + ').' });
    else if (!(http.redirects || []).length || !/^https:/.test(http.finalUrl || '')) list.push({ sev: 'error', msg: 'http://' + host + ' does not redirect to HTTPS. Add a 301 redirect so visitors and Google always use the secure version.' });
    else list.push({ sev: 'good', msg: 'http:// redirects to ' + http.finalUrl + ' (' + http.redirects.map((r) => r.status).join(' → ') + ').' });
    const hsts = https && https.headers ? https.headers['strict-transport-security'] : null;
    if (!hsts) list.push({ sev: 'notice', msg: 'No Strict-Transport-Security (HSTS) header. It tells browsers to always use HTTPS.' });
    else { const ma = +((/max-age=(\d+)/i.exec(hsts) || [])[1] || 0); list.push({ sev: ma >= 15552000 ? 'good' : 'notice', msg: 'HSTS: ' + hsts + (ma < 15552000 ? ' (max-age under 6 months)' : '') }); }
    out.replaceChildren(stats(stat('Trusted', c.trusted ? 'Yes' : 'No', c.trusted ? 'good' : 'error'), stat('Days left', c.daysLeft, c.daysLeft < 0 ? 'error' : c.daysLeft < 14 ? 'warning' : 'good'), stat('Protocol', c.protocol || '?'), stat('Handshake', c.handshakeMs + ' ms')),
      card('Result for ' + host, issues(list)),
      card('Certificate', table(['Field', 'Value'], [['Issued to', c.subject || '—'], ['Also covers', (c.san || []).slice(0, 30).join(', ') + (c.sanCount > 30 ? ' … (' + c.sanCount + ' names)' : '')], ['Issuer', c.issuer], ['Valid from', new Date(c.validFrom).toUTCString()], ['Valid until', new Date(c.validTo).toUTCString()], ['Key', c.key], ['Signature', c.signature || '—'], ['Cipher', c.cipher || '—'], ['Server IP', c.ip], ['Serial', c.serial || '—']])),
      c.chain && c.chain.length ? card('Certificate chain sent by the server', table(['#', 'Certificate', 'Issued by', 'Expires'], c.chain.map((x, i) => [String(i + 1), x.subject, x.issuer, new Date(x.validTo).toISOString().slice(0, 10)]))) : null);
  }), out, limitNote('Up to 120 certificate checks per hour per visitor. Checked from our server in India.'));
};

/* ---- 21 Mobile SEO ---- */
TOOLS['mobile'] = () => {
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Test on mobile' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const m = meta(doc, base);
    const list = [];
    if (m.viewport === null) list.push({ sev: 'error', msg: 'No viewport meta tag. Phones will show a zoomed-out desktop page. Add <meta name="viewport" content="width=device-width, initial-scale=1">.' });
    else {
      if (!/width\s*=\s*device-width/i.test(m.viewport)) list.push({ sev: 'warning', msg: 'The viewport does not use width=device-width: "' + m.viewport + '".' });
      if (/user-scalable\s*=\s*(no|0)/i.test(m.viewport) || /maximum-scale\s*=\s*(1(\.0)?|0?\.\d+)\b/i.test(m.viewport)) list.push({ sev: 'warning', msg: 'The viewport blocks zooming ("' + m.viewport + '"), which fails accessibility guidelines.' });
      if (!list.length) list.push({ sev: 'good', msg: 'Viewport tag is correct: ' + m.viewport });
    }
    const fixedWide = Array.from(doc.querySelectorAll('[width]')).filter((e) => /^(table|iframe)$/i.test(e.tagName) && +e.getAttribute('width') > 500);
    if (fixedWide.length) list.push({ sev: 'notice', msg: fixedWide.length + ' table/iframe element(s) have a fixed width over 500 px and may overflow a phone screen.' });
    const plugins = doc.querySelectorAll('object, embed[type*="flash" i], applet').length;
    if (plugins) list.push({ sev: 'warning', msg: plugins + ' plugin element(s) (object/embed/applet) do not work on phones.' });
    const viewBox = card('Page markup checks', issues(list));
    out.replaceChildren(viewBox, psiLoading(base, 'mobile'));
    const d = await runPsi(base, 'mobile');
    if (d.error) { out.replaceChildren(viewBox, psiError(d, null)); return; }
    const mobileIds = /font-size|tap-target|target-size|viewport|content-width|image-size-responsive|image-aspect-ratio|plugins|is-crawlable|link-text|color-contrast|meta-viewport/;
    const fa = (d.failedAudits || []);
    const rel = fa.filter((a) => mobileIds.test(a.id));
    out.replaceChildren(
      h('div', { class: 'stt-mobile' }, d.screenshot ? h('figure', { class: 'stt-phone' }, h('img', { src: d.screenshot, alt: 'How ' + base + ' looked to Google\'s mobile test browser' }), h('figcaption', { text: 'Rendered by Google Lighthouse on a simulated phone' })) : null,
        h('div', null, stats(stat('Mobile performance', d.scores.performance ?? '–', d.scores.performance >= 90 ? 'good' : d.scores.performance >= 50 ? 'warning' : 'error'), stat('SEO', d.scores.seo ?? '–'), stat('Accessibility', d.scores.accessibility ?? '–')),
          viewBox, card('Mobile usability checks from Google Lighthouse', issues(rel.map((a) => ({ sev: 'warning', msg: a.title + (a.items ? ' (' + a.items + ')' : '') })), 'Lighthouse found no mobile usability problems (text size, tap targets, viewport, content width).')),
          fa.length > rel.length ? card('Other failed Lighthouse checks', issues(fa.filter((a) => !rel.includes(a)).map((a) => ({ sev: 'notice', msg: a.title, where: a.category })))) : null)),
      h('p', { class: 'stt-limit', text: 'Google retired its Mobile-Friendly Test in 2023. This tool combines the page\'s markup with Google Lighthouse\'s mobile run. Source: PageSpeed Insights' + (d.lighthouse ? ', Lighthouse ' + d.lighthouse : '') + '.' }));
  }), out, limitNote('A mobile test takes 15–60 seconds. Up to 60 tests per hour per visitor.'));
};

/* ---- 22 Page speed ---- */
TOOLS['page-speed'] = () => {
  const strat = h('select', { id: 'stt-strat' }, [['mobile', 'Mobile'], ['desktop', 'Desktop']].map(([v, t]) => h('option', { value: v, text: t })));
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Test speed', extra: [h('div', { class: 'stt-opts' }, h('label', { for: 'stt-strat', class: 'stt-label', text: 'Device' }), strat)] }, async (u) => {
    const run = async () => {
      out.replaceChildren(psiLoading(u, strat.value));
      const d = await runPsi(u, strat.value);
      out.replaceChildren(d.error ? psiError(d, run) : psiResult(d), rankGuide(d.error ? null : d));
    };
    await run();
  }), out, limitNote('Uses Google PageSpeed Insights (Lighthouse lab test plus real Chrome user data where Google has it). Results are saved for 6 hours. Up to 60 tests per hour per visitor.'));
};

/* ---- 23/24 Links ---- */
TOOLS['links'] = () => {
  root.append(urlForm({ placeholder: 'example.com/page', button: 'Analyse links' }, async (u) => {
    busy('Downloading ' + u + '…');
    const { doc, base } = await getPage(u);
    const host = new URL(base).hostname.replace(/^www\./, '');
    const generic = /^(click here|here|read more|more|learn more|this|link|continue|go|details|view|see more|this page|website)$/i;
    const links = Array.from(doc.querySelectorAll('a[href]')).map((a) => {
      const href = a.getAttribute('href').trim(), abs = absUrl(href, base);
      const text = (a.textContent.replace(/\s+/g, ' ').trim() || (a.querySelector('img[alt]') ? '[img] ' + a.querySelector('img[alt]').getAttribute('alt') : '') || a.getAttribute('aria-label') || a.getAttribute('title') || '').trim();
      const rel = (a.getAttribute('rel') || '').toLowerCase();
      let kind = 'other';
      if (abs) { const lh = new URL(abs).hostname.replace(/^www\./, ''); kind = lh === host ? 'internal' : lh.endsWith('.' + host) ? 'subdomain' : 'external'; }
      else if (/^mailto:/i.test(href)) kind = 'email'; else if (/^tel:/i.test(href)) kind = 'phone'; else if (/^#/.test(href)) kind = 'anchor'; else if (/^javascript:/i.test(href)) kind = 'javascript';
      return { href, abs, text, rel, kind, blank: a.getAttribute('target') === '_blank', inNav: !!a.closest('nav,header,footer') };
    });
    const by = (k) => links.filter((l) => l.kind === k);
    const internal = by('internal').concat(by('subdomain')), external = by('external');
    const prob = [];
    const empty = links.filter((l) => (l.abs || l.kind === 'anchor') && !l.text);
    if (empty.length) prob.push({ sev: 'warning', msg: empty.length + ' link(s) have no text (no words, image alt or aria-label).', where: empty.slice(0, 5).map((l) => l.href).join('  ') });
    const gen = links.filter((l) => generic.test(l.text));
    if (gen.length) prob.push({ sev: 'notice', msg: gen.length + ' link(s) use generic text like "click here". Descriptive anchor text helps users and search engines.', where: Array.from(new Set(gen.map((l) => l.text))).slice(0, 6).join(', ') });
    const js = by('javascript'); if (js.length) prob.push({ sev: 'warning', msg: js.length + ' javascript: link(s), which search engines cannot follow.' });
    const nfInt = internal.filter((l) => /nofollow/.test(l.rel)); if (nfInt.length) prob.push({ sev: 'notice', msg: nfInt.length + ' internal link(s) are nofollow, which wastes link value inside your own site.' });
    const unsafe = external.filter((l) => l.blank && !/noopener|noreferrer/.test(l.rel)); if (unsafe.length) prob.push({ sev: 'notice', msg: unsafe.length + ' external link(s) open in a new tab without rel="noopener" (modern browsers add it automatically, older ones do not).' });
    if (internal.length < 3) prob.push({ sev: 'notice', msg: 'Only ' + internal.length + ' internal link(s). Linking to related pages helps visitors and spreads ranking signals.' });
    const statusBox = h('div');
    const uniq = Array.from(new Map(links.filter((l) => l.abs).map((l) => [l.abs.replace(/#.*$/, ''), l])).values());
    const n = Math.min(150, uniq.length);
    const check = btn('Check status of ' + n + ' link(s)', async () => {
      check.disabled = true; const res = [];
      await pool(uniq.slice(0, n), 4, async (l) => { const r = await remote(l.abs, 'status', null, l.kind === 'internal' ? 2 : 1).catch((e) => ({ error: 'x', message: e.message })); res.push([l, r]); }, (k, t) => { check.textContent = 'Checked ' + k + ' / ' + t; });
      const bad = res.filter(([, r]) => r.error || r.status >= 400);
      const red = res.filter(([, r]) => !r.error && (r.redirects || []).length);
      statusBox.replaceChildren(issues(bad.map(([l, r]) => ({ sev: [401, 403, 429, 999].includes(r.status) ? 'notice' : 'error', msg: (r.error ? r.message : 'HTTP ' + r.status) + ([401, 403, 429, 999].includes(r.status) ? ' (the site refuses automated checks; open it by hand)' : '') + ' · "' + (l.text || '(no text)').slice(0, 60) + '"', where: l.abs }))
        .concat(red.filter(([l]) => l.kind === 'internal').map(([l, r]) => ({ sev: 'notice', msg: 'Internal link redirects to ' + r.finalUrl + '; link to the final address.', where: l.abs }))), 'All ' + res.length + ' checked links work.'));
    });
    const row = (l) => [link(l.abs || l.href, (l.abs || l.href).replace(/^https?:\/\//, '').slice(0, 70)), l.text ? l.text.slice(0, 80) : h('span', { class: 'stt-badge sev-warning', text: 'no text' }), [l.rel.split(/\s+/).filter((x) => /nofollow|sponsored|ugc/.test(x)).join(' ') || 'follow', l.blank ? 'new tab' : '', l.inNav ? 'menu/footer' : ''].filter(Boolean).join(' · ')];
    out.replaceChildren(stats(stat('Links', links.length), stat('Internal', internal.length), stat('External', external.length), stat('Nofollow', links.filter((l) => /nofollow|sponsored|ugc/.test(l.rel)).length), stat('Unique domains linked', new Set(external.map((l) => new URL(l.abs).hostname)).size)),
      card('Problems', issues(prob, 'The links follow good practice.'), actions(check), statusBox),
      card('Internal links (' + internal.length + ')', internal.length ? table(['URL', 'Anchor text', 'Attributes'], internal.map(row)) : h('p', { text: 'None.' })),
      card('External links (' + external.length + ')', external.length ? table(['URL', 'Anchor text', 'Attributes'], external.map(row)) : h('p', { text: 'None.' })),
      by('email').length + by('phone').length + by('anchor').length ? card('Other links', table(['Link', 'Type', 'Text'], by('email').concat(by('phone'), by('anchor'), js).map((l) => [l.href.slice(0, 80), l.kind, l.text.slice(0, 60)]))) : null,
      actions(btn('Download CSV', () => download('links.csv', csv([['URL', 'Type', 'Anchor text', 'rel', 'New tab', 'In menu/footer'], ...links.map((l) => [l.abs || l.href, l.kind, l.text, l.rel, l.blank ? 'yes' : '', l.inNav ? 'yes' : ''])]), 'text/csv'))));
  }), out, limitNote('Analyses one page. Status checks cover up to 150 unique links. For a whole site, use the Website SEO Checker.'));
};

/* ---- 25 Hreflang ---- */
function hreflangEntries(doc, headers, base) {
  const e = doc ? Array.from(doc.querySelectorAll('link[rel~="alternate" i][hreflang]')).map((l) => ({ lang: l.getAttribute('hreflang'), href: absUrl(l.getAttribute('href') || '', base) || l.getAttribute('href') || '' })) : [];
  return e.concat(linkHeader(headers).filter((l) => /alternate/i.test(l.rel || '') && l.hreflang).map((l) => ({ lang: l.hreflang, href: absUrl(l.href, base) || l.href })));
}
TOOLS['hreflang'] = () => {
  root.append(urlForm({ placeholder: 'example.com/en/', button: 'Validate hreflang' }, async (u) => {
    busy('Downloading ' + u + '…');
    const first = await remote(u, 'page', null, 2);
    if (first.error) throw new Error(first.message);
    const base = first.finalUrl || u;
    const doc = first.body ? new DOMParser().parseFromString(first.body, 'text/html') : null;
    const norm = (x) => { try { const y = new URL(x); y.hash = ''; return y.href; } catch (e) { return x; } };
    const pages = new Map([[norm(base), { status: first.status, entries: hreflangEntries(doc, first.headers, base) }]]);
    const targets = Array.from(new Set(pages.get(norm(base)).entries.map((e) => norm(e.href)).filter((x) => x !== norm(base) && /^https?:/.test(x)))).slice(0, 20);
    busy('Checking ' + targets.length + ' alternate page(s) for return links…');
    await pool(targets, 4, async (t) => {
      const d = await remote(t, 'page', null, 1).catch((e) => ({ error: 'x', message: e.message }));
      if (d.error) { pages.set(t, { error: d.message, entries: [] }); return; }
      const dd = d.body ? new DOMParser().parseFromString(d.body, 'text/html') : null;
      pages.set(t, { status: (d.redirects || []).length ? 301 : d.status, entries: hreflangEntries(dd, d.headers, d.finalUrl || t), redirectedTo: (d.redirects || []).length ? d.finalUrl : null });
    });
    const probs = C.validateHreflang(base, pages);
    for (const [t, p] of pages) if (p.redirectedTo) probs.push({ sev: 'error', msg: 'This alternate redirects to ' + p.redirectedTo + '. Use the final URL in hreflang.', where: t });
    const start = pages.get(norm(base));
    out.replaceChildren(stats(stat('Language versions', start.entries.length), stat('Alternates checked', targets.length), stat('Errors', probs.filter((x) => x.sev === 'error').length, probs.some((x) => x.sev === 'error') ? 'error' : 'good')),
      card('Problems', issues(probs, 'hreflang is complete: valid codes, self-references and return links.')),
      start.entries.length ? card('Annotations on ' + base, table(['hreflang', 'URL', 'Answers', 'Links back'], start.entries.map((e) => { const p = pages.get(norm(e.href)); const back = norm(e.href) === norm(base) ? 'self' : p && p.entries ? (p.entries.some((x) => norm(x.href) === norm(base)) ? '✓' : '✕') : '—'; return [code(e.lang), link(e.href), p ? statusBadge(p.status, p.error ? 'error' : null) : '—', back]; }))) : null);
  }), out, limitNote('Reads hreflang from HTML <link> tags and HTTP Link headers (not from XML sitemaps) and checks up to 20 alternates.'));
};

/* ---- 26 UTM ---- */
TOOLS['utm'] = () => {
  const f = {}, mk = (k, label, ph, list) => { const id = 'stt-utm-' + k; f[k] = h('input', { id, type: 'text', placeholder: ph, list: list ? id + '-l' : null, spellcheck: 'false' }); return h('div', { class: 'stt-field' }, h('label', { for: id, class: 'stt-label', text: label }), f[k], list ? h('datalist', { id: id + '-l' }, list.map((x) => h('option', { value: x }))) : null); };
  const res = h('output', { class: 'stt-utm-out', for: 'stt-utm-base' }), warn = h('div');
  const run = () => {
    const r = C.buildUtm(f.base.value, { source: f.source.value, medium: f.medium.value, campaign: f.campaign.value, term: f.term.value, content: f.content.value, id: f.id.value });
    res.textContent = r.url || ''; warn.replaceChildren(r.error ? h('p', { class: 'stt-muted', text: r.error }) : issues(r.warnings.map((w) => ({ sev: 'notice', msg: w })), 'Ready to use.'));
  };
  root.append(card(null, h('div', { class: 'stt-fields' }, mk('base', 'Page address *', 'https://example.com/landing-page'), mk('source', 'Campaign source * (utm_source)', 'facebook, newsletter, google', ['google', 'facebook', 'instagram', 'linkedin', 'x', 'tiktok', 'youtube', 'newsletter', 'whatsapp']),
    mk('medium', 'Campaign medium * (utm_medium)', 'cpc, email, social', ['cpc', 'email', 'social', 'paid_social', 'display', 'affiliate', 'referral', 'organic_social', 'sms', 'qr']), mk('campaign', 'Campaign name * (utm_campaign)', 'december_sale'),
    mk('term', 'Term (utm_term, optional)', 'paid keyword'), mk('content', 'Content (utm_content, optional)', 'banner_a'), mk('id', 'Campaign ID (utm_id, optional)', '')),
    h('h3', { class: 'stt-h3', text: 'Your tagged link' }), res, actions(copyBtn(() => res.textContent, 'Copy link')), warn,
    limitNote('Built in your browser; nothing is sent anywhere. Google Analytics 4 reads utm_source, utm_medium, utm_campaign, utm_term, utm_content and utm_id.')));
  Object.values(f).forEach((x) => x.addEventListener('input', run)); run();
};

/* ---- 27 Readability ---- */
TOOLS['readability'] = () => {
  root.append(textOrUrl({ min: 30 }, (text) => {
    const r = C.readability(text);
    if (!r) throw new Error('Enter some text.');
    const sev = r.fleschReadingEase >= 60 ? 'good' : r.fleschReadingEase >= 30 ? 'warning' : 'error';
    out.replaceChildren(stats(stat('Flesch Reading Ease', r.fleschReadingEase, sev), stat('Grade level (Flesch–Kincaid)', r.fleschKincaidGrade), stat('Words', r.words), stat('Sentences', r.sentences), stat('Reading time', r.readingMinutes + ' min')),
      card('What it means', h('p', null, h('b', { text: r.level + '. ' }), r.fleschReadingEase >= 60 ? 'Most adults read this easily. For general web pages, aim for 60 or higher.' : 'Many readers will find this hard. Shorter sentences and everyday words raise the score.'),
        table(['Formula', 'Score', 'Meaning'], [['Flesch Reading Ease', String(r.fleschReadingEase), '0–100, higher is easier'], ['Flesch–Kincaid Grade', String(r.fleschKincaidGrade), 'US school grade'], ['Gunning Fog', String(r.gunningFog), 'years of schooling'], ['SMOG', r.smog == null ? 'needs 3+ sentences' : String(r.smog), 'years of schooling'], ['Coleman–Liau', String(r.colemanLiau), 'US grade'], ['Automated Readability Index', String(r.ari), 'US grade'], ['Words per sentence', String(r.avgWordsPerSentence), 'aim for under 20'], ['Syllables per word', String(r.avgSyllablesPerWord), ''], ['Complex words (3+ syllables)', r.complexWords + ' (' + (r.complexWords / r.words * 100).toFixed(1) + '%)', '']])),
      card('Long sentences (over 25 words)', r.longSentences.length ? h('ol', { class: 'stt-long' }, r.longSentences.slice(0, 30).map((s) => h('li', null, h('b', { text: s.words + ' words: ' }), s.text))) : h('p', { class: 'stt-ok', text: '✓ None.' })),
      limitNote('The formulas are designed for English text. Syllables are counted by a standard rule set, so scores can differ slightly from other tools.'));
  }), out);
};

/* ---- 28 Content similarity ---- */
TOOLS['similarity'] = () => {
  const A = h('textarea', { id: 'stt-a', rows: 8, placeholder: 'Text A, or a URL (https://…)' }), B = h('textarea', { id: 'stt-b', rows: 8, placeholder: 'Text B, or a URL (https://…)' });
  const resolve = async (v) => { const t = v.trim(); if (/^https?:\/\/\S+$/i.test(t) || /^[\w-]+(\.[\w-]+)+\/?\S*$/.test(t) && !/\s/.test(t)) { const { doc, base } = await getPage(normInput(t)); return { text: mainText(doc), label: base }; } return { text: t, label: 'pasted text' }; };
  const go = btn('Compare', async () => {
    if (!A.value.trim() || !B.value.trim()) { out.replaceChildren(h('p', { class: 'stt-err', text: 'Fill in both boxes with text or a web address.' })); return; }
    go.disabled = true; busy('Comparing…');
    try {
      const [a, b] = await Promise.all([resolve(A.value), resolve(B.value)]);
      const r = C.similarity(a.text, b.text);
      if (!r) throw new Error('One of the texts has no words.');
      const sev = r.overlapPct >= 50 ? 'error' : r.overlapPct >= 15 ? 'warning' : 'good';
      out.replaceChildren(stats(stat('Copied wording (5-word overlap)', r.overlapPct + '%', sev), stat('Of A found in B', r.containedInB + '%'), stat('Of B found in A', r.containedInA + '%'), stat('Topic/word similarity (cosine)', r.cosinePct + '%')),
        card('What it means', h('p', { text: r.overlapPct >= 50 ? 'Most of the wording is shared. Search engines usually show only one of two near-duplicate pages; rewrite one or use a canonical tag.' : r.overlapPct >= 15 ? 'Some passages are shared word for word. Fine for quotes or boilerplate, but rewrite them if both pages should rank.' : 'The texts use different wording.' }),
          h('p', { class: 'stt-muted', text: 'A: ' + a.label + ' (' + r.wordsA + ' words) · B: ' + b.label + ' (' + r.wordsB + ' words)' })),
        card('Shared passages', r.passages.length ? h('ol', { class: 'stt-long' }, r.passages.map((p) => h('li', null, h('b', { text: p.words + ' words: ' }), '"' + p.text + '"'))) : h('p', { text: 'No passage of five or more words appears in both.' })),
        limitNote('Compares the two texts with each other only; it does not search the web for copies.'));
    } catch (e) { fail(e); } finally { go.disabled = false; }
  }, 'btn btn-primary');
  root.append(card(null, h('div', { class: 'stt-cols2' }, h('div', null, h('label', { for: 'stt-a', class: 'stt-label', text: 'Text or page A' }), A), h('div', null, h('label', { for: 'stt-b', class: 'stt-label', text: 'Text or page B' }), B)), actions(go)), out);
};

/* ---- 29 Bulk status ---- */
TOOLS['bulk-status'] = () => {
  const ta = h('textarea', { id: 'stt-urls', rows: 10, placeholder: 'One address per line (up to 200)', spellcheck: 'false' });
  let rows = [];
  const go = btn('Check status', async () => {
    const p = C.parseUrlList(ta.value, 200);
    if (!p.urls.length) { out.replaceChildren(h('p', { class: 'stt-err', text: 'Enter at least one web address.' })); return; }
    go.disabled = true; rows = [];
    const prog = h('p', { text: 'Checked 0 / ' + p.urls.length }); out.replaceChildren(h('div', { class: 'stt-busy' }, h('div', { class: 'stt-spin', 'aria-hidden': 'true' }), prog));
    await pool(p.urls, 4, async (u) => { const d = await remote(u, 'status', null, 1).catch((e) => ({ error: 'x', message: e.message })); rows.push({ u, d }); }, (n, t) => { prog.textContent = 'Checked ' + n + ' / ' + t; });
    rows.sort((a, b) => p.urls.indexOf(a.u) - p.urls.indexOf(b.u));
    const cnt = (f) => rows.filter(f).length;
    out.replaceChildren(stats(stat('Checked', rows.length), stat('200 OK', cnt((r) => !r.d.error && r.d.status === 200 && !(r.d.redirects || []).length), 'good'), stat('Redirected', cnt((r) => (r.d.redirects || []).length), 'warning'), stat('4xx / 5xx / failed', cnt((r) => r.d.error || r.d.status >= 400), 'error')),
      p.extra ? limitNote(p.extra + ' more address(es) were skipped (limit 200).') : null, p.invalid.length ? limitNote('Not valid addresses: ' + p.invalid.slice(0, 10).join(', ')) : null,
      card('Results', table(['URL', 'Status', 'Redirects', 'Final URL', 'Time', 'Type'], rows.map(({ u, d }) => [link(u), statusBadge(d.status, d.error ? d.message : null), String((d.redirects || []).length), d.finalUrl && d.finalUrl !== u ? link(d.finalUrl) : '—', d.ms != null ? d.ms + ' ms' : '—', d.contentType || '—']))),
      actions(btn('Download CSV', () => download('url-status.csv', csv([['URL', 'Status', 'Error', 'Redirects', 'Redirect chain', 'Final URL', 'Time ms', 'Content type'], ...rows.map(({ u, d }) => [u, d.status || '', d.error ? d.message : '', (d.redirects || []).length, (d.redirects || []).map((r) => r.status).join(' > '), d.finalUrl || '', d.ms || '', d.contentType || ''])]), 'text/csv'), 'btn btn-primary')));
    go.disabled = false;
  }, 'btn btn-primary');
  root.append(card(null, h('label', { for: 'stt-urls', class: 'stt-label', text: 'Addresses' }), ta, actions(go), limitNote('Up to 200 addresses per run, checked 4 at a time. Each address follows up to 8 redirects.')), out);
};

/* ---- 30 URL & sitemap extractor ---- */
TOOLS['url-extractor'] = () => {
  const src = h('select', { id: 'stt-src' }, [['page', 'Links on the page'], ['sitemap', 'URLs in the XML sitemap(s)']].map(([v, t]) => h('option', { value: v, text: t })));
  const scope = h('select', { id: 'stt-scope' }, [['all', 'All'], ['internal', 'Same site only'], ['external', 'Other sites only']].map(([v, t]) => h('option', { value: v, text: t })));
  root.append(urlForm({ placeholder: 'example.com', button: 'Extract URLs', extra: [h('div', { class: 'stt-opts' }, h('label', { for: 'stt-src', class: 'stt-label', text: 'Extract' }), src, h('label', { for: 'stt-scope', class: 'stt-label', text: 'Keep' }), scope)] }, async (u) => {
    let urls = [], note = '';
    const host = new URL(u).hostname.replace(/^www\./, '');
    if (src.value === 'page') {
      busy('Downloading ' + u + '…');
      const { doc, base } = await getPage(u);
      const set = new Set();
      doc.querySelectorAll('a[href], area[href]').forEach((a) => { const x = absUrl(a.getAttribute('href'), base); if (x) set.add(x.replace(/#.*$/, '')); });
      urls = Array.from(set); note = 'from ' + base;
    } else {
      busy('Finding the sitemap…');
      const origin = new URL(u).origin;
      const rb = await remote(origin + '/robots.txt', 'page', null, 1).catch(() => ({}));
      let queue = rb.status === 200 && rb.body ? C.parseRobotsFull(rb.body).sitemaps.map((s) => s.url) : [];
      if (new URL(u).pathname !== '/') queue.unshift(u);
      if (!queue.length) queue = [origin + '/sitemap.xml'];
      const seen = new Set(), set = new Set(); let files = 0;
      while (queue.length && files < 25 && set.size < 50000) {
        const sm = queue.shift(); if (seen.has(sm)) continue; seen.add(sm); files++;
        busy('Reading sitemap ' + files + ': ' + sm);
        const d = await remote(sm, 'page', null, 1).catch(() => null);
        if (!d || d.error || d.status !== 200 || !d.body) continue;
        const p = parseSitemapDoc(d.body);
        if (p.error) continue;
        if (p.kind === 'index') queue.push(...p.items.map((x) => x.loc).filter(Boolean)); else p.items.forEach((x) => x.loc && set.size < 50000 && set.add(x.loc));
      }
      if (!files || !set.size) throw new Error('No readable XML sitemap was found (checked robots.txt and /sitemap.xml).');
      urls = Array.from(set); note = 'from ' + files + ' sitemap file(s)' + (queue.length ? ' (stopped at 25 files)' : '');
    }
    const isInt = (x) => { const hh = new URL(x).hostname.replace(/^www\./, ''); return hh === host || hh.endsWith('.' + host); };
    urls = urls.filter((x) => scope.value === 'all' || (scope.value === 'internal') === isInt(x));
    const filt = h('input', { type: 'search', placeholder: 'Filter (e.g. /blog/)', 'aria-label': 'Filter URLs' });
    const ta = h('textarea', { rows: 14, readonly: true, class: 'stt-mono', 'aria-label': 'Extracted URLs' });
    const count = h('p', { class: 'stt-muted' });
    const show = () => { const f = filt.value.trim().toLowerCase(); const v = f ? urls.filter((x) => x.toLowerCase().includes(f)) : urls; ta.value = v.join('\n'); count.textContent = v.length.toLocaleString() + ' URL(s) ' + note; };
    filt.addEventListener('input', show); show();
    out.replaceChildren(card(null, filt, count, ta, actions(copyBtn(() => ta.value), btn('Download TXT', () => download('urls.txt', ta.value)), btn('Download CSV', () => download('urls.csv', csv([['URL'], ...ta.value.split('\n').filter(Boolean).map((x) => [x])]), 'text/csv')),
      h('a', { class: 'btn btn-ghost', href: 'bulk-url-status-checker', text: 'Check their status →' }))));
  }), out, limitNote('Sitemaps: follows sitemap indexes up to 25 files and 50,000 URLs.'));
};

/* ---- 31 URL Link Extract: every URL of a domain from sitemaps, a live crawl and public web archives ---- */
const FW_RE = /challenge-platform|cf-error-details|Attention Required|Just a moment|sucuri|wordfence|imunify|bitninja|incapsula|imperva|ddos-guard|access denied/i;
function firewallOf(d) {
  if (!d || ![401, 403, 429, 503].includes(d.status)) return null;
  const hd = d.headers || {}, sv = String(hd.server || '').toLowerCase(), b = String(d.body || '').slice(0, 60000);
  if (hd['cf-mitigated'] || /cloudflare/.test(sv) || /challenge-platform|cf-error-details|Just a moment/i.test(b)) return 'Cloudflare';
  if (/sucuri/i.test(sv + b)) return 'Sucuri';
  if (/wordfence/i.test(b)) return 'Wordfence';
  return FW_RE.test(sv + b) ? 'a firewall' : null;
}
function urlType(u, mime) {
  const p = (() => { try { return new URL(u).pathname.toLowerCase(); } catch (e) { return ''; } })();
  const m = String(mime || '').toLowerCase();
  if (/\.(jpe?g|png|gif|webp|svg|avif|ico|bmp)$/.test(p) || m.startsWith('image/')) return 'image';
  if (/\.pdf$/.test(p) || m === 'application/pdf') return 'pdf';
  if (/\.(css|js|mjs|json|xml|txt|md|woff2?|ttf|map)$/.test(p) || /css|javascript|json|xml|font/.test(m)) return 'file';
  if (/\.(zip|rar|7z|gz|mp4|mp3|webm|mov|docx?|xlsx?|pptx?|apk|exe|dmg)$/.test(p) || /video|audio|zip|octet/.test(m)) return 'media';
  return 'page';
}
TOOLS['url-link-extract'] = () => {
  const opt = (id, text, on = true) => { const i = h('input', { id, type: 'checkbox', checked: on }); return [i, h('label', { class: 'stt-check' }, i, ' ' + text)]; };
  const [arch, archL] = opt('stt-arch', 'Include web archives (Wayback Machine & Common Crawl)');
  const [subs, subsL] = opt('stt-subs', 'Include subdomains (blog.mydomain.com…)');
  const depth = h('select', { id: 'stt-depth' }, [['100', '100 pages'], ['250', '250 pages'], ['500', '500 pages']].map(([v, t]) => h('option', { value: v, text: t, selected: v === '250' })));
  root.append(urlForm({ placeholder: 'mydomain.com', button: 'Extract all URLs', label: 'Domain', extra: [h('div', { class: 'stt-opts' }, h('label', { for: 'stt-depth', class: 'stt-label', text: 'Live crawl up to' }), depth, archL, subsL)] }, async (u) => {
    const start = new URL(u), host = start.hostname.toLowerCase().replace(/^www\./, ''), origin = start.origin;
    const max = +depth.value, withSubs = subs.checked;
    const map = new Map();
    const inScope = (hh) => { hh = hh.toLowerCase().replace(/^www\./, ''); return hh === host || (withSubs && hh.endsWith('.' + host)); };
    // archives also stored bits of JavaScript their crawlers mistook for links; drop those
    const JUNK = /[;{}<>"'`\\|]|%7[BbDd]|%3[Cc]|%22|&&|\(.*\)|\$\(|\bfunction\b|\.(?:val|attr|data|call)\(/;
    const add = (raw, src, info = {}) => {
      let v; try { v = new URL(String(raw).trim()); } catch (e) { return null; }
      if ((src === 'wayback' || src === 'cc') && JUNK.test(v.pathname + v.search)) return null;
      if (!/^https?:$/.test(v.protocol) || !inScope(v.hostname)) return null;
      v.hash = ''; if ((v.protocol === 'http:' && v.port === '80') || (v.protocol === 'https:' && v.port === '443')) v.port = '';
      const key = v.hostname.toLowerCase().replace(/^www\./, '') + (v.pathname.replace(/\/+$/, '') || '/') + v.search;
      let e = map.get(key);
      if (!e) { e = { url: v.href, src: new Set() }; map.set(key, e); }
      else if (v.protocol === 'https:' && e.url.startsWith('http:')) e.url = v.href;
      e.src.add(src);
      if (info.status != null) e.status = info.status;
      if (info.archived && !e.archived) e.archived = info.archived;
      if (info.mime && !e.mime) e.mime = info.mime;
      return e;
    };
    const st = { sitemap: { name: 'XML sitemaps', state: 'Waiting', n: 0 }, crawl: { name: 'Live crawl', state: 'Waiting', n: 0 }, wayback: { name: 'Wayback Machine', state: arch.checked ? 'Waiting' : 'Off', n: 0 }, cc: { name: 'Common Crawl', state: arch.checked ? 'Waiting' : 'Off', n: 0 } };
    const prog = h('div', { class: 'stt-table-wrap' });
    const drawProg = () => prog.replaceChildren(table(['Source', 'Status', 'URLs'], Object.values(st).map((s) => [s.name, h('span', { class: 'stt-badge ' + ({ Done: 'sev-good', Blocked: 'sev-error', Unavailable: 'sev-warning', Off: '' }[s.state.split(':')[0]] || 'sev-notice'), text: s.state }), String(s.n)])));
    const total = h('p', { class: 'stt-muted' });
    const recount = () => { const c = { sitemap: 0, crawl: 0, wayback: 0, cc: 0 }; for (const e of map.values()) for (const s of e.src) c[s]++; for (const k in c) st[k].n = c[k]; };
    let tick = setInterval(() => { recount(); drawProg(); total.textContent = map.size.toLocaleString() + ' unique URLs so far…'; }, 700);
    let stopCrawl = false;
    const stopBtn = btn('Stop and show results', () => { stopCrawl = true; stopBtn.disabled = true; stopBtn.textContent = 'Stopping…'; });
    out.replaceChildren(card('Collecting URLs for ' + host, h('div', { class: 'stt-busy' }, h('div', { class: 'stt-spin', 'aria-hidden': 'true' }), total), prog, actions(stopBtn)));
    drawProg();
    let blockedBy = null;

    const doSitemaps = async () => {
      st.sitemap.state = 'Reading robots.txt';
      const rb = await remote(origin + '/robots.txt', 'page', null, 1).catch(() => null);
      if (rb && firewallOf(rb)) { st.sitemap.state = 'Blocked: ' + firewallOf(rb); return; }
      const queue = rb && rb.status === 200 && rb.body ? C.parseRobotsFull(rb.body).sitemaps.map((s) => s.url) : [];
      queue.push(origin + '/sitemap.xml', origin + '/sitemap_index.xml', origin + '/wp-sitemap.xml');
      const seen = new Set(); let files = 0, read = 0, blockedFiles = 0, fwName = '';
      while (queue.length && files < 60 && map.size < 200000 && !stopCrawl) {
        const sm = queue.shift(); if (seen.has(sm)) continue; seen.add(sm); files++;
        st.sitemap.state = 'Reading file ' + files;
        const d = await remote(sm, 'page', null, 1).catch(() => null);
        if (!d || d.error || d.status !== 200 || d.body == null) { if (d && firewallOf(d)) { blockedFiles++; fwName = firewallOf(d); } continue; }
        if (/text\/plain/.test(d.contentType || '')) { d.body.split(/\r?\n/).forEach((l) => { add(l, 'sitemap'); }); read++; continue; }
        const p = parseSitemapDoc(d.body); if (p.error) continue; read++;
        if (p.kind === 'index') queue.push(...p.items.map((x) => x.loc).filter(Boolean));
        else p.items.forEach((x) => { if (x.loc) add(x.loc, 'sitemap'); });
      }
      st.sitemap.state = stopCrawl && queue.length ? 'Stopped after ' + read + ' file(s)' : read ? 'Done' + (blockedFiles ? ' (' + blockedFiles + ' file(s) blocked by ' + fwName + ')' : '') : blockedFiles ? 'Blocked: ' + fwName : 'Unavailable: no sitemap found';
    };

    const doCrawl = async () => {
      const queue = [start.href], seen = new Set([start.href]); let done = 0, live = true, inflight = 0;
      const worker = async () => {
        while (live && !stopCrawl && done < max) {
          if (!queue.length) { if (!inflight) break; await new Promise((r) => setTimeout(r, 150)); continue; }
          const url = queue.shift(); done++; inflight++;
          try { await crawlOne(url); } finally { inflight--; }
        }
      };
      const crawlOne = async (url) => {
        {
          st.crawl.state = 'Page ' + done + ' of up to ' + max;
          const d = await remote(url, 'page', null, 1).catch(() => null);
          if (!d) return;
          const fw = firewallOf(d);
          if (fw) { if (done <= 2) { blockedBy = fw + ' (HTTP ' + d.status + ')'; live = false; } return; }
          if (d.error) { if (done === 1) { st.crawl.state = 'Unavailable: ' + d.message; live = false; } return; }
          add(url, 'crawl', { status: (d.redirects || []).length ? d.redirects[0].status : d.status });
          const fin = d.finalUrl || url;
          if (fin !== url) add(fin, 'crawl', { status: d.status });
          if (d.status !== 200 || !/html/.test(d.contentType || '') || d.body == null) return;
          const doc = new DOMParser().parseFromString(d.body, 'text/html');
          doc.querySelectorAll('a[href], area[href], link[rel~="canonical"][href], link[rel~="alternate"][href], iframe[src]').forEach((a) => {
            const x = absUrl(a.getAttribute('href') || a.getAttribute('src'), fin); if (!x) return;
            const e2 = add(x, 'crawl'); if (!e2) return;
            const clean = x.replace(/#.*$/, '');
            // query-string variants (filters, carts, replies) are listed but not crawled
            if (!seen.has(clean) && !clean.includes('?') && urlType(clean) === 'page' && seen.size < max * 4) { seen.add(clean); queue.push(clean); }
          });
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      st.crawl.state = blockedBy ? 'Blocked: ' + blockedBy : st.crawl.state.startsWith('Unavailable') ? st.crawl.state : stopCrawl ? 'Stopped after ' + done + ' pages' : 'Done (' + done + ' pages)';
      if (stopCrawl) stopBtn.textContent = 'Finishing…';
    };

    const doArchive = async (src) => {
      if (!arch.checked) return;
      st[src].state = 'Searching the archive…';
      try {
        const r = await serverFetch(ENDPOINT + '?mode=archive&source=' + src + '&domain=' + encodeURIComponent(host), { cache: 'no-store', credentials: 'omit' });
        const j = await r.json().catch(() => null);
        if (!j || j.error) { st[src].state = 'Unavailable: ' + ((j && j.message) || 'HTTP ' + r.status); return; }
        j.urls.forEach(([x, s, m, t]) => add(x, src, { archived: { status: s, date: t }, mime: m }));
        st[src].state = 'Done' + (j.truncated ? ' (first ' + j.total.toLocaleString() + ')' : '');
      } catch (e) { st[src].state = 'Unavailable: could not reach the archive'; }
    };

    await Promise.all([doSitemaps(), doCrawl(), doArchive('wayback'), doArchive('cc')]);
    clearInterval(tick); recount(); drawProg();
    // live URLs first, then archived pages that worked when archived, then the rest; A-Z inside each group
    const rank = (e) => e.src.has('crawl') || e.src.has('sitemap') ? 0 : e.archived && /^[23]/.test(e.archived.status) ? 1 : 2;
    const all = [...map.values()].map((e) => Object.assign(e, { type: urlType(e.url, e.mime) })).sort((a, b) => rank(a) - rank(b) || a.url.localeCompare(b.url));
    if (!all.length) throw new Error('No URLs were found for ' + host + '.' + (blockedBy ? ' ' + blockedBy.split(' (')[0] + ' blocked our crawler and the archives have no copies of this site.' : ' Check the spelling of the domain.'));
    renderUle(all, { host, st, blockedBy, prog });
  }), out, limitNote('Live crawl: up to 500 pages, 6 at a time (you can stop it early). Archives: up to 20,000 URLs each, cached for 24 hours. We read public pages and archive indexes only; we never bypass a site\u2019s firewall.'));
};
const SRC_LABEL = { sitemap: 'Sitemap', crawl: 'Crawl', wayback: 'Wayback', cc: 'Common Crawl' };
function renderUle(all, { host, st, blockedBy, prog }) {
  const count = (f) => all.filter(f).length;
  const onlyArch = (e) => !e.src.has('crawl') && !e.src.has('sitemap');
  const q = h('input', { type: 'search', placeholder: 'Filter, e.g. /blog/', 'aria-label': 'Filter URLs' });
  const typeSel = h('select', { 'aria-label': 'Type' }, [['', 'All types'], ['page', 'Pages'], ['image', 'Images'], ['pdf', 'PDFs'], ['file', 'CSS/JS/other files'], ['media', 'Media & downloads']].map(([v, t]) => h('option', { value: v, text: t })));
  const srcSel = h('select', { 'aria-label': 'Source' }, [['', 'All sources'], ['live', 'On the live site (sitemap or crawl)'], ['sitemap', 'In sitemaps'], ['crawl', 'Found by crawling'], ['archive', 'Only in archives (old or unlinked)']].map(([v, t]) => h('option', { value: v, text: t })));
  const stSel = h('select', { 'aria-label': 'Status' }, [['', 'Any status'], ['ok', 'Working (2xx)'], ['redir', 'Redirects (3xx)'], ['broken', 'Broken (4xx/5xx)'], ['unknown', 'Not checked yet']].map(([v, t]) => h('option', { value: v, text: t })));
  const listWrap = h('div');
  const info = h('p', { class: 'stt-muted' });
  const msg = h('p', { class: 'stt-limit', role: 'status', 'aria-live': 'polite' });
  const filtered = () => {
    const f = q.value.trim().toLowerCase();
    return all.filter((e) => (!f || e.url.toLowerCase().includes(f)) && (!typeSel.value || e.type === typeSel.value)
      && (!srcSel.value || (srcSel.value === 'live' ? !onlyArch(e) : srcSel.value === 'archive' ? onlyArch(e) : e.src.has(srcSel.value)))
      && (!stSel.value || (stSel.value === 'unknown' ? e.status == null : e.status != null && (stSel.value === 'ok' ? e.status >= 200 && e.status < 300 : stSel.value === 'redir' ? e.status >= 300 && e.status < 400 : (e.status === 0 || e.status >= 400)))));
  };
  const statusCell = (e) => e.status != null ? statusBadge(e.status, e.err)
    : e.archived ? h('span', { class: 'stt-muted', text: 'archived ' + (e.archived.status || '') + (e.archived.date ? ' · ' + e.archived.date.slice(0, 4) : '') }) : h('span', { class: 'stt-muted', text: '—' });
  const show = () => {
    const v = filtered();
    info.textContent = v.length.toLocaleString() + ' of ' + all.length.toLocaleString() + ' URLs' + (v.length > 500 ? ' (showing the first 500; downloads include all ' + v.length.toLocaleString() + ')' : '');
    listWrap.replaceChildren(table(['URL', 'Found in', 'Type', 'Status'], v.slice(0, 500).map((e) => [link(e.url), h('span', null, [...e.src].map((s) => h('span', { class: 'stt-badge', text: SRC_LABEL[s] }))), e.type, statusCell(e)])));
  };
  [q, typeSel, srcSel, stSel].forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', show));
  const rows = () => filtered().map((e) => [e.url, [...e.src].map((s) => SRC_LABEL[s]).join(' + '), e.type, e.status ?? '', e.archived ? e.archived.status : '', e.archived && e.archived.date ? e.archived.date.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') : '']);
  const check = btn('Check live status (up to 300)', async (ev) => {
    const b = ev.currentTarget, todo = filtered().filter((e) => e.status == null).slice(0, 300);
    if (!todo.length) { msg.textContent = 'Every URL in this list already has a status.'; return; }
    b.disabled = true; let n = 0;
    const work = async () => { while (todo.length) { const e = todo.shift(); try { const d = await remote(e.url, 'status', null, 1); e.status = d.error ? 0 : d.status; e.err = d.error ? (d.error === 'dns' ? 'no DNS' : d.error) : (firewallOf(d) ? 'firewall ' + d.status : null); } catch (x) { msg.textContent = x.message; todo.length = 0; } n++; msg.textContent = 'Checked ' + n + '…'; } };
    await Promise.all([work(), work(), work(), work()]);
    msg.textContent = 'Checked ' + n + ' URL(s).' + (blockedBy ? ' Status codes from a firewall-protected site may show the firewall\u2019s answer instead of the page\u2019s.' : '');
    b.disabled = false; show();
  });
  const blockCard = blockedBy ? h('div', { class: 'stt-alert', role: 'note' }, h('b', { text: blockedBy.split(' (')[0] + ' blocked our live crawler ' + '(' + blockedBy.split(' (')[1] }),
    h('p', { text: 'The list below comes from what was still reachable: XML sitemaps (if the firewall allowed them) and the Wayback Machine and Common Crawl archives, which saved this site\u2019s pages when they crawled it. Archive URLs can include old pages that no longer exist; use "Check live status" to see which still work.' }),
    h('p', { text: 'If this is your site, allow our checker\u2019s IP address 92.249.46.139' + (/^Cloudflare/.test(blockedBy) ? ' in Cloudflare (Security \u2192 WAF \u2192 Custom rules \u2192 action Skip)' : ' in your firewall') + ' to crawl the live site too.' })) : null;
  out.replaceChildren(
    blockCard,
    card('URLs found for ' + host, stats(stat('Unique URLs', all.length.toLocaleString(), 'good'), stat('In sitemaps', count((e) => e.src.has('sitemap')).toLocaleString()), stat('Found by crawling', count((e) => e.src.has('crawl')).toLocaleString()), stat('Only in archives', count(onlyArch).toLocaleString()), stat('Pages', count((e) => e.type === 'page').toLocaleString())), prog),
    card(null, h('div', { class: 'stt-opts' }, q, typeSel, srcSel, stSel), info,
      actions(copyBtn(() => filtered().map((e) => e.url).join('\n'), 'Copy URLs'), btn('Download CSV', () => download('urls-' + host + '.csv', csv([['URL', 'Found in', 'Type', 'Live status', 'Archived status', 'First archived'], ...rows()]), 'text/csv'), 'btn btn-primary'), btn('Download TXT', () => download('urls-' + host + '.txt', filtered().map((e) => e.url).join('\n'))), check),
      msg, listWrap));
  show();
}

/* ---- 32 Website status checker (worldwide, with globe) ---- */
TOOLS['site-status'] = () => {
  const holder = h('div');
  root.append(holder, out);
  import('./site-status.js?v=4').then((m) => m.mount(holder, { h, urlForm, out, card, table, stats, stat, statusBadge, limitNote, actions, btn }))
    .catch(() => { holder.textContent = 'The status checker could not load. Please reload the page.'; });
};

/* ============================================================ start */
if (root && TOOLS[TOOL]) { root.replaceChildren(); TOOLS[TOOL](); }
else if (root) root.textContent = 'This tool could not start.';
export { TOOLS };

/* Builds the popup view. Uses only DOM APIs, so the same code runs in the popup and in the test page. */
const el = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
};
const SITE = 'https://socialtush.com/';
const tool = (slug, url, label) => el('a', { class: 'tool', href: SITE + slug + '?url=' + encodeURIComponent(url), target: '_blank', rel: 'noopener', text: label });

export function renderError(root, msg) { root.replaceChildren(el('p', { class: 'err', text: msg })); }

export function render(root, page, a) {
  const s = a.summary;
  const grade = a.score >= 80 ? 'good' : a.score >= 50 ? 'mid' : 'bad';
  const issues = a.issues.length
    ? el('ul', { class: 'issues' }, a.issues.map((i) => el('li', { class: i.sev }, el('span', { class: 'dot', 'aria-label': i.sev }), el('div', null, el('b', { text: i.area + ': ' }), i.msg))))
    : el('p', { class: 'ok', text: '✓ No problems found on this page.' });
  const row = (k, v, cls) => el('tr', null, el('th', { text: k }), el('td', { class: cls || null }, v || el('span', { class: 'muted', text: '(none)' })));
  const tabs = {
    Issues: () => issues,
    Tags: () => el('table', { class: 'kv' },
      row('Title', s.title ? s.title + ' (' + s.fit.title.chars + ' chars, ≈' + s.fit.title.px + ' px)' : ''),
      row('Description', s.desc ? s.desc + ' (' + s.fit.description.chars + ' chars)' : ''),
      row('H1', s.h1.join(' | ')),
      row('Canonical', s.canon),
      row('Robots', page.robots || 'index, follow (default)'),
      row('Language', page.lang),
      row('Viewport', page.viewport),
      row('og:image', page.og.image),
      row('Schema', page.schema.length ? Array.from(new Set(page.schema)).join(', ') : ''),
      row('hreflang', page.hreflang.length ? page.hreflang.length + ' versions' : '')),
    Headings: () => page.headings.length ? el('ol', { class: 'outline' }, page.headings.map((h) => el('li', { style: 'margin-left:' + (h.level - 1) * 10 + 'px' }, el('span', { class: 'tag', text: 'H' + h.level }), h.text || '(empty)'))) : el('p', { class: 'muted', text: 'No headings.' }),
    Content: () => el('div', null,
      el('div', { class: 'stats' }, stat('Words', s.words), stat('Flesch', s.readability ? s.readability.fleschReadingEase : '–'), stat('Internal links', s.counts.internal), stat('External', s.counts.external), stat('Images', s.counts.images), stat('No alt', s.counts.noAlt)),
      el('h3', { text: 'Top words' }), el('p', { class: 'words', text: (s.top[1] || []).map((w) => w.phrase + ' ' + w.count).join(' · ') || '—' }),
      el('h3', { text: 'Top phrases' }), el('p', { class: 'words', text: (s.top[2] || []).map((w) => w.phrase + ' ' + w.count).join(' · ') || '—' }))
  };
  const panel = el('div', { class: 'panel', role: 'tabpanel' });
  const btns = Object.keys(tabs).map((name, i) => el('button', { type: 'button', role: 'tab', 'aria-selected': i ? 'false' : 'true', text: name + (name === 'Issues' ? ' (' + a.issues.length + ')' : ''),
    onclick: (e) => { btns.forEach((b) => b.setAttribute('aria-selected', 'false')); e.currentTarget.setAttribute('aria-selected', 'true'); panel.replaceChildren(tabs[name]()); } }));
  panel.replaceChildren(tabs.Issues());
  root.replaceChildren(
    el('div', { class: 'head' }, el('div', { class: 'score ' + grade }, el('b', { text: String(a.score) }), el('span', { text: 'page score' })),
      el('div', { class: 'url' }, el('b', { text: (() => { try { return new URL(page.url).hostname; } catch (e) { return page.url; } })() }), el('span', { text: page.url }))),
    el('div', { class: 'tabs', role: 'tablist' }, btns), panel,
    el('div', { class: 'more' }, el('span', { text: 'Go deeper (opens socialtush.com):' }),
      tool('seo-checker', page.url, 'Full site audit'), tool('page-speed-test', page.url, 'Speed'), tool('mobile-seo-test', page.url, 'Mobile'), tool('schema-validator', page.url, 'Schema'), tool('open-graph-checker', page.url, 'Social preview'), tool('redirect-checker', page.url, 'Redirects')),
    el('p', { class: 'muted small', text: 'Checks the page as it is loaded in this tab. Nothing is sent anywhere unless you open a tool above.' }));
  function stat(l, v) { return el('div', { class: 'st' }, el('b', { text: String(v) }), el('span', { text: l })); }
}

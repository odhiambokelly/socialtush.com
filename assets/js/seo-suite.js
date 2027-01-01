/* SocialTush /seo: keyword research, SERP analysis, rank tracking, backlink checker, site explorer.
   Every number comes from a named free source; nothing is estimated or invented. What a source cannot tell is left out.
   This page never uses the paid data service. Projects and favourites stay in this browser. */
import { research, fetchJson } from './seo-keywords.js?v=11';
import { ENDPOINT, toCsv } from './seo-audit.js?v=10';
import { parseGsc, unzip, movement, scoreBand, difficulty, findLinks, cleanHost } from './seo-suite-core.js?v=1';

const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('data');
const DATA = LOCAL ? 'http://127.0.0.1:' + parseInt(LOCAL, 10) + '/data.php' : ENDPOINT.replace('fetch.php', 'data.php');
const $ = (id) => document.getElementById(id);
const fmt = (n) => n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US');
const COUNTRY = { ke: 'Kenya', ug: 'Uganda', tz: 'Tanzania', rw: 'Rwanda', ng: 'Nigeria', gh: 'Ghana', za: 'South Africa', eg: 'Egypt', us: 'United States', gb: 'United Kingdom', ca: 'Canada', au: 'Australia', in: 'India', pk: 'Pakistan', ae: 'United Arab Emirates', de: 'Germany', fr: 'France', es: 'Spain', br: 'Brazil' };
const LANG = { en: 'English', sw: 'Swahili', fr: 'French', es: 'Spanish', pt: 'Portuguese', de: 'German', ar: 'Arabic', hi: 'Hindi' };
let STATUS = null;

/* ---------- small helpers ---------- */
function h(tag, a, ...kids) {
  const e = document.createElement(tag);
  for (const k in a || {}) {
    const v = a[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const S = (tag, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
const msg = (t, err) => h('p', { class: 'sx-msg' + (err ? ' err' : ''), role: err ? 'alert' : 'status', text: t });
const LIMIT = { status: 10, links: 25, scores: 25, archive: 95 }; /* seconds to wait for an answer; 45 for the rest */
async function get(base, q, signal) {
  const { status, data: d } = await fetchJson(base + '?' + new URLSearchParams(q), signal, LIMIT[q.mode] || 45);
  if (!d) throw new Error('The data service gave an unreadable answer (HTTP ' + status + ').');
  if (d.error) { const e = new Error(d.message || 'Not available right now.'); e.code = d.error; throw e; }
  return d;
}
function save(name, text, type = 'text/csv;charset=utf-8') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('st-seo-' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('st-seo-' + k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
const scoreEl = (v) => v === null || v === undefined ? h('span', { text: '–', title: 'Not in the link index' }) : h('span', { class: 'sx-score s' + scoreBand(v).n, title: scoreBand(v).label + ' link score', text: String(v) });
const tile = (v, label, note) => h('div', { class: 'sx-card sx-tile' }, h('span', { text: label }), h('b', { text: v }), note && h('small', { text: note }));
const empty = (t, d) => h('div', { class: 'sx-empty' }, h('b', { text: t }), d);
const ext = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener nofollow', text: text || url });
const day = (s) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const options = (o, sel, first) => [first && h('option', { value: '', text: first }), ...Object.entries(o).map(([v, t]) => h('option', { value: v, text: t, selected: v === sel }))];
function busy(btn, on, label) { if (on) { btn.dataset.t = btn.textContent; btn.textContent = label || 'Working…'; btn.disabled = true; } else { btn.textContent = btn.dataset.t || btn.textContent; btn.disabled = false; } }
/** runs one job per form: a newer submit cancels the older one */
function runner(form, out, job) {
  let ac = null;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (ac) ac.abort(); const me = ac = new AbortController(), btn = form.querySelector('[type=submit]');
    if (!btn.disabled) busy(btn, true);
    try { await job(me.signal); } catch (x) { if (x.name !== 'AbortError' && ac === me) out.replaceChildren(msg(x.message, true)); } finally { if (ac === me) busy(btn, false); }
  });
}
function ring(v) {
  const r = 38, c = 2 * Math.PI * r;
  return S('svg', { viewBox: '0 0 92 92', class: 'sx-ring', role: 'img', 'aria-label': 'Link score ' + (v ?? 'not available') + ' out of 100' },
    S('circle', { cx: 46, cy: 46, r, fill: 'none', stroke: '#e2ebe8', 'stroke-width': 9 }),
    S('circle', { cx: 46, cy: 46, r, fill: 'none', stroke: '#0b7f7c', 'stroke-width': 9, 'stroke-linecap': 'round', 'stroke-dasharray': `${c * (v || 0) / 100} ${c}`, transform: 'rotate(-90 46 46)' }),
    Object.assign(S('text', { x: 46, y: 55, 'text-anchor': 'middle' }), { textContent: v ?? '–' }));
}
/** one-series line chart with crosshair and tooltip; pts = [{label, v}] */
function line(pts, { unit = '', invert = false, name = 'Value', min, max } = {}) {
  const W = 560, H = 190, L = 46, R = 10, T = 12, B = 26, vs = pts.map((p) => p.v);
  let lo = min ?? Math.min(...vs), hi = max ?? Math.max(...vs); if (lo === hi) { lo = Math.max(0, lo - 1); hi += 1; }
  const x = (i) => L + (pts.length < 2 ? .5 : i / (pts.length - 1)) * (W - L - R), y = (v) => { const k = (v - lo) / (hi - lo); return T + (invert ? k : 1 - k) * (H - T - B); };
  const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${name}: from ${fmt(vs[0])} to ${fmt(vs[vs.length - 1])}${unit}`, tabindex: 0 });
  const txt = (a, t) => { const e = S('text', { class: 'ax', ...a }); e.textContent = t; return e; };
  for (const v of [lo, (lo + hi) / 2, hi]) svg.append(S('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: '#e2ebe8' }), txt({ x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, fmt(Math.round(v))));
  svg.append(txt({ x: L, y: H - 6 }, pts[0].label), txt({ x: W - R, y: H - 6, 'text-anchor': 'end' }, pts[pts.length - 1].label));
  svg.append(S('path', { d: pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(''), fill: 'none', stroke: '#0b7f7c', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const cross = S('line', { y1: T, y2: H - B, stroke: '#6a7877', 'stroke-dasharray': '3 3', visibility: 'hidden' }), dot = S('circle', { r: 5, fill: '#0b7f7c', stroke: '#fff', 'stroke-width': 2, visibility: pts.length === 1 ? 'visible' : 'hidden', cx: x(0), cy: y(vs[0]) });
  svg.append(cross, dot);
  const tip = h('div', { class: 'sx-tip', hidden: true }), box = h('div', { class: 'sx-chart' }, svg, tip); let at = pts.length - 1;
  const show = (i) => { at = i; const px = x(i); cross.setAttribute('x1', px); cross.setAttribute('x2', px); dot.setAttribute('cx', px); dot.setAttribute('cy', y(pts[i].v)); cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.textContent = `${pts[i].label}: ${fmt(pts[i].v)}${unit}`; const w = box.clientWidth, half = tip.offsetWidth / 2; tip.style.left = Math.min(w - half, Math.max(half, px / W * w)) + 'px'; tip.style.top = y(pts[i].v) / H * svg.clientHeight - 6 + 'px'; };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); if (pts.length > 1) dot.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); show(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (pts.length - 1))))); });
  svg.addEventListener('pointerleave', hide); svg.addEventListener('focus', () => show(at)); svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(Math.max(0, Math.min(pts.length - 1, at + d))); } });
  return box;
}
/** sortable table; cols = [{k, t, num, opt, v(row) for sorting, cell(row)}] */
function table(cols, { sort, dir = -1, caption, rowClass, limit = 200 } = {}) {
  let rows = [], key = sort, d = dir, shown = limit;
  const body = h('tbody'), more = h('button', { type: 'button', class: 'btn btn-ghost btn-s', style: 'margin:12px 14px', hidden: true, onclick: () => { shown += limit; draw(); } });
  const ths = cols.map((c) => h('th', { scope: 'col', class: (c.num ? 'num' : '') + (c.opt ? ' opt' : '') }, c.v ? h('button', { type: 'button', onclick: () => { if (key === c.k) d = -d; else { key = c.k; d = c.num && !c.asc ? -1 : 1; } draw(); } }, c.t) : h('span', { text: c.t })));
  function sorted() { const c = cols.find((x) => x.k === key); if (!c || !c.v) return rows; return rows.slice().sort((a, b) => { const p = c.v(a), q = c.v(b); if (p === q) return 0; if (p === null || p === undefined) return 1; if (q === null || q === undefined) return -1; return (p > q ? 1 : -1) * d; }); }
  function draw() {
    ths.forEach((t, i) => cols[i].k === key ? t.setAttribute('aria-sort', d > 0 ? 'ascending' : 'descending') : t.removeAttribute('aria-sort'));
    body.replaceChildren(...sorted().slice(0, shown).map((r) => h('tr', { class: rowClass ? rowClass(r) : null }, cols.map((c) => h('td', { class: (c.num ? 'num' : '') + (c.opt ? ' opt' : '') }, c.cell ? c.cell(r) : String(r[c.k] ?? '–'))))));
    more.hidden = rows.length <= shown; more.textContent = `Show more (${fmt(rows.length - shown)} left)`;
  }
  return { el: h('div', {}, h('div', { class: 'sx-scroll', tabindex: 0, role: 'region', 'aria-label': caption }, h('table', {}, h('caption', { class: 'sx-vh', text: caption }), h('thead', {}, h('tr', {}, ths)), body)), more), set(r) { rows = r; draw(); }, draw, sorted };
}
/* until the server has answered, Google checks count as available: the page must never wait for the server */
const serpOk = () => !STATUS || !!STATUS.serp;
const costNote = () => !STATUS || !STATUS.serp || STATUS.serp.left === null ? '' : !STATUS.serp.available ? 'This month’s free Google searches are used up. They renew every month; results saved in the last 7 days still open.' : `${fmt(STATUS.serp.left)} free Google searches left this month, shared by all visitors. A result saved in the last 7 days costs nothing.`;

/* ---------- 1. keyword research ---------- */
function keywords(root) {
  const out = h('div'), q = h('input', { type: 'text', maxlength: 80, required: true, placeholder: 'e.g. seo agency', autocomplete: 'off' }), gl = h('select', {}, options(COUNTRY, 'us', 'Anywhere')), hl = h('select', {}, options(LANG, 'en'));
  const form = h('form', { class: 'sx-card' }, h('div', { class: 'sx-bar' }, h('label', { class: 'grow' }, 'Keyword', q), h('label', {}, 'Country', gl), h('label', {}, 'Language', hl), h('button', { class: 'btn btn-primary', type: 'submit', text: 'Find keywords' })));
  root.append(form, out);
  const favs = new Set(store.get('favs', []));
  runner(form, out, async (signal) => {
    const seed = q.value.trim(); if (!seed) return out.replaceChildren(msg('Enter a keyword first.', true));
    const bar = h('i'), note = h('span', { text: 'Asking Google and YouTube what people search for…' });
    out.replaceChildren(h('div', { class: 'sx-msg', role: 'status' }, note, h('div', { class: 'sx-prog' }, bar)));
    const res = await research(seed, { hl: hl.value, gl: gl.value }, (p) => { bar.style.width = p.done / p.total * 100 + '%'; note.textContent = `Checked ${p.done} of ${p.total} searches, ${fmt(p.found)} keywords found…`; }, signal);
    if (signal.aborted) return;
    if (!res.rows.length) return out.replaceChildren(msg('No suggestions exist for this keyword. Try a shorter or more common one.'));
    if (!res.rows.some((r) => r.keyword === res.seed)) res.rows.unshift({ keyword: res.seed, intent: '–', question: false, place: null, engines: [] });
    res.rows.sort((a, b) => (b.keyword === res.seed) - (a.keyword === res.seed));
    res.rows.forEach((r, i) => { r.order = i; r.rel = undefined; });
    view(res);
  });
  function view(res) {
    let pick = 'all', sel = null;
    const side = h('aside', { class: 'sx-card sx-side', 'aria-label': 'Selected keyword', 'aria-live': 'polite' }), find = h('input', { type: 'search', placeholder: 'Filter keywords', 'aria-label': 'Filter keywords' }), intent = h('select', { 'aria-label': 'Search intent' }, h('option', { value: '', text: 'Any intent' }), [...new Set(res.rows.map((r) => r.intent))].filter((x) => x !== '–').sort().map((x) => h('option', { value: x, text: x[0].toUpperCase() + x.slice(1) })));
    const count = h('span', { class: 'sx-url', role: 'status' }), loadBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-s', onclick: () => interest() });
    const t = table([
      { k: 'fav', t: 'Save', cell: (r) => h('button', { type: 'button', class: 'star', 'aria-pressed': String(favs.has(r.keyword)), 'aria-label': 'Save ' + r.keyword, text: favs.has(r.keyword) ? '★' : '☆', onclick: () => { favs.has(r.keyword) ? favs.delete(r.keyword) : favs.add(r.keyword); store.set('favs', [...favs]); apply(); } }) },
      { k: 'keyword', t: 'Keyword', v: (r) => r.keyword, cell: (r) => h('button', { type: 'button', class: 'lnk', text: r.keyword, onclick: () => open(r) }) },
      { k: 'intent', t: 'Intent', opt: true, v: (r) => r.intent, cell: (r) => r.intent === '–' ? '–' : h('span', { class: 'sx-chip', text: r.intent }) },
      { k: 'engines', t: 'Suggested by', opt: true, v: (r) => r.engines.length, cell: (r) => r.engines.map((e) => ({ google: 'Google', ddg: 'DuckDuckGo', youtube: 'YouTube' }[e])).join(', ') || 'Your keyword' },
      { k: 'rel', t: 'Interest vs. yours', num: true, v: (r) => r.rel ?? null, cell: (r) => r.rel === undefined ? h('span', { class: 'sx-url', text: 'not loaded' }) : r.rel === null ? h('span', { class: 'sx-url', text: res.flat ? 'cannot compare' : 'too low to measure' }) : h('div', { class: 'sx-meter' }, h('span', {}, h('i', { style: `width:${Math.min(100, r.rel / Math.max(...res.rows.map((x) => x.rel || 0)) * 100)}%` })), r.rel < 1 ? 'under 1%' : r.rel + '%') }],
      { sort: 'order', caption: 'Keyword ideas', rowClass: (r) => r === sel ? 'on' : null, limit: 100 });
    const seg = h('div', { class: 'sx-seg', role: 'group', 'aria-label': 'Keyword type' }, [['all', 'All'], ['q', 'Questions'], ['place', 'With a place'], ['long', 'Long-tail'], ['fav', 'Saved']].map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(v === pick), text: l, onclick: (e) => { pick = v; seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.target))); apply(); } })));
    const list = () => res.rows.filter((r) => (pick === 'all' || (pick === 'q' && r.question) || (pick === 'place' && r.place) || (pick === 'long' && r.keyword.split(' ').length > 3) || (pick === 'fav' && favs.has(r.keyword))) && (!intent.value || r.intent === intent.value) && r.keyword.includes(find.value.trim().toLowerCase()));
    function apply() { const l = list(); t.set(l); count.textContent = `${fmt(l.length)} of ${fmt(res.rows.length)} keywords`; loadBtn.hidden = !l.some((r) => r.rel === undefined && r.keyword !== res.seed); loadBtn.textContent = 'Load interest for the next 12'; }
    find.addEventListener('input', apply); intent.addEventListener('change', apply);
    /* interest: each batch holds the searched keyword plus four others on one shared Google Trends scale */
    async function interest() {
      busy(loadBtn, true, 'Loading interest…'); const todo = t.sorted().filter((r) => r.rel === undefined && r.keyword !== res.seed).slice(0, 12);
      try {
        for (let i = 0; i < todo.length; i += 4) {
          const b = todo.slice(i, i + 4), d = await get(ENDPOINT, { mode: 'trendscmp', kws: [res.seed, ...b.map((r) => r.keyword)].join('|'), geo: res.gl });
          const base = d.average[0]; if (!base) { warn.replaceChildren(msg('Google Trends has too little data for “' + res.seed + '” here to compare interest. Try “Anywhere” or a broader keyword.')); res.flat = true; res.rows.forEach((r) => { if (r.rel === undefined) r.rel = null; }); break; }
          b.forEach((r) => { const v = d.average[d.keywords.indexOf(r.keyword)]; r.rel = v ? Math.round(v / base * 100) || 0.5 : null; }); const s = res.rows.find((r) => r.keyword === res.seed); if (s) s.rel = 100; t.draw();
        }
      } catch (e) { warn.replaceChildren(msg(e.message, true)); }
      busy(loadBtn, false); apply();
    }
    const warn = h('div');
    async function open(r) {
      sel = r; t.draw(); side.replaceChildren(h('div', { class: 'sx-box' }, h('h3', { text: r.keyword }), h('p', { text: 'Loading Google Trends…' })));
      const top = h('div', { class: 'sx-box' }, h('h3', { text: r.keyword }), h('p', {}, (res.gl ? COUNTRY[res.gl] : 'Anywhere') + ' · ', r.intent === '–' ? '' : h('span', { class: 'sx-chip', text: r.intent })));
      let tr = null, err = null; try { tr = await get(ENDPOINT, { mode: 'trends', kw: r.keyword, geo: res.gl }); } catch (e) { err = e; }
      if (sel !== r) return;
      const parts = [top];
      if (!tr) top.append(msg(err.message, true));
      else if (!tr.timeline.some((p) => p.v)) top.append(h('p', { text: 'Too few searches for Google Trends to measure. The keyword is real (Google suggests it), but demand is low here.' }));
      else {
        top.append(h('p', {}, h('b', { text: 'Interest over 12 months ' }), tr.change === null ? '' : h('span', { class: tr.change >= 0 ? 'up' : 'down', text: (tr.change >= 0 ? '▲ ' : '▼ ') + Math.abs(tr.change) + '% between the first and second half' })), line(tr.timeline.map((p) => ({ label: p.label, v: p.v })), { name: 'Google Trends interest', min: 0, max: 100 }), h('p', { class: 'sx-url', text: '100 is the busiest week for this keyword. It is not a number of searches.' }));
        if (tr.places.length) parts.push(h('div', { class: 'sx-box' }, h('h3', { text: tr.placeType === 'country' ? 'Strongest countries' : 'Strongest regions' }), h('ul', { class: 'sx-list' }, tr.places.slice(0, 6).map((p) => h('li', {}, h('span', { text: p.name }), h('b', { text: String(p.v) }))))));
        if (tr.related.rising.length) parts.push(h('div', { class: 'sx-box' }, h('h3', { text: 'Rising related searches' }), h('ul', { class: 'sx-list' }, tr.related.rising.slice(0, 6).map((p) => h('li', {}, h('span', { text: p.q }), h('b', { class: 'up', text: p.label }))))));
      }
      if (serpOk()) parts.push(serpMini(r.keyword, res.gl || 'us', res.hl));
      side.replaceChildren(...parts);
    }
    function serpMini(kw, g, l) {
      const box = h('div', { class: 'sx-box' }, h('h3', { text: 'Who ranks on Google' })), go = h('button', { type: 'button', class: 'btn btn-primary btn-s', text: 'Analyse Google results', onclick: () => { show('serp'); document.dispatchEvent(new CustomEvent('sx-serp', { detail: { q: kw, gl: g, hl: l } })); } });
      box.append(h('p', { class: 'sx-cost', text: costNote() }), go);
      get(DATA, { mode: 'serp', q: kw, gl: g, hl: l, peek: 1 }).then((d) => { const k = difficulty(d.organic); go.before(h('p', {}, 'Link difficulty: ', scoreEl(k.score), ' ' + k.label), h('ul', { class: 'sx-list' }, d.organic.slice(0, 5).map((o) => h('li', {}, h('span', { text: o.pos + '. ' + o.host }), scoreEl(o.score))))); }).catch(() => {});
      return box;
    }
    out.replaceChildren(warn, h('div', { class: 'sx-grid two' }, h('div', { class: 'sx-card' }, h('div', { class: 'sx-tools' }, seg, find, intent), h('div', { class: 'sx-tools' }, count, h('div', { class: 'push' }, loadBtn,
      h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Copy', onclick: async (e) => { try { await navigator.clipboard.writeText(list().map((r) => r.keyword).join('\n')); e.target.textContent = 'Copied'; } catch (x) { e.target.textContent = 'Copy failed'; } setTimeout(() => { e.target.textContent = 'Copy'; }, 1500); } }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Export CSV', onclick: () => save('keywords-' + res.seed.replace(/\W+/g, '-') + '.csv', toCsv([['Keyword', 'Intent', 'Question', 'Suggested by', 'Interest compared with "' + res.seed + '" (%)'], ...list().map((r) => [r.keyword, r.intent, r.question ? 'yes' : 'no', r.engines.join(' '), r.rel ?? ''])])) }))), t.el,
      h('p', { class: 'sx-src', text: 'Keywords: Google, YouTube and DuckDuckGo suggestions. Interest: Google Trends, last 12 months, where your keyword is 100%. Intent is a rule-based label.' + (res.failed ? ` ${res.failed} of ${res.queries} lookups did not answer.` : '') })), side));
    apply(); open(res.rows[0]); interest();
  }
}

/* ---------- 2. SERP analysis ---------- */
function serp(root) {
  const out = h('div'), q = h('input', { type: 'text', maxlength: 100, required: true, placeholder: 'e.g. tacos recipe', autocomplete: 'off' }), gl = h('select', {}, options(COUNTRY, 'us')), hl = h('select', {}, options(LANG, 'en')), dev = h('select', {}, h('option', { value: 'desktop', text: 'Desktop' }), h('option', { value: 'mobile', text: 'Mobile' }));
  const form = h('form', { class: 'sx-card' }, h('div', { class: 'sx-bar' }, h('label', { class: 'grow' }, 'Keyword', q), h('label', {}, 'Country', gl), h('label', {}, 'Language', hl), h('label', {}, 'Device', dev), h('button', { class: 'btn btn-primary', type: 'submit', text: 'Analyse results' })), h('p', { class: 'sx-note sx-cost', text: costNote() }));
  root.append(form, out);
  document.addEventListener('sx-serp', (e) => { q.value = e.detail.q; gl.value = e.detail.gl; hl.value = e.detail.hl; form.requestSubmit(); });
  runner(form, out, async (signal) => {
    out.replaceChildren(msg('Getting live Google results…'));
    const d = await get(DATA, { mode: 'serp', q: q.value, gl: gl.value, hl: hl.value, device: dev.value }, signal);
    if (!d.cached) refreshStatus();
    if (!d.organic.length) return out.replaceChildren(msg('Google returned no normal results for this keyword.'));
    const k = difficulty(d.organic), weak = d.organic.filter((o) => typeof o.score === 'number').sort((x, y) => x.score - y.score)[0], mine = h('input', { type: 'text', placeholder: 'yourwebsite.com', 'aria-label': 'Your website' }), cmp = h('div');
    const t = table([{ k: 'pos', t: '#', num: true, asc: true, v: (r) => r.pos }, { k: 'title', t: 'Page', v: (r) => r.title, cell: (r) => h('div', {}, ext(r.link, r.title || r.link), h('div', { class: 'sx-url', text: r.link })) }, { k: 'score', t: 'Link score', num: true, v: (r) => r.score, cell: (r) => scoreEl(r.score) }, { k: 'in', t: 'Linking websites', num: true, v: (r) => r.in, cell: (r) => fmt(r.in) }, { k: 'x', t: '', opt: true, cell: (r) => h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Backlinks', 'aria-label': 'Backlinks of ' + r.host, onclick: () => { show('backlinks'); document.dispatchEvent(new CustomEvent('sx-links', { detail: r.host })); } }) }], { sort: 'pos', dir: 1, caption: 'Google results for ' + d.q });
    t.set(d.organic);
    const compare = h('form', { class: 'sx-tools', onsubmit: async (e) => { e.preventDefault(); const c = cleanHost(mine.value); if (!c) return cmp.replaceChildren(msg('Enter a website such as example.com.', true)); try { const s = (await get(DATA, { mode: 'scores', domains: c })).domains[c], at = d.organic.find((o) => o.host === c || (o.host || '').endsWith('.' + c)), beat = d.organic.filter((o) => o.score !== null && s && s.score >= o.score).length; cmp.replaceChildren(msg((s ? `${c} has a link score of ${s.score} with ${fmt(s.in)} linking websites: as strong as or stronger than ${beat} of these ${d.organic.length} results.` : `${c} is not in the link index yet, so it has few or no links from other websites.`) + (at ? ` It already ranks number ${at.pos}.` : ' It is not on this page of results.'))); } catch (x) { cmp.replaceChildren(msg(x.message, true)); } } }, h('b', { text: 'Compare your website:' }), mine, h('button', { class: 'btn btn-ghost btn-s', text: 'Compare' }));
    out.replaceChildren(h('div', { class: 'sx-tiles' }, tile(k.score ?? '–', 'Link difficulty', k.label + ': average link score of these websites'), tile(d.features.length, 'Extra Google features', d.features.join(', ') || 'None: plain results only'), tile(weak ? weak.score : '–', 'Weakest website ranking', weak ? `${weak.host}, at number ${weak.pos}` : 'No link data for these websites'), tile(day(d.fetchedAt), 'Checked', d.cached ? 'Saved result, no search used' : 'Live result')),
      h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-tools' }, h('b', { text: 'Results for “' + d.q + '”' }), h('div', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Export CSV', onclick: () => save('serp-' + d.q.replace(/\W+/g, '-') + '.csv', toCsv([['Position', 'Title', 'URL', 'Link score', 'Linking websites'], ...d.organic.map((o) => [o.pos, o.title, o.link, o.score ?? '', o.in ?? ''])])) }))), t.el, compare, cmp, h('p', { class: 'sx-src', text: 'Results: Google through SerpApi. Link score: Common Crawl web graph. Link difficulty looks only at links, not content quality.' })),
      (d.questions.length || d.related.length) ? h('div', { class: 'sx-cols', style: 'margin-top:16px' }, d.questions.length ? h('div', { class: 'sx-card sx-box' }, h('h3', { text: 'People also ask' }), h('ul', { class: 'sx-list' }, d.questions.map((x) => h('li', { text: x })))) : null, d.related.length ? h('div', { class: 'sx-card sx-box' }, h('h3', { text: 'Related searches' }), h('ul', { class: 'sx-list' }, d.related.map((x) => h('li', { text: x })))) : null) : '');
  });
}

/* ---------- 3. rank tracking ---------- */
function ranks(root) {
  const P = store.get('ranks', {}), out = h('div');
  const dom = h('input', { type: 'text', placeholder: 'yourwebsite.com', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), gl = h('select', {}, options(COUNTRY, 'us')), dev = h('select', {}, h('option', { value: 'desktop', text: 'Desktop' }), h('option', { value: 'mobile', text: 'Mobile' }));
  const form = h('form', { class: 'sx-card' }, h('div', { class: 'sx-bar' }, h('label', { class: 'grow' }, 'Website', dom), serpOk() && h('label', {}, 'Country', gl), serpOk() && h('label', {}, 'Device', dev), h('button', { class: 'btn btn-primary', type: 'submit', text: 'Open tracking' })), h('p', { class: 'sx-note', text: 'Your tracking is saved in this browser only. Export it to keep a copy.' }));
  root.append(form, out);
  const keep = () => { if (!store.set('ranks', P)) alert('This browser has no space left to save your tracking. Export it and remove an old website.'); };
  const names = () => Object.keys(P);
  function home() { out.replaceChildren(names().length ? h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-box' }, h('h3', { text: 'Your tracked websites' }), h('ul', { class: 'sx-list' }, names().map((n) => h('li', {}, h('button', { type: 'button', class: 'lnk', text: P[n].domain, onclick: () => open(n) }), h('span', { class: 'sx-url', text: Object.keys(P[n].kw).length + ' keywords · ' + (P[n].gl ? COUNTRY[P[n].gl] + ' · ' + P[n].dev : 'Search Console') })))))) : h('div', { class: 'sx-card', style: 'margin-top:16px' }, empty('No website tracked yet', 'Enter your website above to start.'))); }
  form.addEventListener('submit', (e) => { e.preventDefault(); const d = cleanHost(dom.value); if (!d) return out.replaceChildren(msg('Enter a website such as example.com.', true)); const id = d + (serpOk() ? '|' + gl.value + '|' + dev.value : ''); if (!P[id]) { P[id] = { domain: d, gl: serpOk() ? gl.value : '', dev: serpOk() ? dev.value : '', kw: {}, daily: [] }; keep(); } open(id); });
  function open(id) {
    const p = P[id], note = h('div'), file = h('input', { type: 'file', accept: '.zip,.csv', hidden: true }), add = h('textarea', { placeholder: 'One keyword per line', 'aria-label': 'Keywords to add' });
    const rows = Object.entries(p.kw).map(([kw, hist]) => ({ kw, ...movement(hist) }));
    const arrow = (c) => c === null ? '–' : c === 0 ? '0' : h('span', { class: c > 0 ? 'up' : 'down', text: (c > 0 ? '▲ ' : '▼ ') + Math.abs(c) });
    const t = table([{ k: 'kw', t: 'Keyword', v: (r) => r.kw, cell: (r) => h('b', { text: r.kw }) }, { k: 'pos', t: 'Rank', num: true, asc: true, v: (r) => r.pos, cell: (r) => r.pos === null ? 'not in top ' + r.depth : String(r.pos) }, { k: 'change', t: 'Change', num: true, v: (r) => r.change, cell: (r) => arrow(r.change) }, { k: 'best', t: 'Best', num: true, asc: true, opt: true, v: (r) => r.best, cell: (r) => fmt(r.best) }, { k: 'avg', t: 'Average', num: true, asc: true, opt: true, v: (r) => r.avg, cell: (r) => fmt(r.avg) }, { k: 'clicks', t: 'Visits', num: true, v: (r) => r.clicks, cell: (r) => fmt(r.clicks) }, { k: 'impr', t: 'Times shown', num: true, opt: true, v: (r) => r.impr, cell: (r) => fmt(r.impr) }, { k: 'date', t: 'Checked', opt: true, v: (r) => r.date, cell: (r) => r.date ? day(r.date) : 'not yet' },
      { k: 'x', t: '', cell: (r) => h('button', { type: 'button', class: 'star', 'aria-label': 'Remove ' + r.kw, text: '×', onclick: () => { delete p.kw[r.kw]; keep(); open(id); } }) }], { sort: rows.some((r) => r.clicks) ? 'clicks' : 'pos', dir: rows.some((r) => r.clicks) ? -1 : 1, caption: 'Tracked keywords' });
    const find = h('input', { type: 'search', placeholder: 'Filter keywords', 'aria-label': 'Filter keywords', oninput: () => t.set(rows.filter((r) => r.kw.includes(find.value.trim().toLowerCase()))) });
    file.addEventListener('change', async () => {
      const f = file.files[0]; if (!f) return;
      try {
        const files = /\.zip$/i.test(f.name) ? await unzip(await f.arrayBuffer()) : { [f.name]: await f.text() }, g = parseGsc(files), today = new Date().toISOString().slice(0, 10);
        if (!g.queries.length && !g.daily.length) throw new Error('No search queries were found in this file. In Search Console open Performance, press Export and choose “Download CSV”, then pick that ZIP file here.');
        for (const r of g.queries) { const l = p.kw[r.q] ||= []; const i = l.findIndex((x) => x.d === today && x.s === 'gsc'); if (i >= 0) l.splice(i, 1); l.push({ d: today, p: r.pos, c: r.clicks, i: r.impr, s: 'gsc' }); }
        const m = new Map(p.daily.map((x) => [x.d, x])); g.daily.forEach((x) => m.set(x.d, x)); p.daily = [...m.values()].sort((a, b) => a.d < b.d ? -1 : 1); keep(); open(id);
      } catch (e) { note.replaceChildren(msg(e.message, true)); }
      file.value = '';
    });
    async function check(btn) {
      const due = rows.filter((r) => r.live !== new Date().toISOString().slice(0, 10)).slice(0, STATUS && STATUS.serp ? STATUS.serp.perVisitor : 10); if (!due.length) return note.replaceChildren(msg('Every keyword was already checked today.'));
      busy(btn, true); let n = 0;
      try { for (const r of due) { btn.textContent = `Checking ${++n} of ${due.length}…`; const d = await get(DATA, { mode: 'serp', q: r.kw, gl: p.gl, hl: 'en', device: p.dev }); const at = d.organic.find((o) => o.host === p.domain || (o.host || '').endsWith('.' + p.domain)), dd = d.fetchedAt.slice(0, 10), l = p.kw[r.kw]; if (!l.some((x) => x.d === dd && x.s === 'live')) l.push({ d: dd, p: at ? at.pos : null, n: 10, s: 'live', u: at ? at.link : undefined }); keep(); } await refreshStatus(); open(id); } catch (e) { await refreshStatus(); open(id); out.prepend(msg(e.message, true)); }
    }
    const up = rows.filter((r) => r.change > 0).sort((a, b) => b.change - a.change).slice(0, 5), dn = rows.filter((r) => r.change < 0).sort((a, b) => a.change - b.change).slice(0, 5), moves = (title, l, none) => h('div', { class: 'sx-card sx-box' }, h('h3', { text: title }), l.length ? h('ul', { class: 'sx-list' }, l.map((r) => h('li', {}, h('span', { text: r.kw }), h('span', {}, r.pos === null ? 'out ' : r.pos + ' ', arrow(r.change))))) : h('p', { text: none }));
    const ranked = rows.filter((r) => r.pos !== null), clicks = p.daily.reduce((s, x) => s + x.c, 0);
    t.set(rows);
    out.replaceChildren(h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-head' }, h('div', {}, h('h3', { text: p.domain }), h('p', { text: p.gl ? COUNTRY[p.gl] + ' · ' + p.dev : 'Google Search Console data' })), h('div', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-primary btn-s', text: 'Import from Search Console', onclick: () => file.click() }), serpOk() && rows.length ? h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Check ranks now', onclick: (e) => check(e.target) }) : null, h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Delete tracking', onclick: () => { if (confirm('Delete the tracking for ' + p.domain + ' from this browser?')) { delete P[id]; keep(); home(); } } }), file)),
        h('details', { open: !rows.length }, h('summary', { text: 'How to get your real Google positions, free and without limits' }), h('ol', {}, h('li', {}, 'Open ', ext('https://search.google.com/search-console/performance/search-analytics', 'Google Search Console, Performance'), ' for your website and tick “Average position”.'), h('li', { text: 'Press Export at the top right and choose “Download CSV”.' }), h('li', { text: 'Press “Import from Search Console” here and pick the downloaded ZIP. Import again next week to see what moved.' })), h('p', { text: 'The file is read on your device and is not uploaded.' })),
        serpOk() ? h('details', { open: !rows.length }, h('summary', { text: 'Or add keywords and check Google directly' }), h('div', { class: 'sx-bar', style: 'padding:8px 0' }, h('div', { class: 'grow' }, add), h('button', { type: 'button', class: 'btn btn-ghost', text: 'Add keywords', onclick: () => { add.value.split('\n').map((x) => x.trim().toLowerCase().replace(/\s+/g, ' ')).filter((x) => x && x.length <= 100).slice(0, 100).forEach((k) => { p.kw[k] ||= []; }); keep(); open(id); } })), h('p', {}, 'Each check looks at the first page of results. ', h('span', { class: 'sx-cost', text: costNote() }))) : null), note,
      rows.length ? h('div', {}, h('div', { class: 'sx-tiles' }, tile(fmt(rows.length), 'Keywords'), tile(fmt(ranked.filter((r) => r.pos <= 3).length), 'In the top 3'), tile(fmt(ranked.filter((r) => r.pos <= 10.5).length), 'On the first page'), p.daily.length ? tile(fmt(clicks), 'Visits from Google', `${day(p.daily[0].d)} to ${day(p.daily[p.daily.length - 1].d)}`) : null),
        h('div', { class: 'sx-grid two' }, h('div', { class: 'sx-card' }, h('div', { class: 'sx-tools' }, find, h('div', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Export CSV', onclick: () => save('ranks-' + p.domain + '.csv', toCsv([['Keyword', 'Date', 'Position', 'Visits', 'Times shown', 'Source'], ...Object.entries(p.kw).flatMap(([k, l]) => l.map((x) => [k, x.d, x.p ?? 'not in top ' + x.n, x.c ?? '', x.i ?? '', x.s === 'gsc' ? 'Search Console' : 'Google check']))])) }))), t.el, h('p', { class: 'sx-src', text: 'Search Console positions are averages over the exported period. Changes compare the last two checks from the same source.' })),
          h('div', { class: 'sx-grid', style: 'margin-top:0' }, p.daily.length > 1 ? h('div', { class: 'sx-card sx-box' }, h('h3', { text: 'Visits from Google per day' }), line(p.daily.map((x) => ({ label: day(x.d), v: x.c })), { name: 'Visits from Google', min: 0 })) : null, moves('Top gainers', up, 'Nothing moved up yet. This needs at least two checks.'), moves('Top losers', dn, 'Nothing moved down.')))) : '');
  }
  home();
}

/* ---------- 4. backlink checker ---------- */
function linksView(d, compact) {
  const find = h('input', { type: 'search', placeholder: 'Filter websites', 'aria-label': 'Filter websites' }), tlds = {}; d.refs.forEach((r) => { const t = '.' + r.domain.split('.').pop(); tlds[t] = (tlds[t] || 0) + 1; });
  const tld = h('select', { 'aria-label': 'Domain ending' }, h('option', { value: '', text: 'All endings' }), Object.entries(tlds).sort((a, b) => b[1] - a[1]).map(([t, n]) => h('option', { value: t, text: `${t} (${n})` })));
  async function live(r, cell) {
    cell.replaceChildren('Checking…');
    try { const p = await get(ENDPOINT, { url: 'https://' + r.domain + '/' }); if (!p.body) throw new Error(); const l = findLinks(p.body, p.finalUrl || 'https://' + r.domain + '/', d.domain); cell.replaceChildren(l.length ? h('div', {}, h('span', { class: 'sx-chip', text: l[0].nofollow ? 'nofollow' : 'dofollow' }), h('div', { class: 'sx-url', text: 'Text: ' + (l[0].text || '(image or empty)') })) : h('span', { class: 'sx-url', text: 'Not on its homepage: the link is on an inner page or was removed' })); } catch (e) { cell.replaceChildren(h('span', { class: 'sx-url', text: 'Its homepage could not be read' })); }
  }
  const t = table([{ k: 'domain', t: 'Linking website', v: (r) => r.domain, cell: (r) => ext('https://' + r.domain + '/', r.domain) }, { k: 'score', t: 'Link score', num: true, v: (r) => r.score, cell: (r) => scoreEl(r.score) }, { k: 'in', t: 'Its linking websites', num: true, opt: true, v: (r) => r.in, cell: (r) => fmt(r.in) }, { k: 'out', t: 'Websites it links to', num: true, opt: true, v: (r) => r.out, cell: (r) => fmt(r.out) },
    { k: 'x', t: 'Live homepage check', cell: (r) => r.cell ||= (() => { const c = h('div'); c.append(h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Check', 'aria-label': 'Check the homepage of ' + r.domain, onclick: () => live(r, c) })); return c; })() }], { sort: 'score', caption: 'Websites linking to ' + d.domain, limit: compact ? 10 : 100 });
  const apply = () => t.set(d.refs.filter((r) => r.domain.includes(find.value.trim().toLowerCase()) && (!tld.value || ('.' + r.domain.split('.').pop()) === tld.value))); find.addEventListener('input', apply); tld.addEventListener('change', apply); apply();
  return h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-tools' }, h('b', { text: d.in > d.refs.length ? `The ${d.refs.length} strongest of ${fmt(d.in)} linking websites` : `${fmt(d.in)} linking websites` }), find, tld, h('div', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Export CSV', onclick: () => save('backlinks-' + d.domain + '.csv', toCsv([['Linking website', 'Link score', 'Authority rank', 'Its linking websites', 'Websites it links to'], ...d.refs.map((r) => [r.domain, r.score ?? '', r.rank ?? '', r.in, r.out])])) }))), t.el,
    h('p', { class: 'sx-src', text: `Source: Common Crawl web graph, ${release(d.release)}. It counts linking websites, not single links, and covers the pages Common Crawl visited, so very new links are missing.` }));
}
const release = (r) => { const m = /(\d{4})-([a-z]{3})(?:-[a-z]{3})*-([a-z]{3})/.exec(r || ''); const c = (x) => x[0].toUpperCase() + x.slice(1); return m ? `${c(m[2])}–${c(m[3])} ${m[1]}` : r; };
const notFound = (d) => h('div', { class: 'sx-card', style: 'margin-top:16px' }, empty(d.domain + ' is not in the link index', `Common Crawl found no links to or from it in ${release(d.release)}. That is normal for new or small websites. Google Search Console shows the links Google knows about.`));
function backlinks(root) {
  const out = h('div'), q = h('input', { type: 'text', required: true, placeholder: 'example.com', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false' });
  const form = h('form', { class: 'sx-card' }, h('div', { class: 'sx-bar' }, h('label', { class: 'grow' }, 'Website', q), h('button', { class: 'btn btn-primary', type: 'submit', text: 'Check backlinks' })));
  root.append(form, out);
  document.addEventListener('sx-links', (e) => { q.value = e.detail; form.requestSubmit(); });
  runner(form, out, async (signal) => {
    out.replaceChildren(msg('Looking through the web graph…')); const d = await get(DATA, { mode: 'links', domain: q.value }, signal);
    if (!d.found) return out.replaceChildren(notFound(d));
    out.replaceChildren(h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-head' }, ring(d.score), h('div', {}, h('h3', { text: d.domain }), h('p', { text: d.score === null ? 'No link score' : scoreBand(d.score).label + ' link score' + (d.asked !== d.domain ? ' · shown for the whole website, including ' + d.asked : '') })))),
      h('div', { class: 'sx-tiles' }, tile(fmt(d.in), 'Linking websites'), tile(fmt(d.out), 'Websites it links to'), tile(d.rank ? '#' + fmt(d.rank) : '–', 'Authority rank', `of ${fmt(d.total)} websites`), tile(d.pagerank ? '#' + fmt(d.pagerank) : '–', 'PageRank position', 'By Common Crawl, not Google')),
      d.refs.length ? linksView(d) : h('div', { class: 'sx-card', style: 'margin-top:16px' }, empty('No linking websites found', 'The website is known, but nobody in this data links to it.')));
  });
}

/* ---------- 5. site explorer ---------- */
function explorer(root) {
  const out = h('div'), q = h('input', { type: 'text', required: true, placeholder: 'example.com', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false' }), c = h('input', { type: 'text', placeholder: 'competitor.com (optional)', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false' });
  const form = h('form', { class: 'sx-card' }, h('div', { class: 'sx-bar' }, h('label', { class: 'grow' }, 'Website', q), h('label', { class: 'grow' }, 'Compare with', c), h('button', { class: 'btn btn-primary', type: 'submit', text: 'Explore' })));
  root.append(form, out);
  const quiet = (p) => p.catch((e) => { if (e.name === 'AbortError') throw e; return { failed: e.message }; });
  runner(form, out, async (signal) => {
    const a = cleanHost(q.value), b = c.value.trim() ? cleanHost(c.value) : null; if (!a || (c.value.trim() && !b)) return out.replaceChildren(msg('Enter a website such as example.com.', true));
    out.replaceChildren(msg('Collecting data about ' + a + '…'));
    const facts = (d) => Promise.all([quiet(get(DATA, { mode: 'links', domain: d }, signal)), quiet(get(ENDPOINT, { mode: 'tranco', domain: d }, signal)), quiet(get(ENDPOINT, { mode: 'radar', domain: d }, signal)), quiet(get(ENDPOINT, { url: 'https://' + d + '/' }, signal))]);
    const [[L, T, R, page], other] = await Promise.all([facts(a), b ? facts(b) : null]);
    const doc = page.body ? new DOMParser().parseFromString(page.body, 'text/html') : null, meta = doc && doc.querySelector('meta[name="description" i]');
    const views = { over: h('div'), links: h('div'), pages: h('div'), cmp: h('div') };
    const seg = h('div', { class: 'sx-seg', role: 'group', 'aria-label': 'Report section' }, [['over', 'Overview'], ['links', 'Backlinks'], ['pages', 'Known pages'], b && ['cmp', 'Compare']].filter(Boolean).map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(v === 'over'), text: l, onclick: (e) => { for (const k in views) views[k].hidden = k !== v; seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === e.target))); if (v === 'pages' && !views.pages.childNodes.length) pages(); } })));
    for (const k in views) views[k].hidden = k !== 'over';
    const pop = T.failed ? '–' : T.listed ? '#' + fmt(T.rank) : 'Not in top 1M', hist = T.history && T.history.length > 1 ? T.history.slice().reverse() : null;
    views.over.append(h('div', { class: 'sx-tiles' }, tile(L.failed ? '–' : fmt(L.found ? L.in : 0), 'Linking websites', L.failed), tile(L.rank ? '#' + fmt(L.rank) : '–', 'Authority rank', L.total ? `of ${fmt(L.total)} websites` : null), tile(pop, 'Popularity rank', T.failed || 'By visits and use, Tranco list'), tile(L.found ? fmt(L.hosts) : '–', 'Subdomains seen')),
      h('div', { class: 'sx-cols', style: 'margin-top:16px' }, hist ? h('div', { class: 'sx-card sx-box' }, h('h3', { text: 'Popularity rank, last 30 days' }), line(hist.map((x) => ({ label: day(x.date), v: x.rank })), { name: 'Popularity rank', invert: true }), h('p', { class: 'sx-url', text: 'Higher on the chart is better. Source: Tranco.' })) : null,
        R.locations && R.locations.length ? h('div', { class: 'sx-card sx-box' }, h('h3', { text: 'Rank by country' }), h('ul', { class: 'sx-list' }, R.locations.slice(0, 8).map((x) => h('li', {}, h('span', { text: x.name }), h('b', { text: '#' + fmt(x.rank) })))), h('p', { class: 'sx-url', text: 'Source: Cloudflare Radar.' })) : null,
        h('div', { class: 'sx-card sx-box' }, h('h3', { text: 'Its homepage right now' }), page.failed ? h('p', { text: page.failed }) : h('ul', { class: 'sx-list' }, [['Answer', 'HTTP ' + (page.status ?? '–')], ['Title', (doc && doc.title.trim()) || 'missing'], ['Description', (meta && meta.content.trim()) || 'missing'], R.categories && R.categories.length ? ['Category', R.categories.join(', ')] : null].filter(Boolean).map(([k, v]) => h('li', {}, h('span', { class: 'sx-url', text: k }), h('span', { style: 'text-align:right', text: v })))), h('p', {}, h('a', { href: 'seo-checker?url=' + encodeURIComponent(a), text: 'Run a full SEO audit of this website' })))));
    views.links.append(L.failed ? msg(L.failed, true) : !L.found ? notFound(L) : L.refs.length ? linksView(L) : empty('No linking websites found', ''));
    async function pages() {
      views.pages.replaceChildren(msg('Reading the public web archives. This can take up to a minute…'));
      /* both archives are asked at once: the first one that knows pages wins */
      let err = null; const ask = ['cc', 'wayback'].map((source) => get(ENDPOINT, { mode: 'archive', domain: a, source }, signal)), some = ask.map((x) => x.then((r) => { if (!r.urls.length) throw new Error('empty'); return r; }));
      let d = await Promise.any(some).catch(() => null); if (!d) for (const x of await Promise.allSettled(ask)) { if (x.status === 'fulfilled') d = x.value; else err = x.reason; } if (signal.aborted) return;
      const rows = d ? d.urls.filter((u) => /html/.test(u[2]) && u[1] === '200').map((u) => ({ url: u[0], d: u[3] })) : []; if (!rows.length) return views.pages.replaceChildren(msg(d ? 'The public archives have no pages of this website.' : err.message, !d));
      const t = table([{ k: 'url', t: 'Page', v: (r) => r.url, cell: (r) => ext(r.url) }, { k: 'd', t: 'Last seen', num: true, v: (r) => r.d, cell: (r) => day(r.d.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')) }], { sort: 'd', caption: 'Known pages of ' + a }); t.set(rows);
      views.pages.replaceChildren(h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-tools' }, h('b', { text: fmt(rows.length) + ' pages' + (d.truncated ? ' (the list was cut short)' : '') }), h('div', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Export CSV', onclick: () => save('pages-' + a + '.csv', toCsv([['URL', 'Last seen'], ...rows.map((r) => [r.url, r.d])])) }))), t.el, h('p', { class: 'sx-src', text: 'Source: ' + d.label + '. These are pages the archive saw, not a ranking by visits.' })));
    }
    if (b) {
      const [L2, T2] = other, v = (x, k) => x.failed ? '–' : x.found ? fmt(x[k]) : '0', pr = (x) => x.failed ? '–' : x.listed ? '#' + fmt(x.rank) : 'Not in top 1M';
      const mine = new Set((L.refs || []).map((r) => r.domain)), full = L.found === false || (L.refs && L.in <= L.refs.length), gap = (L2.refs || []).filter((r) => !mine.has(r.domain) && r.domain !== a), both = (L2.refs || []).filter((r) => mine.has(r.domain));
      views.cmp.append(h('div', { class: 'sx-card sx-scroll', style: 'margin-top:16px' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, h('span', { text: 'Measure' })), h('th', { class: 'num' }, h('span', { text: a })), h('th', { class: 'num' }, h('span', { text: b })))), h('tbody', {}, [['Link score', scoreEl(L.score), scoreEl(L2.score)], ['Linking websites', v(L, 'in'), v(L2, 'in')], ['Popularity rank', pr(T), pr(T2)], ['Shared among the strongest links', fmt(both.length), fmt(both.length)]].map((r) => h('tr', {}, h('td', { text: r[0] }), h('td', { class: 'num' }, r[1]), h('td', { class: 'num' }, r[2])))))),
        gap.length ? h('div', { class: 'sx-card sx-box', style: 'margin-top:16px' }, h('h3', { text: full ? `Websites that link to ${b} but not to ${a}` : `Strong websites linking to ${b} that are not among ${a}'s ${mine.size} strongest` }), h('ul', { class: 'sx-list' }, gap.slice(0, 25).map((r) => h('li', {}, ext('https://' + r.domain + '/', r.domain), scoreEl(r.score))))) : msg(L2.failed || `No extra linking websites were found for ${b}.`));
    }
    out.replaceChildren(h('div', { class: 'sx-card', style: 'margin-top:16px' }, h('div', { class: 'sx-head' }, ring(L.score ?? null), h('div', {}, h('h3', {}, ext('https://' + a + '/', a)), h('p', { text: L.score === null || L.score === undefined ? 'No link score yet' : scoreBand(L.score).label + ' link score' })), h('div', { class: 'push' }, seg))), ...Object.values(views));
  });
}

/* ---------- tabs ---------- */
const TOOLS = { keywords, serp, ranks, backlinks, explorer }, started = new Set();
function show(id, focus) {
  const btn = $('tab-' + id); if (!btn || btn.hidden) id = 'keywords';
  for (const k in TOOLS) { const on = k === id, b = $('tab-' + k); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $('panel-' + k).hidden = !on; if (on && focus) b.focus(); if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  if (!started.has(id)) { started.add(id); const app = $('app-' + id); app.replaceChildren(); TOOLS[id](app); }
  if (location.hash.slice(1) !== id) history.replaceState(null, '', location.pathname + location.search + '#' + id);
}
async function refreshStatus() {
  let down = false; try { STATUS = await get(DATA, { mode: 'status' }); } catch (e) { down = !!e.down; }
  $('sx-down').hidden = !down;
  document.querySelectorAll('.sx-cost').forEach((e) => { e.textContent = costNote(); });
  if (!serpOk() && !$('tab-serp').hidden) { const on = !$('panel-serp').hidden; $('tab-serp').hidden = true; if (on) show('keywords'); }
  return !down;
}
{
  const tabs = [...document.querySelectorAll('.sx-tabs button')];
  tabs.forEach((b) => { b.addEventListener('click', () => show(b.id.slice(4))); b.addEventListener('keydown', (e) => { const l = tabs.filter((x) => !x.hidden), i = l.indexOf(b), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: l.length - 1 }[e.key]; if (n !== undefined) { e.preventDefault(); show(l[(n + l.length) % l.length].id.slice(4), true); } }); });
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TOOLS[t]) show(t); });
  show(TOOLS[location.hash.slice(1)] ? location.hash.slice(1) : 'keywords');
  /* the forms are on the page now; ask the server afterwards and keep asking while it does not answer */
  const ask = async (again) => { if ((again && document.hidden) || !await refreshStatus()) setTimeout(ask, 30000, true); };
  ask();
}

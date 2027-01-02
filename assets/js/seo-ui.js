/* SocialTush /seo: helpers shared by seo-suite.js and seo-plus.js (elements, tables, charts, requests, storage) */
import { fetchJson } from './seo-keywords.js?v=11';
import { ENDPOINT } from './seo-audit.js?v=10';
import { scoreBand } from './seo-suite-core.js?v=1';
export { ENDPOINT };

const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('data');
export const DATA = LOCAL ? 'http://127.0.0.1:' + parseInt(LOCAL, 10) + '/data.php' : ENDPOINT.replace('fetch.php', 'data.php');
export const $ = (id) => document.getElementById(id);
export const fmt = (n) => n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US');
export const COUNTRY = { ke: 'Kenya', ug: 'Uganda', tz: 'Tanzania', rw: 'Rwanda', ng: 'Nigeria', gh: 'Ghana', za: 'South Africa', eg: 'Egypt', us: 'United States', gb: 'United Kingdom', ca: 'Canada', au: 'Australia', in: 'India', pk: 'Pakistan', ae: 'United Arab Emirates', de: 'Germany', fr: 'France', es: 'Spain', br: 'Brazil' };
export const LANG = { en: 'English', sw: 'Swahili', fr: 'French', es: 'Spanish', pt: 'Portuguese', de: 'German', ar: 'Arabic', hi: 'Hindi' };
/** what the data server can do right now (STATE.now is null until it has answered) */
export const STATE = { now: null };

/* ---------- small helpers ---------- */
export function h(tag, a, ...kids) {
  const e = document.createElement(tag);
  for (const k in a || {}) {
    const v = a[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
export const S = (tag, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
export const msg = (t, err) => h('p', { class: 'sx-msg' + (err ? ' err' : ''), role: err ? 'alert' : 'status', text: t });
const LIMIT = { status: 10, links: 25, scores: 25, archive: 95, serphist: 20 }; /* seconds to wait for an answer; 45 for the rest */
export async function get(base, q, signal) {
  const { status, data: d } = await fetchJson(base + '?' + new URLSearchParams(q), signal, LIMIT[q.mode] || 45);
  if (!d) throw new Error('The data service gave an unreadable answer (HTTP ' + status + ').');
  if (d.error) { const e = new Error(d.message || 'Not available right now.'); e.code = d.error; throw e; }
  return d;
}
export function save(name, text, type = 'text/csv;charset=utf-8') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const scoreEl = (v) => v === null || v === undefined ? h('span', { text: '–', title: 'Not in the link index' }) : h('span', { class: 'sx-score s' + scoreBand(v).n, title: scoreBand(v).label + ' link score', text: String(v) });
export const tile = (v, label, note) => h('div', { class: 'sx-card sx-tile' }, h('span', { text: label }), h('b', { text: v }), note && h('small', { text: note }));
export const empty = (t, d) => h('div', { class: 'sx-empty' }, h('b', { text: t }), d);
export const ext = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener nofollow', text: text || url });
export const day = (s) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const options = (o, sel, first) => [first && h('option', { value: '', text: first }), ...Object.entries(o).map(([v, t]) => h('option', { value: v, text: t, selected: v === sel }))];
export function busy(btn, on, label) { if (on) { btn.dataset.t = btn.textContent; btn.textContent = label || 'Working…'; btn.disabled = true; } else { btn.textContent = btn.dataset.t || btn.textContent; btn.disabled = false; } }
/** runs one job per form: a newer submit cancels the older one */
export function runner(form, out, job) {
  let ac = null;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (ac) ac.abort(); const me = ac = new AbortController(), btn = form.querySelector('[type=submit]');
    if (!btn.disabled) busy(btn, true);
    try {
      await job(me.signal); const q = form.querySelector('input[type=text], input:not([type]), textarea');
      if (ac === me && !out.querySelector(':scope > .sx-msg.err')) document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: (q && q.value.trim().split('\n')[0]) || '' } }));
    } catch (x) { if (x.name !== 'AbortError' && ac === me) out.replaceChildren(msg(x.message, true)); } finally { if (ac === me) busy(btn, false); }
  });
}
export function ring(v) {
  const r = 38, c = 2 * Math.PI * r;
  return S('svg', { viewBox: '0 0 92 92', class: 'sx-ring', role: 'img', 'aria-label': 'Link score ' + (v ?? 'not available') + ' out of 100' },
    S('circle', { cx: 46, cy: 46, r, fill: 'none', stroke: '#e2ebe8', 'stroke-width': 9 }),
    S('circle', { cx: 46, cy: 46, r, fill: 'none', stroke: '#0b7f7c', 'stroke-width': 9, 'stroke-linecap': 'round', 'stroke-dasharray': `${c * (v || 0) / 100} ${c}`, transform: 'rotate(-90 46 46)' }),
    Object.assign(S('text', { x: 46, y: 55, 'text-anchor': 'middle' }), { textContent: v ?? '–' }));
}
/** one-series line chart with crosshair and tooltip; pts = [{label, v}] */
export function line(pts, { unit = '', invert = false, name = 'Value', min, max } = {}) {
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
export function table(cols, { sort, dir = -1, caption, rowClass, limit = 200 } = {}) {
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
export const serpOk = () => !STATE.now || !!STATE.now.serp;
export const costNote = () => !STATE.now || !STATE.now.serp || STATE.now.serp.left === null ? '' : !STATE.now.serp.available ? 'This month’s free Google searches are used up. They renew every month; results saved in the last 7 days still open.' : `${fmt(STATE.now.serp.left)} free Google searches left this month, shared by all visitors. A result saved in the last 7 days costs nothing.`;
/** several views under one tab; views = [[key, label, build(el, arg)]]. Returns open(key, arg). */
export function modes(root, views, label) {
  const els = {}, seg = h('div', { class: 'sx-seg sx-modes', role: 'group', 'aria-label': label }, views.map(([k, t]) => h('button', { type: 'button', 'data-k': k, text: t, onclick: () => open(k) })));
  function open(k, arg) { for (const [v, , build] of views) { const on = v === k; if (on && !els[v]) { els[v] = h('div'); root.append(els[v]); build(els[v]); } if (els[v]) els[v].hidden = !on; } seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k))); if (arg !== undefined) els[k].dispatchEvent(new CustomEvent('sx-arg', { detail: arg })); }
  root.append(seg); open(views[0][0]); return open;
}
/** runs fn over list, n at a time; stops when the signal is cancelled */
export async function pool(list, n, fn, signal) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length && !(signal && signal.aborted)) { const k = i++; await fn(list[k], k); } })); if (signal && signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }
/** status line with a progress bar: p.set(text, share 0..1) */
export function progress(text) { const bar = h('i'), t = h('span', { text }); const el = h('div', { class: 'sx-msg', role: 'status' }, t, h('div', { class: 'sx-prog' }, bar)); return { el, set(x, k) { t.textContent = x; bar.style.width = Math.round((k || 0) * 100) + '%'; } }; }

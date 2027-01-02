/* SocialTush Control Centre, Phase 2: the menu, the search, the overview and the operating screens.
 * Every number comes from the admin-api function, which checks the administrator again for each request. Where something
 * is not measured, the screen says so. Text is always inserted as text, never as HTML. */
(function () {
  'use strict';
  var A = window.STAdmin, U = window.STUI, R = A.routes, api = A.api, h = U.h, $ = U.$, clear = U.clear, num = U.num, money = U.money, dt = U.dt, ago = U.ago, size = U.size, toast = U.toast, view = A.view;
  var NS = 'http://www.w3.org/2000/svg';
  function s(t, a) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); return e; }
  function ico(d) { var v = s('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'aria-hidden': 'true' }); v.appendChild(s('path', { d: d })); return v; }
  function cats() { return { seo: 'SEO', checks: 'Website checks', onpage: 'On-page and technical', links: 'Links', content: 'Keywords and content', ai: 'AI tools', files: 'Files and images', everyday: 'Everyday tools', business: 'Business services' }; }
  function btn(text, fn, cls) { return h('button', { class: 'btn ' + (cls || ''), type: 'button', text: text, onclick: fn }); }
  function panel(title, body, act, note) { return h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: title }), h('div', { class: 'grow' }), act || null), note ? h('p', { class: 'note', style: 'padding-top:10px', text: note }) : null, body); }
  function badge(s1) { var b = U.badge(s1); if (/^(failed|error|denied)$/.test(s1)) b.className = 'badge red'; if (/^(succeeded|success)$/.test(s1)) b.className = 'badge green'; return b; }
  function pad(x) { return h('div', { class: 'panel-b' }, x); }
  function ms(v) { return v == null ? '—' : v < 1000 ? num(Math.round(v)) + ' ms' : (v / 1000).toFixed(1) + ' s'; }
  function pct(a, b) { return b ? Math.round(1000 * a / b) / 10 + '%' : '—'; }
  function cash(m) { var k = Object.keys(m || {}).filter(function (c) { return Number(m[c]); }); return k.length ? k.map(function (c) { return money(m[c], c); }).join(' + ') : money(0, 'USD'); }
  function first(m) { var k = Object.keys(m || {}); return k.length ? Number(m[k[0]]) : 0; }
  function page(title, crumb, acts) { A.setHeader(title, crumb, acts || []); var b = h('div'); view.appendChild(b); return b; }
  /** loads, shows the spinner, draws, and offers to try again after a problem */
  function run(box, ask, draw) { var tok = box._t = {}; U.loading(box); function go() { return Promise.resolve().then(ask).then(function (r) { if (box._t !== tok) return; clear(box); draw(r); }, function (e) { if (box._t === tok) U.failBox(box, e, function () { run(box, ask, draw); }); }); } return go(); }
  function done(p, text, then) { return p.then(function (r) { toast(typeof text === 'function' ? text(r) : text); if (then) then(r); return r; }, function (e) { toast(e.message, true); }); }
  function csv(name, rows) { U.downloadCSV('socialtush-' + name + '-' + A.stamp() + '.csv', rows); }
  function confirmDo(o) { return U.modal({ title: o.title, submit: o.submit, danger: o.danger, reauth: o.reauth, body: [h('p', { style: 'margin-top:0', text: o.text }), o.extra || null], onSubmit: o.run }).then(function (r) { if (r) { toast(typeof o.done === 'function' ? o.done(r) : o.done); if (o.then) o.then(r); } }); }
  function device(ua) { ua = ua || ''; var b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ua ? 'Other browser' : 'Unknown', o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''; return b + (o ? ' on ' + o : ''); }

  // ------------------------------------------------------------------ menu
  var P = {
    grid: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z', people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 2.9-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c2.1.7 3.5 2.400 3.500 5.200', cycle: 'M20 11a8 8 0 0 0-14-4.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.500L20 15M20 20v-5h-5',
    tool: 'M14.500 6.500a4 4 0 0 0-5.300 5.300L4 17l3 3 5.200-5.200a4 4 0 0 0 5.300-5.300L15 12l-3-3z', chart: 'M4 4v16h16M8 15l3.500-4 3 2.500L20 8', card: 'M3 6h18v12H3zM3 10h18M7 15h4', plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4', spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 16v4M17 18h4', box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', pulse: 'M3 12h4l3-7 4 14 3-7h4', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', speed: 'M4 18a9 9 0 1 1 16 0M12 14l4-5',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', bag: 'M4 8h16v12H4zM8 8V5h8v3', hand: 'M12 3v18M16.500 7C16 5.500 14 5 12 5 9.500 5 7.500 6 7.500 8.300 7.500 13.500 16.500 10.500 16.500 15.700 16.500 18 14.500 19 12 19c-2.300 0-4.300-.700-4.700-2.500', pen: 'M5 4h14v16H5zM9 8h6M9 12h6M9 16h3', mail: 'M3 6h18v12H3zM3 7l9 6 9-6', shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z', key: 'M8 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 11h9M18 11v4', list: 'M5 6h14M5 12h14M5 18h9', save: 'M12 4v10M8 10l4 4 4-4M4 18h16', gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100'
  };
  var NAV = [['Main', [['dashboard', 'Overview', P.grid], ['clients', 'Customers', P.people], ['subscriptions', 'Subscriptions & Billing', P.cycle], ['tools', 'Tools Management', P.tool], ['analytics', 'Analytics', P.chart]]],
    ['Operations', [['payments', 'Payments', P.card], ['api', 'API & MCP', P.plug], ['ai', 'AI Services', P.spark], ['storage', 'Storage & Files', P.box], ['system', 'System Monitoring', P.pulse], ['jobs', 'Background Jobs', P.clock], ['speedtest', 'Speed Test', P.speed]]],
    ['Business', [['website', 'Website Management', P.globe], ['-biz', 'Business Services', P.bag, [['requests', 'Requests & leads'], ['services', 'Services & prices'], ['quotations', 'Quotations'], ['projects', 'Projects'], ['invoices', 'Invoices'], ['documents', 'Receipts & documents'], ['tickets', 'Support tickets']]], ['affiliates', 'Affiliates', P.hand], ['blog', 'Blog & Content', P.pen], ['communications', 'Email & Notifications', P.mail]]],
    ['Security', [['security', 'Security Centre', P.shield], ['admins', 'Administrators & Roles', P.key], ['audit', 'Audit Logs', P.list], ['backup', 'Backup & Restore', P.save], ['settings', 'Global Settings', P.gear]]]];
  var SCREENS = [];
  (function () {
    var nav = $('#nav');
    function link(x) { SCREENS.push({ kind: 'Screen', title: x[1], detail: 'Open this screen', link: '#/' + x[0] }); return h('a', { href: '#/' + x[0], 'data-nav': x[0], title: x[1] }, x[2] ? ico(x[2]) : null, h('span', { text: x[1] })); }
    NAV.forEach(function (g) {
      nav.appendChild(h('div', { class: 'sep', text: g[0] }));
      g[1].forEach(function (x) {
        if (!x[3]) { nav.appendChild(link(x)); return; }
        var sub = h('div', { class: 'sub', id: 'sub' + x[0], hidden: true }, x[3].map(link)), b = h('button', { type: 'button', title: x[1], 'aria-expanded': 'false', 'aria-controls': 'sub' + x[0], onclick: function () { if (document.body.classList.contains('nav-slim') && innerWidth > 860) slim(false); open(sub.hidden); } }, ico(x[2]), h('span', { text: x[1] }), (function () { var c = ico('M9 6l6 6-6 6'); c.setAttribute('class', 'caret'); return c; })());
        function open(y) { sub.hidden = !y; b.setAttribute('aria-expanded', y ? 'true' : 'false'); }
        nav.appendChild(b); nav.appendChild(sub); document.addEventListener('st-route', function (e) { if (x[3].some(function (c) { return c[0] === e.detail; })) open(true); });
      });
    });
    [['Plans & pricing', '#/settings/plans'], ['Maintenance & announcement', '#/settings/maintenance'], ['Terms & privacy', '#/settings/legal'], ['Registration & limits', '#/settings/access'], ['Payment settings', '#/settings/payments'], ['Refunds & reconciliation', '#/reconcile'], ['AI Ad Studio settings', '/admin/adstudio'], ['Business analytics', '#/business']].forEach(function (x) { SCREENS.push({ kind: 'Screen', title: x[0], detail: 'Open this screen', link: x[1] }); });
    function slim(y) { document.body.classList.toggle('nav-slim', y); $('#slim span').textContent = y ? '' : 'Smaller menu'; $('#slim').setAttribute('aria-label', y ? 'Larger menu' : 'Smaller menu'); try { localStorage.setItem('st-cc-slim', y ? '1' : ''); } catch (e) {} }
    $('#slim').addEventListener('click', function () { slim(!document.body.classList.contains('nav-slim')); });
    try { if (localStorage.getItem('st-cc-slim')) slim(true); } catch (e) {}
  })();

  // ------------------------------------------------------------------ account menu
  document.addEventListener('st-admin-ready', function (e) {
    var me = e.detail, box = $('#me'), menu = h('div', { class: 'menu', hidden: true }, h('p', null, h('small', { text: 'Owner and only administrator' }), me.email), h('a', { href: '/portal/', text: 'My account' }), h('a', { href: '#/security', text: 'Security Centre' }));
    var b = h('button', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', onclick: function (x) { x.stopPropagation(); set(menu.hidden); } }, h('i', { text: (me.email || '?')[0].toUpperCase() }), h('span', { text: 'Account' }));
    function set(y) { menu.hidden = !y; b.setAttribute('aria-expanded', y ? 'true' : 'false'); }
    [$('#theme'), $('#logout')].forEach(function (x) { menu.appendChild(x); x.hidden = false; }); box.appendChild(b); box.appendChild(menu);
    document.addEventListener('click', function () { set(false); }); document.addEventListener('keydown', function (x) { if (x.key === 'Escape' && !menu.hidden) { set(false); b.focus(); } });
  });

  // ------------------------------------------------------------------ search
  (function () {
    var q = $('#find'), out = $('#found'), at = -1, tok = 0;
    function show(rows, more) {
      clear(out); at = -1; out.hidden = false; q.setAttribute('aria-expanded', 'true');
      rows.forEach(function (r, i) { out.appendChild(h('a', { href: r.link, role: 'option', id: 'f' + i, onclick: function () { q.value = ''; close(); } }, h('small', { text: r.kind }), h('b', { text: r.title }), h('span', { text: r.detail || '' }))); });
      if (more || !rows.length) out.appendChild(h('p', { text: more || 'Nothing found. Try a name, an email address, a reference or a tool.' }));
    }
    function close() { out.hidden = true; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); }
    var ask = U.debounce(function (v) { var n = ++tok; api('search', { q: v }).then(function (r) { if (n === tok && q.value.trim() === v) show(screens(v).concat(r)); }, function (e) { if (n === tok) show(screens(v), e.message); }); }, 250);
    function screens(v) { v = v.toLowerCase(); return SCREENS.filter(function (x) { return x.title.toLowerCase().indexOf(v) >= 0; }).slice(0, 5); }
    q.addEventListener('input', function () { var v = q.value.trim(); if (v.length < 2) { tok++; close(); return; } show(screens(v), 'Searching…'); ask(v); });
    q.addEventListener('keydown', function (e) {
      var l = out.querySelectorAll('a'); if (e.key === 'Escape') { close(); return; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && l.length) { e.preventDefault(); if (l[at]) l[at].classList.remove('on'); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length; l[at].classList.add('on'); l[at].scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', l[at].id); }
      if (e.key === 'Enter' && l.length) { e.preventDefault(); (l[at] || l[0]).click(); q.blur(); }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.cc-find')) close(); });
    document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); q.select(); } });
  })();

  // ------------------------------------------------------------------ every table can be sorted by clicking a heading (the rows on this page)
  function sortBy(th) {
    var tb = th.closest('table').tBodies[0], i = th.cellIndex, up = th.getAttribute('aria-sort') !== 'ascending', v = function (tr) { var c = tr.cells[i], t = c ? c.textContent.trim() : ''; if (c && c.dataset.v) return Number(c.dataset.v); if (!t || t === '—') return null; var n = t.replace(/[,$€£%\s]/g, ''); if (/^-?\d+(\.\d+)?$/.test(n)) return Number(n); var m = /^([\d.,]+)\s?(B|KB|MB|GB|ms|s)\b/.exec(t); if (m) return Number(m[1].replace(/,/g, '')) * { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, ms: 1, s: 1000 }[m[2]]; var d = /\d{4}/.test(t) ? Date.parse(t) : NaN; return isNaN(d) ? t.toLowerCase() : d; };
    th.parentNode.querySelectorAll('[aria-sort]').forEach(function (x) { x.removeAttribute('aria-sort'); }); th.setAttribute('aria-sort', up ? 'ascending' : 'descending');
    [].slice.call(tb.rows).map(function (r) { return [v(r), r]; }).sort(function (a, b) { if (a[0] === null || b[0] === null) return a[0] === b[0] ? 0 : a[0] === null ? 1 : -1; var c = typeof a[0] === typeof b[0] ? (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) : typeof a[0] === 'number' ? -1 : 1; return up ? c : -c; }).forEach(function (x) { tb.appendChild(x[1]); });
  }
  new MutationObserver(function () { view.querySelectorAll('.tbl.stackable th:not([tabindex]):not(.fix)').forEach(function (t) { if (t.textContent.trim() && t.closest('table').tBodies[0].rows.length > 1) { t.tabIndex = 0; t.title = 'Sort this page by ' + t.textContent; } else t.classList.add('fix'); }); }).observe(view, { childList: true, subtree: true });
  view.addEventListener('click', function (e) { var t = e.target.closest('th[tabindex]'); if (t) sortBy(t); });
  view.addEventListener('keydown', function (e) { var t = e.target.closest && e.target.closest('th[tabindex]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sortBy(t); } });

  // ------------------------------------------------------------------ charts
  function nice(m) { if (m <= 4) return 4; var p = Math.pow(10, Math.floor(Math.log10(m))), x = m / p; return (x <= 1 ? 1 : x <= 2 ? 2 : x <= 2.5 ? 2.5 : x <= 5 ? 5 : 10) * p; }
  /** data: [{day, …}]; keys: [[key, label, bad?]]; area for one line, bars otherwise */
  function plot(data, keys, kind, fmt, tall) {
    fmt = fmt || num; var H = tall || 200, box = h('div', { class: 'plot', style: 'height:' + H + 'px' }), tip = h('div', { class: 'tip', hidden: true }), last = 0;
    var label = function (d, long) { return new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' }); };
    function draw(W) {
      var L = 44, Rr = 6, T = 8, B = 22, iw = W - L - Rr, ih = H - T - B, n = data.length || 1, v = s('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'img', 'aria-label': keys.map(function (k) { return k[1] + ', total ' + fmt(data.reduce(function (a, d) { return a + Number(d[k[0]] || 0); }, 0)); }).join('; ') + '. One value for each day.' });
      var max = nice(Math.max.apply(null, [0].concat(data.map(function (d) { return kind === 'bar' ? keys.reduce(function (a, k) { return a + Number(d[k[0]] || 0); }, 0) : Number(d[keys[0][0]] || 0); })))), y = function (x) { return T + ih - ih * x / max; }, x = function (i) { return L + iw * (i + .5) / n; };
      for (var g = 0; g <= 4; g++) { v.appendChild(s('line', { class: 'gl', x1: L, x2: W - Rr, y1: y(max * g / 4), y2: y(max * g / 4) })); var t = s('text', { x: L - 7, y: y(max * g / 4) + 4, 'text-anchor': 'end' }); t.textContent = Intl.NumberFormat(undefined, { notation: max >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(max * g / 4); v.appendChild(t); }
      var step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 74)))); data.forEach(function (d, i) { if (i % step) return; var t = s('text', { x: Math.min(x(i), W - 20), y: H - 5, 'text-anchor': 'middle' }); t.textContent = label(d); v.appendChild(t); });
      if (kind === 'bar') { var bw = Math.min(26, Math.max(1.5, iw / n * .66)); data.forEach(function (d, i) { var at = 0; keys.forEach(function (k) { var z = Number(d[k[0]] || 0); if (!z) return; var top = y(at + z), ht = y(at) - top; v.appendChild(s('rect', { class: k[2] ? 'b2' : 'b1', x: x(i) - bw / 2, y: top, width: bw, height: Math.max(1, ht - (at ? 1 : 0)), rx: Math.min(2, bw / 3) })); at += z; }); }); }
      else if (data.length) { var pts = data.map(function (d, i) { return x(i).toFixed(1) + ',' + y(Number(d[keys[0][0]] || 0)).toFixed(1); }); v.appendChild(s('path', { class: 'ar', d: 'M' + x(0) + ',' + y(0) + ' L' + pts.join(' L') + ' L' + x(n - 1) + ',' + y(0) + 'Z' })); v.appendChild(s('path', { class: 'ln', d: 'M' + pts.join(' L') })); if (n === 1) v.appendChild(s('circle', { class: 'dot', cx: x(0), cy: y(Number(data[0][keys[0][0]] || 0)), r: 4 })); }
      var cur = s('line', { class: 'cur', y1: T, y2: T + ih, x1: 0, x2: 0, visibility: 'hidden' }); v.appendChild(cur);
      var hide = function () { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); }; v.addEventListener('pointerleave', hide);
      v.addEventListener('pointermove', function (e) { var r = v.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / (iw / n)), d = data[i]; if (!d) return hide(); cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i)); cur.setAttribute('visibility', 'visible'); clear(tip).appendChild(h('b', { text: label(d, true) })); keys.forEach(function (k) { tip.appendChild(h('div', { text: k[1] + ': ' + fmt(d[k[0]] || 0) })); }); tip.hidden = false; tip.style.left = Math.min(x(i) + 10, W - tip.offsetWidth - 2) + 'px'; if (x(i) + 10 + tip.offsetWidth > W) tip.style.left = Math.max(0, x(i) - tip.offsetWidth - 10) + 'px'; });
      var old = box.querySelector('svg'); if (old) old.remove(); box.appendChild(v);
    }
    box.appendChild(tip); new ResizeObserver(function (e) { var w = Math.round(e[0].contentRect.width); if (w > 60 && w !== last) { last = w; draw(w); } }).observe(box); return box;
  }
  function bars(rows, none) { if (!rows.length) return h('p', { class: 'note', text: none }); var m = Math.max.apply(null, rows.map(function (r) { return r[1]; })) || 1; return h('div', { class: 'bars' }, rows.map(function (r) { return h(r[2] ? 'a' : 'div', { href: r[2] || null }, h('b', { text: r[0] }), h('em', { text: num(r[1]) }), h('i', { style: '--w:' + Math.max(2, 100 * r[1] / m) + '%' })); })); }
  function chartPanel(title, total, el, note) { return h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: title }), h('div', { class: 'grow' }), total != null ? h('b', { style: 'color:var(--a-ink)', text: total }) : null), h('div', { class: 'panel-b' }, el, note ? h('p', { class: 'note', style: 'margin-top:8px', text: note }) : null)); }

  // ------------------------------------------------------------------ period
  var span = { k: '30' };
  function dates() {
    var a = new Date(), b = new Date(); a.setUTCHours(0, 0, 0, 0);
    if (span.k === 'custom') return { from: span.from, to: span.to }; if (span.k === 'yesterday') { a.setUTCDate(a.getUTCDate() - 1); b = new Date(a); b.setUTCHours(23, 59, 59, 999); } else if (span.k !== 'today') a.setUTCDate(a.getUTCDate() - Number(span.k) + 1);
    return { from: a.toISOString(), to: b.toISOString() };
  }
  function period(then) {
    var box = h('div', { class: 'btns' }), f = U.inp({ type: 'date', 'aria-label': 'From', style: 'width:auto' }), t = U.inp({ type: 'date', 'aria-label': 'To', style: 'width:auto' }), cus = h('div', { class: 'btns', hidden: span.k !== 'custom' }, f, t, btn('Show', function () { if (!f.value || !t.value || f.value > t.value) return toast('Choose a start date and a later end date.', true); if (new Date(t.value) - new Date(f.value) > 399 * 864e5) return toast('Choose at most 400 days.', true); span.from = f.value + 'T00:00:00.000Z'; span.to = t.value + 'T23:59:59.999Z'; span.k = 'custom'; then(); }, 'primary'));
    if (span.from) { f.value = span.from.slice(0, 10); t.value = span.to.slice(0, 10); }
    var c = U.sel([['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['custom', 'Custom dates']], span.k, { 'aria-label': 'Period', title: 'Days run from midnight to midnight UTC', style: 'width:auto', onchange: function () { cus.hidden = c.value !== 'custom'; if (c.value !== 'custom') { span.k = c.value; then(); } } });
    box.appendChild(c); box.appendChild(cus); return box;
  }

  // ================================================================== OVERVIEW
  function kpi(k, v, sub, link) { return h(link ? 'a' : 'div', { class: 'kpi', href: link || null }, h('span', { class: 'k', text: k }), h('span', { class: 'v', text: v }), h('span', { class: 's' }, Array.isArray(sub) ? [sub[0], h('span', { text: sub[1] })] : sub)); }
  function change(now, was) { if (!was) return now ? 'none in the period before' : 'no change'; var d = Math.round(100 * (now - was) / was); return h('span', { class: d > 0 ? 'up' : d < 0 ? 'down' : '', text: (d > 0 ? '+' : '') + d + '%' }); }
  function feed(rows) { return rows.length ? h('ul', { class: 'feed' }, rows.map(function (r) { return h('li', null, h('a', { href: r.link, text: r.title.charAt(0).toUpperCase() + r.title.slice(1).replace(/[._]/g, ' ') }), h('time', { datetime: r.at, title: dt(r.at), text: ago(r.at) }), h('span', { text: /^[0-9a-f-]{36}$/.test(r.detail || '') ? '' : r.detail || '' })); })) : h('p', { class: 'note', text: 'Nothing has happened yet.' }); }
  function services(l) {
    return h('div', { class: 'svc' }, l.map(function (x) { return h('div', null, h('b', { text: x.name }), x.ok == null ? h('span', { class: 'badge', text: 'not checked yet' }) : h('span', { class: 'badge ' + (x.ok ? 'green' : 'red'), text: x.ok ? 'working' : 'not answering' }),
      h('span', { class: 'note', text: x.ok == null ? 'The first check comes within 5 minutes.' : 'Checked ' + ago(x.asked_at) + (x.up_24h != null ? ' · ' + x.up_24h + '% in 24 hours' : '') }), h('span', { class: 'note', text: x.avg_ms ? 'about ' + ms(x.avg_ms) : '' }), x.recent ? h('div', { class: 'strip', 'aria-hidden': 'true' }, x.recent.map(function (r) { return h('i', { class: r.ok ? '' : 'no', title: dt(r.asked_at) + (r.ok ? ': working' : ': no answer') }); })) : null); }));
  }
  var live;
  R.dashboard = function () {
    var box = page('Overview', 'SocialTush at a glance', [period(load), btn('Refresh', function () { load(); })]);
    function load() {
      var d = dates(); run(box, function () { return Promise.all([api('stats', d), api('overview', d), api('activity', { limit: 12 }), api('system')]); }, function (r) {
        var st = r[0], o = r[1], sys = r[3], cu = Object.keys(st.revenue.in_range || {})[0] || 'USD', f = function (v) { return money(v, cu); }, ser = st.series || [], sum = function (k) { return ser.reduce(function (a, x) { return a + Number(x[k] || 0); }, 0); };
        box.appendChild(h('div', { class: 'kpis' },
          kpi('Total customers', num(st.clients.total), [h('span', { class: st.clients.new_in_range ? 'up' : '', text: '+' + num(st.clients.new_in_range) }), 'in this period, your account included'], '#/clients'),
          kpi('Active subscriptions', num(st.subscriptions.active), num(o.pending_subs) + ' waiting for payment', '#/subscriptions/active'),
          kpi('Monthly recurring revenue', cash(o.mrr), 'from paid plans, yearly ones divided by 12', '#/subscriptions'),
          kpi('Revenue in this period', cash(st.revenue.in_range), [change(first(st.revenue.in_range), first(o.previous.revenue)), cash(st.revenue.total) + ' in total'], '#/payments'),
          kpi('Tool executions', num(o.tool_runs), o.tool_since ? [change(o.tool_runs, o.previous.tool_runs), pct(o.tool_runs - o.tool_failed, o.tool_runs) + ' worked'] : 'counting starts with the next use', '#/tools'),
          kpi('Average page load', o.page.load == null ? '—' : ms(Number(o.page.load)), o.page.n ? num(o.page.n) + ' visits measured' : 'measuring starts with the next visit', '#/usage'),
          kpi('Failed payments', num(st.revenue.failed_in_range), num(st.revenue.pending) + ' pending', '#/payments/failed'),
          kpi('Website uptime', o.uptime.checks ? pct(o.uptime.ok, o.uptime.checks) : '—', o.uptime.checks ? num(o.uptime.checks) + ' checks since ' + U.dOnly(o.uptime.since) : 'checked every 5 minutes', '#/system')));
        var fact = function (n, t, l) { return h('a', { href: l }, h('b', { text: num(n) }), t); };
        box.appendChild(h('div', { class: 'facts' }, fact(st.clients.active, 'active', '#/clients/active'), fact(st.clients.suspended, 'suspended', '#/clients/suspended'), fact(st.clients.pending, 'not confirmed', '#/clients/pending'), fact(o.free_accounts, 'free accounts', '#/clients'), fact(o.paid_accounts, 'paid accounts', '#/subscriptions/active'), fact(st.subscriptions.expired, 'expired plans', '#/subscriptions/expired'), fact(st.subscriptions.cancelled, 'cancelled plans', '#/subscriptions/cancelled'), fact(o.errors, 'page errors', '#/system')));
        var act = h('div', { class: 'panel-b' }, feed(r[2]));
        box.appendChild(h('div', { class: 'grid g-main' },
          chartPanel('Revenue', cash(st.revenue.in_range), plot(ser, [['revenue', 'Revenue']], 'bar', f, 224)), h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Subscriptions by plan' })), pad(bars(o.plans.map(function (x) { return [x.name, x.n, '#/subscriptions/active']; }), 'No customer has an active plan yet.'))),
          chartPanel('New customers', num(sum('registrations')), plot(ser, [['registrations', 'New customers']], 'bar', num, 180)), h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Most used tools' })), pad(bars(o.top_tools.map(function (x) { return [x.name, x.n, '#/tool/' + x.id]; }), 'No tool use counted in this period.'))),
          panel('Latest payments', U.table([{ t: 'Customer', cls: 'who', f: function (x) { return h('a', { class: 'plain', href: x.user_id ? '#/client/' + x.user_id : '#/payments', text: x.customer_email }); } }, { t: 'Amount', cls: 'num', f: function (x) { return money(x.amount, x.currency); } }, { t: 'Status', f: function (x) { return badge(x.status); } }, { t: 'Date', cls: 'nowrap', f: function (x) { return dt(x.paid_at); } }], o.payments, { emptyTitle: 'No payments yet', empty: 'Payments confirmed by the payment provider appear here.' }), h('a', { class: 'btn sm', href: '#/payments', text: 'All payments' })),
          panel('Live activity', act),
          panel('Newest customers', U.table([{ t: 'Customer', cls: 'who', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.full_name || x.email }), h('span', { text: x.email })); } }, { t: 'Joined', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }], st.recent_clients, { emptyTitle: 'No customers yet', onRow: function (x) { location.hash = '#/client/' + x.id; } }), h('a', { class: 'btn sm', href: '#/clients', text: 'All customers' })),
          panel('Services', pad(services(sys.services)), h('a', { class: 'btn sm', href: '#/system', text: 'Details' }))));
        clearInterval(live); live = setInterval(function () { if (!act.isConnected) { clearInterval(live); return; } if (document.hidden) return; api('activity', { limit: 12 }).then(function (x) { clear(act).appendChild(feed(x)); }, function () {}); }, 60000);
      });
    }
    load();
  };

  // ================================================================== ANALYTICS
  function subTabs(now) { return h('div', { style: 'margin-bottom:14px' }, U.tabs([['growth', 'Growth'], ['usage', 'Tools and pages'], ['business', 'Business']], now, function (k) { location.hash = '#/' + k; })); }
  R.analytics = function () { location.replace('#/growth'); };
  ['growth', 'business'].forEach(function (k) { var old = R[k]; R[k] = function (a) { view.appendChild(subTabs(k)); old(a); }; });
  R.usage = function () {
    A.setHeader('Tools and pages', 'Analytics', [period(load)]); view.appendChild(subTabs('usage')); var box = h('div'); view.appendChild(box);
    function load() {
      var d = dates(); run(box, function () { return Promise.all([api('overview', d), api('tools.list', d), api('system')]); }, function (r) {
        var o = r[0], l = r[1].filter(function (x) { return x.ok + x.failed; }).sort(function (a, b) { return b.ok + b.failed - a.ok - a.failed; });
        box.appendChild(h('div', { class: 'grid g-2' }, chartPanel('Tool executions', num(o.tool_runs), plot(o.daily, [['tools', 'Executions']], 'bar'), 'Everyone who uses a tool is counted, without storing who it was. Failed means the run ended with an error message, a wrong entry included.' + (o.tool_since ? ' Counted since ' + U.dOnly(o.tool_since) + '.' : '')), chartPanel('Page visits measured', num(o.page.n), plot(o.daily, [['views', 'Visits']], 'line'), 'One visit in four is measured, so the real number is about four times higher.')));
        box.appendChild(h('div', { class: 'stack', style: 'margin-top:14px' }, panel('Use by tool', U.table([{ t: 'Tool', f: function (x) { return h('a', { class: 'plain', href: '#/tool/' + x.id, text: x.display_name || x.name }); } }, { t: 'Executions', cls: 'num', f: function (x) { return num(x.ok + x.failed); } }, { t: 'Failed', cls: 'num', f: function (x) { return num(x.failed); } }, { t: 'By logged-in customers', cls: 'num', f: function (x) { return num(x.signed_in); } }, { t: 'Customers', cls: 'num', f: function (x) { return num(x.people); } }], l, { emptyTitle: 'No tool use counted in this period' }), l.length ? btn('Export CSV', function () { csv('tool-use', l.map(function (x) { return { tool: x.name, executions: x.ok + x.failed, failed: x.failed, logged_in: x.signed_in, customers: x.people }; })); }, 'sm') : null),
          panel('Page speed, last 7 days', U.table([{ t: 'Page', f: function (x) { return h('a', { class: 'plain', href: x.page, target: '_blank', rel: 'noopener', text: x.page }); } }, { t: 'Visits measured', cls: 'num', f: function (x) { return num(x.n); } }, { t: 'Load time', cls: 'num', f: function (x) { return ms(x.load); } }, { t: 'First answer', cls: 'num', f: function (x) { return ms(x.first); } }, { t: 'Slower than 4 s', cls: 'num', f: function (x) { return num(x.slow); } }], r[2].pages, { emptyTitle: 'No visits measured yet' }))));
      });
    }
    load();
  };

  // ================================================================== TOOLS
  function sw(on, label, fn) { var i = h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label, onchange: function () { i.disabled = true; fn(i.checked).then(function () { i.disabled = false; }, function () { i.disabled = false; i.checked = !i.checked; }); } }); return h('span', { class: 'sw' }, i, h('i')); }
  function toolState(x) { return !x.enabled ? h('span', { class: 'badge red', text: 'off' }) : x.maintenance ? h('span', { class: 'badge amber', text: 'maintenance' }) : h('span', { class: 'badge green', text: 'on' }); }
  function accessText(x, plans) { return x.access === 'free' ? 'Everyone' : x.access === 'account' ? 'Logged-in customers' : x.plan_ids.length ? x.plan_ids.map(function (i) { var p = (plans || []).filter(function (y) { return y.id === i; })[0]; return p ? p.name : 'deleted plan'; }).join(', ') : 'Any paid plan'; }
  var tf = { q: '', cat: '', st: '' };
  function saveTool(id, data) { return api('tool.save', { id: id, data: data }).then(function (r) { toast(r.unchanged ? 'Nothing to change.' : 'Saved. The website follows within a minute.'); return r; }, function (e) { toast(e.message, true); throw e; }); }
  R.tools = function () {
    var all = [], box = page('Tools Management', 'Operations', [period(load), btn('Export CSV', function () { csv('tools', pick().map(function (x) { return { tool: x.display_name || x.name, page: '/' + x.id, category: cats()[x.category], enabled: x.enabled, maintenance: x.maintenance, in_menus: x.visible, access: x.access, executions: x.ok + x.failed, failed: x.failed, load_ms: x.load, page_errors: x.errors }; })); })]), plans = [];
    function pick() { return all.filter(function (x) { return (!tf.cat || x.category === tf.cat) && (!tf.q || (x.name + ' ' + (x.display_name || '') + ' ' + x.id).toLowerCase().indexOf(tf.q) >= 0) && (!tf.st || (tf.st === 'on' ? x.enabled && !x.maintenance : tf.st === 'off' ? !x.enabled : tf.st === 'maintenance' ? x.maintenance : tf.st === 'limited' ? x.access !== 'free' : x.failed || x.errors)); }); }
    function load() {
      run(box, function () { return Promise.all([api('tools.list', dates()), api('settings.get')]); }, function (r) {
        all = r[0]; plans = r[1].plans; var body = h('div'), o = function (v, t) { return [v, t]; };
        box.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, U.searchBox(tf.q, 'Search ' + all.length + ' tools', function (v) { tf.q = v.toLowerCase(); draw(); }), h('div', { class: 'grow' }), U.sel([o('', 'All categories')].concat(Object.keys(cats()).map(function (k) { return [k, cats()[k]]; })), tf.cat, { 'aria-label': 'Category', style: 'width:auto', onchange: function (e) { tf.cat = e.target.value; draw(); } }), U.sel([o('', 'Any state'), o('on', 'On'), o('off', 'Off'), o('maintenance', 'Maintenance'), o('limited', 'Not open to everyone'), o('bad', 'With failures')], tf.st, { 'aria-label': 'State', style: 'width:auto', onchange: function (e) { tf.st = e.target.value; draw(); } })), body));
        function draw() {
          clear(body).appendChild(U.table([{ t: 'Tool', cls: 'who', f: function (x) { return h('div', { class: 'who' }, h('a', { class: 'plain', href: '#/tool/' + x.id, text: x.display_name || x.name }), h('span', { text: cats()[x.category] })); } }, { t: 'State', f: toolState }, { t: 'Who can use it', f: function (x) { return accessText(x, plans); } }, { t: 'Executions', cls: 'num', f: function (x) { return num(x.ok + x.failed); } }, { t: 'Failed', cls: 'num', f: function (x) { return num(x.failed); } }, { t: 'Load time', cls: 'num', f: function (x) { return ms(x.load); } },
            { t: 'On', f: function (x) { return sw(x.enabled, (x.display_name || x.name) + ' is on', function (y) { return saveTool(x.id, { enabled: y }).then(function () { x.enabled = y; draw(); }); }); } }, { t: '', f: function (x) { return h('a', { class: 'btn sm', href: '#/tool/' + x.id, text: 'Manage' }); } }], pick(), { emptyTitle: 'No tool matches', empty: 'Change the search or the filters.' }));
        }
        draw();
      });
    }
    load();
  };
  R.tool = function (id) {
    var box = page('Tool', 'Tools Management', [h('a', { class: 'btn', href: '#/tools', text: 'All tools' }), h('a', { class: 'btn', href: '/' + id, target: '_blank', rel: 'noopener', text: 'Open the page' }), period(load)]);
    function load() {
      var d = dates(); run(box, function () { return Promise.all([api('tools.list', d), api('tool.get', Object.assign({ id: id }, d)), api('settings.get')]); }, function (r) {
        var x = r[0].filter(function (t) { return t.id === id; })[0], g = r[1], plans = r[2].plans; if (!x) { box.appendChild(h('div', { class: 'empty' }, h('b', { text: 'This tool does not exist' }))); return; }
        $('#title').textContent = x.display_name || x.name; document.title = (x.display_name || x.name) + ' | SocialTush Control Centre';
        box.appendChild(h('div', { class: 'kpis' }, kpi('Executions', num(x.ok + x.failed), num(x.signed_in) + ' by logged-in customers'), kpi('Worked', pct(x.ok, x.ok + x.failed), num(x.failed) + ' ended with an error message'), kpi('Page load', ms(x.load), 'average of measured visits'), kpi('Saved by customers', num(g.saved), 'reports and results, all time')));
        var f = { enabled: x.enabled, maintenance: x.maintenance, visible: x.visible }, chk = function (k, t, hint) { return h('label', { class: 'check', style: 'margin-bottom:10px' }, h('input', { type: 'checkbox', checked: f[k], onchange: function (e) { f[k] = e.target.checked; } }), h('span', null, h('b', { text: t }), h('br'), h('span', { class: 'note', text: hint }))); };
        var access = U.sel([['free', 'Everyone, no account needed'], ['account', 'Logged-in customers'], ['plan', 'Customers with a paid plan']], x.access), lim = U.inp({ type: 'number', min: 1, max: 100000, value: x.daily_limit || '', placeholder: 'No limit' }), name = U.inp({ maxlength: 60, value: x.display_name || '', placeholder: x.name }), msg = U.area({ maxlength: 300, value: x.message || '', placeholder: 'For example: Back tomorrow morning.' }), pl = h('div', null, plans.length ? plans.map(function (p) { return h('label', { class: 'check' }, h('input', { type: 'checkbox', value: p.id, checked: x.plan_ids.indexOf(p.id) >= 0 }), h('span', { text: p.name + (p.active ? '' : ' (off)') })); }) : h('p', { class: 'note', text: 'There are no plans yet. Until you create one, nobody could use this tool.' }), h('p', { class: 'note', text: 'No plan ticked means any paid plan.' }));
        var fl = U.field('Uses a day for each customer', lim, 'Counted for logged-in customers, from midnight UTC.'), fp = U.field('Plans that include it', pl), sync = function () { fl.hidden = access.value === 'free'; fp.hidden = access.value !== 'plan'; }; access.addEventListener('change', sync); sync();
        box.appendChild(h('div', { class: 'grid g-main' }, h('div', { class: 'stack' }, chartPanel('Executions', null, plot(g.daily, [['ok', 'Worked'], ['failed', 'Failed', true]], 'bar')),
          panel('Errors on this page', U.table([{ t: 'Message', f: function (e) { return h('span', { class: 'mono', text: e.message }); } }, { t: 'Times', cls: 'num', f: function (e) { return num(e.n); } }, { t: 'Last', cls: 'nowrap', f: function (e) { return dt(e.last_at); } }], g.errors, { emptyTitle: 'No errors reported in this period' })),
          panel('Customers who use it most', U.table([{ t: 'Customer', f: function (c) { return h('a', { class: 'plain', href: '#/client/' + c.user_id, text: c.email }); } }, { t: 'Uses', cls: 'num', f: function (c) { return num(c.n); } }, { t: 'Last', cls: 'nowrap', f: function (c) { return dt(c.last_at); } }], g.customers, { emptyTitle: 'No logged-in customer used it in this period' }))),
          h('div', { class: 'stack' }, panel('Settings', pad([chk('enabled', 'The tool is on', 'Off: nobody can start it. Saved reports stay with their owners.'), chk('maintenance', 'Maintenance', 'Shows that you are working on it, and stops new use.'), chk('visible', 'Shown in menus and lists', 'The page address keeps working either way.'), U.field('Who can use it', access), fp, fl, U.field('Name in menus', name, 'Titles and descriptions for Google stay as they are in the page.'), U.field('Message on the tool page', msg, 'Shown above the tool, also while it is on.'),
            btn('Save settings', function (e) { var b = e.target; b.disabled = true; saveTool(id, { enabled: f.enabled, maintenance: f.maintenance, visible: f.visible, access: access.value, plan_ids: [].map.call(pl.querySelectorAll('input:checked'), function (i) { return i.value; }), daily_limit: lim.value, display_name: name.value, message: msg.value }).then(load, function () { b.disabled = false; }); }, 'primary')])),
            panel('Earlier changes', pad(g.history.length ? h('ul', { class: 'feed' }, g.history.map(function (c) { var n = c.new_value || {}, o = c.old_value || {}; return h('li', null, h('span', { style: 'white-space:normal', text: Object.keys(n).filter(function (k) { return JSON.stringify(n[k]) !== JSON.stringify(o[k]); }).map(function (k) { return k.replace(/_/g, ' ') + ': ' + (o[k] == null ? 'empty' : o[k]) + ' → ' + (n[k] == null ? 'empty' : n[k]); }).join('; ') }), h('time', { text: dt(c.created_at) })); })) : h('p', { class: 'note', text: 'Nothing was changed yet.' }))))));
      });
    }
    load();
  };

  // ================================================================== PAYMENTS: refunds and reconciliation
  R.reconcile = function () {
    var box = page('Refunds & reconciliation', 'Payments', [h('a', { class: 'btn', href: '#/payments', text: 'All payments' })]);
    run(box, function () { return api('reconcile'); }, function (r) {
      var n = r.paid_without_payment.length + r.double_reference.length; box.appendChild(h('div', { class: 'alert ' + (n ? 'red' : 'green'), style: 'margin-bottom:14px', text: n ? n + ' record' + (n > 1 ? 's' : '') + ' need your attention below.' : 'Every paid invoice has exactly one payment behind it.' }));
      var who = { t: 'Customer', f: function (x) { return x.customer_email || '—'; } }, am = { t: 'Amount', cls: 'num', f: function (x) { return money(x.amount == null ? x.total != null ? x.total : x.price : x.amount, x.currency); } };
      box.appendChild(h('div', { class: 'stack' }, h('div', { class: 'grid g-2' }, panel('Totals', U.table([{ t: 'Status', f: function (x) { return badge(x.status); } }, { t: 'Payments', cls: 'num', f: function (x) { return num(x.n); } }, am], r.totals, { emptyTitle: 'No payments yet' })), panel('Waiting for payment', U.table([{ t: 'Invoice', f: function (x) { return x.invoice_number || '—'; } }, who, am, { t: 'Status', f: function (x) { return badge(x.status); } }, { t: 'Ends', cls: 'nowrap', f: function (x) { return dt(x.expires_at); } }], r.waiting, { emptyTitle: 'No open invoices' }))),
        r.paid_without_payment.length ? panel('Paid invoices without a payment record', U.table([{ t: 'Invoice', f: function (x) { return x.invoice_number; } }, who, am, { t: 'Paid', f: function (x) { return dt(x.paid_at); } }], r.paid_without_payment)) : null, r.double_reference.length ? panel('The same reference used twice', U.table([{ t: 'Reference', f: function (x) { return h('span', { class: 'mono', text: x.reference }); } }, { t: 'Payments', cls: 'num', f: function (x) { return num(x.n); } }], r.double_reference)) : null,
        panel('Plans chosen but not paid', U.table([who, { t: 'Plan', f: function (x) { return x.plan_name; } }, am, { t: 'Chosen', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }], r.subs_unpaid, { emptyTitle: 'None' })),
        panel('Refunds', U.table([who, am, { t: 'Method', f: function (x) { return U.label(x.method); } }, { t: 'Reference', f: function (x) { return h('span', { class: 'mono', text: x.reference }); } }, { t: 'Reason', f: function (x) { return x.reason; } }, { t: 'Date', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }], r.refunds, { emptyTitle: 'No refunds', empty: 'A refund is recorded from the invoice it belongs to, after you sent the money back.' }), h('a', { class: 'btn sm', href: '#/invoices', text: 'Open invoices' })),
        panel('Messages from the payment provider', U.table([{ t: 'Received', cls: 'nowrap', f: function (x) { return dt(x.received_at); } }, { t: 'Event', f: function (x) { return x.event_type; } }, { t: 'Order', f: function (x) { return h('span', { class: 'mono', text: x.order_id || '—' }); } }, { t: 'Result', f: function (x) { return x.result || '—'; } }], r.events, { emptyTitle: 'No messages yet' }), null, 'A payment counts only after a signed message from JamesInvoicing. Coming back from the payment page is never enough.')));
    });
  };
  var oldPay = R.payments; R.payments = function (a) { oldPay(a); $('#top-actions').insertBefore(h('a', { class: 'btn', href: '#/reconcile', text: 'Refunds & reconciliation' }), $('#top-actions').firstChild); };
  var oldSubs = R.subscriptions; R.subscriptions = function (a) { oldSubs(a); $('#top-actions').insertBefore(h('a', { class: 'btn', href: '#/settings/plans', text: 'Plans & pricing' }), $('#top-actions').firstChild); };

  // ================================================================== API & MCP
  var DATA = 'https://wputilityhub.net/st-seo/';
  R.api = function () {
    var box = page('API & MCP', 'Operations', [btn('Check again', function () { A.go(); })]);
    run(box, function () { return Promise.all([api('services.status'), api('billing.status').catch(function (e) { return { err: e.message }; }), fetch(DATA + 'data.php?mode=status').then(function (r) { return r.json(); }).catch(function () { return null; }), api('system'), Promise.resolve(A.sb.auth.getSession())]); }, function (r) {
      var k = r[0].keys, b = r[1], d = r[2], sv = r[3].services, api1 = sv.filter(function (x) { return x.id === 'seo-api'; })[0] || {}, yes = function (x, t, no) { return h('span', { class: 'badge ' + (x ? 'green' : 'red'), text: x ? t || 'working' : no || 'not set' }); };
      var rows = [['JamesInvoicing', 'Payments, invoices and payment messages', k.jamesinvoicing ? yes(b.key_valid, 'key accepted', 'key refused') : yes(false), b.webhook && b.webhook.last_webhook_at ? 'Last message ' + ago(b.webhook.last_webhook_at) : b.verified_at ? 'Messages verified ' + ago(b.verified_at) : 'No message received yet', '#/settings/payments'],
        ['HTsend', 'Sends every SocialTush email', yes(k.htsend, 'key stored'), 'Send a test email to check it', '#/communications'],
        ['SEO data server', 'Links, scores and Google results for the SEO tools', yes(!!d && !d.error, 'answering', 'no answer'), d && d.serp ? 'Google results: ' + (d.serp.left != null ? num(d.serp.left) + ' free searches left this month' : 'ready') : d && d.serp_left != null ? num(d.serp_left) + ' free Google searches left this month' : '', '#/tool/seo'],
        ['Supabase', 'Accounts, database and private files', yes(true, 'working'), 'This screen came from it', '#/system']];
      var out = h('pre', { class: 'diff', hidden: true }), dom = U.inp({ value: 'socialtush.com', 'aria-label': 'Domain', style: 'max-width:260px' });
      function show(p, t0) { out.hidden = false; out.textContent = 'Asking…'; p.then(function (x) { return x.json().then(function (j) { out.textContent = 'HTTP ' + x.status + ' in ' + Math.round(performance.now() - t0) + ' ms\n' + JSON.stringify(j, null, 2).slice(0, 4000); }); }).catch(function () { out.textContent = 'No answer.'; }); }
      box.appendChild(h('div', { class: 'stack' }, panel('Connected services', U.table([{ t: 'Service', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x[0] }), h('span', { text: x[1] })); } }, { t: 'Status', f: function (x) { return x[2]; } }, { t: 'Detail', f: function (x) { return x[3]; } }, { t: '', f: function (x) { return h('a', { class: 'btn sm', href: x[4], text: 'Open' }); } }], rows), null, 'Keys are kept in the server settings of Supabase and Hostinger. They are never sent to this page; it only learns whether one is stored.'),
        h('div', { class: 'grid g-2' }, panel('Public API and MCP server', pad([U.kv([['Status', api1.ok == null ? 'Not checked yet' : yes(api1.ok, 'working', 'not answering')], ['Uptime, 30 days', api1.up_30d != null ? api1.up_30d + '%' : 'Not measured yet'], ['Answer time', api1.avg_ms ? 'about ' + ms(api1.avg_ms) : '—'], ['API address', h('span', { class: 'mono', text: DATA + 'api.php?tool=domain&domain=example.com' })], ['MCP address', h('span', { class: 'mono', text: DATA + 'api.php' })], ['Tools', 'backlinks, scores, domain'], ['Limit', '120 calls an hour for each visitor, 6,000 an hour in total']]), h('p', { class: 'note', style: 'margin-top:10px', text: 'The API is free and read-only, so it has no customer keys to create or revoke. It keeps no list of callers; only the hourly limits are counted.' })])),
          panel('Try it', pad([h('div', { class: 'btns', style: 'margin-bottom:10px' }, dom, btn('API call', function () { var t = performance.now(); show(fetch(DATA + 'api.php?tool=domain&domain=' + encodeURIComponent(dom.value.trim())), t); }, 'primary'), btn('MCP tool list', function () { var t = performance.now(); show(fetch(DATA + 'api.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }), t); })), out])))));
    });
  };

  // ================================================================== AI SERVICES
  R.ai = function () {
    var box = page('AI Services', 'Operations', [period(load), h('a', { class: 'btn', href: '/admin/adstudio', text: 'AI Ad Studio settings' })]);
    var HOW = { 'ai-ad-generator': 'Language model on the visitor’s device', 'ai-humanizer': 'Writing rules, no AI model', 'ai-image-upscaler': 'Image model on the visitor’s device', 'ai-background-remover': 'Image model on the visitor’s device', 'youtube-seo-generator': 'Writing rules, no AI model' };
    function load() {
      var d = dates(); run(box, function () { return Promise.all([api('tools.list', d), api('engines', d)]); }, function (r) {
        var t = r[0].filter(function (x) { return x.category === 'ai' || HOW[x.id]; }), e = r[1], c = e.config || {}, tot = t.reduce(function (a, x) { return a + x.ok + x.failed; }, 0), fail = t.reduce(function (a, x) { return a + x.failed; }, 0);
        box.appendChild(h('div', { class: 'kpis' }, kpi('AI tool runs', num(tot), 'in this period'), kpi('Failed', num(fail), pct(fail, tot)), kpi('Ad Studio actions', num((e.adstudio || []).reduce(function (a, x) { return a + x.n; }, 0)), c.enabled === false ? 'the studio is off' : 'the studio is on', '/admin/adstudio'), kpi('Provider cost', money(0, 'USD'), 'no AI provider is used')));
        box.appendChild(h('div', { class: 'stack' }, panel('AI tools', U.table([{ t: 'Tool', f: function (x) { return h('a', { class: 'plain', href: '#/tool/' + x.id, text: x.display_name || x.name }); } }, { t: 'Engine', f: function (x) { return HOW[x.id] || 'In the browser'; } }, { t: 'State', f: toolState }, { t: 'Runs', cls: 'num', f: function (x) { return num(x.ok + x.failed); } }, { t: 'Failed', cls: 'num', f: function (x) { return num(x.failed); } }, { t: 'On', f: function (x) { return sw(x.enabled, x.name + ' is on', function (y) { return saveTool(x.id, { enabled: y }).then(load); }); } }], t), null, 'The AI runs on each visitor’s own device, so there is no AI key, no usage bill and no spending limit to set.'),
          panel('AI Ad Studio by feature', U.table([{ t: 'Feature', f: function (x) { return U.label(x.feature); } }, { t: 'Uses', cls: 'num', f: function (x) { return num(x.n); } }, { t: 'Failed', cls: 'num', f: function (x) { return num(x.failed); } }, { t: 'Average time', cls: 'num', f: function (x) { return ms(x.avg_ms == null ? null : Number(x.avg_ms)); } }, { t: 'Last error', f: function (x) { return x.last_error || '—'; } }], e.adstudio || [], { emptyTitle: 'No use in this period' })),
          h('div', { class: 'grid g-2' }, panel('Models in use', U.table([{ t: 'Model', f: function (x) { return x.model; } }, { t: 'Ran on', f: function (x) { return { gpu: 'graphics chip', cpu: 'processor', server: 'our server', none: 'no model' }[x.device] || x.device; } }, { t: 'Uses', cls: 'num', f: function (x) { return num(x.n); } }], e.models || [], { emptyTitle: 'No use in this period' })), panel('Models chosen', pad(c.models ? U.kv(Object.keys(c.models).map(function (k) { return [{ gpu: 'Fast devices', cpu: 'Simple devices', quality: 'Higher quality' }[k] || k, c.models[k].label || c.models[k].id]; })) : h('p', { class: 'note', text: 'The studio is not installed.' })), h('a', { class: 'btn sm', href: '/admin/adstudio', text: 'Change' })))));
      });
    }
    load();
  };

  // ================================================================== STORAGE
  R.storage = function () {
    var box = page('Storage & Files', 'Operations', [period(load)]);
    function meter(v, max) { var p = Math.min(100, 100 * v / max); return h('div', { class: 'meter' }, h('i', { class: p > 80 ? 'hi' : '', style: 'width:' + Math.max(1, p) + '%' })); }
    function load() {
      run(box, function () { return Promise.all([api('storage'), api('engines', dates())]); }, function (r) {
        var x = r[0], e = r[1], c = e.converter || {}, files = x.buckets.reduce(function (a, b) { return a + Number(b.bytes); }, 0), n = x.buckets.reduce(function (a, b) { return a + b.n; }, 0);
        box.appendChild(h('div', { class: 'kpis' }, kpi('Files stored', num(n), size(files) + ' of 1 GB (free plan)'), kpi('Database', size(x.db_bytes), 'of 500 MB (free plan)'), kpi('Saved reports', num(x.saved.n), size(x.saved.bytes)), kpi('File conversions', num(c.n || 0), num((c.n || 0) - (c.ok || 0)) + ' failed')));
        box.appendChild(h('div', { class: 'stack' }, h('div', { class: 'grid g-2' }, panel('Space used', pad([h('b', { text: 'Files' }), meter(files, 1073741824), h('div', { style: 'height:12px' }), h('b', { text: 'Database' }), meter(Number(x.db_bytes), 524288000), h('p', { class: 'note', style: 'margin-top:12px', text: 'Files people convert, compress or edit with the free tools stay on their own device. They are never uploaded, so they take no space here.' })])), panel('Folders on the server', U.table([{ t: 'Folder', f: function (b) { return b.id; } }, { t: 'Open to', f: function (b) { return h('span', { class: 'badge ' + (b.public ? 'amber' : 'green'), text: b.public ? 'everyone' : 'owner only' }); } }, { t: 'Files', cls: 'num', f: function (b) { return num(b.n); } }, { t: 'Size', cls: 'num', f: function (b) { return size(b.bytes); } }, { t: 'Limit a file', cls: 'num', f: function (b) { return b.file_size_limit ? size(b.file_size_limit) : 'plan default'; } }], x.buckets))),
          panel('Conversions by format', U.table([{ t: 'From', f: function (f) { return String(f.from_fmt).toUpperCase(); } }, { t: 'To', f: function (f) { return String(f.to_fmt).toUpperCase(); } }, { t: 'Conversions', cls: 'num', f: function (f) { return num(f.n); } }, { t: 'Failed', cls: 'num', f: function (f) { return num(f.failed); } }, { t: 'Average time', cls: 'num', f: function (f) { return ms(f.avg_ms == null ? null : Number(f.avg_ms)); } }, { t: 'Last error', f: function (f) { return f.last_error || '—'; } }], e.formats || [], { emptyTitle: 'No conversions in this period' }), h('a', { class: 'btn sm', href: '/admin/converter-stats', text: 'Converter report' })),
          h('div', { class: 'grid g-2' }, panel('Customers by space', U.table([{ t: 'Customer', f: function (f) { return f.user_id ? h('a', { class: 'plain', href: '#/client/' + f.user_id, text: f.email || 'deleted account' }) : 'No customer'; } }, { t: 'Files', cls: 'num', f: function (f) { return num(f.n); } }, { t: 'Size', cls: 'num', f: function (f) { return size(f.bytes); } }], x.customers, { emptyTitle: 'No customer files yet' })), panel('Latest files', U.table([{ t: 'File', f: function (f) { return h('div', { class: 'who' }, h('b', { text: f.file_name }), h('span', { text: f.email || '' })); } }, { t: 'Added by', f: function (f) { return f.uploader_role === 'client' ? 'customer' : 'you'; } }, { t: 'Size', cls: 'num', f: function (f) { return size(f.size_bytes); } }, { t: 'Date', cls: 'nowrap', f: function (f) { return dt(f.created_at); } }], x.recent, { emptyTitle: 'No files yet' }), null, 'Names only. Files open from the project, ticket or request they belong to.'))));
      });
    }
    load();
  };

  // ================================================================== SYSTEM AND JOBS
  R.system = function () {
    var box = page('System Monitoring', 'Operations', [btn('Check services now', function () { done(api('job.set', { name: 'st-health', op: 'run' }), 'The check is running. Results come with the next check.', load); }, 'primary'), btn('Refresh', function () { load(); })]);
    function load() {
      run(box, function () { return api('system'); }, function (r) {
        var d = r.db, down = r.services.filter(function (x) { return x.ok === false; }).length, seen = r.services.filter(function (x) { return x.ok != null; }).length;
        box.appendChild(h('div', { class: 'kpis' }, kpi('Services', seen ? down ? down + ' not answering' : 'All working' : 'Waiting', 'checked every 5 minutes'), kpi('Database size', size(d.bytes), 'PostgreSQL ' + d.version), kpi('Connections', num(d.connections), 'of ' + num(d.max_connections) + ' possible'), kpi('Answered from memory', d.cache_hit == null ? '—' : d.cache_hit + '%', 'running since ' + U.dOnly(d.started_at))));
        box.appendChild(h('div', { class: 'grid g-2' }, panel('Services', pad(services(r.services)), null, 'Asked from the database server. Times include the way there and back.'), panel('Largest tables', U.table([{ t: 'Table', f: function (x) { return h('span', { class: 'mono', text: x.name }); } }, { t: 'Records', cls: 'num', f: function (x) { return num(x.live); } }, { t: 'Size', cls: 'num', f: function (x) { return size(x.bytes); } }], r.tables))));
        box.appendChild(h('div', { class: 'stack', style: 'margin-top:14px' }, panel('Errors on the website, last 7 days', U.table([{ t: 'Page', f: function (x) { return h('a', { class: 'plain', href: x.page, target: '_blank', rel: 'noopener', text: x.page }); } }, { t: 'Message', f: function (x) { return h('span', { class: 'mono', text: x.message }); } }, { t: 'Times', cls: 'num', f: function (x) { return num(x.n); } }, { t: 'Last', cls: 'nowrap', f: function (x) { return dt(x.last_at); } }], r.errors, { emptyTitle: 'No errors reported' }), r.errors.length ? btn('Export CSV', function () { csv('errors', r.errors); }, 'sm') : null, 'Reported by visitors’ browsers, without personal information.'),
          r.slow ? panel('Slowest database work', U.table([{ t: 'Work', f: function (x) { return h('span', { class: 'mono', text: x.query }); } }, { t: 'Times', cls: 'num', f: function (x) { return num(x.calls); } }, { t: 'Average', cls: 'num', f: function (x) { return ms(Number(x.avg_ms)); } }, { t: 'Longest', cls: 'num', f: function (x) { return ms(Number(x.max_ms)); } }], r.slow, { emptyTitle: 'Nothing measured yet' })) : null));
      });
    }
    load();
  };
  var JOB = { 'st-account-daily': 'Customer plans and account clean-up', 'st-billing': 'Invoices and renewals', 'st-seo-monitor': 'Page monitors of customers', 'st-site-status-scan': 'Website status board', 'st-speed-health': 'Speed test servers check', 'st-speed-maintain': 'Speed test clean-up', 'st-health': 'Service checks', 'st-backup': 'Daily backup', 'st-control-tidy': 'Old counters clean-up' };
  function when(c) { var p = c.split(' '); if (/^\*\/\d+$/.test(p[0])) return 'Every ' + p[0].slice(2) + ' minutes'; if (/^\d+-\d+\/\d+$/.test(p[0])) return 'Every ' + p[0].split('/')[1] + ' minutes'; if (/^\d+$/.test(p[0]) && p[1] === '*') return 'Every hour, minute ' + p[0]; if (/^\d+$/.test(p[0]) && /^\d+$/.test(p[1])) return 'Every day at ' + p[1].padStart(2, '0') + ':' + p[0].padStart(2, '0') + ' UTC'; return c; }
  R.jobs = function () {
    var box = page('Background Jobs', 'Operations', [btn('Refresh', function () { load(); })]);
    function load() {
      run(box, function () { return api('jobs'); }, function (r) {
        box.appendChild(h('div', { class: 'stack' }, panel('Scheduled jobs', U.table([{ t: 'Job', f: function (x) { return h('div', { class: 'who' }, h('b', { text: JOB[x.name] || x.name }), h('span', { class: 'mono', text: x.name })); } }, { t: 'When', f: function (x) { return when(x.schedule); } }, { t: 'Last run', cls: 'nowrap', f: function (x) { return x.start_time ? dt(x.start_time) : 'Not yet'; } }, { t: 'Result', f: function (x) { return !x.active ? h('span', { class: 'badge amber', text: 'paused' }) : x.status ? badge(x.status) : '—'; } }, { t: 'Took', cls: 'num', f: function (x) { return ms(x.ms == null ? null : Number(x.ms)); } }, { t: 'Runs, 24 h', cls: 'num', f: function (x) { return num(x.runs_24h); } }, { t: 'Failed, 24 h', cls: 'num', f: function (x) { return num(x.failed_24h); } },
          { t: '', f: function (x) { return /^st-/.test(x.name) ? h('div', { class: 'btns' }, btn('Run now', function () { done(api('job.set', { name: x.name, op: 'run' }), 'Started.', load); }, 'sm'), x.active ? btn('Pause', function () { confirmDo({ title: 'Pause this job', submit: 'Pause', danger: true, text: (JOB[x.name] || x.name) + ' stops until you resume it.' + (x.name === 'st-billing' ? ' No renewal invoices will be sent.' : x.name === 'st-backup' ? ' No daily backups will be made.' : ''), run: function () { return api('job.set', { name: x.name, op: 'pause' }); }, done: 'Paused.', then: load }); }, 'sm') : btn('Resume', function () { done(api('job.set', { name: x.name, op: 'resume' }), 'Resumed.', load); }, 'sm primary')) : null; } }], r.jobs)),
          panel('Failed runs', U.table([{ t: 'Job', f: function (x) { return JOB[x.name] || x.name; } }, { t: 'When', cls: 'nowrap', f: function (x) { return dt(x.start_time); } }, { t: 'Reason', f: function (x) { return h('span', { class: 'mono', text: x.message }); } }], r.failed, { emptyTitle: 'No failed runs' })),
          panel('Latest calls made by jobs', U.table([{ t: 'When', cls: 'nowrap', f: function (x) { return dt(x.created); } }, { t: 'Answer', f: function (x) { return x.status_code ? 'HTTP ' + x.status_code : x.error || 'No answer'; } }], r.calls, { emptyTitle: 'None in the last hours' }))));
      });
    }
    load();
  };

  // ================================================================== WEBSITE PAGES AND BLOG
  var seen = {};
  function audit(u) { if (seen[u]) return Promise.resolve(seen[u]); return fetch(u, { credentials: 'omit' }).then(function (r) { return r.text().then(function (t) {
    var d = new DOMParser().parseFromString(t, 'text/html'), m = function (q) { var e = d.querySelector(q); return e ? (e.content || e.getAttribute('href') || '').trim() : ''; }, x = { code: r.status, title: (d.title || '').trim(), desc: m('meta[name="description"]'), canon: m('link[rel="canonical"]'), og: m('meta[property="og:image"]'), h1: [].map.call(d.querySelectorAll('h1'), function (e) { return e.textContent.trim().replace(/\s+/g, ' '); }), noindex: /noindex/i.test(m('meta[name="robots"]')), alt: d.querySelectorAll('img:not([alt])').length, kb: Math.round(t.length / 1024), bad: [] };
    if (r.status !== 200) x.bad.push('answers with ' + r.status); if (!x.title) x.bad.push('no title'); else if (x.title.length > 65) x.bad.push('long title (' + x.title.length + ')'); else if (x.title.length < 20) x.bad.push('short title'); if (!x.desc) x.bad.push('no description'); else if (x.desc.length > 165) x.bad.push('long description (' + x.desc.length + ')'); else if (x.desc.length < 70) x.bad.push('short description');
    if (x.h1.length !== 1) x.bad.push(x.h1.length ? x.h1.length + ' main headings' : 'no main heading'); if (!x.canon) x.bad.push('no canonical address'); if (!x.og) x.bad.push('no share image'); if (x.alt) x.bad.push(x.alt + ' images without text'); if (x.noindex) x.bad.push('hidden from Google'); seen[u] = x; return x; }); }); }
  function pages(title, crumb, keep, intro) {
    var box = page(title, crumb, []), q = '', only = false;
    run(box, function () { return fetch('/sitemap.xml').then(function (r) { if (!r.ok) throw new Error('The sitemap could not be read.'); return r.text(); }); }, function (t) {
      var l = [].map.call(new DOMParser().parseFromString(t, 'text/xml').getElementsByTagName('url'), function (u) { var g = function (n) { var e = u.getElementsByTagName(n)[0]; return e ? e.textContent.trim() : ''; }; return { p: new URL(g('loc')).pathname, mod: g('lastmod') }; }).filter(function (x) { return keep(x.p); }), body = h('div'), b = btn('Check all ' + l.length + ' pages', check, 'primary');
      $('#top-actions').appendChild(btn('Export CSV', function () { csv('pages', l.map(function (x) { var s2 = seen[x.p] || {}; return { page: x.p, updated: x.mod, title: s2.title || '', description: s2.desc || '', main_heading: (s2.h1 || []).join(' | '), canonical: s2.canon || '', to_improve: (s2.bad || []).join('; ') }; })); })); $('#top-actions').appendChild(b);
      if (intro) box.appendChild(intro);
      box.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, U.searchBox('', 'Search address, title or heading', function (v) { q = v.toLowerCase(); draw(); }), h('div', { class: 'grow' }), h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: function (e) { only = e.target.checked; draw(); } }), h('span', { text: 'Only pages to improve' }))), body, h('p', { class: 'note', style: 'padding-top:10px', text: 'Read from the published pages just now. Titles, descriptions, headings and articles are part of the page files, which is what Google reads. Ask Claude to change them, so the addresses and rankings stay safe.' })));
      function draw() { var v = l.filter(function (x) { var s2 = seen[x.p]; return (!q || (x.p + ' ' + (s2 ? s2.title + ' ' + s2.h1.join(' ') : '')).toLowerCase().indexOf(q) >= 0) && (!only || (s2 && s2.bad.length)); });
        clear(body).appendChild(U.table([{ t: 'Page', cls: 'who', f: function (x) { var s2 = seen[x.p]; return h('div', { class: 'who' }, h('a', { class: 'plain', href: x.p, target: '_blank', rel: 'noopener', text: s2 ? s2.title : x.p }), h('span', { text: s2 ? x.p : '' })); } }, { t: 'Description', f: function (x) { var s2 = seen[x.p]; return h('span', { class: 'note', text: s2 ? s2.desc : 'Not checked yet' }); } }, { t: 'Updated', cls: 'nowrap', f: function (x) { return x.mod ? U.dOnly(x.mod) : '—'; } }, { t: 'To improve', f: function (x) { var s2 = seen[x.p]; return !s2 ? '—' : s2.bad.length ? h('span', { class: 'badge amber', style: 'white-space:normal', text: s2.bad.join(', ') }) : h('span', { class: 'badge green', text: 'good' }); } }], v.slice(0, 250), { emptyTitle: 'No page matches' })); }
      function check() { b.disabled = true; var i = 0, n = 0, bad = 0; function next() { var x = l[i++]; if (!x || !box.isConnected) return Promise.resolve(); return audit(x.p).catch(function () { bad++; }).then(function () { b.textContent = 'Checked ' + (++n) + ' of ' + l.length; return next(); }); } Promise.all([next(), next(), next(), next(), next(), next()]).then(function () { b.disabled = false; b.textContent = 'Check again'; b.onclick = null; if (box.isConnected) { draw(); toast(bad ? bad + ' pages could not be read. Try again.' : 'All pages checked.', !!bad); } }); }
      b.addEventListener('click', function () { if (b.textContent === 'Check again') { seen = {}; } }, true); draw();
    });
  }
  R.website = function () {
    var it = function (t, d, l) { return h('a', { class: 'kpi', href: l }, h('span', { class: 'k', style: 'color:var(--a-ink)', text: t }), h('span', { class: 's', text: d })); };
    pages('Website Management', 'Business', function (p) { return !/^\/blog\//.test(p); }, h('div', { class: 'kpis' }, it('Announcement bar', 'A message on top of every page', '#/settings/maintenance'), it('Maintenance notice', 'Pauses orders, bookings and messages', '#/settings/maintenance'), it('Contact details', 'Support email and phone', '#/settings/general'), it('Terms & privacy', 'The text of both pages', '#/settings/legal'), it('Services & prices', 'What customers can order', '#/services'), it('Plans & pricing', 'What a plan costs and includes', '#/settings/plans'), it('Tools in the menus', 'Names, messages, on and off', '#/tools'), it('Blog', 'All articles', '#/blog')));
  };
  R.blog = function () { pages('Blog & Content', 'Business', function (p) { return /^\/blog(\/|$)/.test(p); }); };

  // ================================================================== EMAIL
  var oldCom = R.communications;
  R.communications = function (tab) {
    var T = [['', 'Messages'], ['templates', 'Saved messages'], ['texts', 'Automatic emails'], ['delivery', 'Delivery']], tabs = h('div', { style: 'margin-bottom:14px' }, U.tabs(T, tab || '', function (k) { location.hash = '#/communications' + (k ? '/' + k : ''); }));
    view.appendChild(tabs); if (!tab) { oldCom(); $('#title').textContent = 'Email & Notifications'; return; }
    A.setHeader('Email & Notifications', T.filter(function (x) { return x[0] === tab; }).map(function (x) { return x[1]; })[0] || '', []); var box = h('div'); view.appendChild(box);
    if (tab === 'templates') return run(box, function () { return api('settings.get'); }, function (r) {
      var l = ((r.settings.message_templates || {}).value || []).slice(), put = function (n, t) { return api('settings.set', { key: 'message_templates', value: n }).then(function () { toast(t); A.go(); }); };
      function edit(i) { var x = l[i] || {}, n = U.inp({ maxlength: 60, value: x.name || '' }), t = U.inp({ maxlength: 140, value: x.title || '' }), b = U.area({ maxlength: 5000, value: x.body || '', style: 'min-height:160px' }); U.modal({ title: l[i] ? 'Edit saved message' : 'New saved message', submit: 'Save', wide: true, body: [U.field('Name', n, 'Only you see this.'), U.field('Subject', t), U.field('Message', b, 'Plain text. An empty line starts a new paragraph.')], onSubmit: function () { if (!n.value.trim() || t.value.trim().length < 2 || b.value.trim().length < 2) throw new Error('Fill in all three fields.'); var c = l.slice(); c[i == null ? c.length : i] = { name: n.value, title: t.value, body: b.value }; return put(c, 'Saved.'); } }); }
      $('#top-actions').appendChild(btn('New saved message', function () { edit(null); }, 'primary'));
      box.appendChild(panel('Saved messages', U.table([{ t: 'Name', f: function (x) { return h('b', { text: x.name }); } }, { t: 'Subject', f: function (x) { return x.title; } }, { t: '', f: function (x) { var i = l.indexOf(x); return h('div', { class: 'btns' }, btn('Use', function () { A.compose({ title: x.title, body: x.body }); }, 'sm primary'), btn('Edit', function () { edit(i); }, 'sm'), btn('Delete', function () { confirmDo({ title: 'Delete ' + x.name, submit: 'Delete', danger: true, text: 'The saved message is removed. Messages you already sent stay.', run: function () { return put(l.filter(function (y) { return y !== x; }), 'Deleted.'); }, done: 'Deleted.' }); }, 'sm danger')); } }], l, { emptyTitle: 'No saved messages', empty: 'Save a text you send often, such as a welcome or an offer.' })));
    });
    if (tab === 'texts') return run(box, function () { return api('settings.get'); }, function (r) {
      var v = (r.settings.email_texts || {}).value || {}, f = {}, block = function (k, t, d) { f[k] = [U.inp({ maxlength: 140, value: (v[k] || {}).title || '', placeholder: d[0] }), U.area({ maxlength: 4000, value: (v[k] || {}).body || '', placeholder: d[1], style: 'min-height:130px' })]; return panel(t, pad([U.field('Subject', f[k][0]), U.field('Message', f[k][1], 'Empty: the standard text is sent.' + (k === 'suspended' ? ' {reason} becomes the reason you choose.' : ''))])); };
      box.appendChild(h('div', { class: 'grid g-2' }, block('suspended', 'Account suspended', ['Your SocialTush account has been suspended', 'Your account has been suspended (reason: …). You will not be able to use your account until it is reactivated.']), block('active', 'Account active again', ['Your SocialTush account is active', 'Your account has been reactivated. You can log in and use SocialTush again.'])));
      box.appendChild(h('div', { class: 'btns', style: 'margin:14px 0' }, btn('Save both', function () { done(api('settings.set', { key: 'email_texts', value: { suspended: { title: f.suspended[0].value, body: f.suspended[1].value }, active: { title: f.active[0].value, body: f.active[1].value } } }), 'Saved.'); }, 'primary')));
      box.appendChild(panel('Where the other emails are', U.table([{ t: 'Email', f: function (x) { return h('b', { text: x[0] }); } }, { t: 'Sent when', f: function (x) { return x[1]; } }, { t: 'Text is kept in', f: function (x) { return x[2]; } }], [['Confirm your email', 'Someone creates an account', 'Supabase, Authentication, Emails'], ['Reset your password', 'A customer or you ask for it', 'Supabase, Authentication, Emails'], ['Invoice and payment received', 'A plan renews or is paid', 'Billing server'], ['Security notices', 'A password or two-step login changes', 'Customer dashboard server'], ['Quotations, projects, tickets', 'You or the customer act', 'Customer dashboard server'], ['Page monitor alerts', 'A monitored page changes', 'Page monitor server']])));
    });
    return run(box, function () { return api('email.status'); }, function (r) {
      $('#top-actions').appendChild(btn('Send a test email to me', function () { done(api('email.test'), function (x) { return 'Accepted by the email service for ' + x.to + '. Look in your inbox.'; }); }, 'primary'));
      box.appendChild(h('div', { class: 'kpis' }, kpi('Email service', r.connected ? 'HTsend connected' : 'No key stored', 'sends as ' + r.from), kpi('Accepted, 30 days', num(r.d30.sent), 'from the Control Centre and dashboard'), kpi('Failed, 30 days', num(r.d30.failed), pct(r.d30.failed, r.d30.sent + r.d30.failed)), kpi('Inbox proof', 'Not reported', 'HTsend confirms acceptance, not reading')));
      box.appendChild(h('div', { class: 'stack' }, chartPanel('Emails a day', null, plot(r.daily, [['sent', 'Accepted'], ['failed', 'Failed', true]], 'bar')), panel('Failed emails', U.table([{ t: 'When', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }, { t: 'Message', f: function (x) { return x.title; } }, { t: 'To', f: function (x) { return x.email || 'Several customers'; } }, { t: 'Reason', f: function (x) { return x.error || '—'; } }], r.failures, { emptyTitle: 'No failed emails' }))));
    });
  };

  // ================================================================== SECURITY
  function sessionTable(l, end, mine) { return U.table([{ t: 'Device', f: function (x) { return h('span', null, device(x.user_agent), x.id === mine ? h('span', { class: 'badge green', style: 'margin-left:6px', text: 'this one' }) : null); } }, { t: 'IP address', f: function (x) { return h('span', { class: 'mono', text: x.ip || '—' }); } }, { t: 'Logged in', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }, { t: 'Last seen', cls: 'nowrap', f: function (x) { return ago(x.seen_at); } }, { t: 'Two-step', f: function (x) { return x.aal === 'aal2' ? 'yes' : 'no'; } }].concat(end ? [{ t: '', f: function (x) { return x.id === mine ? null : btn('Sign out', function () { end(x); }, 'sm danger'); } }] : []), l, { emptyTitle: 'Not logged in anywhere' }); }
  function sid() { return A.sb.auth.getSession().then(function (r) { try { return JSON.parse(atob(r.data.session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id; } catch (e) { return ''; } }); }
  R.security = function () {
    var box = page('Security Centre', 'Security', [btn('Refresh', function () { load(); })]);
    function load() {
      run(box, function () { return Promise.all([api('security'), sid()]); }, function (x) {
        var r = x[0], two = r.factors.length > 0;
        if (!two) box.appendChild(h('div', { class: 'alert amber', style: 'margin-bottom:14px' }, h('b', { text: 'Your account is protected by a password only. ' }), 'Turn on two-step login, so a stolen password is not enough to open this Control Centre. ', h('a', { href: '/portal/#/security', text: 'Turn it on' })));
        box.appendChild(h('div', { class: 'kpis' }, kpi('Two-step login', two ? 'On' : 'Off', 'for your account', '/portal/#/security'), kpi('Refused attempts', num(r.denied_30d), 'last 30 days', '#/audit'), kpi('People logged in', num(r.all_sessions), 'sessions, you included'), kpi('Customers with two-step', num(r.customers_2fa), 'accounts')));
        box.appendChild(h('div', { class: 'stack' }, panel('Where you are logged in', sessionTable(r.sessions, function (s2) { confirmDo({ title: 'Sign out this device', submit: 'Sign out', danger: true, text: device(s2.user_agent) + ' must log in again.', run: function () { return api('session.end', { session: s2.id }); }, done: 'Signed out.', then: load }); }, x[1])),
          h('div', { class: 'grid g-2' }, panel('Your logins', U.table([{ t: 'When', cls: 'nowrap', f: function (l) { return dt(l.created_at); } }, { t: 'IP address', f: function (l) { return h('span', { class: 'mono', text: l.ip || '—' }); } }, { t: 'Device', f: function (l) { return device(l.user_agent); } }], r.logins, { emptyTitle: 'No logins recorded' })), panel('Refused and failed actions', U.table([{ t: 'When', cls: 'nowrap', f: function (l) { return dt(l.created_at); } }, { t: 'Who', f: function (l) { return l.actor_email || 'unknown'; } }, { t: 'What', f: function (l) { return h('div', { class: 'who' }, h('b', { text: l.detail || l.action }), h('span', { class: 'mono', text: l.ip || '' })); } }], r.denied, { emptyTitle: 'None' }))),
          panel('Protection in place', U.table([{ t: 'Protection', f: function (p) { return p[0]; } }, { t: 'State', f: function (p) { return h('span', { class: 'badge ' + (p[1] ? 'green' : 'red'), text: p[1] === 2 ? 'built in' : p[1] ? 'on' : 'check this' }); } }], [['Every action is checked on the server, not in this page', 2], ['Only the owner account has administrator access', r.owners.length === 1], ['Every database table is closed to other customers', r.no_rls === 0], ['Important changes need your password again, and lock after 5 wrong tries', 2], ['The audit log cannot be changed or deleted, not even by you', 2], ['The owner account cannot be suspended, deleted or lose its role', 2]]))));
      });
    }
    load();
  };
  R.admins = function () {
    var box = page('Administrators & Roles', 'Security', []);
    run(box, function () { return api('security'); }, function (r) {
      box.appendChild(h('div', { class: 'stack' }, panel('Administrators', U.table([{ t: 'Person', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.full_name || x.email }), h('span', { text: x.email })); } }, { t: 'Role', f: function (x) { return x.role === 'superadmin' ? h('span', { class: 'badge dark', text: 'owner' }) : badge(x.role); } }, { t: 'Since', f: function (x) { return U.dOnly(x.granted_at); } }, { t: 'Two-step login', f: function (x) { return x.role === 'superadmin' ? (r.factors.length ? 'on' : 'off') : '—'; } }, { t: '', f: function (x) { return x.role === 'superadmin' ? h('span', { class: 'note', text: 'protected' }) : btn('Remove', function () { confirmDo({ title: 'Remove administrator access', submit: 'Remove', danger: true, reauth: true, text: x.email + ' becomes an ordinary customer.', run: function (pw) { return api('role.set', { id: x.user_id, role: 'none', password: pw }); }, done: 'Removed.', then: A.go }); }, 'sm danger'); } }], r.owners)),
        panel('How access works', pad(h('p', { class: 'note', text: 'You are the only administrator. There are no staff accounts, and the server refuses to give any other account administrator access, whoever asks. Your own role cannot be removed here either, so you cannot lock yourself out.' })))));
    });
  };

  // ================================================================== BACKUPS
  R.backup = function () {
    var box = page('Backup & Restore', 'Security', [btn('Back up now', function (e) { var b = e.target; b.disabled = true; b.textContent = 'Backing up…'; done(api('backup.run'), function (r) { return r.verified ? 'Backup made and checked: ' + num(r.rows) + ' records.' : 'The backup was made, but the check failed: ' + r.verify_result; }).then(load); }, 'primary')]);
    function load() {
      var b0 = $('#top-actions .btn'); if (b0) { b0.disabled = false; b0.textContent = 'Back up now'; }
      run(box, function () { return api('backups.list'); }, function (r) {
        var good = r.rows.filter(function (x) { return x.status === 'done' && x.verify_result === 'ok'; }), l = good[0], j = r.job;
        box.appendChild(h('div', { class: 'kpis' }, kpi('Newest checked backup', l ? ago(l.created_at) : 'None yet', l ? num(l.total_rows) + ' records, ' + size(l.bytes) : 'make one now'), kpi('Backups kept', num(r.rows.length), size(r.rows.reduce(function (a, x) { return a + Number(x.bytes || 0); }, 0))), kpi('Daily backup', j ? j.active ? 'On' : 'Paused' : 'Not set up', j ? when(j.schedule) : '', '#/jobs'), kpi('Website files', 'In version history', 'every published version can be brought back')));
        box.appendChild(h('div', { class: 'stack' }, panel('Backups', U.table([{ t: 'Made', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }, { t: 'How', f: function (x) { return x.kind === 'manual' ? 'by you' : 'daily'; } }, { t: 'Records', cls: 'num', f: function (x) { return x.total_rows == null ? '—' : num(x.total_rows); } }, { t: 'Size', cls: 'num', f: function (x) { return x.bytes ? size(x.bytes) : '—'; } }, { t: 'Check', f: function (x) { return x.status === 'failed' ? h('span', { class: 'badge red', title: x.error, text: 'failed' }) : x.status === 'running' ? badge('pending') : h('span', { class: 'badge ' + (x.verify_result === 'ok' ? 'green' : 'red'), title: x.verified_at ? 'Checked ' + dt(x.verified_at) : '', text: x.verify_result === 'ok' ? 'complete' : x.verify_result || 'not checked' }); } },
          { t: '', f: function (x) { return h('div', { class: 'btns' }, x.path ? btn('Check', function () { done(api('backup.verify', { id: x.id }), function (v) { return v.verified ? 'The file is complete.' : v.verify_result; }, load); }, 'sm') : null, x.path ? btn('Download', function () { confirmDo({ title: 'Download this backup', submit: 'Download', reauth: true, text: 'The file holds the personal data of your customers. Keep it somewhere private, away from this computer if you can.', run: function (pw) { return api('backup.download', { id: x.id, password: pw }).then(function (v) { location.href = v.url; return true; }); }, done: 'The download has started.' }); }, 'sm') : null,
            btn('Delete', function () { var w = U.inp({ autocomplete: 'off', placeholder: 'DELETE' }); confirmDo({ title: 'Delete this backup', submit: 'Delete', danger: true, reauth: true, text: 'This cannot be undone. Your newest checked backup is always protected.', extra: U.field('Type DELETE to confirm', w), run: function (pw) { return api('backup.delete', { id: x.id, confirm: w.value.trim(), password: pw }); }, done: 'Backup deleted.', then: load }); }, 'sm danger')); } }], r.rows, { emptyTitle: 'No backups yet', empty: 'The first daily backup comes tonight. You can also make one now.' }), null, 'The newest 14 daily backups are kept. Backups you make yourself stay until you delete them. Passwords and secret keys are never part of a backup. Customer files and the backups themselves are in the same Supabase project, so download one now and then.'),
          restore()));
      });
    }
    function restore() {
      var body = h('div', { class: 'panel-b' }), file = h('input', { type: 'file', accept: '.gz,.json', 'aria-label': 'Backup file' }), out = h('div', { style: 'margin-top:12px' });
      body.appendChild(h('ol', { class: 'steps' }, [ 'Download the backup you want to go back to.', 'Choose the file below and tick what is missing. The file is read on this computer and sent nowhere.', 'Save the restore script. It adds back only records that are missing and changes nothing that exists.', 'In Supabase, open the SQL Editor, paste the script and run it. Someone whose login was deleted sets a new password with “Forgot password”.'].map(function (t) { return h('li', { text: t }); }))); body.appendChild(h('div', { style: 'margin-top:12px' }, file)); body.appendChild(out);
      file.addEventListener('change', function () {
        var f = file.files[0]; clear(out); if (!f) return; out.appendChild(h('p', { class: 'note', text: 'Reading…' }));
        (/\.gz$/i.test(f.name) ? new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).text() : f.text()).then(JSON.parse).then(function (b) {
          if (b.format !== 'socialtush-backup-1') throw new Error('x'); clear(out); var n = Object.keys(b.tables).filter(function (t) { return b.tables[t].length; }), w = U.inp({ placeholder: 'RESTORE', autocomplete: 'off', style: 'max-width:200px' });
          out.appendChild(h('p', null, h('b', { text: 'Backup of ' + dt(b.created_at) }))); var list = h('div', { style: 'columns:220px;margin-bottom:12px' }, n.map(function (t) { return h('label', { class: 'check', style: 'break-inside:avoid' }, h('input', { type: 'checkbox', value: t }), h('span', { text: t.replace(/_/g, ' ') + ' (' + num(b.tables[t].length) + ')' })); })); out.appendChild(list);
          out.appendChild(U.field('Type RESTORE to confirm', w)); out.appendChild(btn('Save restore script', function () { if (w.value.trim() !== 'RESTORE') return toast('Type RESTORE to confirm.', true); try { U.download('socialtush-restore-' + String(b.created_at).slice(0, 10) + '.sql', window.STRestore.make(b, [].map.call(list.querySelectorAll('input:checked'), function (i) { return i.value; })), 'application/sql'); toast('Script saved.'); } catch (e) { toast(e.message, true); } }, 'solid-danger'));
        }).catch(function () { clear(out).appendChild(h('div', { class: 'alert red', text: 'This is not a SocialTush backup file, or it is damaged.' })); });
      });
      return panel('Bring records back', body);
    }
    load();
  };

  // ================================================================== CUSTOMER PAGE: sign-in help, tools, saved reports, devices
  A.clientExtra = function (c) {
    var p = c.p, act = function (t, o, cls) { c.acts.appendChild(btn(t, function () { confirmDo(o); }, cls)); };
    if (!c.a.email_confirmed_at) act('Confirm email', { title: 'Confirm this email address', submit: 'Confirm', reauth: true, text: 'Do this only when you are sure that ' + p.email + ' belongs to this person. They can log in straight away.', run: function (pw) { return api('client.verify', { id: c.id, password: pw }); }, done: 'Email confirmed.', then: c.reload });
    act('Send password reset', { title: 'Send a password reset', submit: 'Send email', text: p.email + ' gets the normal reset email and chooses a new password. You never see it.', run: function () { return api('client.reset', { id: c.id }); }, done: 'Reset email sent.', then: c.reload });
    U.loading(c.el);
    api('client.more', { id: c.id }).then(function (m) {
      clear(c.el); var lim = m.limits || {}, L = function (k, used) { return lim[k] == null ? num(used) : num(used) + ' of ' + num(lim[k]); };
      if (!c.self && m.sessions.length) act('Sign out everywhere', { title: 'Sign out everywhere', submit: 'Sign out', danger: true, text: p.email + ' must log in again on ' + num(m.sessions.length) + (m.sessions.length === 1 ? ' device.' : ' devices.'), run: function () { return api('client.signout', { id: c.id }); }, done: 'Signed out everywhere.', then: c.reload });
      if (!c.self && m.factors.length) act('Turn off two-step login', { title: 'Turn off two-step login', submit: 'Turn off', danger: true, reauth: true, text: 'For a customer who lost their phone. First make sure it is really them: ask for something only they know, such as a payment reference. They are signed out everywhere and told by email.', run: function (pw) { return api('client.mfa_reset', { id: c.id, password: pw }); }, done: 'Two-step login is off. The customer was told.', then: c.reload });
      c.el.appendChild(h('div', { class: 'kpis', style: 'margin:0' }, kpi('Tool uses', num(m.tool_total), 'all time'), kpi('Saved reports', L('saved_results', m.saved_total), 'allowed by the plan'), kpi('Files', num(m.files.n), size(m.files.bytes)), kpi('Two-step login', m.factors.some(function (f) { return f.status === 'verified'; }) ? 'On' : 'Off', num(m.sessions.length) + (m.sessions.length === 1 ? ' device' : ' devices') + ' logged in')));
      c.el.appendChild(h('div', { class: 'grid g-2' }, panel('Tools used', U.table([{ t: 'Tool', f: function (x) { return h('a', { class: 'plain', href: '#/tool/' + x.id, text: x.name }); } }, { t: 'Uses', cls: 'num', f: function (x) { return num(x.n); } }, { t: 'Last', cls: 'nowrap', f: function (x) { return ago(x.last_at); } }], m.tools, { emptyTitle: 'No tools used yet' })),
        panel('Saved reports', U.table([{ t: 'Report', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.name }), h('span', { text: x.label || '' })); } }, { t: 'Size', cls: 'num', f: function (x) { return size(x.bytes); } }, { t: 'Date', cls: 'nowrap', f: function (x) { return dt(x.created_at); } }], m.saved, { emptyTitle: 'No saved reports' }), null, 'The contents are private to the customer.')));
      c.el.appendChild(h('div', { class: 'grid g-2' }, panel('Service invoices', U.table([{ t: 'Invoice', f: function (x) { return x.number || '—'; } }, { t: 'Status', f: function (x) { return badge(x.status); } }, { t: 'Total', cls: 'num', f: function (x) { return money(x.total, x.currency); } }, { t: 'Due', cls: 'nowrap', f: function (x) { return U.dOnly(x.due_date); } }], m.invoices, { emptyTitle: 'No service invoices' })), panel('Support tickets', U.table([{ t: 'Ticket', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.subject }), h('span', { class: 'mono', text: x.ref })); } }, { t: 'Status', f: function (x) { return badge(x.status); } }, { t: 'Updated', cls: 'nowrap', f: function (x) { return ago(x.updated_at); } }], m.tickets, { emptyTitle: 'No tickets' }))));
      c.el.appendChild(panel('Devices', sessionTable(m.sessions)));
    }, function (e) { U.failBox(c.el, e, c.reload); });
  };
})();

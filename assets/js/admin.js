/* SocialTush Superadmin Control Centre.
 * Every figure and record comes from the admin-api Edge Function, which checks the caller's role on the
 * server for every request. Hiding a control here is only a convenience, never the security boundary.
 * All text is inserted with textContent (no innerHTML with data), so stored values cannot run as code. */
(function () {
  'use strict';
  var cfg = window.SOCIALTUSH_AUTH || {};
  var FN = (cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/admin-api';
  var sb = window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ''), cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  var ME = null;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var view = $('#view');

  // ------------------------------------------------------------------ DOM helpers
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs) { var el = document.createElementNS(SVG_NS, tag); for (var k in attrs) el.setAttribute(k, attrs[k]); for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]); return el; }
  function icon(path) { var svg = s('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'aria-hidden': 'true' }); svg.appendChild(s('path', { d: path })); return svg; }
  var I = {
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
    dl: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    plus: 'M12 5v14M5 12h14',
    back: 'M15 6l-6 6 6 6',
    mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
    print: 'M7 8V4h10v4M7 17H5v-6h14v6h-2M7 14h10v6H7z'
  };

  // ------------------------------------------------------------------ formatting
  function dt(v, withTime) {
    if (!v) return '—';
    var d = new Date(v); if (isNaN(d)) return '—';
    return d.toLocaleString(undefined, withTime === false ? { year: 'numeric', month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function dOnly(v) { return dt(v, false); }
  function ago(v) {
    if (!v) return 'never';
    var s2 = (Date.now() - new Date(v)) / 1000;
    if (s2 < 60) return 'just now'; if (s2 < 3600) return Math.floor(s2 / 60) + ' min ago'; if (s2 < 86400) return Math.floor(s2 / 3600) + ' h ago';
    if (s2 < 86400 * 30) return Math.floor(s2 / 86400) + ' days ago'; return dOnly(v);
  }
  function money(amount, cur) {
    var n = Number(amount || 0);
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 2 }).format(n); }
    catch (e) { return (cur || '') + ' ' + n.toFixed(2); }
  }
  function moneyMap(m) { var keys = Object.keys(m || {}); if (!keys.length) return money(0, 'USD'); return keys.map(function (c) { return money(m[c], c); }).join(' + '); }
  function num(n) { return Number(n || 0).toLocaleString(); }
  var LABELS = {
    payment: 'Payment issue', tos: 'Terms of service violation', suspicious: 'Suspicious activity', admin: 'Administrative decision', other: 'Other', client_request: 'Customer request',
    mpesa: 'M-Pesa', paypal: 'PayPal', jamesinvoicing: 'JamesInvoicing', bank: 'Bank transfer', card: 'Card', cash: 'Cash',
    month: 'month', year: 'year', one_time: 'one-time'
  };
  function label(k) { return LABELS[k] || (k ? String(k).replace(/_/g, ' ') : '—'); }
  function badge(state) {
    var map = { active: 'green', succeeded: 'green', sent: 'green', success: 'green', confirmed: 'green', completed: 'green',
      suspended: 'amber', pending: 'amber', expired: 'amber', in_progress: 'amber', quoted: 'blue', new: 'blue', denied: 'red',
      deleted: 'red', cancelled: 'red', failed: 'red', refunded: 'blue', superadmin: 'dark', admin: 'blue', not_requested: '', skipped: '' };
    return h('span', { class: 'badge ' + (map[state] || ''), text: label(state) });
  }
  function clientState(c) { return c.status !== 'active' ? c.status : (c.email_confirmed_at ? 'active' : 'pending'); }
  function initials(name, email) { var t = (name || email || '?').trim(); var p = t.split(/[\s@.]+/).filter(Boolean); return ((p[0] || '?')[0] + ((p[1] || '')[0] || '')).toUpperCase(); }
  function periodText(p) { return p.billing_period === 'one_time' ? 'one-time' : 'every ' + (p.period_count > 1 ? p.period_count + ' ' : '') + label(p.billing_period) + (p.period_count > 1 ? 's' : ''); }
  function isSuper() { return ME && ME.role === 'superadmin'; }

  // ------------------------------------------------------------------ API
  function api(action, params) {
    return sb.auth.getSession().then(function (r) {
      var s2 = r.data.session;
      if (!s2) { location.href = '/login?next=admin/index.html'; throw new Error('Please log in.'); }
      var body = Object.assign({ action: action }, params || {});
      return fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + s2.access_token }, body: JSON.stringify(body) })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (j) {
            if (!res.ok) { var e = new Error(j.error || ('Request failed (' + res.status + ')')); e.status = res.status; e.code = j.code; throw e; }
            return j;
          });
        }, function () { throw new Error('Could not reach the server. Check your connection.'); });
    });
  }

  // ------------------------------------------------------------------ toasts, modals
  function toast(msg, bad) {
    var t = h('div', { class: 'toast' + (bad ? ' bad' : ''), text: msg });
    $('#toasts').appendChild(t); setTimeout(function () { t.remove(); }, bad ? 7000 : 4000);
  }
  // opts: {title, body (node|array), submit, danger, wide, reauth, onSubmit(values, setErr) -> promise}
  function modal(opts) {
    return new Promise(function (resolve) {
      var err = h('div', { class: 'err', role: 'alert' });
      var pw = opts.reauth ? h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Your password' }) : null;
      var submit = opts.submit ? h('button', { class: 'btn ' + (opts.danger ? 'solid-danger' : 'primary'), type: 'submit', text: opts.submit }) : null;
      var close = function (v) { bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      var onKey = function (e) { if (e.key === 'Escape') close(null); };
      var form = h('form', { class: 'modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', novalidate: true },
        h('div', { class: 'modal-h' }, h('h3', { text: opts.title }), h('button', { class: 'x', type: 'button', 'aria-label': 'Close', text: '×', onclick: function () { close(null); } })),
        h('div', { class: 'modal-b' }, opts.body,
          pw ? h('div', { class: 'reauth' }, h('div', { class: 'field', style: 'margin:0' }, h('label', { class: 'lbl', text: 'Confirm with your password' }), pw,
            h('span', { class: 'hint', text: 'This action has a high impact, so it needs your password again. Every attempt is logged.' }))) : null, err),
        h('div', { class: 'modal-f' }, h('button', { class: 'btn', type: 'button', text: opts.submit ? 'Cancel' : 'Close', onclick: function () { close(null); } }), submit));
      var bg = h('div', { class: 'modal-bg', onclick: function (e) { if (e.target === bg) close(null); } }, form);
      form.addEventListener('submit', function (e) {
        e.preventDefault(); if (!opts.onSubmit) return close(true);
        err.textContent = '';
        if (pw && !pw.value) { err.textContent = 'Enter your password to confirm.'; pw.focus(); return; }
        submit.disabled = true; var old = submit.textContent; submit.textContent = 'Working…';
        Promise.resolve().then(function () { return opts.onSubmit(pw ? pw.value : null); }).then(function (v) { close(v === undefined ? true : v); }, function (e2) {
          submit.disabled = false; submit.textContent = old; err.textContent = e2.message || String(e2);
          if (pw && e2.code === 'reauth') { pw.value = ''; pw.focus(); }
        });
      });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(bg);
      var first = form.querySelector('.modal-b input:not([type=hidden]), .modal-b select, .modal-b textarea'); (first || submit || form).focus();
    });
  }
  function field(lbl, control, hint) { return h('div', { class: 'field' }, h('label', { text: lbl }), control, hint ? h('span', { class: 'hint', text: hint }) : null); }
  function inp(attrs) { return h('input', Object.assign({ class: 'input' }, attrs || {})); }
  function sel(options, value, attrs) {
    var el = h('select', Object.assign({ class: 'select' }, attrs || {}));
    options.forEach(function (o) { var opt = h('option', { value: o[0], text: o[1] }); if (String(o[0]) === String(value)) opt.selected = true; el.appendChild(opt); });
    return el;
  }
  function toLocalInput(v) { if (!v) return ''; var d = new Date(v); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function fromLocalInput(v) { return v ? new Date(v).toISOString() : null; }

  // ------------------------------------------------------------------ CSV
  function csvCell(v) {
    if (v == null) return '';
    if (typeof v === 'object') v = JSON.stringify(v);
    v = String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;           // stop spreadsheet formula injection
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function downloadCSV(name, rows, cols) {
    var lines = [cols.map(function (c) { return csvCell(c[1]); }).join(',')];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return csvCell(typeof c[0] === 'function' ? c[0](r) : r[c[0]]); }).join(',')); });
    download(name, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }
  function download(name, text, type) {
    var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type })), download: name });
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function stamp() { return new Date().toISOString().slice(0, 10); }

  // ------------------------------------------------------------------ table + pager
  function table(cols, rows, opts) {
    opts = opts || {};
    if (!rows.length) return h('div', { class: 'empty' }, h('b', { text: opts.emptyTitle || 'Nothing here yet' }), opts.empty || '');
    var thead = h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { class: c.cls || '', text: c.t }); })));
    var tbody = h('tbody', null, rows.map(function (r) {
      return h('tr', { class: opts.onRow ? 'click' : '', onclick: opts.onRow ? function (e) { if (e.target.closest('button, a, input, select')) return; opts.onRow(r); } : null },
        cols.map(function (c) { var v = c.f(r); return h('td', { class: c.cls || '', 'data-l': c.t }, v); }));
    }));
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl stackable' }, thead, tbody));
  }
  function pager(total, page, per, go) {
    var pages = Math.max(1, Math.ceil(total / per));
    return h('div', { class: 'pager' }, h('span', { text: total ? ('Showing ' + num((page - 1) * per + 1) + '–' + num(Math.min(total, page * per)) + ' of ' + num(total)) : 'No results' }),
      h('div', { class: 'btns' }, h('button', { class: 'btn sm', type: 'button', disabled: page <= 1, text: 'Previous', onclick: function () { go(page - 1); } }),
        h('span', { text: 'Page ' + page + ' of ' + pages }),
        h('button', { class: 'btn sm', type: 'button', disabled: page >= pages, text: 'Next', onclick: function () { go(page + 1); } })));
  }
  function loading(el) { clear(el); el.appendChild(h('div', { class: 'spin', 'aria-label': 'Loading' })); }
  function failBox(el, e, retry) {
    clear(el); el.appendChild(h('div', { class: 'alert red' }, e.message || String(e), ' ', retry ? h('button', { class: 'btn sm', type: 'button', text: 'Try again', onclick: retry }) : null));
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
  function searchBox(value, placeholder, onInput) {
    var i = inp({ type: 'search', value: value || '', placeholder: placeholder, 'aria-label': placeholder });
    i.addEventListener('input', debounce(function () { onInput(i.value.trim()); }, 300));
    return h('div', { class: 'search' }, icon(I.search), i);
  }
  function tabs(items, current, onPick) {
    return h('div', { class: 'tabs', role: 'tablist' }, items.map(function (it) {
      return h('button', { type: 'button', role: 'tab', class: it[0] === current ? 'on' : '', 'aria-selected': it[0] === current ? 'true' : 'false', onclick: function () { onPick(it[0]); } }, it[1], it[2] != null ? h('span', { class: 'n', text: num(it[2]) }) : null);
    }));
  }

  // ------------------------------------------------------------------ client picker
  function clientPicker(opts) {
    opts = opts || {};
    var chosen = opts.initial ? [].concat(opts.initial) : [];
    var input = inp({ type: 'search', placeholder: 'Search by name, email, phone or account ID', autocomplete: 'off', 'aria-label': 'Find a customer' });
    var list = h('div', { class: 'picker-list', hidden: true });
    var chips = h('div', { class: 'chips' });
    var wrap = h('div', { class: 'picker' }, input, list, chips);
    function render() {
      clear(chips);
      chosen.forEach(function (c, i) { chips.appendChild(h('span', { class: 'chip' }, c.full_name ? c.full_name + ' · ' + c.email : c.email, h('button', { type: 'button', 'aria-label': 'Remove', text: '×', onclick: function () { chosen.splice(i, 1); render(); if (opts.onChange) opts.onChange(chosen); } }))); });
      input.hidden = !opts.multi && chosen.length > 0;
    }
    input.addEventListener('input', debounce(function () {
      var q = input.value.trim(); if (q.length < 2) { list.hidden = true; return; }
      api('clients.list', { search: q, per_page: 8 }).then(function (r) {
        clear(list); list.hidden = false;
        if (!r.rows.length) { list.appendChild(h('div', { class: 'empty', text: 'No customer matches.' })); return; }
        r.rows.forEach(function (c) {
          list.appendChild(h('button', { type: 'button', onclick: function () {
            if (!chosen.some(function (x) { return x.id === c.id; })) chosen.push(c);
            if (!opts.multi) chosen = [c];
            input.value = ''; list.hidden = true; render(); if (opts.onChange) opts.onChange(chosen);
          } }, h('b', { text: c.full_name || c.email }), h('span', { text: c.email + ' · ' + label(clientState(c)) })));
        });
      }).catch(function (e) { clear(list); list.hidden = false; list.appendChild(h('div', { class: 'empty', text: e.message })); });
    }, 250));
    document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) list.hidden = true; });
    render();
    return { el: wrap, get: function () { return chosen; } };
  }

  // ------------------------------------------------------------------ charts (SVG, no library)
  var tip;
  function showTip(e, text) { if (!tip) { tip = h('div', { class: 'chart-tip' }); document.body.appendChild(tip); } tip.textContent = text; tip.hidden = false; tip.style.left = (e.clientX + 12) + 'px'; tip.style.top = (e.clientY - 34) + 'px'; }
  function hideTip() { if (tip) tip.hidden = true; }
  // series: [{key, cls, label}], kind: 'line' | 'bar'
  function chart(data, series, kind, fmt) {
    fmt = fmt || num;
    var W = 640, H = 210, L = 40, R = 10, T = 12, B = 26;
    var svg = s('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', role: 'img' });
    var max = 0; data.forEach(function (d) { series.forEach(function (se) { max = Math.max(max, Number(d[se.key]) || 0); }); });
    var nice = max <= 4 ? 4 : Math.pow(10, Math.floor(Math.log10(max))) * Math.ceil(max / Math.pow(10, Math.floor(Math.log10(max))));
    var iw = W - L - R, ih = H - T - B, n = Math.max(data.length, 1);
    for (var g = 0; g <= 4; g++) {
      var y = T + ih - ih * g / 4;
      svg.appendChild(s('line', { class: 'grid-l', x1: L, x2: W - R, y1: y, y2: y }));
      var tx = s('text', { class: 'ax', x: L - 6, y: y + 3, 'text-anchor': 'end' }); tx.textContent = fmt(Math.round(nice * g / 4 * 100) / 100); svg.appendChild(tx);
    }
    var step = Math.max(1, Math.ceil(n / 7));
    data.forEach(function (d, i) {
      if (i % step) return;
      var tx2 = s('text', { class: 'ax', x: L + iw * (i + .5) / n, y: H - 8, 'text-anchor': 'middle' });
      tx2.textContent = new Date(d.day + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); svg.appendChild(tx2);
    });
    var yOf = function (v) { return T + ih - ih * (Number(v) || 0) / nice; };
    if (kind === 'bar') {
      var groupW = iw / n * .72, bw = groupW / series.length;
      data.forEach(function (d, i) {
        series.forEach(function (se, j) {
          var v = Number(d[se.key]) || 0, x = L + iw * i / n + (iw / n - groupW) / 2 + j * bw;
          if (v > 0) svg.appendChild(s('rect', { class: se.cls, x: x, y: yOf(v), width: Math.max(bw - 1, 1), height: T + ih - yOf(v), rx: 1.5 }));
        });
      });
    } else {
      series.forEach(function (se, j) {
        var pts = data.map(function (d, i) { return [L + iw * (i + .5) / n, yOf(d[se.key])]; });
        if (!pts.length) return;
        if (j === 0) svg.appendChild(s('path', { class: 'area', d: 'M' + pts[0][0] + ',' + (T + ih) + ' L' + pts.map(function (p) { return p.join(','); }).join(' L') + ' L' + pts[pts.length - 1][0] + ',' + (T + ih) + ' Z' }));
        svg.appendChild(s('path', { class: se.cls, d: 'M' + pts.map(function (p) { return p.join(','); }).join(' L') }));
      });
    }
    data.forEach(function (d, i) {
      var r = s('rect', { class: 'hit', x: L + iw * i / n, y: T, width: iw / n, height: ih });
      var text = new Date(d.day + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' — ' + series.map(function (se) { return se.label + ': ' + fmt(d[se.key]); }).join(', ');
      r.addEventListener('mousemove', function (e) { showTip(e, text); }); r.addEventListener('mouseleave', hideTip);
      svg.appendChild(r);
    });
    svg.setAttribute('aria-label', series.map(function (se) { return se.label; }).join(' and ') + ' per day');
    return svg;
  }
  function chartPanel(title, data, series, kind, fmt, total) {
    var leg = h('div', { class: 'legend' }, series.map(function (se) { return h('span', null, h('i', { style: 'background:' + ({ line: 'var(--a-teal)', bar: 'var(--a-teal)', line2: '#e0803d', bar2: '#e0803d', bar3: 'var(--a-red)' }[se.cls]) }), se.label); }));
    return h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: title }), h('div', { class: 'grow' }), total != null ? h('span', { class: 'chart-total', text: total }) : null),
      h('div', { class: 'panel-b' }, leg, chart(data, series, kind, fmt)));
  }

  // ------------------------------------------------------------------ router
  var routes = {};
  function setHeader(title, crumb, actions) {
    $('#title').textContent = title; $('#crumb').textContent = crumb || '';
    var ta = clear($('#top-actions')); add(ta, actions || []);
    document.title = title + ' | SocialTush Control Centre';
  }
  function go() {
    var parts = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
    var name = parts[0], arg = decodeURIComponent(parts.slice(1).join('/'));
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === ({ client: 'clients', tool: 'tools', growth: 'analytics', usage: 'analytics', business: 'analytics' }[name] || name)); });
    document.body.classList.remove('nav-open'); hideTip();
    clear(view); window.scrollTo(0, 0);
    (routes[name] || routes.dashboard)(arg);
    view.focus({ preventScroll: true });
    document.dispatchEvent(new CustomEvent('st-route', { detail: name }));
  }

  // ================================================================== DASHBOARD
  var range = { key: '30' };
  function rangeDates() {
    var now = new Date(), from;
    if (range.key === 'custom') return { from: range.from, to: range.to };
    if (range.key === 'today') { from = new Date(); from.setHours(0, 0, 0, 0); }
    else from = new Date(Date.now() - (Number(range.key) - 1) * 864e5), from.setHours(0, 0, 0, 0);
    return { from: from.toISOString(), to: now.toISOString() };
  }
  routes.growth = function () {
    var fromI = inp({ type: 'date', 'aria-label': 'From', style: 'width:auto' }), toI = inp({ type: 'date', 'aria-label': 'To', style: 'width:auto' });
    var custom = h('div', { class: 'btns', hidden: range.key !== 'custom' }, fromI, toI, h('button', { class: 'btn sm primary', type: 'button', text: 'Apply', onclick: function () {
      if (!fromI.value || !toI.value || fromI.value > toI.value) return toast('Choose a valid date range.', true);
      range.from = new Date(fromI.value + 'T00:00:00').toISOString(); range.to = new Date(toI.value + 'T23:59:59').toISOString(); load();
    } }));
    if (range.from) { fromI.value = range.from.slice(0, 10); toI.value = (range.to || '').slice(0, 10); }
    var picker = h('div', { class: 'btns' });
    function drawPicker() {
      clear(picker).appendChild(tabs([['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['custom', 'Custom']], range.key, function (k) { range.key = k; custom.hidden = k !== 'custom'; drawPicker(); if (k !== 'custom') load(); }));
      picker.appendChild(custom);
    }
    drawPicker();
    setHeader('Growth analytics', 'Analytics', [h('button', { class: 'btn', type: 'button', onclick: function () { load(); } }, 'Refresh')]);
    var body = h('div');
    view.appendChild(h('div', { class: 'btns', style: 'margin-bottom:16px' }, picker));
    view.appendChild(body);
    function load() {
      loading(body);
      var r = rangeDates();
      api('stats', r).then(function (st) { renderDash(body, st); }, function (e) { failBox(body, e, load); });
    }
    load();
  };
  function card(k, v, sub, accent, onClick) { return h('div', { class: 'card' + (onClick ? ' link' : ''), style: accent ? '--accent:' + accent : null, onclick: onClick, role: onClick ? 'link' : null, tabindex: onClick ? '0' : null }, h('div', { class: 'k', text: k }), h('div', { class: 'v', text: v }), sub ? h('div', { class: 's', text: sub }) : null); }
  function renderDash(el, st) {
    clear(el);
    var c = st.clients, sub = st.subscriptions, rev = st.revenue, ser = st.series || [];
    var sum = function (k) { return ser.reduce(function (a, d) { return a + (Number(d[k]) || 0); }, 0); };
    var cur = Object.keys(rev.total || {})[0] || 'USD';
    el.appendChild(h('div', { class: 'section-title', text: 'Customers' }));
    el.appendChild(h('div', { class: 'grid g-cards' },
      card('Total customers', num(c.total), 'All registered client accounts', null, function () { location.hash = '#/clients'; }),
      card('Active', num(c.active), 'Confirmed and not suspended', '#137a46', function () { location.hash = '#/clients/active'; }),
      card('Pending', num(c.pending), 'Email not confirmed yet', '#a86500', function () { location.hash = '#/clients/pending'; }),
      card('Suspended', num(c.suspended), null, '#c2412d', function () { location.hash = '#/clients/suspended'; }),
      card('Deleted', num(c.deleted), 'Soft-deleted, restorable', '#6b7b7a', function () { location.hash = '#/clients/deleted'; }),
      card('New registrations', num(c.new_in_range), 'In the selected period'),
      card('Customers who logged in', num(c.active_in_range), 'In the selected period')));
    el.appendChild(h('div', { class: 'section-title', text: 'Subscriptions & revenue' }));
    el.appendChild(h('div', { class: 'grid g-cards' },
      card('Active subscriptions', num(sub.active), null, '#137a46', function () { location.hash = '#/subscriptions/active'; }),
      card('Expired', num(sub.expired), null, '#a86500', function () { location.hash = '#/subscriptions/expired'; }),
      card('Cancelled', num(sub.cancelled), null, '#c2412d', function () { location.hash = '#/subscriptions/cancelled'; }),
      card('Total revenue', moneyMap(rev.total), 'All succeeded payments', '#0b7f7c'),
      card('This month', moneyMap(rev.month), 'Since the 1st', '#0b7f7c'),
      card('Today', moneyMap(rev.today), null, '#0b7f7c'),
      card('Revenue in period', moneyMap(rev.in_range), null, '#0b7f7c'),
      card('Failed payments', num(rev.failed_in_range), 'In the selected period · ' + num(rev.pending) + ' pending', '#c2412d', function () { location.hash = '#/payments/failed'; })));
    el.appendChild(h('div', { class: 'section-title', text: 'Trends' }));
    el.appendChild(h('div', { class: 'grid g-2' },
      chartPanel('Registration growth', ser, [{ key: 'registrations', cls: 'bar', label: 'New customers' }], 'bar', num, num(sum('registrations'))),
      chartPanel('Revenue growth', ser, [{ key: 'revenue', cls: 'line', label: 'Revenue' }], 'line', function (v) { return money(v, cur); }, money(sum('revenue'), cur)),
      chartPanel('Subscription performance', ser, [{ key: 'subs_new', cls: 'bar', label: 'New' }, { key: 'subs_cancelled', cls: 'bar3', label: 'Cancelled' }], 'bar', num),
      chartPanel('Customer activity', ser, [{ key: 'logins', cls: 'line', label: 'Logins' }, { key: 'requests', cls: 'line2', label: 'Requests' }], 'line', num, num(sum('logins') + sum('requests') + sum('tool_saves')) + ' actions'),
      chartPanel('Subscription cancellations', ser, [{ key: 'subs_cancelled', cls: 'bar3', label: 'Cancellations' }], 'bar', num, num(sum('subs_cancelled'))),
      chartPanel('Payment performance', ser, [{ key: 'payments_ok', cls: 'bar', label: 'Succeeded' }, { key: 'payments_failed', cls: 'bar3', label: 'Failed / cancelled' }], 'bar', num)));
    el.appendChild(h('div', { class: 'section-title', text: 'People' }));
    var who = function (r) { return h('div', { class: 'who' }, h('b', { text: r.full_name || r.email }), h('span', { text: r.email })); };
    el.appendChild(h('div', { class: 'grid g-3' },
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Upcoming renewals (14 days)' })),
        table([{ t: 'Customer', f: function (r) { return h('div', { class: 'who' }, h('b', { text: r.customer_email }), h('span', { text: r.plan_name })); } },
          { t: 'Renews', cls: 'nowrap', f: function (r) { return r.cancel_at_period_end ? h('span', null, dOnly(r.current_period_end), ' ', badge('cancelled')) : dOnly(r.current_period_end); } }],
        sub.renewals_14d, { emptyTitle: 'No renewals due', empty: 'Active subscriptions ending in the next 14 days appear here.', onRow: function (r) { if (r.user_id) location.hash = '#/client/' + r.user_id; } })),
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Most active customers' })),
        table([{ t: 'Customer', cls: 'who', f: who }, { t: 'Actions', cls: 'num', f: function (r) { return num(r.score); } }], st.most_active,
          { emptyTitle: 'No activity in this period', empty: 'Logins, requests and saved tool results are counted.', onRow: function (r) { location.hash = '#/client/' + r.id; } })),
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Newest customers' })),
        table([{ t: 'Customer', cls: 'who', f: who }, { t: 'Joined', cls: 'nowrap', f: function (r) { return ago(r.created_at); } }], st.recent_clients,
          { emptyTitle: 'No customers yet', onRow: function (r) { location.hash = '#/client/' + r.id; } }))));
  }

  // ================================================================== CLIENTS
  var cState = { search: '', status: 'all', page: 1, sort: '' };
  routes.clients = function (arg) {
    if ((arg || 'all') !== cState.status) { cState.status = arg || 'all'; cState.page = 1; }
    var picked = {};
    var bulk = h('button', { class: 'btn', type: 'button', disabled: true, text: 'Message selected', onclick: function () { composeModal({ audience: 'selected', users: Object.keys(picked).map(function (k) { return picked[k]; }) }); } });
    setHeader('Customers', 'Customer management', [bulk,
      h('button', { class: 'btn', type: 'button', onclick: function () { exportList('clients', { search: cState.search, status: cState.status }); } }, icon(I.dl), 'Export CSV')]);
    var top = h('div', { class: 'panel-h' });
    var body = h('div');
    view.appendChild(h('div', { class: 'panel' }, top, body));
    function drawTop(counts) {
      clear(top);
      top.appendChild(tabs([['all', 'All'], ['active', 'Active'], ['pending', 'Pending'], ['suspended', 'Suspended'], ['deleted', 'Deleted']], cState.status, function (k) { cState.status = k; cState.page = 1; location.hash = '#/clients/' + k; }));
      top.appendChild(h('div', { class: 'grow' }));
      top.appendChild(searchBox(cState.search, 'Search name, email, phone or ID', function (q) { cState.search = q; cState.page = 1; load(); }));
      top.appendChild(sel([['', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A–Z'], ['last_login', 'Last login']], cState.sort, { 'aria-label': 'Sort', style: 'width:auto', onchange: function (e) { cState.sort = e.target.value; load(); } }));
    }
    drawTop();
    function load() {
      loading(body);
      api('clients.list', { search: cState.search, status: cState.status, page: cState.page, per_page: 25, sort: cState.sort }).then(function (r) {
        clear(body);
        var cols = [
          { t: '', f: function (c) { var cb = h('input', { type: 'checkbox', 'aria-label': 'Select ' + c.email, checked: !!picked[c.id], onchange: function () { if (cb.checked) picked[c.id] = c; else delete picked[c.id]; bulk.disabled = !Object.keys(picked).length; bulk.textContent = 'Message selected' + (Object.keys(picked).length ? ' (' + Object.keys(picked).length + ')' : ''); } }); return cb; } },
          { t: 'Customer', cls: 'who', f: function (c) { return h('div', { class: 'who' }, h('b', null, c.full_name || '(no name)', c.role ? h('span', { style: 'margin-left:6px' }, badge(c.role)) : null), h('span', { text: c.email })); } },
          { t: 'Status', f: function (c) { return badge(clientState(c)); } },
          { t: 'Plan', f: function (c) { return c.plan || h('span', { class: 'muted', text: '—' }); } },
          { t: 'Phone', f: function (c) { return c.phone || h('span', { class: 'muted', text: '—' }); } },
          { t: 'Requests', cls: 'num', f: function (c) { return num(c.requests); } },
          { t: 'Registered', cls: 'nowrap', f: function (c) { return dOnly(c.created_at); } },
          { t: 'Last login', cls: 'nowrap', f: function (c) { return ago(c.last_sign_in_at); } }];
        body.appendChild(table(cols, r.rows, { emptyTitle: 'No customers match', empty: 'Try a different search or status.', onRow: function (c) { location.hash = '#/client/' + c.id; } }));
        body.appendChild(pager(r.total, cState.page, 25, function (p) { cState.page = p; load(); }));
      }, function (e) { failBox(body, e, load); });
    }
    load();
  };

  function exportList(type, params) {
    toast('Preparing export…');
    api('export', Object.assign({ type: type }, params)).then(function (r) {
      var rows = r.rows || [];
      var cols = {
        clients: [['id', 'Account ID'], ['full_name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['country', 'Country'], ['company', 'Company'], [clientState, 'Status'], ['status_reason', 'Status reason'], ['plan', 'Current plan'], ['requests', 'Requests'], ['source', 'Sign-up source'], ['created_at', 'Registered'], ['last_sign_in_at', 'Last login'], ['email_confirmed_at', 'Email confirmed'], ['role', 'Role']],
        subscriptions: [['id', 'Subscription ID'], ['customer_email', 'Customer email'], ['full_name', 'Customer name'], ['plan_name', 'Plan'], ['state', 'Status'], ['price', 'Price'], ['currency', 'Currency'], ['discount_pct', 'Discount %'], ['complimentary', 'Complimentary'], ['started_at', 'Started'], ['current_period_end', 'Ends / renews'], ['cancel_at_period_end', 'Cancels at period end'], ['cancelled_at', 'Cancelled at'], ['cancel_reason', 'Cancel reason']],
        payments: [['id', 'Payment ID'], ['paid_at', 'Date'], ['customer_email', 'Customer email'], ['full_name', 'Customer name'], ['amount', 'Amount'], ['currency', 'Currency'], [function (x) { return label(x.method); }, 'Method'], ['reference', 'Reference'], ['status', 'Status'], ['plan_name', 'Subscription'], ['description', 'Description'], ['recorded_by_email', 'Recorded by'], ['corrections', 'Corrections']],
        revenue: [['paid_at', 'Date'], ['customer_email', 'Customer email'], ['amount', 'Amount'], ['currency', 'Currency'], [function (x) { return label(x.method); }, 'Method'], ['reference', 'Reference'], ['plan_name', 'Subscription']],
        audit: [['id', 'Entry'], ['created_at', 'Date'], ['actor_email', 'Administrator'], ['action', 'Action'], ['target_email', 'Customer'], ['target_id', 'Target ID'], ['old_value', 'Previous value'], ['new_value', 'New value'], ['result', 'Result'], ['ip', 'IP address'], ['detail', 'Detail']]
      }[type];
      downloadCSV('socialtush-' + type + '-' + stamp() + '.csv', rows, cols);
      toast('Exported ' + num(rows.length) + ' rows.');
    }, function (e) { toast(e.message, true); });
  }

  // ================================================================== CLIENT PROFILE
  routes.client = function (id) {
    setHeader('Customer', 'Customers', [h('a', { class: 'btn', href: '#/clients' }, icon(I.back), 'All customers')]);
    var el = h('div'); view.appendChild(el);
    function load() { loading(el); api('client.get', { id: id }).then(function (d) { renderClient(el, d, id, load); }, function (e) { failBox(el, e, load); }); }
    load();
  };
  function renderClient(el, d, id, reload) {
    clear(el);
    var p = d.profile, a = d.auth || {};
    if (!p) { el.appendChild(h('div', { class: 'empty' }, h('b', { text: 'Customer not found' }), 'This account may have been permanently deleted.')); return; }
    var state = p.status !== 'active' ? p.status : (a.email_confirmed_at ? 'active' : 'pending');
    var protectedAcc = d.role === 'superadmin';
    var self = id === ME.id;
    setHeader(p.full_name || p.email, 'Customers · ' + p.email, [h('a', { class: 'btn', href: '#/clients' }, icon(I.back), 'All customers')]);
    var activeSub = (d.subscriptions || []).filter(function (x) { return x.state === 'active'; })[0];
    // header
    var acts = h('div', { class: 'btns' });
    acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Edit details', onclick: function () { editClient(p, reload); } }));
    if (isSuper()) acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Change email', onclick: function () { changeEmail(p, reload); } }));
    acts.appendChild(h('button', { class: 'btn', type: 'button', onclick: function () { composeModal({ audience: 'one', users: [{ id: id, email: p.email, full_name: p.full_name }] }); } }, icon(I.mail), 'Send notification'));
    if (p.status === 'active') acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Add subscription', onclick: function () { subCreate({ id: id, email: p.email, full_name: p.full_name }, reload); } }));
    acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Record payment', onclick: function () { paymentRecord({ id: id, email: p.email, full_name: p.full_name }, d.subscriptions, reload); } }));
    acts.appendChild(h('button', { class: 'btn', type: 'button', onclick: function () { exportClient(id); } }, icon(I.dl), 'Export record'));
    if (isSuper() && !protectedAcc && !self) {
      if (p.status === 'active') acts.appendChild(h('button', { class: 'btn danger', type: 'button', text: 'Suspend', onclick: function () { statusChange(p, 'suspended', reload); } }));
      if (p.status === 'suspended') acts.appendChild(h('button', { class: 'btn primary', type: 'button', text: 'Reactivate', onclick: function () { statusChange(p, 'active', reload); } }));
      if (p.status !== 'deleted') acts.appendChild(h('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: function () { statusChange(p, 'deleted', reload); } }));
      if (p.status === 'deleted') acts.appendChild(h('button', { class: 'btn primary', type: 'button', text: 'Restore account', onclick: function () { statusChange(p, 'active', reload); } }));
      acts.appendChild(h('button', { class: 'btn solid-danger', type: 'button', text: 'Delete permanently', onclick: function () { deleteForever(p); } }));
      if (d.role === 'admin') acts.appendChild(h('button', { class: 'btn', type: 'button', text: 'Remove admin role', onclick: function () { roleChange(p, 'none', reload); } }));
    }
    var extra = h('div', { class: 'stack', style: 'margin-bottom:16px' });
    el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' },
      h('div', { class: 'prof-head' }, h('div', { class: 'avatar', text: initials(p.full_name, p.email) }),
        h('div', { style: 'flex:1;min-width:220px' }, h('h2', { text: p.full_name || '(no name)' }),
          h('div', { class: 'meta' }, badge(state), d.role ? badge(d.role) : null, h('span', { text: p.email }), h('span', { class: 'mono', text: 'ID ' + id })))),
      h('div', { class: 'panel-b', style: 'border-top:1px solid var(--a-line)' }, acts)));
    if (p.status === 'suspended') el.appendChild(h('div', { class: 'alert red', style: 'margin-bottom:16px' }, h('b', { text: 'Suspended' }), ' on ' + dt(p.status_changed_at) + ' — ' + label(p.status_reason) + (p.status_note ? ': ' + p.status_note : '') + '. The customer cannot log in or use their account.'));
    if (p.status === 'deleted') el.appendChild(h('div', { class: 'alert red', style: 'margin-bottom:16px' }, h('b', { text: 'Deleted' }), ' on ' + dt(p.status_changed_at) + '. The account is blocked and hidden from active lists. You can restore it, or delete it permanently.'));
    if (protectedAcc) el.appendChild(h('div', { class: 'alert blue', style: 'margin-bottom:16px', text: 'This is the superadmin account. It cannot be suspended, deleted or demoted from the Control Centre.' }));

    var kv = function (pairs) { return h('div', { class: 'kv' }, pairs.map(function (x) { return [h('div', { text: x[0] }), h('div', null, x[1] == null || x[1] === '' ? '—' : x[1])]; })); };
    var subLine = activeSub ? activeSub.plan_name + ' · ' + (activeSub.complimentary ? 'complimentary' : money(activeSub.price * (1 - activeSub.discount_pct / 100), activeSub.currency)) : 'None';
    var lastPay = (d.payments || [])[0];
    el.appendChild(h('div', { class: 'grid g-2', style: 'margin-bottom:16px' },
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Personal information' })), h('div', { class: 'panel-b' }, kv([
        ['Full name', p.full_name], ['Email', p.email], ['Email confirmed', a.email_confirmed_at ? dt(a.email_confirmed_at) : h('span', null, badge('pending'))], ['Phone', p.phone], ['Country', p.country], ['Company', p.company],
        ['Account ID', h('span', { class: 'mono', text: id })], ['Registered', dt(p.created_at)], ['Last login', a.last_sign_in_at ? dt(a.last_sign_in_at) + ' (' + ago(a.last_sign_in_at) + ')' : 'never'],
        ['Account status', badge(state)], ['Sign-up source', label(p.source)], ['Internal note', p.admin_note]]))),
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Account information' })), h('div', { class: 'panel-b' }, kv([
        ['Current subscription', subLine], ['Started', activeSub ? dOnly(activeSub.started_at) : null], ['Expires / renews', activeSub ? (activeSub.current_period_end ? dOnly(activeSub.current_period_end) : 'No end date') + (activeSub.cancel_at_period_end ? ' (cancels then)' : '') : null],
        ['Payment status', lastPay ? h('span', null, badge(lastPay.status), ' ' + money(lastPay.amount, lastPay.currency) + ' on ' + dOnly(lastPay.paid_at)) : 'No payments recorded'],
        ['Requests sent', num(d.usage.requests)], ['Saved SEO audits', num(d.usage.seo_audits)], ['Keyword lists', num(d.usage.keyword_lists)], ['Website monitors', num(d.usage.monitors)], ['Logins (30 days)', num(d.usage.logins_30d)],
        ['Previous subscriptions', num((d.subscriptions || []).filter(function (x) { return x.state !== 'active'; }).length)]])))));

    el.appendChild(extra); if (isSuper() && window.STAdmin.clientExtra) window.STAdmin.clientExtra({ el: extra, acts: acts, p: p, a: a, id: id, self: self, reload: reload });
    // subscriptions
    el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Subscriptions' }), h('div', { class: 'grow' }),
      p.status === 'active' ? h('button', { class: 'btn sm primary', type: 'button', onclick: function () { subCreate({ id: id, email: p.email, full_name: p.full_name }, reload); } }, icon(I.plus), 'Add') : null),
      subTable(d.subscriptions || [], reload, false)));
    // payments
    el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Payments & receipts' }), h('div', { class: 'grow' }),
      h('button', { class: 'btn sm primary', type: 'button', onclick: function () { paymentRecord({ id: id, email: p.email, full_name: p.full_name }, d.subscriptions, reload); } }, icon(I.plus), 'Record payment')),
      payTable(d.payments || [], reload, false)));
    el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', { text: 'JamesInvoicing invoices' })), invoiceTable(d.invoices || [])));
    // requests
    el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Requests (orders, bookings, messages)' })),
      table([{ t: 'Reference', f: function (r) { return h('span', { class: 'mono', text: r.ref }); } }, { t: 'Type', f: function (r) { return label(r.kind); } }, { t: 'Service', f: function (r) { return r.service || '—'; } },
        { t: 'Status', f: function (r) { return badge(r.status); } }, { t: 'Booking', f: function (r) { return r.booking_date ? r.booking_date + ' ' + (r.booking_time || '') : '—'; } },
        { t: 'Sent', cls: 'nowrap', f: function (r) { return dt(r.created_at); } }], d.requests || [], { emptyTitle: 'No requests', empty: 'Orders, bookings and messages sent while logged in appear here.' })));
    // activity, logins, notifications, audit
    var tl = function (items, map) {
      if (!items.length) return h('div', { class: 'empty', text: 'Nothing recorded yet.' });
      return h('ul', { class: 'tl' }, items.map(function (x) { var m = map(x); return h('li', null, h('span', { class: 'dot', style: m[2] ? 'background:' + m[2] : null }), h('span', null, m[0]), h('span', { class: 'when', text: m[1] })); }));
    };
    el.appendChild(h('div', { class: 'grid g-2', style: 'margin-bottom:16px' },
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Account activity' })), h('div', { class: 'panel-b' }, tl(d.activity || [], function (x) {
        return [h('span', null, h('b', { text: ({ request: 'Request ', seo_audit: 'SEO audit ', keyword_list: 'Keyword list ', monitor: 'Monitor added ' })[x.type] || x.type }), x.label), ago(x.at)];
      }))),
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Login history' })), h('div', { class: 'panel-b' }, tl(d.logins || [], function (x) {
        return [h('span', null, label(x.action), x.ip_address ? h('span', { class: 'muted mono', text: ' · ' + x.ip_address }) : null), dt(x.created_at), x.action === 'login' ? null : '#a86500'];
      })))));
    el.appendChild(h('div', { class: 'grid g-2' },
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Notifications sent' })), h('div', { class: 'panel-b' }, tl(d.notifications || [], function (x) {
        return [h('span', null, h('b', { text: x.title }), ' ', badge(x.email_status === 'not_requested' ? 'in-app' : x.email_status), x.read ? h('span', { class: 'muted', text: ' · read' }) : null), dt(x.created_at)];
      }))),
      h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Administrative history' })), h('div', { class: 'panel-b' }, tl(d.audit || [], function (x) {
        return [h('span', null, h('b', { text: x.action }), ' by ' + (x.actor_email || 'system'), x.result !== 'success' ? h('span', null, ' ', badge(x.result)) : null), dt(x.created_at), x.result !== 'success' ? 'var(--a-red)' : null];
      })))));
  }

  function editClient(p, reload) {
    var f = { full_name: inp({ value: p.full_name || '', maxlength: 120 }), phone: inp({ value: p.phone || '', maxlength: 40, type: 'tel' }), country: inp({ value: p.country || '', maxlength: 60 }),
      company: inp({ value: p.company || '', maxlength: 120 }), admin_note: h('textarea', { class: 'textarea', maxlength: 2000, value: p.admin_note || '' }) };
    modal({ title: 'Edit client details', submit: 'Save changes', body: [field('Full name', f.full_name), h('div', { class: 'row2' }, field('Phone', f.phone), field('Country', f.country)), field('Company', f.company),
      field('Internal note', f.admin_note, 'Only administrators see this note.')],
      onSubmit: function () { var patch = {}; Object.keys(f).forEach(function (k) { patch[k] = f[k].value; }); return api('client.update', { id: p.id, patch: patch }); }
    }).then(function (r) { if (r) { toast('Customer details saved.'); reload(); } });
  }
  function changeEmail(p, reload) {
    var e = inp({ type: 'email', value: p.email, autocomplete: 'off' });
    modal({ title: 'Change email address', submit: 'Change email', reauth: true, body: [h('p', { class: 'muted', text: 'The customer will log in with the new address from now on. It is marked as confirmed.' }), field('New email address', e)],
      onSubmit: function (pw) { if (e.value.trim().toLowerCase() === (p.email || '').toLowerCase()) throw new Error('Enter a different email address.'); return api('client.email', { id: p.id, email: e.value, password: pw }); }
    }).then(function (r) { if (r) { toast('Email address changed.'); reload(); } });
  }
  function statusChange(p, status, reload) {
    var reason = sel([['', 'Choose a reason…'], ['payment', 'Payment issues'], ['tos', 'Terms of service violation'], ['suspicious', 'Suspicious activity'], ['admin', 'Administrative decision'], ['other', 'Other']], '');
    var note = h('textarea', { class: 'textarea', maxlength: 1000, placeholder: status === 'active' ? 'Optional note for the audit log' : 'Details (kept in the audit log)' });
    var notify = h('input', { type: 'checkbox', checked: true });
    var T = { suspended: ['Suspend ' + p.email, 'Suspend account', 'The customer is logged out at their next request, cannot log in, and loses access to every account feature and API until you reactivate the account. Their data is kept.'],
      deleted: ['Delete ' + p.email, 'Delete account', 'The account is blocked and moved to Deleted. Nothing is erased: you can restore it later. To erase it for good, use “Delete permanently”.'],
      active: [p.status === 'deleted' ? 'Restore ' + p.email : 'Reactivate ' + p.email, p.status === 'deleted' ? 'Restore account' : 'Reactivate account', 'The customer can log in and use their account again.'] }[status];
    modal({ title: T[0], submit: T[1], danger: status !== 'active', reauth: status !== 'active',
      body: [h('p', { text: T[2] }), status === 'suspended' ? field('Reason', reason) : null, field('Note', note),
        status !== 'deleted' ? h('label', { class: 'check' }, notify, h('span', { text: 'Email and notify the customer (' + (status === 'active' ? 'activation' : 'suspension') + ' notice)' })) : null],
      onSubmit: function (pw) {
        if (status === 'suspended' && !reason.value) throw new Error('Choose a suspension reason.');
        return api('client.status', { id: p.id, status: status, reason: reason.value || (status === 'deleted' ? 'admin' : ''), note: note.value, notify: status !== 'deleted' && notify.checked, password: pw });
      }
    }).then(function (r) {
      if (!r) return;
      var n = r.notice; toast(T[1].replace(/ account$/, '') + ' done.' + (n ? (n.sent ? ' Notice emailed.' : n.failed ? ' The notice email failed; it is still shown in their account.' : '') : ''));
      reload();
    });
  }
  function deleteForever(p) {
    var conf = inp({ type: 'email', placeholder: p.email, autocomplete: 'off' });
    modal({ title: 'Delete ' + p.email + ' permanently', submit: 'Delete permanently', danger: true, reauth: true,
      body: [h('div', { class: 'alert red', text: 'This cannot be undone. The login, profile, saved SEO audits, keyword lists and monitors are erased. Payments, subscriptions and requests are kept, unlinked, for your financial records and the audit log.' }),
        h('div', { style: 'height:10px' }), field('Type the customer’s email address to confirm', conf)],
      onSubmit: function (pw) { if (conf.value.trim().toLowerCase() !== (p.email || '').toLowerCase()) throw new Error('The email address does not match.'); return api('client.delete', { id: p.id, confirm_email: conf.value, password: pw }); }
    }).then(function (r) { if (r) { toast('Account deleted permanently.'); location.hash = '#/clients'; } });
  }
  function roleChange(p, role, reload) {
    modal({ title: role === 'admin' ? 'Make ' + p.email + ' an administrator' : 'Remove admin role from ' + p.email, submit: role === 'admin' ? 'Grant admin role' : 'Remove role', danger: role !== 'admin', reauth: true,
      body: h('p', { text: role === 'admin' ? 'Administrators can view clients, edit details, manage subscriptions, record payments and send notifications. They cannot suspend or delete accounts, correct payments, change settings or manage roles.' : 'This person loses access to the Control Centre.' }),
      onSubmit: function (pw) { return api('role.set', { id: p.id, role: role, password: pw }); }
    }).then(function (r) { if (r) { toast('Role updated.'); reload(); } });
  }
  function exportClient(id) {
    api('client.export', { id: id }).then(function (d) {
      var p = d.profile || {};
      download('socialtush-client-' + (p.email || id).replace(/[^a-z0-9]+/gi, '-') + '-' + stamp() + '.json', JSON.stringify(d, null, 2), 'application/json');
      var rows = [];
      var push = function (section, obj) { Object.keys(obj || {}).forEach(function (k) { rows.push({ section: section, field: k, value: obj[k] }); }); };
      push('profile', p); push('auth', d.auth); push('usage', d.usage);
      (d.subscriptions || []).forEach(function (x, i) { push('subscription ' + (i + 1), x); });
      (d.payments || []).forEach(function (x, i) { push('payment ' + (i + 1), x); });
      (d.requests || []).forEach(function (x, i) { push('request ' + (i + 1), x); });
      downloadCSV('socialtush-client-' + (p.email || id).replace(/[^a-z0-9]+/gi, '-') + '-' + stamp() + '.csv', rows, [['section', 'Section'], ['field', 'Field'], ['value', 'Value']]);
      toast('Customer record exported (JSON and CSV).');
    }, function (e) { toast(e.message, true); });
  }

  // ================================================================== SUBSCRIPTIONS
  var plansCache = null;
  function plans(force) { if (plansCache && !force) return Promise.resolve(plansCache); return api('settings.get').then(function (r) { plansCache = r.plans || []; return plansCache; }); }
  function subTable(rows, reload, withClient) {
    var cols = [];
    if (withClient) cols.push({ t: 'Customer', cls: 'who', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.full_name || x.customer_email }), h('span', { text: x.customer_email })); } });
    cols.push({ t: 'Plan', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.plan_name }), h('span', { text: x.complimentary ? 'Complimentary' : money(x.price, x.currency) + (Number(x.discount_pct) ? ' · −' + Number(x.discount_pct) + '%' : '') })); } },
      { t: 'Status', f: function (x) { return h('span', null, badge(x.state), x.cancel_at_period_end && x.state === 'active' ? h('span', { class: 'muted', text: ' cancels at end' }) : null); } },
      { t: 'Started', cls: 'nowrap', f: function (x) { return dOnly(x.started_at); } },
      { t: 'Ends / renews', cls: 'nowrap', f: function (x) { return x.current_period_end ? dOnly(x.current_period_end) : 'No end date'; } },
      { t: '', f: function (x) { return h('button', { class: 'btn sm', type: 'button', text: 'Manage', onclick: function () { subManage(x, reload); } }); } });
    return table(cols, rows, { emptyTitle: 'No subscriptions', empty: withClient ? 'Create one from a customer profile or with “New subscription”.' : 'This customer has no subscriptions yet.' });
  }
  routes.subscriptions = function (arg) {
    var st = { search: '', state: arg || 'all', page: 1 };
    setHeader('Subscriptions', 'Subscription management', [
      h('button', { class: 'btn', type: 'button', onclick: function () { exportList('subscriptions', { search: st.search, state: st.state }); } }, icon(I.dl), 'Export CSV'),
      h('button', { class: 'btn primary', type: 'button', onclick: function () { subCreate(null, load); } }, icon(I.plus), 'New subscription')]);
    var top = h('div', { class: 'panel-h' }), body = h('div');
    view.appendChild(h('div', { class: 'panel' }, top, body));
    top.appendChild(tabs([['all', 'All'], ['active', 'Active'], ['suspended', 'Suspended'], ['expired', 'Expired'], ['cancelled', 'Cancelled']], st.state, function (k) { location.hash = '#/subscriptions/' + k; }));
    top.appendChild(h('div', { class: 'grow' }));
    top.appendChild(searchBox('', 'Search client or plan', function (q) { st.search = q; st.page = 1; load(); }));
    function load() {
      loading(body);
      api('subs.list', { search: st.search, state: st.state, page: st.page, per_page: 25 }).then(function (r) {
        clear(body); body.appendChild(subTable(r.rows, load, true)); body.appendChild(pager(r.total, st.page, 25, function (p) { st.page = p; load(); }));
      }, function (e) { failBox(body, e, load); });
    }
    load();
  };
  function subCreate(client, reload) {
    plans(true).then(function (list) {
      var active = list.filter(function (p) { return p.active; });
      if (!active.length) {
        return modal({ title: 'No plans yet', body: h('p', null, 'Create a subscription plan first in ', h('a', { href: '#/settings/plans', text: 'Settings → Plans' }), '.') });
      }
      var picker = client ? null : clientPicker();
      var plan = sel(active.map(function (p) { return [p.id, p.name + ' — ' + money(p.price, p.currency) + ' ' + periodText(p)]; }), active[0].id);
      var start = inp({ type: 'datetime-local', value: toLocalInput(new Date()) });
      var end = inp({ type: 'datetime-local' });
      var price = inp({ type: 'number', min: '0', step: '0.01', placeholder: 'Plan price' });
      var disc = inp({ type: 'number', min: '0', max: '100', step: '0.01', placeholder: '0' });
      var comp = h('input', { type: 'checkbox' });
      var note = inp({ maxlength: 1000, placeholder: 'Optional' });
      var sendInv = h('input', { type: 'checkbox', checked: true });
      modal({ title: 'New subscription' + (client ? ' for ' + client.email : ''), submit: 'Create subscription',
        body: [picker ? field('Customer', picker.el) : null, field('Plan', plan), h('div', { class: 'row2' }, field('Starts', start), field('Ends', end, 'Leave empty to use the plan’s billing period.')),
          h('div', { class: 'row2' }, field('Price override', price, 'Leave empty for the plan price.'), field('Discount %', disc)),
          h('label', { class: 'check', style: 'margin-bottom:12px' }, comp, h('span', { text: 'Complimentary (free) subscription' })),
          h('label', { class: 'check', style: 'margin-bottom:12px' }, sendInv, h('span', { text: 'Send the first invoice now through JamesInvoicing (crypto or card). Renewal invoices are sent automatically 3 days before each renewal.' })), field('Note', note)],
        onSubmit: function () {
          var c = client || (picker.get()[0]); if (!c) throw new Error('Choose a customer.');
          return api('sub.create', { user_id: c.id, plan_id: plan.value, data: { started_at: fromLocalInput(start.value), current_period_end: fromLocalInput(end.value), price: price.value, discount_pct: disc.value, complimentary: comp.checked, note: note.value } })
            .then(function (sub) {
              if (!sendInv.checked || comp.checked) return { sub: sub };
              return api('billing.invoice', { subscription_id: sub.id }).then(function (inv) { return { sub: sub, inv: inv }; }, function (e) { return { sub: sub, invErr: e.message }; });
            });
        }
      }).then(function (r) {
        if (!r) return;
        if (r.invErr) toast('Subscription created, but the invoice was not sent: ' + r.invErr, true);
        else toast('Subscription created.' + (r.inv ? ' Invoice sent to the customer.' : ''));
        reload();
      });
    }, function (e) { toast(e.message, true); });
  }
  function subManage(x, reload) {
    var op = function (name, data, msg) { return api('sub.change', { id: x.id, op: name, data: data || {} }).then(function () { toast(msg); reload(); }); };
    var ended = x.current_period_end && new Date(x.current_period_end) < new Date();
    var btns = [];
    var b = function (t, fn, cls) { btns.push(h('button', { class: 'btn ' + (cls || ''), type: 'button', text: t, onclick: function () { closeIt(); fn(); } })); };
    b('Change plan', function () {
      plans(true).then(function (list) {
        var p2 = sel(list.filter(function (p) { return p.active; }).map(function (p) { return [p.id, p.name + ' — ' + money(p.price, p.currency) + ' ' + periodText(p)]; }), x.plan_id);
        var price = inp({ type: 'number', min: '0', step: '0.01', placeholder: 'Plan price' });
        modal({ title: 'Change plan (upgrade or downgrade)', submit: 'Change plan', body: [field('New plan', p2), field('Price override', price, 'Leave empty to use the new plan’s price.')],
          onSubmit: function () { return op('change_plan', { plan_id: p2.value, price: price.value }, 'Plan changed.'); } });
      });
    });
    b('Extend', function () { var dd = inp({ type: 'number', min: '1', max: '3650', value: '30' }); modal({ title: 'Extend subscription', submit: 'Extend', body: [field('Add days', dd, ended ? 'This subscription has ended, so the days count from today.' : 'Added to the current end date.')], onSubmit: function () { return op('extend', { days: dd.value }, 'Subscription extended.'); } }); });
    b('Shorten', function () { var dd = inp({ type: 'number', min: '1', max: '3650', value: '7' }); modal({ title: 'Shorten subscription', submit: 'Shorten', danger: true, body: [field('Remove days', dd)], onSubmit: function () { return op('shorten', { days: dd.value }, 'Subscription shortened.'); } }); });
    b('Set end date', function () { var e = inp({ type: 'datetime-local', value: toLocalInput(x.current_period_end) }); modal({ title: 'Set end / renewal date', submit: 'Save date', body: [field('Ends on', e)], onSubmit: function () { return op('set_end', { current_period_end: fromLocalInput(e.value) }, 'End date updated.'); } }); });
    if (x.state === 'active') b('Suspend', function () { modal({ title: 'Suspend subscription', submit: 'Suspend', danger: true, body: h('p', { text: 'The subscription is paused. The customer’s account stays active.' }), onSubmit: function () { return op('suspend', {}, 'Subscription suspended.'); } }); });
    if (x.state === 'suspended') b('Activate', function () { op('activate', {}, 'Subscription activated.').catch(function (e) { toast(e.message, true); }); }, 'primary');
    if (x.state === 'cancelled' || x.state === 'expired' || x.cancel_at_period_end) b('Reactivate', function () {
      var e = inp({ type: 'datetime-local', value: ended ? '' : toLocalInput(x.current_period_end) });
      modal({ title: 'Reactivate subscription', submit: 'Reactivate', body: [field('New end date', e, ended ? 'Required: the previous period has ended.' : 'Keep or change the end date.')], onSubmit: function () { return op('reactivate', { current_period_end: fromLocalInput(e.value) }, 'Subscription reactivated.'); } });
    }, 'primary');
    if (x.state !== 'cancelled') b('Cancel', function () {
      var when = sel([['now', 'Immediately'], ['period_end', 'At the end of the paid period' + (x.current_period_end ? ' (' + dOnly(x.current_period_end) + ')' : '')]], 'period_end');
      var reason = inp({ maxlength: 500, placeholder: 'Reason (kept in the history)' });
      modal({ title: 'Cancel subscription', submit: 'Cancel subscription', danger: true, body: [h('p', { text: 'The customer’s account and all history are kept. Only this subscription ends.' }), field('When', when), field('Reason', reason)],
        onSubmit: function () { return op('cancel', { when: when.value, reason: reason.value }, 'Subscription cancelled.'); } });
    }, 'danger');
    b('Discount', function () { var dd = inp({ type: 'number', min: '0', max: '100', step: '0.01', value: x.discount_pct }); modal({ title: 'Apply a discount', submit: 'Save discount', body: [field('Discount %', dd, 'Use 0 to remove the discount.')], onSubmit: function () { return op('discount', { discount_pct: dd.value }, 'Discount saved.'); } }); });
    b(x.complimentary ? 'Make paid' : 'Make complimentary', function () {
      if (x.complimentary) { var pr = inp({ type: 'number', min: '0', step: '0.01', placeholder: 'Plan price' }); modal({ title: 'Make paid', submit: 'Save', body: [field('Price', pr, 'Leave empty for the plan price.')], onSubmit: function () { return op('complimentary', { complimentary: false, price: pr.value }, 'Subscription is now paid.'); } }); }
      else modal({ title: 'Make complimentary', submit: 'Make complimentary', body: h('p', { text: 'The price becomes 0 and any discount is removed.' }), onSubmit: function () { return op('complimentary', { complimentary: true }, 'Subscription is now complimentary.'); } });
    });
    if (!x.complimentary && Number(x.price) > 0 && x.state !== 'cancelled') b('Send invoice now (JamesInvoicing)', function () {
      modal({ title: 'Send a JamesInvoicing invoice', submit: 'Create and send invoice',
        body: h('p', { text: 'Creates an invoice for the next billing period of this subscription (' + money(x.price * (1 - x.discount_pct / 100), x.currency) + '). JamesInvoicing emails it to ' + x.customer_email + ' with crypto and card payment options. When it is paid, the payment is recorded and the subscription extended automatically. If an unpaid invoice for this period is still open, that one is reused.' }),
        onSubmit: function () { return api('billing.invoice', { subscription_id: x.id }); }
      }).then(function (r) { if (r) { toast(r.reused ? 'An open invoice already exists for this period; reusing it.' : 'Invoice created and sent.'); if (r.pay_url) payLinkModal(r.pay_url); reload(); } });
    }, 'primary');
    b(x.auto_invoice === false ? 'Turn on automatic invoices' : 'Turn off automatic invoices', function () {
      op('auto_invoice', { auto_invoice: x.auto_invoice === false }, x.auto_invoice === false ? 'Automatic renewal invoices turned on.' : 'Automatic renewal invoices turned off.').catch(function (e) { toast(e.message, true); });
    });
    var invBox = h('div', null, h('div', { class: 'muted', text: 'Loading invoices…' }));
    api('billing.list', { subscription_id: x.id }).then(function (rows) { clear(invBox).appendChild(invoiceTable(rows)); }, function (e) { clear(invBox).appendChild(h('div', { class: 'alert red', text: e.message })); });
    var closeIt;
    var info = h('div', { class: 'kv', style: 'margin-bottom:14px' }, [['Customer', x.customer_email], ['Plan', x.plan_name], ['Status', badge(x.state)], ['Price', x.complimentary ? 'Complimentary' : money(x.price, x.currency) + (Number(x.discount_pct) ? ' (−' + Number(x.discount_pct) + '%)' : '')],
      ['Started', dt(x.started_at)], ['Ends / renews', x.current_period_end ? dt(x.current_period_end) : 'No end date'], ['Cancels at period end', x.cancel_at_period_end ? 'Yes' : 'No'], ['Cancel reason', x.cancel_reason || '—'], ['Automatic invoices', x.auto_invoice === false ? 'Off' : 'On (3 days before renewal)'], ['Note', x.note || '—']]
      .map(function (r) { return [h('div', { text: r[0] }), h('div', null, r[1])]; }));
    var p = modal({ title: 'Manage subscription', wide: true, body: [info, h('div', { class: 'btns' }, btns), h('div', { class: 'section-title', text: 'JamesInvoicing invoices' }), invBox] });
    closeIt = function () { var bg = document.querySelector('.modal-bg:last-of-type'); if (bg) bg.remove(); };
    return p;
  }

  function invoiceTable(rows) {
    return table([
      { t: 'Created', cls: 'nowrap', f: function (x) { return dt(x.created_at); } },
      { t: 'Period', cls: 'nowrap', f: function (x) { return dOnly(x.period_start) + ' – ' + dOnly(x.period_end); } },
      { t: 'Amount', cls: 'num', f: function (x) { return money(x.amount, x.currency); } },
      { t: 'Status', f: function (x) { return h('span', null, badge(x.status === 'awaiting' ? (x.expires_at && new Date(x.expires_at) < new Date() ? 'expired' : 'pending') : x.status === 'paid' ? 'succeeded' : x.status)); } },
      { t: 'Invoice', f: function (x) { return x.pay_url ? h('a', { href: x.pay_url, target: '_blank', rel: 'noopener', text: x.invoice_number || 'Open' }) : (x.invoice_number || '—'); } },
      { t: 'Sent by', f: function (x) { return x.created_by_email || 'Automatic'; } }], rows || [],
      { emptyTitle: 'No invoices yet', empty: 'Invoices created through JamesInvoicing appear here with their payment status.' });
  }
  function payLinkModal(url) {
    var i = inp({ value: url, readonly: true });
    modal({ title: 'Payment link', body: [h('p', { text: 'JamesInvoicing has emailed this link to the customer. You can also share it yourself:' }), i,
      h('div', { class: 'btns', style: 'margin-top:10px' }, h('button', { class: 'btn', type: 'button', text: 'Copy link', onclick: function () { i.select(); (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('Link copied.'); }, function () { document.execCommand('copy'); toast('Link copied.'); }); } }),
        h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener', text: 'Open invoice' }))] });
  }

  // ================================================================== PAYMENTS
  function payTable(rows, reload, withClient) {
    var cols = [{ t: 'Date', cls: 'nowrap', f: function (x) { return dt(x.paid_at); } }];
    if (withClient) cols.push({ t: 'Customer', cls: 'who', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.full_name || x.customer_email }), h('span', { text: x.customer_email })); } });
    cols.push({ t: 'Amount', cls: 'num', f: function (x) { return money(x.amount, x.currency); } },
      { t: 'Method', f: function (x) { return label(x.method); } },
      { t: 'Reference', f: function (x) { return h('span', { class: 'mono', text: x.reference }); } },
      { t: 'Status', f: function (x) { return h('span', null, badge(x.status), Number(x.corrections) ? h('span', { class: 'muted', text: ' corrected' }) : null); } });
    return table(cols, rows, { emptyTitle: 'No payments recorded', empty: 'Record each payment you receive (M-Pesa, PayPal, bank…) with its reference.', onRow: function (x) { paymentView(x.id, reload); } });
  }
  routes.payments = function (arg) {
    var st = { search: '', status: arg || 'all', method: 'all', from: '', to: '', page: 1 };
    setHeader('Payments', 'Financial management', [
      h('button', { class: 'btn', type: 'button', onclick: function () { exportList('payments', q()); } }, icon(I.dl), 'Payments CSV'),
      h('button', { class: 'btn', type: 'button', onclick: function () { exportList('revenue', q()); } }, icon(I.dl), 'Revenue CSV'),
      h('button', { class: 'btn primary', type: 'button', onclick: function () { paymentRecord(null, null, load); } }, icon(I.plus), 'Record payment')]);
    function q() { return { search: st.search, status: st.status, method: st.method, from: st.from ? new Date(st.from + 'T00:00:00').toISOString() : null, to: st.to ? new Date(st.to + 'T23:59:59').toISOString() : null }; }
    var summary = h('div', { class: 'grid g-cards', style: 'margin-bottom:16px' });
    var top = h('div', { class: 'panel-h' }), body = h('div');
    view.appendChild(summary);
    view.appendChild(h('div', { class: 'panel' }, top, body));
    top.appendChild(tabs([['all', 'All'], ['succeeded', 'Succeeded'], ['pending', 'Pending'], ['failed', 'Failed'], ['refunded', 'Refunded'], ['cancelled', 'Cancelled']], st.status, function (k) { location.hash = '#/payments/' + k; }));
    top.appendChild(h('div', { class: 'grow' }));
    top.appendChild(sel([['all', 'All methods'], ['jamesinvoicing', 'JamesInvoicing'], ['mpesa', 'M-Pesa'], ['paypal', 'PayPal'], ['bank', 'Bank transfer'], ['card', 'Card'], ['cash', 'Cash'], ['other', 'Other']], 'all', { style: 'width:auto', 'aria-label': 'Method', onchange: function (e) { st.method = e.target.value; st.page = 1; load(); } }));
    var f = inp({ type: 'date', 'aria-label': 'From date', style: 'width:auto', onchange: function (e) { st.from = e.target.value; st.page = 1; load(); } });
    var t = inp({ type: 'date', 'aria-label': 'To date', style: 'width:auto', onchange: function (e) { st.to = e.target.value; st.page = 1; load(); } });
    top.appendChild(f); top.appendChild(t);
    top.appendChild(searchBox('', 'Search email, reference, description', function (v) { st.search = v; st.page = 1; load(); }));
    function load() {
      loading(body);
      api('payments.list', Object.assign(q(), { page: st.page, per_page: 25 })).then(function (r) {
        clear(summary);
        var bs = r.by_status || {};
        summary.appendChild(card('Succeeded total', moneyMap(r.sum), 'For the current filters', '#137a46'));
        ['succeeded', 'pending', 'failed', 'refunded', 'cancelled'].forEach(function (k) { summary.appendChild(card(label(k), num(bs[k] || 0), 'payments', { succeeded: '#137a46', pending: '#a86500', failed: '#c2412d', refunded: '#2257a8', cancelled: '#6b7b7a' }[k])); });
        clear(body); body.appendChild(payTable(r.rows, load, true)); body.appendChild(pager(r.total, st.page, 25, function (p) { st.page = p; load(); }));
      }, function (e) { failBox(body, e, load); });
    }
    load();
  };
  function paymentRecord(client, subs, reload) {
    var picker = client ? null : clientPicker({ onChange: function (c) { fillSubs(c[0] ? c[0].id : null); } });
    var email = inp({ type: 'email', placeholder: 'customer@example.com' });
    var amount = inp({ type: 'number', min: '0.01', step: '0.01', required: true });
    var cur = inp({ maxlength: 3, value: 'USD', style: 'text-transform:uppercase' });
    var method = sel([['mpesa', 'M-Pesa'], ['paypal', 'PayPal'], ['bank', 'Bank transfer'], ['card', 'Card'], ['cash', 'Cash'], ['other', 'Other']], 'mpesa');
    var ref = inp({ maxlength: 80, placeholder: 'e.g. QK12ABC34', autocomplete: 'off' });
    var status = sel([['succeeded', 'Succeeded (money received)'], ['pending', 'Pending (awaiting confirmation)'], ['failed', 'Failed']], 'succeeded');
    var paid = inp({ type: 'datetime-local', value: toLocalInput(new Date()) });
    var sub = sel([['', 'Not linked to a subscription']], '');
    var desc = inp({ maxlength: 300, placeholder: 'e.g. Growth plan — January' });
    function fillSubs(uid) {
      clear(sub).appendChild(h('option', { value: '', text: 'Not linked to a subscription' }));
      var list = subs && client ? subs : null;
      var use = function (rows) { rows.forEach(function (x) { sub.appendChild(h('option', { value: x.id, text: x.plan_name + ' · ' + label(x.state) + ' · since ' + dOnly(x.started_at) })); }); };
      if (list) use(list); else if (uid) api('client.get', { id: uid }).then(function (d) { use(d.subscriptions || []); });
    }
    fillSubs(client && client.id);
    modal({ title: 'Record a payment' + (client ? ' from ' + client.email : ''), submit: 'Record payment',
      body: [h('div', { class: 'alert blue', style: 'margin-bottom:12px', text: 'Record only money you can see in your M-Pesa, PayPal or bank statement. Recorded payments cannot be edited or deleted; mistakes are fixed with an audited correction.' }),
        picker ? field('Customer', picker.el, 'Or leave empty and enter the payer’s email below.') : null, picker ? field('Payer email (if not a registered client)', email) : null,
        h('div', { class: 'row2' }, field('Amount', amount), field('Currency', cur)), h('div', { class: 'row2' }, field('Method', method), field('Reference', ref, 'Transaction ID from M-Pesa, PayPal or the bank.')),
        h('div', { class: 'row2' }, field('Status', status), field('Paid on', paid)), field('Subscription', sub), field('Description', desc)],
      onSubmit: function () {
        var c = client || (picker.get()[0]);
        if (!c && !email.value.trim()) throw new Error('Choose a customer or enter the payer’s email.');
        return api('payment.record', { data: { user_id: c ? c.id : null, customer_email: email.value, amount: amount.value, currency: cur.value, method: method.value, reference: ref.value, status: status.value, paid_at: fromLocalInput(paid.value), subscription_id: sub.value || null, description: desc.value } });
      }
    }).then(function (r) { if (r) { toast('Payment recorded.'); reload(); } });
  }
  function paymentView(id, reload) {
    api('payment.get', { id: id }).then(function (d) {
      var x = d.payment;
      var kv = h('div', { class: 'kv' }, [['Status', badge(x.status)], ['Amount', money(x.amount, x.currency)], ['Method', label(x.method)], ['Reference', h('span', { class: 'mono', text: x.reference })],
        ['Paid on', dt(x.paid_at)], ['Customer', (x.full_name ? x.full_name + ' · ' : '') + x.customer_email], ['Subscription', x.plan_name || '—'], ['Description', x.description || '—'],
        ['Recorded by', (x.recorded_by_email || '—') + ' on ' + dt(x.created_at)], ['Payment ID', h('span', { class: 'mono', text: x.id })]].map(function (r) { return [h('div', { text: r[0] }), h('div', null, r[1])]; }));
      var hist = d.corrections.length ? h('ul', { class: 'tl' }, d.corrections.map(function (c) { return h('li', null, h('span', { class: 'dot' }), h('span', null, h('b', { text: label(c.from_status) + ' → ' + label(c.to_status) }), ' · ' + c.reason + ' · by ' + (c.actor_email || '—')), h('span', { class: 'when', text: dt(c.created_at) })); })) : h('p', { class: 'muted', text: 'No corrections.' });
      var actions = h('div', { class: 'btns', style: 'margin-top:14px' },
        h('button', { class: 'btn', type: 'button', onclick: function () { receipt(x); } }, icon(I.print), 'Receipt'),
        isSuper() ? h('button', { class: 'btn danger', type: 'button', text: 'Correct status', onclick: function () { document.querySelector('.modal-bg:last-of-type').remove(); paymentCorrect(x, reload); } }) : null,
        x.user_id ? h('a', { class: 'btn', href: '#/client/' + x.user_id, onclick: function () { var bg = document.querySelector('.modal-bg:last-of-type'); if (bg) bg.remove(); } }, 'Open client') : null);
      modal({ title: 'Payment ' + x.reference, wide: true, body: [kv, h('div', { class: 'section-title', text: 'Correction history' }), hist, actions] });
    }, function (e) { toast(e.message, true); });
  }
  function paymentCorrect(x, reload) {
    var st = sel([['succeeded', 'Succeeded'], ['pending', 'Pending'], ['failed', 'Failed'], ['refunded', 'Refunded'], ['cancelled', 'Cancelled']].filter(function (o) { return o[0] !== x.status; }), '');
    var reason = h('textarea', { class: 'textarea', maxlength: 500, placeholder: 'Why is this changing? (e.g. M-Pesa reversal ref …)' });
    modal({ title: 'Correct payment ' + x.reference, submit: 'Record correction', danger: true, reauth: true,
      body: [h('p', { text: 'The original record stays unchanged. This adds a correction entry with your reason, and the status shown everywhere follows the latest correction.' }),
        field('Current status', h('div', null, badge(x.status))), field('New status', st), field('Reason', reason)],
      onSubmit: function (pw) { return api('payment.correct', { id: x.id, status: st.value, reason: reason.value, password: pw }); }
    }).then(function (r) { if (r) { toast('Correction recorded.'); reload(); } });
  }
  function receipt(x) {
    var w = window.open('', '_blank', 'noopener=no,width=720,height=820');
    if (!w) return toast('Allow pop-ups to print the receipt.', true);
    var d2 = w.document;
    d2.title = 'Receipt ' + x.reference;
    var style = d2.createElement('style');
    style.textContent = 'body{font-family:Arial,sans-serif;color:#14201f;padding:40px;max-width:640px;margin:auto}h1{font-size:22px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:20px 0}td{padding:9px 6px;border-bottom:1px solid #e2ebe8}td:first-child{color:#6a7877;width:40%}.st{display:inline-block;padding:3px 10px;border-radius:99px;background:#e3f5ea;color:#137a46;font-weight:bold}.muted{color:#6a7877;font-size:13px}';
    d2.head.appendChild(style);
    var b = d2.body;
    var el2 = function (t, txt, cls) { var e = d2.createElement(t); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
    b.appendChild(el2('h1', 'SocialTush — Payment receipt'));
    b.appendChild(el2('div', 'A brand of Kokombo Fast · Homa Bay, Kenya · support@socialtush.com', 'muted'));
    var tb = d2.createElement('table');
    [['Receipt for', x.customer_email], ['Amount', money(x.amount, x.currency)], ['Status', label(x.status)], ['Method', label(x.method)], ['Reference', x.reference], ['Date', dt(x.paid_at)], ['Description', x.description || '—'], ['Subscription', x.plan_name || '—'], ['Receipt ID', x.id]]
      .forEach(function (r) { var tr = d2.createElement('tr'); tr.appendChild(el2('td', r[0])); tr.appendChild(el2('td', r[1])); tb.appendChild(tr); });
    b.appendChild(tb);
    b.appendChild(el2('div', 'Generated ' + dt(new Date()) + ' from the SocialTush payment records.', 'muted'));
    setTimeout(function () { w.print(); }, 300);
  }

  // ================================================================== COMMUNICATIONS
  var TEMPLATES = {
    info: ['', ''],
    renewal: ['Your SocialTush subscription renews soon', 'This is a reminder that your SocialTush subscription renews soon. If you would like to change or cancel your plan, reply to this email before the renewal date.'],
    payment: ['Payment reminder from SocialTush', 'Our records show a payment that is still due on your SocialTush account. Please complete the payment, or reply to this email if you have already paid so we can update our records.'],
    suspension: ['Your SocialTush account has been suspended', 'Your SocialTush account has been suspended. Please contact support@socialtush.com to resolve this.'],
    activation: ['Your SocialTush account is active', 'Your SocialTush account is active. You can log in and use all your account features.'],
    maintenance: ['Scheduled maintenance', 'SocialTush will be briefly unavailable for maintenance. We will be back shortly. Thank you for your patience.'],
    announcement: ['', '']
  };
  function composeModal(pre) {
    pre = pre || {};
    var audience = sel([['one', 'One customer'], ['selected', 'Selected customers'], ['all', 'All customers']].filter(function (o) { return o[0] !== 'all' || isSuper(); }), pre.audience || 'one');
    var picker = clientPicker({ multi: true, initial: pre.users || [] });
    var pickWrap = field('Recipients', picker.el);
    var kind = sel([['info', 'General message'], ['announcement', 'Announcement'], ['renewal', 'Subscription renewal reminder'], ['payment', 'Payment reminder'], ['suspension', 'Account suspension notice'], ['activation', 'Account activation notice'], ['maintenance', 'System maintenance']], 'info');
    var title = inp({ maxlength: 140 });
    var body = h('textarea', { class: 'textarea', maxlength: 5000, style: 'min-height:150px' });
    var email = h('input', { type: 'checkbox', checked: true });
    var sync = function () { pickWrap.hidden = audience.value === 'all'; };
    audience.addEventListener('change', sync); sync();
    kind.addEventListener('change', function () { var t = TEMPLATES[kind.value]; if (t[0] && (!title.value || Object.keys(TEMPLATES).some(function (k) { return TEMPLATES[k][0] === title.value; }))) { title.value = t[0]; body.value = t[1]; } });
    if (pre.title) { title.value = pre.title; body.value = pre.body || ''; }
    var saved = h('div');
    if (isSuper()) api('settings.get').then(function (r) { var l = ((r.settings.message_templates || {}).value) || []; if (!l.length) return;
      saved.appendChild(field('Start from a saved message', sel([['', 'Choose…']].concat(l.map(function (x, i) { return [i, x.name]; })), '', { onchange: function (e) { var x = l[e.target.value]; if (x) { title.value = x.title; body.value = x.body; } } }))); }, function () {});
    return modal({ title: 'Send a notification', submit: 'Send', wide: true,
      body: [saved, h('div', { class: 'row2' }, field('Send to', audience), field('Type', kind)), pickWrap, field('Title', title), field('Message', body, 'Shown in the customer’s account. Plain text; blank lines start new paragraphs.'),
        h('label', { class: 'check' }, email, h('span', { text: 'Also send by email (from support@socialtush.com, to confirmed accounts that are active)' }))],
      onSubmit: function () {
        var ids = picker.get().map(function (c) { return c.id; });
        var aud = audience.value === 'one' && ids.length > 1 ? 'selected' : audience.value;
        if (aud !== 'all' && !ids.length) throw new Error('Choose at least one customer.');
        if (aud === 'all' && !confirm('Send this to every customer?')) throw new Error('Cancelled.');
        return api('notify.send', { audience: aud, user_ids: ids, kind: kind.value, title: title.value, body: body.value, email: email.checked });
      }
    }).then(function (r) {
      if (!r) return null;
      var d = r.delivery;
      toast('Notification saved for ' + num(r.count) + ' customer' + (r.count === 1 ? '' : 's') + '.' + (d ? ' Emails: ' + d.sent + ' sent' + (d.failed ? ', ' + d.failed + ' failed' : '') + '.' : ''), d && d.failed > 0);
      if (location.hash.indexOf('#/communications') === 0) go();
      return r;
    });
  }
  routes.communications = function () {
    setHeader('Communications', 'Customer communication centre', [h('button', { class: 'btn primary', type: 'button', onclick: function () { composeModal(); } }, icon(I.plus), 'New notification')]);
    var quick = h('div', { class: 'grid g-cards', style: 'margin-bottom:16px' });
    [['renewal', 'Renewal reminder'], ['payment', 'Payment reminder'], ['maintenance', 'Maintenance notice'], ['announcement', 'Announcement to all']].forEach(function (k) {
      if (k[0] === 'announcement' && !isSuper()) return;
      quick.appendChild(card(k[1], '+', 'Start from a template', null, function () {
        composeModal({ audience: k[0] === 'announcement' || k[0] === 'maintenance' ? (isSuper() ? 'all' : 'selected') : 'one' }).then(function () {});
        setTimeout(function () { var s2 = document.querySelectorAll('.modal select'); if (s2[1]) { s2[1].value = k[0]; s2[1].dispatchEvent(new Event('change')); } }, 30);
      }));
    });
    var body = h('div');
    view.appendChild(quick);
    view.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Notification history' })), body));
    var page = 1;
    function load() {
      loading(body);
      api('notify.list', { page: page, per_page: 25 }).then(function (r) {
        clear(body);
        body.appendChild(table([
          { t: 'Sent', cls: 'nowrap', f: function (x) { return dt(x.created_at); } },
          { t: 'Message', cls: 'who', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.title }), h('span', { text: (x.body || '').slice(0, 110) + ((x.body || '').length > 110 ? '…' : '') })); } },
          { t: 'Type', f: function (x) { return label(x.kind); } },
          { t: 'Audience', f: function (x) { return x.audience === 'all' ? 'All customers' : x.recipient_email || (num(x.recipients) + ' clients'); } },
          { t: 'Email delivery', f: function (x) { return !x.email_requested ? h('span', { class: 'muted', text: 'In-app only' }) : x.email_pending > 0 ? badge('pending') : h('span', null, num(x.emailed) + ' sent', x.email_failed > 0 ? h('span', null, ' · ', badge('failed'), ' ' + num(x.email_failed)) : null); } },
          { t: 'Read', cls: 'num', f: function (x) { return num(x.reads); } },
          { t: 'By', f: function (x) { return x.sent_by || '—'; } }], r.rows, { emptyTitle: 'No notifications sent yet', empty: 'Messages you send appear in each customer’s account and, optionally, by email.' }));
        body.appendChild(pager(r.total, page, 25, function (p) { page = p; load(); }));
      }, function (e) { failBox(body, e, load); });
    }
    load();
  };

  // ================================================================== AUDIT LOG
  routes.audit = function () {
    var st = { search: '', filter: 'all', result: 'all', from: '', to: '', page: 1 };
    var q = function () { return { search: st.search, filter: st.filter, result: st.result, from: st.from ? new Date(st.from + 'T00:00:00').toISOString() : null, to: st.to ? new Date(st.to + 'T23:59:59').toISOString() : null }; };
    setHeader('Audit log', 'Every administrative action, append-only', [h('button', { class: 'btn', type: 'button', onclick: function () { exportList('audit', q()); } }, icon(I.dl), 'Export CSV')]);
    var top = h('div', { class: 'panel-h' }), body = h('div');
    view.appendChild(h('div', { class: 'alert blue', style: 'margin-bottom:16px', text: 'Entries are written by the server in the same transaction as each change and cannot be edited or deleted by anyone, including the superadmin.' }));
    view.appendChild(h('div', { class: 'panel' }, top, body));
    var cat = sel([['all', 'All actions']], 'all', { style: 'width:auto', 'aria-label': 'Action type', onchange: function (e) { st.filter = e.target.value; st.page = 1; load(); } });
    top.appendChild(searchBox('', 'Search admin, client, action or ID', function (v) { st.search = v; st.page = 1; load(); }));
    top.appendChild(cat);
    top.appendChild(sel([['all', 'All results'], ['success', 'Success'], ['denied', 'Denied'], ['failed', 'Failed']], 'all', { style: 'width:auto', 'aria-label': 'Result', onchange: function (e) { st.result = e.target.value; st.page = 1; load(); } }));
    top.appendChild(inp({ type: 'date', style: 'width:auto', 'aria-label': 'From', onchange: function (e) { st.from = e.target.value; load(); } }));
    top.appendChild(inp({ type: 'date', style: 'width:auto', 'aria-label': 'To', onchange: function (e) { st.to = e.target.value; load(); } }));
    var catsFilled = false;
    function load() {
      loading(body);
      api('audit.list', Object.assign(q(), { page: st.page, per_page: 50 })).then(function (r) {
        if (!catsFilled) { (r.actions || []).forEach(function (a) { cat.appendChild(h('option', { value: a, text: label(a) })); }); catsFilled = true; }
        clear(body);
        var diff = function (x) {
          if (!x.old_value && !x.new_value && !x.detail) return h('span', { class: 'muted', text: '—' });
          return h('details', { class: 'more' }, h('summary', { text: 'Details' }),
            x.old_value ? h('div', null, h('b', { text: 'Before' }), h('pre', { class: 'diff', text: JSON.stringify(x.old_value, null, 2) })) : null,
            x.new_value ? h('div', null, h('b', { text: 'After' }), h('pre', { class: 'diff', text: JSON.stringify(x.new_value, null, 2) })) : null,
            x.detail ? h('div', { class: 'muted', text: x.detail }) : null);
        };
        body.appendChild(table([
          { t: 'When', cls: 'nowrap', f: function (x) { return dt(x.created_at); } },
          { t: 'Administrator', f: function (x) { return x.actor_email || '—'; } },
          { t: 'Action', f: function (x) { return h('span', { class: 'mono', text: x.action }); } },
          { t: 'Affected', f: function (x) { return x.target_email || (x.target_id ? h('span', { class: 'mono', text: String(x.target_id).slice(0, 18) }) : '—'); } },
          { t: 'Result', f: function (x) { return badge(x.result); } },
          { t: 'IP', f: function (x) { return x.ip ? h('span', { class: 'mono', text: x.ip }) : '—'; } },
          { t: 'Change', f: diff }], r.rows, { emptyTitle: 'No entries', empty: 'Administrative actions appear here as they happen.' }));
        body.appendChild(pager(r.total, st.page, 50, function (p) { st.page = p; load(); }));
      }, function (e) { failBox(body, e, load); });
    }
    load();
  };

  // ================================================================== SETTINGS
  routes.settings = function (tab) {
    tab = tab || 'general';
    setHeader('Settings', 'Platform configuration', []);
    var body = h('div');
    view.appendChild(h('div', { style: 'margin-bottom:16px' }, tabs([['general', 'General'], ['access', 'Registration & limits'], ['maintenance', 'Maintenance & announcement'], ['payments', 'Payments'], ['plans', 'Plans & pricing'], ['legal', 'Terms & privacy'], ['notifications', 'Notifications']], tab, function (k) { location.hash = '#/settings/' + k; })));
    view.appendChild(body);
    if (!isSuper() && tab !== 'plans') body.appendChild(h('div', { class: 'alert amber', style: 'margin-bottom:16px', text: 'Only the superadmin can change platform settings. You can view them.' }));
    function load() { loading(body); api('settings.get').then(function (r) { plansCache = r.plans; renderSettings(body, tab, r, load); }, function (e) { failBox(body, e, load); }); }
    load();
  };
  function saveSetting(key, value, done) {
    return api('settings.set', { key: key, value: value }).then(function (r) { toast(r.unchanged ? 'No changes to save.' : 'Saved. Changes apply across the site within a minute.'); if (done) done(); }, function (e) { toast(e.message, true); });
  }
  function settingPanel(title, desc, controls, onSave) {
    var btn = h('button', { class: 'btn primary', type: 'button', text: 'Save', disabled: !isSuper(), onclick: function () { btn.disabled = true; Promise.resolve(onSave()).then(function () { btn.disabled = false; }, function () { btn.disabled = false; }); } });
    return h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: title })), h('div', { class: 'panel-b' }, desc ? h('p', { class: 'muted', style: 'margin-top:0', text: desc }) : null, controls, h('div', { class: 'btns' }, btn)));
  }
  function renderSettings(el, tab, r, reload) {
    clear(el);
    var S = r.settings, V = function (k) { return S[k] ? S[k].value : null; };
    var g = h('div', { class: 'grid g-2' }); el.appendChild(g);
    if (tab === 'general') {
      var name = inp({ value: V('platform_name') || '' }), se = inp({ type: 'email', value: V('support_email') || '' }), sp = inp({ value: V('support_phone') || '' }), cur = inp({ maxlength: 3, value: V('default_currency') || 'USD' });
      g.appendChild(settingPanel('Branding & contact', 'Shown in notices, the site banner and emails.', [field('Platform name', name), field('Support email', se), field('Support phone', sp)],
        function () { return saveSetting('platform_name', name.value).then(function () { return saveSetting('support_email', se.value); }).then(function () { return saveSetting('support_phone', sp.value); }); }));
      g.appendChild(settingPanel('Currency', 'Used as the default when you create plans and record payments.', [field('Default currency (3-letter code)', cur)], function () { return saveSetting('default_currency', cur.value); }));
    } else if (tab === 'access') {
      var reg = h('input', { type: 'checkbox', checked: V('registration_open') !== false }), mm = inp({ type: 'number', min: '0', max: '100', value: V('max_monitors') == null ? 5 : V('max_monitors') });
      g.appendChild(settingPanel('Registration', 'When closed, the sign-up page shows a notice and the server refuses new accounts. Existing clients can still log in.', [h('label', { class: 'check', style: 'margin-bottom:14px' }, reg, h('span', { text: 'Allow new customer registrations' }))],
        function () { return saveSetting('registration_open', reg.checked); }));
      g.appendChild(settingPanel('Account restrictions', 'Enforced by the database for every customer.', [field('Website monitors per client', mm, 'How many pages each customer can monitor in the SEO monitor.')], function () { return saveSetting('max_monitors', Number(mm.value)); }));
    } else if (tab === 'maintenance') {
      var m = V('maintenance') || {}, a = V('announcement') || {};
      var me = h('input', { type: 'checkbox', checked: !!m.enabled }), mmsg = h('textarea', { class: 'textarea', maxlength: 500, value: m.message || '' });
      var ae = h('input', { type: 'checkbox', checked: !!a.enabled }), atext = h('textarea', { class: 'textarea', maxlength: 300, value: a.text || '' }), alevel = sel([['info', 'Information (teal)'], ['warning', 'Warning (amber)'], ['success', 'Good news (green)']], a.level || 'info');
      g.appendChild(settingPanel('Maintenance mode', 'Shows a notice across the site, pauses new orders, bookings and messages, and shows clients a maintenance page in their account. The Control Centre keeps working.',
        [h('label', { class: 'check', style: 'margin-bottom:12px' }, me, h('span', { text: 'Maintenance mode is on' })), field('Message to visitors', mmsg)], function () { return saveSetting('maintenance', { enabled: me.checked, message: mmsg.value }); }));
      g.appendChild(settingPanel('Platform announcement', 'A banner at the top of every page of socialtush.com.',
        [h('label', { class: 'check', style: 'margin-bottom:12px' }, ae, h('span', { text: 'Show the announcement' })), field('Text', atext), field('Style', alevel)], function () { return saveSetting('announcement', { enabled: ae.checked, text: atext.value, level: alevel.value }); }));
    } else if (tab === 'payments') {
      var pm = V('payment_methods') || { methods: [], instructions: '' };
      var boxes = [['mpesa', 'M-Pesa'], ['paypal', 'PayPal'], ['bank', 'Bank transfer'], ['card', 'Card'], ['cash', 'Cash'], ['other', 'Other']].map(function (o) { return [o[0], h('input', { type: 'checkbox', checked: (pm.methods || []).indexOf(o[0]) >= 0 }), o[1]]; });
      var instr = h('textarea', { class: 'textarea', maxlength: 2000, value: pm.instructions || '', placeholder: 'e.g. Pay via M-Pesa Till 123456, then send us the confirmation code.' });
      g.appendChild(settingPanel('Accepted payment methods', 'Subscription payments through JamesInvoicing are recorded automatically. Payments you receive another way (M-Pesa, PayPal, bank) are recorded by hand in Payments. No payment credentials or API secrets are stored here.',
        [h('div', { class: 'field' }, boxes.map(function (b) { return h('label', { class: 'check' }, b[1], h('span', { text: b[2] })); })), field('Payment instructions for customers', instr, 'Public: shown to clients where payment details are needed.')],
        function () { return saveSetting('payment_methods', { methods: boxes.filter(function (b) { return b[1].checked; }).map(function (b) { return b[0]; }), instructions: instr.value }); }));
      var cp = inp({ type: 'number', min: '0', max: '10000', step: '0.01', value: V('consultation_price') == null ? 15 : V('consultation_price') });
      g.appendChild(settingPanel('Consultation price', 'The 30-minute consultation on the Services and booking pages. Customers pay with crypto or card through JamesInvoicing right after booking. The server always charges this amount; set 0 to make consultations free.',
        [field('Price (USD)', cp)], function () { return saveSetting('consultation_price', Number(cp.value)); }));
      var jiBody = h('div', null, h('div', { class: 'muted', text: 'Checking the JamesInvoicing connection…' }));
      g.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'JamesInvoicing (subscription payments)' })), h('div', { class: 'panel-b' }, jiBody)));
      var drawJI = function () {
        api('billing.status').then(function (st) {
          clear(jiBody);
          var ok = function (v) { return badge(v ? 'active' : 'failed'); };
          jiBody.appendChild(h('p', { class: 'muted', style: 'margin-top:0', text: 'Each billing period, SocialTush creates a JamesInvoicing invoice (crypto or card) and emails it to the customer. A signed payment notification from JamesInvoicing, re-checked with its API, records the payment and extends the subscription. The API key is kept as a server secret and is never shown here.' }));
          jiBody.appendChild(h('div', { class: 'kv' }, [
            ['API key secret', st.key_set ? (st.key_valid ? h('span', null, ok(true), ' Valid' + (st.merchant_id ? ' · merchant ' + st.merchant_id : '')) : h('span', null, ok(false), ' Rejected (' + (st.key_status || 'invalid') + ')')) : h('span', null, ok(false), ' Not set')],
            ['Payment notifications', st.secret_stored ? h('span', null, ok(true), ' Connected') : h('span', null, ok(false), ' Not connected')],
            ['Last verified', st.verified_at ? dt(st.verified_at) : '—'],
            ['Notification address', h('span', { class: 'mono', text: st.callback_url })],
            ['Recent events', (st.recent_events || []).length ? (st.recent_events || []).map(function (e) { return e.event_type + ' → ' + (e.result || '…') + ' (' + ago(e.received_at) + ')'; }).join('; ') : 'None yet']
          ].map(function (r) { return [h('div', { text: r[0] }), h('div', null, r[1])]; })));
          if (!st.key_set) jiBody.appendChild(h('div', { class: 'alert amber', style: 'margin-top:12px', text: 'To connect: in JamesInvoicing (merchant account payments@ht-send.com) open API Keys and create a key. Then in Supabase → Edge Functions → Secrets add it as JAMESINVOICING_API_KEY. Come back here and press Connect.' }));
          jiBody.appendChild(h('div', { class: 'btns', style: 'margin-top:12px' },
            h('button', { class: 'btn primary', type: 'button', disabled: !isSuper() || !st.key_set, text: st.secret_stored ? 'Reconnect notifications' : 'Connect notifications', onclick: function () {
              api('billing.connect').then(function () { toast('JamesInvoicing notifications connected. A test notification was requested.'); setTimeout(drawJI, 4000); }, function (e) { toast(e.message, true); });
            } }),
            h('button', { class: 'btn', type: 'button', text: 'Refresh status', onclick: drawJI })));
        }, function (e) { clear(jiBody).appendChild(h('div', { class: 'alert red', text: e.message })); });
      };
      drawJI();
    } else if (tab === 'plans') {
      g.className = 'stack';
      g.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Subscription plans' }), h('div', { class: 'grow' }), isSuper() ? h('button', { class: 'btn primary', type: 'button', onclick: function () { planEdit(null, V('default_currency'), reload); } }, icon(I.plus), 'New plan') : null),
        table([{ t: 'Plan', cls: 'who', f: function (p) { return h('div', { class: 'who' }, h('b', { text: p.name }), h('span', { text: p.description || '' })); } },
          { t: 'Price', cls: 'nowrap', f: function (p) { return money(p.price, p.currency) + ' ' + periodText(p); } },
          { t: 'Features', f: function (p) { return (p.features || []).join(' · ') || '—'; } },
          { t: 'Status', f: function (p) { return badge(p.active ? 'active' : 'archived'); } },
          { t: 'Active subscribers', cls: 'num', f: function (p) { return num(p.active_subscribers); } },
          { t: '', f: function (p) { return isSuper() ? h('div', { class: 'btns' }, h('button', { class: 'btn sm', type: 'button', text: 'Edit', onclick: function () { planEdit(p, V('default_currency'), reload); } }),
            p.limits ? h('button', { class: 'btn sm', type: 'button', text: 'Limits', onclick: function () { limitsEdit(p.id, p.name, p.limits, V('free_limits') || {}, reload); } }) : null,
            h('button', { class: 'btn sm danger', type: 'button', text: 'Delete', onclick: function () { planDelete(p, reload); } })) : null; } }],
        r.plans, { emptyTitle: 'No plans yet', empty: 'Create your first plan with “New plan”. Plans are used when you create client subscriptions.' })));
      if (V('free_limits')) g.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Free accounts' }), h('div', { class: 'grow' }), isSuper() ? h('button', { class: 'btn', type: 'button', text: 'Change limits', onclick: function () { limitsEdit(null, 'Free', V('free_limits'), {}, reload); } }) : null),
        h('div', { class: 'panel-b' }, h('p', { class: 'muted', style: 'margin:0', text: LIMITS.filter(function (l) { return V('free_limits')[l[0]] != null; }).map(function (l) { return num(V('free_limits')[l[0]]) + ' ' + l[1].toLowerCase(); }).join(' · ') + '. Customers can choose any plan marked as available on their Plan and payments page.' }))));
    } else if (tab === 'legal') {
      var tt = V('terms_text') || {}, pp = V('privacy_text') || {};
      var ttx = h('textarea', { class: 'textarea', style: 'min-height:260px', maxlength: 60000, value: tt.text || '' }), ptx = h('textarea', { class: 'textarea', style: 'min-height:260px', maxlength: 60000, value: pp.text || '' });
      g.appendChild(settingPanel('Terms and conditions', 'When filled in, this text replaces the current Terms page content. Leave empty to keep the existing page. Plain text; blank lines start new paragraphs, lines starting with “## ” become headings.' + (tt.updated_at ? ' Last updated ' + dt(tt.updated_at) + '.' : ''),
        [field('Terms text', ttx)], function () { return saveSetting('terms_text', { text: ttx.value }); }));
      g.appendChild(settingPanel('Privacy policy', 'Published at socialtush.com/privacy-policy.' + (pp.updated_at ? ' Last updated ' + dt(pp.updated_at) + '.' : ''), [field('Privacy policy text', ptx)], function () { return saveSetting('privacy_text', { text: ptx.value }); }));
    } else if (tab === 'notifications') {
      var nc = h('input', { type: 'checkbox', checked: V('notify_client_on_status') !== false }), ae2 = inp({ type: 'email', value: V('admin_alert_email') || '' });
      g.appendChild(settingPanel('Customer notices', null, [h('label', { class: 'check', style: 'margin-bottom:14px' }, nc, h('span', { text: 'Tick “email the customer” by default when suspending or reactivating an account' }))], function () { return saveSetting('notify_client_on_status', nc.checked); }));
      g.appendChild(settingPanel('Admin alerts', 'Where order, booking and contact alerts go is set by the SUPPORT_EMAIL server secret; this address is kept for platform alerts.', [field('Admin alert email', ae2)], function () { return saveSetting('admin_alert_email', ae2.value); }));
    }
  }
  // what a plan allows; the database checks these on every save (supabase/accounts.sql)
  var LIMITS = [['saved_results', 'Saved results'], ['websites', 'Websites'], ['monitors', 'Pages monitored'], ['folders', 'Folders']];
  function limitsEdit(id, name, now, free, reload) {
    var f = {}, tools = h('textarea', { class: 'textarea', placeholder: 'seo-checker 100', value: Object.keys(now.tools || {}).map(function (k) { return k + ' ' + now.tools[k]; }).join('\n') });
    LIMITS.forEach(function (l) { f[l[0]] = inp({ type: 'number', min: '0', step: '1', value: now[l[0]] == null ? '' : now[l[0]], placeholder: free[l[0]] == null ? (l[0] === 'monitors' ? 'Platform setting' : '0') : 'Same as Free (' + free[l[0]] + ')' }); });
    modal({ title: 'Limits: ' + name, submit: 'Save limits', body: [h('div', { class: 'row2' }, field('Saved results', f.saved_results), field('Websites', f.websites)), h('div', { class: 'row2' }, field('Pages monitored', f.monitors), field('Folders', f.folders)),
      field('Saved results a month for single tools (optional)', tools, 'One per line: the page name of the tool, a space and the number. The tools themselves stay free to use.')],
      onSubmit: function () {
        var out = {}, t = {}; LIMITS.forEach(function (l) { var v = f[l[0]].value.trim(); if (v === '') { if (!id && l[0] !== 'monitors') throw new Error(l[1] + ': write a number for free accounts.'); return; } if (!/^\d{1,6}$/.test(v)) throw new Error(l[1] + ': write a whole number.'); out[l[0]] = Number(v); });
        tools.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) { var m = /^([a-z0-9-]+)\s+(\d{1,6})$/.exec(x); if (!m) throw new Error('Write “' + x + '” as: seo-checker 100'); t[m[1]] = Number(m[2]); });
        if (Object.keys(t).length) out.tools = t;
        return sb.rpc('st_limits_set', { p_plan: id, p_limits: out }).then(function (r) { if (r.error) throw new Error(r.error.message); return true; });
      } }).then(function (y) { if (y) { toast('Limits saved.'); reload(); } });
  }
  function planDelete(p, reload) {
    modal({ title: 'Delete the plan ' + p.name, submit: 'Delete plan', danger: true, body: h('p', { text: 'Only a plan that no customer has ever had can be deleted. Otherwise switch it off under Edit, so your records stay complete.' }),
      onSubmit: function () { return api('plan.delete', { id: p.id }); } }).then(function (r) { if (r) { toast('Plan deleted.'); plansCache = null; reload(); } });
  }
  function planEdit(p, defCur, reload) {
    p = p || { name: '', description: '', price: '', currency: defCur || 'USD', billing_period: 'month', period_count: 1, features: [], active: true, sort: 0 };
    var f = { name: inp({ value: p.name, maxlength: 80 }), description: h('textarea', { class: 'textarea', maxlength: 1000, value: p.description || '' }), price: inp({ type: 'number', min: '0', step: '0.01', value: p.price }),
      currency: inp({ maxlength: 3, value: p.currency }), billing_period: sel([['month', 'Monthly'], ['year', 'Yearly'], ['one_time', 'One-time']], p.billing_period), period_count: inp({ type: 'number', min: '1', max: '36', value: p.period_count }),
      features: h('textarea', { class: 'textarea', value: (p.features || []).join('\n'), placeholder: 'One feature per line' }), active: h('input', { type: 'checkbox', checked: p.active !== false }), sort: inp({ type: 'number', value: p.sort || 0 }) };
    modal({ title: p.id ? 'Edit plan' : 'New plan', submit: p.id ? 'Save plan' : 'Create plan', wide: true,
      body: [field('Name', f.name), field('Description', f.description), h('div', { class: 'row2' }, field('Price', f.price), field('Currency', f.currency)),
        h('div', { class: 'row2' }, field('Billing', f.billing_period), field('Every … periods', f.period_count, 'e.g. 3 with Monthly = quarterly')), field('Features', f.features),
        h('div', { class: 'row2' }, h('label', { class: 'check' }, f.active, h('span', { text: 'Available for new subscriptions' })), field('Sort order', f.sort))],
      onSubmit: function () {
        return api('plan.save', { plan: { id: p.id, name: f.name.value, description: f.description.value, price: f.price.value, currency: f.currency.value, billing_period: f.billing_period.value, period_count: f.period_count.value,
          features: f.features.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), active: f.active.checked, sort: f.sort.value } });
      }
    }).then(function (r) { if (r) { toast('Plan saved.'); plansCache = null; reload(); } });
  }

  // the business sections (admin-business.js) plug into this router and reuse these helpers
  window.STAdmin = { api: api, modal: modal, compose: composeModal, exportList: exportList, me: function () { return ME; }, stamp: stamp, routes: routes, setHeader: setHeader, clientPicker: clientPicker, isSuper: isSuper, sb: sb, view: view, go: go };

  // ------------------------------------------------------------------ boot
  function gate(title, text, actions) {
    var box = clear($('#gate .box'));
    box.appendChild(h('img', { src: '/assets/images/400_640c7883f383c.png', alt: '' }));
    box.appendChild(h('h1', { text: title })); box.appendChild(h('p', { text: text }));
    box.appendChild(h('div', { class: 'btns', style: 'justify-content:center' }, actions));
  }
  $('#menu').addEventListener('click', function () { document.body.classList.toggle('nav-open'); });
  $('#scrim').addEventListener('click', function () { document.body.classList.remove('nav-open'); });
  $('#logout').addEventListener('click', function () { sb.auth.signOut({ scope: 'local' }).then(function () { location.href = '/login'; }); });
  var themeBtn = $('#theme');
  function syncTheme() { themeBtn.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Light mode' : 'Dark mode'; }
  themeBtn.addEventListener('click', function () {
    var dark = document.documentElement.getAttribute('data-theme') !== 'dark';
    if (dark) document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('st-admin-theme', dark ? 'dark' : 'light'); } catch (e) {}
    syncTheme();
  });
  syncTheme();

  sb.auth.getSession().then(function (r) {
    if (!r.data.session) {
      return gate('Log in to continue', 'The Control Centre is for SocialTush administrators.', [h('a', { class: 'btn primary', href: '/login?next=admin/index.html', text: 'Log in' })]);
    }
    return api('me').then(function (me) {
      ME = me;
      document.dispatchEvent(new CustomEvent('st-admin-ready', { detail: me }));
      $('#gate').hidden = true; $('#app').hidden = false;
      window.addEventListener('hashchange', go); go();
    }, function (e) {
      if (e.code === 'mfa_required') { location.replace('/login?next=admin/index.html'); return; }
      if (e.status === 403) gate('No access', 'Your account (' + r.data.session.user.email + ') is not an administrator. This attempt has been logged.', [h('a', { class: 'btn', href: '/account', text: 'Go to my account' })]);
      else if (e.status === 401) gate('Session expired', 'Please log in again.', [h('a', { class: 'btn primary', href: '/login?next=admin/index.html', text: 'Log in' })]);
      else gate('Could not load', e.message, [h('button', { class: 'btn primary', type: 'button', text: 'Try again', onclick: function () { location.reload(); } })]);
    });
  });
})();

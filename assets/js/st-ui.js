/* SocialTush UI kit shared by the client portal (/portal/) and the Control Centre business sections.
 * Every value is inserted with textContent or attributes (never innerHTML with data), so stored text cannot run as code. */
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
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
      else if (k === 'href' && /^\s*javascript:/i.test(String(v))) continue;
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
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5', dl: 'M12 4v11M7 10l5 5 5-5M5 20h14', plus: 'M12 5v14M5 12h14', back: 'M15 6l-6 6 6 6',
    file: 'M14 3H6v18h12V7zM14 3v4h4', clip: 'M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7', check: 'M5 12l5 5L20 7',
    card: 'M2 6h20v12H2zM2 10h20', btc: 'M9 7h5a2.5 2.5 0 0 1 0 5H9zm0 5h6a2.5 2.5 0 0 1 0 5H9zM11 5v2M11 17v2', send: 'M4 12l16-8-6 16-3-7z', copy: 'M8 8h12v12H8zM4 16V4h12'
  };
  function dt(v, withTime) {
    if (!v) return '—';
    var d = new Date(v); if (isNaN(d)) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) d = new Date(v + 'T12:00:00');
    return d.toLocaleString(undefined, withTime === false ? { year: 'numeric', month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function dOnly(v) { return dt(v, false); }
  function ago(v) {
    if (!v) return 'never';
    var s2 = (Date.now() - new Date(v)) / 1000;
    if (s2 < 60) return 'just now'; if (s2 < 3600) return Math.floor(s2 / 60) + ' min ago'; if (s2 < 86400) return Math.floor(s2 / 3600) + ' h ago';
    if (s2 < 86400 * 30) return Math.floor(s2 / 86400) + ' days ago'; return dOnly(v);
  }
  function money(n, cur) {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 2 }).format(Number(n || 0)); }
    catch (e) { return '$' + Number(n || 0).toFixed(2); }
  }
  function num(n) { return Number(n || 0).toLocaleString(); }
  function size(b) { b = Number(b || 0); return b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB'; }
  var LABELS = {
    received: 'Received', under_review: 'Under review', quoted: 'Quotation sent', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled', converted: 'Project started',
    request_received: 'Request received', quotation_sent: 'Quotation sent', awaiting_payment: 'Awaiting payment', payment_confirmed: 'Payment confirmed', in_progress: 'In progress',
    awaiting_client_approval: 'Awaiting your approval', revision_requested: 'Revision requested', completed: 'Completed',
    draft: 'Draft', sent: 'Awaiting your response', withdrawn: 'Withdrawn', expired: 'Expired', superseded: 'Replaced by a newer version',
    issued: 'Unpaid', partially_paid: 'Part paid', paid: 'Paid', void: 'Cancelled', credited: 'Credited',
    open: 'Open', awaiting_client: 'Awaiting your reply', awaiting_support: 'Awaiting support', resolved: 'Resolved', closed: 'Closed',
    pending: 'Pending', done: 'Done', unpaid: 'Unpaid', refunded: 'Refunded', succeeded: 'Succeeded', active: 'Active', suspended: 'Suspended',
    registered: 'Registered', flagged: 'Under review', qualified: 'Paid client', rejected: 'Rejected', requested: 'Requested',
    published: 'Published', unpublished: 'Unpublished', archived: 'Archived', fixed: 'Fixed price', from: 'From', quote: 'Custom quote',
    mpesa: 'M-Pesa', paypal: 'PayPal', jamesinvoicing: 'Crypto / card', bank: 'Bank transfer', card: 'Card', cash: 'Cash', crypto: 'Crypto', other: 'Other',
    general: 'General', billing: 'Billing', payment: 'Payment', project: 'Project', technical: 'Technical', account: 'Account', affiliate: 'Affiliate',
    low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent'
  };
  function label(k, overrides) { return (overrides && overrides[k]) || LABELS[k] || (k ? String(k).replace(/_/g, ' ') : '—'); }
  var TONE = { paid: 'green', completed: 'green', approved: 'green', active: 'green', succeeded: 'green', done: 'green', resolved: 'green', qualified: 'green', published: 'green', converted: 'green', payment_confirmed: 'green', credited: 'green',
    sent: 'amber', issued: 'amber', partially_paid: 'amber', awaiting_client_approval: 'amber', awaiting_client: 'amber', pending: 'amber', in_progress: 'blue', under_review: 'blue', quoted: 'blue',
    awaiting_payment: 'amber', revision_requested: 'amber', flagged: 'amber', requested: 'amber', received: 'blue', open: 'blue', awaiting_support: 'blue', registered: 'blue', quotation_sent: 'blue', request_received: 'blue',
    declined: 'red', cancelled: 'red', void: 'red', rejected: 'red', suspended: 'red', expired: '', withdrawn: '', superseded: '', closed: '', draft: '', archived: '', unpublished: '', refunded: 'blue', urgent: 'red', high: 'amber' };
  function badge(state, overrides) { return h('span', { class: 'badge ' + (TONE[state] || ''), text: label(state, overrides) }); }
  function toast(msg, bad) {
    var box = $('#toasts'); if (!box) { box = h('div', { class: 'toasts', id: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(box); }
    var t = h('div', { class: 'toast' + (bad ? ' bad' : ''), text: msg }); box.appendChild(t); setTimeout(function () { t.remove(); }, bad ? 7000 : 4000);
  }
  // opts: {title, body, submit, danger, wide, reauth, onSubmit(password) -> promise}
  function modal(opts) {
    return new Promise(function (resolve) {
      var err = h('div', { class: 'err', role: 'alert' });
      var pw = opts.reauth ? h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Your password' }) : null;
      var submit = opts.submit ? h('button', { class: 'btn ' + (opts.danger ? 'solid-danger' : 'primary'), type: 'submit', text: opts.submit }) : null;
      var close = function (v) { bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      var onKey = function (e) { if (e.key === 'Escape') close(null); };
      var form = h('form', { class: 'modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title, novalidate: true },
        h('div', { class: 'modal-h' }, h('h3', { text: opts.title }), h('button', { class: 'x', type: 'button', 'aria-label': 'Close', text: '×', onclick: function () { close(null); } })),
        h('div', { class: 'modal-b' }, opts.body,
          pw ? h('div', { class: 'reauth' }, h('div', { class: 'field', style: 'margin:0' }, h('label', { text: 'Confirm with your password' }), pw,
            h('span', { class: 'hint', text: 'This action moves money, so it needs your password again. Every attempt is logged.' }))) : null, err),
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
      var first = form.querySelector('.modal-b input:not([type=hidden]):not([type=checkbox]), .modal-b select, .modal-b textarea'); (first || submit || form).focus();
    });
  }
  function closeModals() { document.querySelectorAll('.modal-bg').forEach(function (m) { m.remove(); }); }
  function field(lbl, control, hint) { return h('div', { class: 'field' }, h('label', { text: lbl }), control, hint ? h('span', { class: 'hint', text: hint }) : null); }
  function inp(attrs) { return h('input', Object.assign({ class: 'input' }, attrs || {})); }
  function area(attrs) { return h('textarea', Object.assign({ class: 'textarea' }, attrs || {})); }
  function sel(options, value, attrs) {
    var el = h('select', Object.assign({ class: 'select' }, attrs || {}));
    options.forEach(function (o) { var opt = h('option', { value: o[0], text: o[1] }); if (String(o[0]) === String(value == null ? '' : value)) opt.selected = true; el.appendChild(opt); });
    return el;
  }
  function csvCell(v) {
    if (v == null) return '';
    if (typeof v === 'object') v = JSON.stringify(v);
    v = String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;           // stop spreadsheet formula injection
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function download(name, data, type) {
    var a = h('a', { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type })), download: name });
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function downloadCSV(name, rows) {
    if (!rows.length) return toast('Nothing to export for this period.', true);
    var cols = Object.keys(rows[0]);
    var lines = [cols.map(csvCell).join(',')];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return csvCell(r[c]); }).join(',')); });
    download(name, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }
  function downloadBase64(name, b64, mime) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    download(name, new Blob([bytes], { type: mime }));
  }
  function table(cols, rows, opts) {
    opts = opts || {};
    if (!rows.length) return h('div', { class: 'empty' }, h('b', { text: opts.emptyTitle || 'Nothing here yet' }), opts.empty || '');
    var thead = h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { class: c.cls || '', text: c.t }); })));
    var tbody = h('tbody', null, rows.map(function (r) {
      return h('tr', { class: opts.onRow ? 'click' : '', onclick: opts.onRow ? function (e) { if (e.target.closest('button, a, input, select')) return; opts.onRow(r); } : null },
        cols.map(function (c) { return h('td', { class: c.cls || '', 'data-l': c.t }, c.f(r)); }));
    }));
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl stackable' }, thead, tbody));
  }
  function kv(pairs) { return h('div', { class: 'kv' }, pairs.filter(Boolean).map(function (x) { return [h('div', { text: x[0] }), h('div', null, x[1] == null || x[1] === '' ? '—' : x[1])]; })); }
  function panel(title, body, actions) { return h('div', { class: 'panel' }, title ? h('div', { class: 'panel-h' }, h('h2', { text: title }), h('div', { class: 'grow' }), actions || null) : null, h('div', { class: 'panel-b' }, body)); }
  function card(k, v, sub, accent, onClick) { return h('div', { class: 'card' + (onClick ? ' link' : ''), style: accent ? '--accent:' + accent : null, onclick: onClick, role: onClick ? 'link' : null, tabindex: onClick ? '0' : null, onkeydown: onClick ? function (e) { if (e.key === 'Enter') onClick(); } : null }, h('div', { class: 'k', text: k }), h('div', { class: 'v', text: v }), sub ? h('div', { class: 's', text: sub }) : null); }
  function loading(el) { clear(el); el.appendChild(h('div', { class: 'spin', 'aria-label': 'Loading' })); }
  function failBox(el, e, retry) { clear(el); el.appendChild(h('div', { class: 'alert red' }, e.message || String(e), ' ', retry ? h('button', { class: 'btn sm', type: 'button', text: 'Try again', onclick: retry }) : null)); }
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
  function timeline(items) {
    if (!items.length) return h('p', { class: 'muted', text: 'Nothing yet.' });
    return h('ul', { class: 'tl' }, items.map(function (x) { return h('li', null, h('span', { class: 'dot' }), h('span', null, x.text), h('span', { class: 'when', text: dt(x.at) })); }));
  }
  // line items editor (quotations and invoices); returns {el, get()}
  function linesEditor(items) {
    var body = h('tbody'), totalEl = h('b'), wrap;
    function row(it) {
      it = it || { description: '', qty: 1, unit_price: '' };
      var d = inp({ value: it.description, maxlength: 300, placeholder: 'Description', 'aria-label': 'Description' }), q = inp({ type: 'number', min: '0.01', step: '0.01', value: it.qty, 'aria-label': 'Quantity', style: 'width:80px' }),
        p = inp({ type: 'number', min: '0', step: '0.01', value: it.unit_price, 'aria-label': 'Unit price (USD)', style: 'width:110px' });
      var tr = h('tr', null, h('td', null, d), h('td', null, q), h('td', null, p), h('td', null, h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Remove line', text: '×', onclick: function () { tr.remove(); recalc(); } })));
      [d, q, p].forEach(function (x) { x.addEventListener('input', recalc); });
      body.appendChild(tr);
    }
    function get() {
      return Array.prototype.map.call(body.children, function (tr) { var i = tr.querySelectorAll('input'); return { description: i[0].value.trim(), qty: i[1].value, unit_price: i[2].value }; })
        .filter(function (x) { return x.description || x.unit_price; });
    }
    function recalc() { totalEl.textContent = money(get().reduce(function (a, x) { return a + (Number(x.qty) || 0) * (Number(x.unit_price) || 0); }, 0)); }
    (items && items.length ? items : [null]).forEach(row);
    wrap = h('div', { class: 'lines' }, h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', { text: 'Item' }), h('th', { text: 'Qty' }), h('th', { text: 'Unit price (USD)' }), h('th'))), body)),
      h('div', { class: 'btns', style: 'justify-content:space-between;margin-top:8px' }, h('button', { class: 'btn sm', type: 'button', onclick: function () { row(); } }, icon(I.plus), 'Add line'), h('span', null, 'Subtotal: ', totalEl)));
    recalc();
    return { el: wrap, get: get };
  }
  function itemsTable(it) {
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', { text: 'Item' }), h('th', { class: 'num', text: 'Qty' }), h('th', { class: 'num', text: 'Unit price' }), h('th', { class: 'num', text: 'Amount' }))),
      h('tbody', null, (it || []).map(function (x) { return h('tr', null, h('td', { text: x.description }), h('td', { class: 'num', text: String(x.qty) }), h('td', { class: 'num', text: money(x.unit_price) }), h('td', { class: 'num', text: money(x.amount) })); }))));
  }
  // simple SVG bar/line chart: data [{day, ...}], series [{key, label, cls}]
  function chart(data, series, kind, fmt) {
    fmt = fmt || num;
    var W = 640, H = 210, L = 46, R = 10, T = 12, B = 26;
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
      tx2.textContent = new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); svg.appendChild(tx2);
    });
    var yOf = function (v) { return T + ih - ih * (Number(v) || 0) / nice; };
    if (kind === 'bar') {
      var groupW = iw / n * .72, bw = groupW / series.length;
      data.forEach(function (d, i) { series.forEach(function (se, j) {
        var v = Number(d[se.key]) || 0, x = L + iw * i / n + (iw / n - groupW) / 2 + j * bw;
        if (v > 0) { var r = s('rect', { class: se.cls, x: x, y: yOf(v), width: Math.max(bw - 1, 1), height: T + ih - yOf(v), rx: 1.5 }); var tt = s('title'); tt.textContent = dOnly(d.day) + ': ' + fmt(v); r.appendChild(tt); svg.appendChild(r); }
      }); });
    } else {
      series.forEach(function (se) {
        var pts = data.map(function (d, i) { return [L + iw * (i + .5) / n, yOf(d[se.key])]; });
        if (pts.length) svg.appendChild(s('path', { class: se.cls, d: 'M' + pts.map(function (p) { return p.join(','); }).join(' L'), fill: 'none' }));
      });
    }
    return svg;
  }
  window.STUI = { $: $, h: h, add: add, clear: clear, icon: icon, I: I, dt: dt, dOnly: dOnly, ago: ago, money: money, num: num, size: size, label: label, badge: badge,
    toast: toast, modal: modal, closeModals: closeModals, field: field, inp: inp, area: area, sel: sel, csvCell: csvCell, download: download, downloadCSV: downloadCSV,
    downloadBase64: downloadBase64, table: table, kv: kv, panel: panel, card: card, loading: loading, failBox: failBox, debounce: debounce, searchBox: searchBox,
    tabs: tabs, timeline: timeline, linesEditor: linesEditor, itemsTable: itemsTable, chart: chart };
})();

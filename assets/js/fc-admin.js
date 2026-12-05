/* SocialTush file converter statistics (administrators only). Data access is enforced by the database:
 * public.converter_stats() refuses anyone not listed in public.converter_admins. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var msg = $('st-msg'), out = $('st-out'), controls = $('st-controls'), days = $('st-days');
  var cfg = window.SOCIALTUSH_AUTH || {};
  function say(t) { msg.textContent = t; }
  function el(tag, text) { var e = document.createElement(tag); if (text != null) e.textContent = text; return e; }
  if (!window.supabase || !cfg.supabaseUrl) { say('The account service is not available. Try again later.'); return; }
  var sb = window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ''), cfg.supabaseAnonKey);
  function table(head, rows) {
    var t = el('table'); t.className = 'fc-table';
    var tr = el('tr'); head.forEach(function (h) { tr.appendChild(el('th', h)); }); t.appendChild(tr);
    rows.forEach(function (r) { var x = el('tr'); r.forEach(function (c) { x.appendChild(el('td', c == null ? '' : String(c))); }); t.appendChild(x); });
    var w = el('div'); w.className = 'fc-table-wrap'; w.appendChild(t); return w;
  }
  function load() {
    say('Loading…');
    sb.rpc('converter_stats', { days: +days.value }).then(function (r) {
      if (r.error) { say(/not allowed|42501/.test(r.error.message + r.error.code) ? 'Your account is not an administrator.' : /does not exist|42883|PGRST202/.test(r.error.message + r.error.code) ? 'Statistics are not set up yet: run supabase/converter-stats.sql in Supabase.' : 'Could not load the statistics: ' + r.error.message); return; }
      var d = r.data || {};
      out.textContent = '';
      var rate = d.total ? Math.round(d.ok / d.total * 1000) / 10 : 0;
      say(d.total + ' conversions · ' + rate + '% successful · ' + d.failed + ' failed');
      out.appendChild(el('h2', 'Conversions by route'));
      out.appendChild(table(['From', 'To', 'Total', 'Successful', 'Average time'], (d.routes || []).map(function (x) { return [x.from_fmt, x.to_fmt, x.n, x.ok, x.avg_ms != null ? (x.avg_ms < 1000 ? x.avg_ms + ' ms' : (x.avg_ms / 1000).toFixed(1) + ' s') : '']; })));
      out.appendChild(el('h2', 'Most common errors'));
      out.appendChild(table(['From', 'To', 'Error', 'Count'], (d.errors || []).map(function (x) { return [x.from_fmt, x.to_fmt, x.error, x.n]; })));
      out.appendChild(el('h2', 'File sizes'));
      out.appendChild(table(['Size', 'Conversions'], (d.sizes || []).map(function (x) { return [x.size_bucket, x.n]; })));
      out.appendChild(el('h2', 'Per day'));
      out.appendChild(table(['Day', 'Conversions', 'Successful'], (d.per_day || []).map(function (x) { return [x.day, x.n, x.ok]; })));
    });
  }
  sb.auth.getSession().then(function (r) {
    if (!r.data || !r.data.session) { msg.innerHTML = ''; msg.appendChild(document.createTextNode('Please ')); var a = el('a', 'log in'); a.href = '/login.html?next=' + encodeURIComponent(location.pathname); msg.appendChild(a); msg.appendChild(document.createTextNode(' with an administrator account.')); return; }
    controls.hidden = false;
    days.addEventListener('change', load);
    load();
  });
})();

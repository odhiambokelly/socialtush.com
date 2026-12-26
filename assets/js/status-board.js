/* SocialTush Website Status Checker: public history shown to every visitor.
 * "Popular websites right now" (checked by our server every 10 minutes) and "Recently checked" (websites visitors checked,
 * with our server's own result). Data comes from the site-status Edge Function; only domain names are shown. */
(function () {
  'use strict';
  var box = document.getElementById('ss-board');
  if (!box) return;
  var cfg = window.SOCIALTUSH_AUTH || {};
  var FN = (cfg.supabaseUrl || 'https://uqkwygjmhpegfwaxejut.supabase.co').replace(/\/$/, '') + '/functions/v1/site-status';
  var pop = box.querySelector('[data-popular]'), rec = box.querySelector('[data-recent]'), stamp = box.querySelector('[data-updated]'), sum = box.querySelector('[data-summary]');

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ago(t) {
    var s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago';
  }
  function state(x) { return x.ok == null ? 'wait' : x.ok ? 'up' : 'down'; }
  function label(x) { return x.ok == null ? 'Checking soon' : x.ok ? 'Online' : 'Offline'; }
  function link(host) { var a = el('a', 'ssb-host', host); a.href = 'website-status-checker?url=' + encodeURIComponent(host); a.title = 'Check ' + host + ' now'; return a; }
  function detail(x) { return x.ok ? (x.ms != null ? x.ms + ' ms' : 'answered') + (x.code ? ' · HTTP ' + x.code : '') : (x.error || 'no answer'); }
  function api(body) {
    return fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey || '' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; }); });
  }

  function render(d) {
    pop.replaceChildren.apply(pop, (d.popular || []).map(function (x) {
      var c = el('article', 'ssb-card ssb-' + state(x));
      var top = el('div', 'ssb-top'); top.append(el('span', 'ssb-dot'), el('b', null, x.label)); c.append(top);
      c.append(link(x.host));
      var st = el('p', 'ssb-state'); st.append(el('strong', null, label(x)), document.createTextNode(x.ok != null ? ' · ' + detail(x) : '')); c.append(st);
      var bars = el('div', 'ssb-bars'); bars.setAttribute('aria-label', 'Last checks, oldest first');
      (x.history || []).forEach(function (ok) { bars.append(el('i', ok ? 'up' : 'down')); });
      for (var i = (x.history || []).length; i < 30; i++) bars.append(el('i', 'none'));
      c.append(bars);
      c.append(el('p', 'ssb-meta', (x.uptime_24h != null ? x.uptime_24h + '% online (24 h)' : 'No history yet') + (x.checked_at ? ' · ' + ago(x.checked_at) : '')));
      return c;
    }));
    var recent = d.recent || [];
    if (!recent.length) rec.replaceChildren(el('p', 'ssb-empty', 'No websites checked yet. Check one above and it will appear here for everyone.'));
    else rec.replaceChildren.apply(rec, recent.map(function (x) {
      var row = el('li', 'ssb-row ssb-' + state(x));
      var main = el('div', 'ssb-row-main'); main.append(el('span', 'ssb-dot'), link(x.host)); row.append(main);
      row.append(el('span', 'ssb-badge', label(x)));
      row.append(el('span', 'ssb-row-detail', detail(x) + (x.world_total ? ' · ' + x.world_up + '/' + x.world_total + ' cities' : '')));
      row.append(el('span', 'ssb-row-time', ago(x.checked_at) + (x.checks_7d > 1 ? ' · ' + x.checks_7d + ' checks this week' : '')));
      return row;
    }));
    var s = d.stats || {};
    if (sum) sum.textContent = (s.checks_24h || 0) + ' checks by visitors in the last 24 hours' + (s.offline_24h ? ' · ' + s.offline_24h + ' website' + (s.offline_24h === 1 ? '' : 's') + ' found offline' : '');
    if (stamp) stamp.textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    box.classList.remove('ssb-loading');
  }
  function load() { return api({ action: 'board' }).then(render).catch(function () { if (box.classList.contains('ssb-loading')) rec.replaceChildren(el('p', 'ssb-empty', 'The status history could not be loaded right now.')); }); }

  // the checker tells us when a visitor's check finished: record it, then refresh the list
  window.addEventListener('st-status-checked', function (ev) {
    var d = ev.detail || {};
    api({ action: 'report', host: d.host, state: d.state, up: d.up, total: d.total }).then(load, function () { /* not a public website: not listed */ });
  });
  load();
  setInterval(function () { if (!document.hidden) load(); }, 60000);
})();

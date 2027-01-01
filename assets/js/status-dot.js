/* SocialTush live status dot (header + footer).
   A real check of https://socialtush.com/ by our checker server in India, shared by all pages for 5 minutes.
   Green = online (any answer below HTTP 500), red = offline (error, timeout or 5xx), grey = could not check. */
(function () {
  var KEY = 'st-site-status-v1', TTL = 5 * 60 * 1000;
  /* straight to the checker server; through our relay (server/seo-relay) when this network cannot reach it */
  var WAYS = ['https://wputilityhub.net/st-seo/', 'https://socialtush.com/st-data/'], QUERY = 'fetch.php?mode=status&url=' + encodeURIComponent('https://socialtush.com/');
  var els = document.querySelectorAll('[data-st-status]');
  if (!els.length) return;
  var st = document.createElement('style');
  st.textContent = '.st-dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:#9ca3af;margin-right:6px;vertical-align:1px;flex:none}' +
    '.st-dot.up{background:#22c55e;animation:stdot-g 2s infinite}.st-dot.down{background:#ef4444;animation:stdot-r 1.2s infinite}' +
    '.st-status-foot{display:inline-flex;align-items:center;gap:0;text-decoration:none}.st-status-link{display:inline-flex;align-items:center}' +
    '@keyframes stdot-g{0%{box-shadow:0 0 0 0 rgba(34,197,94,.65)}70%{box-shadow:0 0 0 7px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}' +
    '@keyframes stdot-r{0%{box-shadow:0 0 0 0 rgba(239,68,68,.7)}70%{box-shadow:0 0 0 7px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}' +
    '@media (prefers-reduced-motion:reduce){.st-dot.up,.st-dot.down{animation:none}}';
  document.head.appendChild(st);

  function ago(t) { var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m + ' min ago'; }
  function apply(s) {
    var label = s.state === 'up' ? 'online' : s.state === 'down' ? 'offline' : 'status unknown';
    var detail = s.state === 'unknown' ? 'Our status checker could not be reached.' :
      'socialtush.com is ' + label + ' (checked from India ' + ago(s.t) + (s.code ? ', HTTP ' + s.code : '') + (s.ms ? ', ' + s.ms + ' ms' : '') + (s.err ? ', ' + s.err : '') + ').';
    for (var i = 0; i < els.length; i++) {
      var el = els[i], dot = el.querySelector('.st-dot'), txt = el.querySelector('[data-st-text]');
      if (dot) dot.className = 'st-dot ' + s.state;
      el.title = detail + ' Click to check any website.';
      el.setAttribute('aria-label', 'Website status: ' + label + '. ' + detail);
      if (txt) txt.textContent = s.state === 'unknown' ? 'Status unknown' : 'socialtush.com ' + label + ' \u00b7 ' + ago(s.t);
    }
  }
  var cached = null;
  try { cached = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { cached = null; }
  if (cached && cached.t && Date.now() - cached.t < TTL) { apply(cached); return; }
  if (cached && cached.t) apply(cached);
  function ask(base, ms) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    return fetch(base + QUERY, { credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }
  ask(WAYS[0], 6000).catch(function () { return ask(WAYS[1], 12000); })
    .then(function (j) {
      var s = { t: Date.now() };
      if (j && typeof j.status === 'number') { s.state = j.status < 500 ? 'up' : 'down'; s.code = j.status; s.ms = j.ms || null; }
      else if (j && j.error && ['dns', 'connect', 'timeout', 'ssl'].indexOf(j.error) >= 0) { s.state = 'down'; s.err = j.error; }
      else s.state = 'unknown';
      if (s.state !== 'unknown') { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ } }
      apply(s);
    })
    .catch(function () { if (!cached) apply({ state: 'unknown', t: Date.now() }); });
})();

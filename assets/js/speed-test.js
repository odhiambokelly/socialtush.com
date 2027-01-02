/* SocialTush Internet Speed Test: page controller.
 * Engine: @cloudflare/speedtest (window.CFSpeedTest, assets/js/speedtest-engine.js).
 * Analysis: assets/js/speedtest-core.js (window.STSpeedCore). Backend: Edge Function "speedtest".
 * Every number shown comes from a real measurement; anything not measured is shown as "Unavailable". */
(function () {
  'use strict';
  var C = window.STSpeedCore;
  if (!C) return;
  var AUTH = window.SOCIALTUSH_AUTH || {};
  var SB = AUTH.supabaseUrl || '';
  var API = SB + '/functions/v1/speedtest', IPCHECK = SB + '/functions/v1/ip-check';
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var QS = new URLSearchParams(location.search);
  var DEFAULT_SERVERS = [{ id: 'cloudflare', name: 'Cloudflare global network', download_url: 'https://speed.cloudflare.com/__down', upload_url: 'https://speed.cloudflare.com/__up',
    meta_url: 'https://speed.cloudflare.com/meta', locations_url: 'https://speed.cloudflare.com/locations' }];

  // measurement plan: all downloads, then all uploads, so the stages are clear. Larger files stop automatically once a
  // request takes longer than 1 s (the connection is then fully loaded), so slow links do not download 250 MB files.
  // The plan is sized from a short probe so slow links do not spend minutes on large files and fast links still get
  // files big enough to fill the connection. The probe only chooses file sizes; it is never shown as a result.
  function plan(saver, packetLoss, est) {
    est = est || {};
    var d = est.down, u = est.up, down, up;
    if (d != null && d < 3) down = [[1e5, 9], [1e6, 2]];
    else if (d != null && d < 8) down = [[1e5, 9], [1e6, 8]];
    else if (d != null && d < 25) down = [[1e5, 9], [1e6, 8], [1e7, 3]];
    else down = [[1e5, 9], [1e6, 8], [1e7, 4], [2.5e7, 4], [1e8, 3], [2.5e8, 2]];
    if (u != null && u < 1.5) up = [[1e5, 6], [1e6, 1]];
    else if (u != null && u < 5) up = [[1e5, 8], [1e6, 6]];
    else if (u != null && u < 20) up = [[1e5, 8], [1e6, 6], [1e7, 2]];
    else up = [[1e5, 8], [1e6, 6], [1e7, 4], [2.5e7, 4], [5e7, 3]];
    // data saver: nothing above 10 MB; fewer 1 MB samples so the 10 MB transfers (which fill faster lines) dominate the percentile
    if (saver) { down = down.filter(function (x) { return x[0] <= 1e7; }).map(function (x) { return [x[0], x[0] === 1e7 ? Math.min(3, x[1]) : x[0] === 1e6 && down.some(function (y) { return y[0] === 1e7; }) ? 4 : x[1]]; });
      up = up.filter(function (x) { return x[0] <= 1e7; }).map(function (x) { return [x[0], x[0] === 1e7 ? 1 : x[1]]; }); }
    var m = [{ type: 'latency', numPackets: 1 }, { type: 'download', bytes: 1e5, count: 1, bypassMinDuration: true }, { type: 'latency', numPackets: 20 }];
    down.forEach(function (x) { m.push({ type: 'download', bytes: x[0], count: x[1] }); });
    up.forEach(function (x) { m.push({ type: 'upload', bytes: x[0], count: x[1] }); });
    if (packetLoss) m.push({ type: 'packetLoss', numPackets: 1e3, batchSize: 10, batchWaitTime: 10, responsesWaitTime: 3000 });
    m.push({ type: 'latency', numPackets: 10 });
    return { measurements: m, downCount: 1 + down.reduce(function (a, x) { return a + x[1]; }, 0), upCount: up.reduce(function (a, x) { return a + x[1]; }, 0) };
  }
  /** Sizing probe: up to 4 MB download read for at most 2 s (streamed, so partial reads still give a rate) and a 1 MB upload with a 3 s limit. */
  function sizeProbe(srv) {
    function downProbe() {
      // rate over the later part of the transfer only, after TCP has ramped up (a cold 2 MB fetch under-reads fast lines)
      var ctl = new AbortController(), t0 = performance.now(), marks = [], got = 0;
      var stop = setTimeout(function () { ctl.abort(); }, 2000);
      return fetch(srv.download_url + (srv.download_url.indexOf('?') >= 0 ? '&' : '?') + 'bytes=4000000&r=' + Math.random().toString(36).slice(2), { cache: 'no-store', signal: ctl.signal })
        .then(function (r) {
          if (!r.ok || !r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { got = b.byteLength; marks.push([performance.now(), got]); });
          var rd = r.body.getReader();
          return (function pump() { return rd.read().then(function (x) { if (x.done) return; got += x.value.byteLength; marks.push([performance.now(), got]); return pump(); }); })();
        }).catch(function () { /* aborted after 2 s: use what arrived */ })
        .then(function () {
          clearTimeout(stop);
          if (got < 50000 || marks.length < 2) return null;
          var first = marks[0][0], last = marks[marks.length - 1][0], cut = first + (last - first) * 0.5;
          var mid = marks.filter(function (m) { return m[0] >= cut; })[0] || marks[0];
          var secs = (last - mid[0]) / 1000, bytes = got - mid[1];
          if (secs < 0.15 || bytes < 50000) { secs = (last - (first || t0)) / 1000; bytes = got; }   // finished very fast: a fast line
          return secs > 0 ? bytes * 8 / secs / 1e6 : null;
        });
    }
    function upProbe() {
      var ctl = new AbortController(), t0 = performance.now(), timedOut = false, stop = setTimeout(function () { timedOut = true; ctl.abort(); }, 3000);
      return fetch(srv.upload_url, { method: 'POST', body: new Uint8Array(1e6), cache: 'no-store', signal: ctl.signal }).then(function (r) { return r.text(); })
        .then(function () { clearTimeout(stop); return 8 / ((performance.now() - t0) / 1000); }, function () { clearTimeout(stop); return timedOut ? 1 : null; });   // not finished in 3 s: below ~2.7 Mbps, use the smallest upload plan
    }
    return downProbe().then(function (d) { return upProbe().then(function (u) { return { down: d, up: u }; }); });
  }

  // ------------------------------------------------------------------ small DOM helpers
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function h(tag, attrs) {
    var el = document.createElement(tag), kids = Array.prototype.slice.call(arguments, 2);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k]; if (v == null || v === false) return;
      if (k === 'text') el.textContent = v; else if (k === 'html') el.innerHTML = v; else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : v);
    });
    kids.forEach(function add(c) { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function toast(msg) { var t = h('div', { class: 'sp-toast', role: 'status', text: msg }); document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600); }
  function say(msg) { var l = $('#sp-live'); if (l) { l.textContent = ''; setTimeout(function () { l.textContent = msg; }, 30); } }
  function msg(kind, text, extra) { var m = clear($('#sp-msg')); if (text) m.appendChild(h('div', { class: 'sp-alert ' + kind }, text, extra || null)); }
  function fmtDate(d) {
    try { return new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' }); }
    catch (e) { return new Date(d).toISOString(); }
  }
  function withTimeout(p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]); }
  function randKey() { var a = new Uint8Array(24); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }

  // ------------------------------------------------------------------ session (registered clients) without loading the Supabase SDK
  function session() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!/^sb-.*-auth-token$/.test(k)) continue;
        var s = JSON.parse(localStorage.getItem(k) || 'null');
        if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30e3)) return { token: s.access_token, email: s.user && s.user.email };
      }
    } catch (e) { /* storage blocked */ }
    return null;
  }
  function api(action, body) {
    var s = session(), headers = { 'Content-Type': 'application/json' };
    if (AUTH.supabaseAnonKey) headers.apikey = AUTH.supabaseAnonKey;
    if (s) headers.Authorization = 'Bearer ' + s.token;
    return withTimeout(fetch(API, { method: 'POST', headers: headers, body: JSON.stringify(Object.assign({ action: action }, body || {})) }), 15000)
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Request failed (' + r.status + ')'); e.status = r.status; throw e; } return j.data; }); });
  }

  // ------------------------------------------------------------------ state
  var cfg = C.config(null), servers = DEFAULT_SERVERS.slice(), packetLossAvailable = false, configLoaded = false;
  var net = null;            // network info from the IP checker (display only)
  var running = false, test = null, lastResult = null, deviceLoc = null, testsStarted = 0;
  if (LOCAL && QS.get('sp_server')) {                       // local validation only: controlled test servers
    servers = [QS.get('sp_server'), QS.get('sp_server2')].filter(Boolean).map(function (b, i) {
      return { id: 'local' + (i + 1), name: 'Local test server ' + (i + 1), download_url: b + '/__down', upload_url: b + '/__up', meta_url: b + '/meta', locations_url: b + '/locations' };
    });
  }

  // ------------------------------------------------------------------ theme
  var app = $('#sp-app');
  function setTheme(t) {
    app.setAttribute('data-theme', t);
    var b = $('#sp-theme'); b.querySelector('span').textContent = t === 'dark' ? 'Light' : 'Dark';
    b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    try { localStorage.setItem('st-sp-theme', t); } catch (e) { /* ignore */ }
    if (chart) chart.draw(); drawGauge();
  }
  var savedTheme = null; try { savedTheme = localStorage.getItem('st-sp-theme'); } catch (e) { /* ignore */ }
  $('#sp-theme').addEventListener('click', function () { setTheme(app.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); });
  (function () {       // the test is sized to fit the screen below the site header
    var hd = document.querySelector('.site-header'); if (!hd) return;
    function fit() { app.style.setProperty('--sp-hd', hd.offsetHeight + 'px'); }
    fit(); window.addEventListener('resize', fit);
  })();

  // ------------------------------------------------------------------ gauge
  var G = { cx: 200, cy: 200, r: 150, a0: 150, sweep: 240 };
  var gauge = { pos: 0, target: 0, shown: null, value: null, mode: 'idle', raf: 0 };
  function pt(angle, r) { var a = angle * Math.PI / 180; return [G.cx + r * Math.cos(a), G.cy + r * Math.sin(a)]; }
  function arc(p0, p1, r) {
    var a0 = G.a0 + G.sweep * p0, a1 = G.a0 + G.sweep * Math.max(p0 + 0.0001, p1), s = pt(a0, r), e = pt(a1, r);
    return 'M' + s[0].toFixed(2) + ' ' + s[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + ((a1 - a0) > 180 ? 1 : 0) + ' 1 ' + e[0].toFixed(2) + ' ' + e[1].toFixed(2);
  }
  function zoneColor(p) {
    var m = C.gaugePos(cfg.thresholds.medium_from_mbps), f = C.gaugePos(cfg.thresholds.fast_from_mbps);
    return p < m ? 'var(--sp-red)' : p < f ? 'var(--sp-yellow)' : 'var(--sp-green)';
  }
  function drawGauge() {
    var svg = $('#sp-gsvg'); if (!svg) return;
    var NS = 'http://www.w3.org/2000/svg', m = C.gaugePos(cfg.thresholds.medium_from_mbps), f = C.gaugePos(cfg.thresholds.fast_from_mbps);
    function el(n, a) { var e = document.createElementNS(NS, n); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); return e; }
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.appendChild(el('path', { d: arc(0, 1, G.r), class: 'trk', fill: 'none', 'stroke-width': 26, 'stroke-linecap': 'round' }));
    [[0, m, 'var(--sp-red)'], [m, f, 'var(--sp-yellow)'], [f, 1, 'var(--sp-green)']].forEach(function (z) {
      svg.appendChild(el('path', { d: arc(z[0], z[1], G.r + 22), class: 'zone', fill: 'none', stroke: z[2], 'stroke-width': 5 }));
    });
    svg.appendChild(el('path', { id: 'sp-garc', d: arc(0, 0.0001, G.r), fill: 'none', stroke: 'var(--sp-accent)', 'stroke-width': 26, 'stroke-linecap': 'round', opacity: 0 }));
    C.GAUGE_TICKS.forEach(function (t) {
      var p = C.gaugePos(t), a = G.a0 + G.sweep * p, i = pt(a, G.r - 20), o = pt(a, G.r - 12), l = pt(a, G.r - 38);
      svg.appendChild(el('line', { x1: i[0], y1: i[1], x2: o[0], y2: o[1], class: 'tick', 'stroke-width': 2 }));
      var tx = el('text', { x: l[0], y: l[1] + 4, 'text-anchor': 'middle', class: 'tlabel' }); tx.textContent = t >= 1000 ? '1G' : String(t); svg.appendChild(tx);
    });
    var g = el('g', { id: 'sp-needle', class: 'needle' });
    // short pointer riding just inside the arc, so the centre readout stays clear
    g.appendChild(el('path', { d: 'M ' + (G.cx - 7) + ' ' + (G.cy - G.r + 62) + ' L ' + G.cx + ' ' + (G.cy - G.r + 16) + ' L ' + (G.cx + 7) + ' ' + (G.cy - G.r + 62) + ' Z' }));
    svg.appendChild(g);
    renderGauge();
  }
  function renderGauge() {
    var n = $('#sp-needle'), a = $('#sp-garc'); if (!n || !a) return;
    var angle = G.a0 + G.sweep * gauge.pos + 90;        // needle path points up (=270deg) at rotation 0
    n.setAttribute('transform', 'rotate(' + (angle - 360).toFixed(2) + ' ' + G.cx + ' ' + G.cy + ')');
    a.setAttribute('d', arc(0, Math.max(0.0001, gauge.pos), G.r));
    a.setAttribute('opacity', gauge.pos > 0.002 ? 0.95 : 0);
    a.setAttribute('stroke', gauge.mode === 'ul' ? 'var(--sp-up)' : zoneColor(gauge.pos));
  }
  function tickGauge() {
    gauge.raf = 0;
    var d = gauge.target - gauge.pos; gauge.pos += Math.abs(d) < 0.001 ? d : d * 0.14;
    if (gauge.value != null && gauge.mode !== 'pg') {
      if (gauge.shown == null) gauge.shown = 0;
      var dv = gauge.value - gauge.shown; gauge.shown += Math.abs(dv) < gauge.value * 0.002 + 0.001 ? dv : dv * 0.16;
      var f = C.formatSpeed(gauge.shown * 1e6); $('#sp-big').textContent = f.digits; $('#sp-unit').textContent = f.unit;
    }
    renderGauge();
    if (Math.abs(gauge.target - gauge.pos) > 0.0005 || (gauge.value != null && gauge.shown != null && Math.abs(gauge.value - gauge.shown) > 0.0005 && gauge.mode !== 'pg')) gauge.raf = requestAnimationFrame(tickGauge);
  }
  /** mode: idle | pg (ping, value ms) | dl | ul (value bps). Only real measured values are passed in. */
  function setGauge(mode, value, label) {
    var modeEl = $('#sp-mode');
    modeEl.className = 'sp-mode ' + (mode === 'idle' ? '' : mode);
    modeEl.querySelector('span').textContent = label || ({ pg: 'Ping', dl: 'Download', ul: 'Upload', idle: 'Ready' })[mode];
    if (mode !== gauge.mode && (mode === 'dl' || mode === 'ul')) gauge.shown = 0;
    gauge.mode = mode;
    if (mode === 'pg') {
      gauge.target = 0; gauge.value = null;
      $('#sp-big').textContent = value == null ? '–' : C.formatMs(value).replace(' ms', ''); $('#sp-unit').textContent = 'ms';
    } else if (mode === 'dl' || mode === 'ul') {
      var mb = C.mbps(value); gauge.value = mb; gauge.target = C.gaugePos(mb);
    } else { gauge.target = 0; gauge.value = null; gauge.shown = null; $('#sp-big').textContent = value == null ? '–' : value; $('#sp-unit').textContent = mode === 'idle' && value != null ? '' : 'Mbps'; }
    if (!gauge.raf) gauge.raf = requestAnimationFrame(tickGauge);
  }

  // ------------------------------------------------------------------ tiles + stages
  function tile(id, value, unit, sub, live) {
    var t = $('#' + id); if (!t) return;
    t.querySelector('[data-v]').textContent = value;
    if (unit != null && t.querySelector('[data-u]')) t.querySelector('[data-u]').textContent = unit;
    if (sub != null) t.querySelector('[data-s]').textContent = sub;
    t.classList.toggle('live', !!live); if (sub != null) t.classList.toggle('far', sub === FAR);
  }
  function speedTile(id, bps, sub, live) {
    var f = C.formatSpeed(bps); tile(id, f.value == null ? '–' : f.digits, f.unit, sub, live);
    var bar = $('#' + id + ' .bar'); if (bar) bar.style.width = (bps == null ? 0 : C.gaugePos(C.mbps(bps)) * 100) + '%';
  }
  var FAR = 'backup server';
  function farNote(R, v) { return !C.remotePing(R) ? null : v == null ? 'no nearby server' : FAR; }
  function pingName(R, t) { return C.remotePing(R) ? t + ' (backup server)' : t; }
  /** One-line answer inside the test itself, so nobody has to scroll to read the result. Takes the place of the stages. */
  function verdict(R) {
    var v = clear($('#sp-verdict')); v.hidden = !R; $('#sp-stages').hidden = !!R; $('#sp-chartbox').hidden = !R || !R.samples; if (!R) return;
    var o = R.overall || C.overall(R, cfg), ok = C.ladder(R, cfg).filter(function (q) { return q.status === 'green'; });
    v.appendChild(h('span', { class: 'sp-badge ' + o.color, text: o.label }));
    v.appendChild(h('span', { class: 't', text: ok.length ? 'Streams up to ' + ok[ok.length - 1].label : 'Too slow for steady video' }));
    v.appendChild(h('button', { type: 'button', class: 'sp-iconbtn', onclick: function () { $('#sp-results').scrollIntoView({ behavior: 'smooth' }); } }, 'Details'));
    chart.draw();
  }
  function msTile(id, ms, sub, live) { tile(id, ms == null ? '–' : C.formatMs(ms).replace(' ms', ''), null, sub, live); }
  function resetTiles() {
    ['t-down', 't-up'].forEach(function (id) { speedTile(id, null, '\u00a0'); });
    ['t-ping', 't-jit', 't-ld', 't-lu'].forEach(function (id) { msTile(id, null, '\u00a0'); });
    tile('t-loss', '–', null, '\u00a0');
  }
  var STAGES = ['server', 'ping', 'download', 'upload', 'stability', 'final'];
  function stage(name, state, progress, text) {
    var li = $('#sp-stages li[data-stage="' + name + '"]'); if (!li) return;
    li.classList.remove('active', 'done', 'fail', 'skip'); if (state) li.classList.add(state);
    if (progress != null) li.querySelector('.p span').style.width = Math.round(C.clamp(progress, 0, 1) * 100) + '%';
    if (text != null) li.querySelector('.st').textContent = text;
    if (state === 'done') li.querySelector('.n').textContent = '✓';
    else if (state === 'fail') li.querySelector('.n').textContent = '!';
    else li.querySelector('.n').textContent = String(STAGES.indexOf(name) + 1);
  }
  function resetStages() { STAGES.forEach(function (s) { stage(s, null, 0, ''); }); }

  // ------------------------------------------------------------------ live chart (real samples only)
  function Chart(canvas, tip) {
    this.c = canvas; this.tip = tip; this.d = []; this.u = []; this.l = []; this.hover = null; var self = this;
    canvas.addEventListener('pointermove', function (e) { self.inspect(e); });
    canvas.addEventListener('pointerleave', function () { self.hover = null; self.tip.style.display = 'none'; self.draw(); });
    window.addEventListener('resize', function () { self.draw(); });
  }
  Chart.prototype.reset = function () { this.d = []; this.u = []; this.l = []; this.hover = null; this.tip.style.display = 'none'; this.draw(); };
  Chart.prototype.load = function (s) { this.d = (s && s.d) || []; this.u = (s && s.u) || []; this.l = (s && s.l) || []; this.draw(); };
  Chart.prototype.add = function (series, t, v, extra) { this[series].push(extra == null ? [t, v] : [t, v, extra]); this.schedule(); };
  Chart.prototype.schedule = function () { var self = this; if (this.pending) return; this.pending = true; requestAnimationFrame(function () { self.pending = false; self.draw(); }); };
  Chart.prototype.geom = function () {
    var all = this.d.concat(this.u), lat = this.l;
    var tMax = Math.max(1, Math.max.apply(null, all.concat(lat).map(function (p) { return p[0]; }).concat([0])));
    var vMax = Math.max(1, Math.max.apply(null, all.map(function (p) { return p[1]; }).concat([0])));
    var lMax = Math.max(10, Math.max.apply(null, lat.map(function (p) { return p[1]; }).concat([0])));
    function nice(x) { var e = Math.pow(10, Math.floor(Math.log10(x))), m = x / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e; }
    return { tMax: tMax, vMax: nice(vMax * 1.1), lMax: nice(lMax * 1.1) };
  };
  Chart.prototype.draw = function () {
    var c = this.c, dpr = window.devicePixelRatio || 1, w = c.clientWidth, hgt = c.clientHeight; if (!w) return;
    c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr);
    var x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, hgt);
    var cs = getComputedStyle(app), col = function (v) { return cs.getPropertyValue(v).trim() || '#888'; };
    var L = 44, R = 44, T = 18, B = 22, pw = w - L - R, ph = hgt - T - B, g = this.geom();
    x.font = '11px system-ui, sans-serif'; x.fillStyle = col('--sp-muted'); x.strokeStyle = col('--sp-line'); x.lineWidth = 1;
    for (var i = 0; i <= 4; i++) {
      var y = T + ph - ph * i / 4; x.beginPath(); x.moveTo(L, y); x.lineTo(L + pw, y); x.stroke();
      x.textAlign = 'right'; x.fillText(fmtAxis(g.vMax * i / 4), L - 6, y + 4);
      x.textAlign = 'left'; x.fillText(Math.round(g.lMax * i / 4) + '', L + pw + 6, y + 4);
    }
    x.textAlign = 'right'; x.fillText('Mbps', L - 6, 10); x.textAlign = 'left'; x.fillText('ms', L + pw + 6, 10);
    x.textAlign = 'center'; for (var s = 0; s <= 5; s++) x.fillText(Math.round(g.tMax * s / 5) + 's', L + pw * s / 5, hgt - 6);
    if (!this.d.length && !this.u.length && !this.l.length) { x.fillText('Measurements appear here while the test runs', L + pw / 2, T + ph / 2); return; }
    var X = function (t) { return L + pw * t / g.tMax; }, Y = function (v) { return T + ph - ph * Math.min(v, g.vMax) / g.vMax; }, YL = function (v) { return T + ph - ph * Math.min(v, g.lMax) / g.lMax; };
    function line(pts, color, yf, dash, dots) {
      if (!pts.length) return; x.strokeStyle = color; x.fillStyle = color; x.lineWidth = 2; x.setLineDash(dash || []);
      x.beginPath(); pts.forEach(function (p, k) { var px = X(p[0]), py = yf(p[1]); if (k) x.lineTo(px, py); else x.moveTo(px, py); }); x.stroke(); x.setLineDash([]);
      if (dots) pts.forEach(function (p) { x.beginPath(); x.arc(X(p[0]), yf(p[1]), 2.2, 0, 6.3); x.fill(); });
    }
    line(this.l, col('--sp-ping'), YL, [3, 3], true);
    line(this.d, col('--sp-accent'), Y, null, true);
    line(this.u, col('--sp-up'), Y, null, true);
    if (this.hover) { x.strokeStyle = col('--sp-muted'); x.setLineDash([2, 3]); x.beginPath(); x.moveTo(this.hover.x, T); x.lineTo(this.hover.x, T + ph); x.stroke(); x.setLineDash([]); }
    this._g = { L: L, pw: pw, g: g };
  };
  Chart.prototype.inspect = function (e) {
    if (!this._g) return; var r = this.c.getBoundingClientRect(), px = e.clientX - r.left, gg = this._g, t = (px - gg.L) / gg.pw * gg.g.tMax;
    var best = null, consider = function (arr, kind) { arr.forEach(function (p) { var d = Math.abs(p[0] - t); if (!best || d < best.d) best = { d: d, p: p, kind: kind }; }); };
    consider(this.d, 'Download'); consider(this.u, 'Upload'); consider(this.l, 'Latency');
    if (!best || best.d > gg.g.tMax * 0.08) { this.tip.style.display = 'none'; this.hover = null; this.draw(); return; }
    var val = best.kind === 'Latency' ? C.formatMs(best.p[1]) + (best.p[2] ? ' (' + ({ idle: 'idle', down: 'during download', up: 'during upload' })[best.p[2]] + ')' : '') : C.formatSpeed(best.p[1] * 1e6).text;
    this.tip.textContent = best.kind + ': ' + val + ' at ' + best.p[0].toFixed(1) + ' s';
    this.tip.style.display = 'block'; this.tip.style.left = Math.min(px + 14, r.width - this.tip.offsetWidth - 4) + 'px'; this.tip.style.top = '34px';
    this.hover = { x: gg.L + gg.pw * best.p[0] / gg.g.tMax }; this.draw();
  };
  function fmtAxis(v) { return v >= 1000 ? (v / 1000) + 'G' : v >= 10 ? Math.round(v) + '' : (Math.round(v * 10) / 10) + ''; }
  var chart = new Chart($('#sp-chart'), $('#sp-tip'));

  // ------------------------------------------------------------------ network intelligence (display)
  function loadNetwork() {
    return withTimeout(fetch(IPCHECK, { headers: AUTH.supabaseAnonKey ? { apikey: AUTH.supabaseAnonKey } : {} }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }), 12000)
      .then(function (j) {
        var d = j.details || {}, v = j.verdict || {};
        net = { source: 'ip-check', ip: j.ip || null, version: j.version || null, isp: d.isp || null, org: d.organisation || null, asn: d.asn || null,
          country: d.country || null, countryCode: d.countryCode || null, region: d.region || null, city: d.city || null, timezone: d.timezone || null,
          connType: d.connectionType || null, lat: d.geo && d.geo.lat, lon: d.geo && d.geo.lon,
          vpn: v.status === 'clean' ? false : (v.color === 'red' ? true : null), vpnLabel: v.label || null };
        showProvider();
      })
      .catch(function () { if (!net || net.source === 'pending') net = { source: 'none' }; showProvider(); });
  }
  function providerName(n) { return n && (n.isp || n.org) ? (n.isp || n.org) : null; }
  function showProvider() {
    var p = providerName(net);
    $('#sp-isp').textContent = p ? p + (net.asn ? ' (' + net.asn + ')' : '') : (net && net.source === 'pending' ? 'Detecting…' : 'Provider unavailable');
    $('#sp-isp-dot').className = 'dot' + (p ? ' ok' : '');
  }
  function mergeMeta(meta) {   // fill gaps from the test server's own view of the connection (never invents values)
    if (!meta) return;
    net = net || { source: 'meta' };
    if (!net.isp && !net.org && meta.asOrganization) { net.org = meta.asOrganization; net.source = net.source === 'ip-check' ? net.source : 'speed server'; }
    if (!net.asn && meta.asn) net.asn = 'AS' + meta.asn;
    if (!net.ip && meta.clientIp) net.ip = meta.clientIp;
    if (!net.version && meta.clientIp) net.version = meta.clientIp.indexOf(':') >= 0 ? 'IPv6' : 'IPv4';
    if (!net.countryCode && meta.country) net.countryCode = meta.country;
    if (!net.city && meta.city) net.city = meta.city;
    if (!net.region && meta.region) net.region = meta.region;
    if (net.lat == null && meta.latitude) { net.lat = Number(meta.latitude); net.lon = Number(meta.longitude); }
    showProvider();
  }

  // ------------------------------------------------------------------ server selection + health
  // Reachability check. Retries with growing pauses so a short network blip or a brief rate limit does not fail the
  // whole test, and records why each try failed (blocked, timeout, HTTP status) so the error message can say what to do.
  function probe(srv) {
    var rtts = [], fails = 0, kinds = [], i = 0, MAX = BACKUPS.length ? 4 : 6, WAIT = [0, 400, 800, 1500, 2500, 3500];
    function one() {
      var u = srv.download_url + (srv.download_url.indexOf('?') >= 0 ? '&' : '?') + 'bytes=0&r=' + Math.random().toString(36).slice(2);
      var t0 = performance.now();
      return withTimeout(fetch(u, { cache: 'no-store' }).then(function (r) { if (!r.ok) { var e = new Error('HTTP ' + r.status); e.kind = 'http_' + r.status; throw e; } return r.arrayBuffer(); }), 10000)
        .then(function () { rtts.push(performance.now() - t0); }, function (e) {
          fails++;
          kinds.push(e && e.kind ? e.kind : e && e.message === 'timeout' ? 'timeout' : (performance.now() - t0) < 1500 ? 'blocked' : 'network');
        });
    }
    function loop() {
      if (rtts.length >= 3 || i >= MAX || kinds.indexOf('http_404') >= 0 || (i >= 3 && rtts.length >= 1)) return Promise.resolve();
      var w = rtts.length ? 0 : WAIT[i]; i++;
      return new Promise(function (r) { setTimeout(r, w); }).then(one).then(loop);
    }
    return loop().then(function () {
      var use = rtts.length > 1 ? rtts.slice(1) : rtts;
      return { server: srv, ok: rtts.length >= 1, rtt: C.median(use), checks: rtts.length, fails: fails, kinds: kinds };
    });
  }
  function unreachableText(probes) {
    var kinds = [].concat.apply([], (probes || []).map(function (p) { return p.kinds || []; }));
    var has = function (k) { return kinds.some(function (x) { return x.indexOf(k) === 0; }); };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kind: 'offline', text: 'Your device appears to be offline. Connect to the internet and try again.' };
    if (has('http_429')) return { kind: 'rate_limited', text: 'The test server is limiting tests from your network because several ran in a short time. Wait about a minute, then try again.' };
    if (has('http_5')) return { kind: 'server_down', text: 'The test server (speed.cloudflare.com) is having a problem right now. Please try again in a few minutes.' };
    if (has('timeout') && !has('blocked')) return { kind: 'timeout', text: 'The test server did not answer in time. Your connection may be very slow or unstable right now. Try again, or move closer to your router.' };
    if (has('blocked')) return { kind: 'blocked', text: 'Your browser could not connect to the test server (speed.cloudflare.com). Either an ad blocker, VPN or firewall is blocking it, or Cloudflare is pausing tests from your browser for a while. Wait a few minutes and try again. If it keeps happening, allow speed.cloudflare.com or pause the blocker for this page.' };
    return { kind: 'network', text: 'We could not reach a test server, so nothing could be measured. Check that you are online and that a firewall, VPN or ad blocker is not blocking speed.cloudflare.com, then try again.' };
  }
  function fetchJson(u, ms) { return u ? withTimeout(fetch(u, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }), ms || 5000).catch(function () { return null; }) : Promise.resolve(null); }
  var locationsCache = {};
  // SocialTush's own servers, tried in this order when the main one refuses (an ad blocker, private DNS or VPN blocks it, or
  // Cloudflare pauses tests from the browser): first the Worker on this website (server/speed-server), then the one on the
  // site's backend. Their names contain "backup server", which keeps their ping out of every rating (see remotePing).
  function backupServer(name, base) { return { id: 'socialtush', name: name, backup: true, download_url: base + '/__down', upload_url: base + '/__up', meta_url: null, locations_url: null }; }
  var BACKUPS = LOCAL && QS.get('sp_server') ? (QS.get('sp_backup') || '').split(',').filter(Boolean).map(function (u, i) { return backupServer('SocialTush backup server' + (i ? ' ' + (i + 1) : ''), u); })   // local validation only
    : [backupServer('SocialTush backup server (website)', 'https://socialtush.com/st-speed')].concat(SB ? [backupServer('SocialTush backup server', SB.replace(/\/$/, '') + '/functions/v1/speedtest-server')] : []);
  /** The first backup that answers, leaving out those already used. Resolves to all probes; the last one is ok or all failed. */
  function probeBackups(used) {
    var list = BACKUPS.filter(function (b) { return used.indexOf(b.download_url) < 0; }), out = [];
    function next() {
      var b = list.shift(); if (!b) return Promise.resolve(out);
      return probe(b).then(function (x) { out.push(x); return x.ok ? out : next(); });
    }
    return next();
  }
  function selectServer() {
    return Promise.all(servers.map(probe)).then(function (res) {
      if (res.some(function (r) { return r.ok; })) return res;
      return probeBackups([]).then(function (b) { return res.concat(b); });
    }).then(function (res) {
      var healthy = res.filter(function (r) { return r.ok; }).sort(function (a, b) { return a.rtt - b.rtt; });
      if (!healthy.length) { var e = new Error('No test server could be reached.'); e.code = 'server_unreachable'; e.probes = res; throw e; }
      var best = healthy[0], srv = best.server;
      var skipped = res.filter(function (r) { return !r.ok; }).map(function (r) { return r.server.name; });
      return Promise.all([fetchJson(srv.meta_url), locationsCache[srv.id] ? Promise.resolve(locationsCache[srv.id]) : fetchJson(srv.locations_url, 6000)]).then(function (x) {
        var meta = x[0], locs = x[1]; if (locs) locationsCache[srv.id] = locs;
        var colo = meta && (typeof meta.colo === 'string' ? meta.colo : meta.colo && meta.colo.iata) || null;
        var loc = colo && Array.isArray(locs) ? locs.filter(function (l) { return l.iata === colo; })[0] : null;
        mergeMeta(meta);
        var info = { id: srv.id, base: srv.name, colo: colo, name: srv.name + (colo ? ' (' + colo + ')' : ''), city: loc ? loc.city : (meta && meta.colo && meta.colo.city) || null,
          country: loc ? loc.cca2 : null, lat: loc ? loc.lat : null, lon: loc ? loc.lon : null, rtt: best.rtt, checks: best.checks,
          method: srv.backup ? 'The main test server (speed.cloudflare.com) could not be reached from this browser, so the SocialTush backup server was used with a smaller test. It is far away, so its ping is not your normal ping.' : servers.length > 1
            ? 'Lowest response time of ' + healthy.length + ' healthy server' + (healthy.length > 1 ? 's' : '') + ' (' + Math.round(best.rtt) + ' ms)' + (skipped.length ? '; unavailable and skipped: ' + skipped.join(', ') : '') + '.'
            : 'Anycast routing sent your connection to the nearest ' + srv.name.replace(/ global network$/, '') + ' data centre' + (colo ? ' (' + colo + ')' : '') + '; reachability confirmed by ' + best.checks + ' checks (median ' + Math.round(best.rtt) + ' ms).',
          server: srv, skipped: skipped };
        info.distance = distanceInfo(info);
        return info;
      });
    });
  }
  function distanceInfo(s) {
    if (!s || s.lat == null) return null;
    if (deviceLoc) return { km: C.distanceKm(deviceLoc.lat, deviceLoc.lon, s.lat, s.lon), basis: 'your device location' };
    if (net && net.lat != null) return { km: C.distanceKm(net.lat, net.lon, s.lat, s.lon), basis: 'your approximate IP location' };
    return null;
  }
  function showServerChip(s, ok) {
    $('#sp-srv').textContent = s ? s.name + (s.city ? ' · ' + s.city + (s.country ? ', ' + s.country : '') : '') : 'Unavailable';
    $('#sp-srv-dot').className = 'dot ' + (ok ? 'ok' : 'bad');
  }

  // ------------------------------------------------------------------ the test
  function deviceType() { var u = navigator.userAgent; return /iPad|Tablet|PlayBook|Silk/i.test(u) || (/Android/i.test(u) && !/Mobile/i.test(u)) ? 'tablet' : /Mobi|iPhone|Android/i.test(u) ? 'mobile' : 'desktop'; }
  function browserName() {
    var u = navigator.userAgent, m;
    if ((m = u.match(/Edg\/(\d+)/))) return 'Edge ' + m[1]; if ((m = u.match(/SamsungBrowser\/(\d+)/))) return 'Samsung Internet ' + m[1];
    if ((m = u.match(/OPR\/(\d+)/))) return 'Opera ' + m[1]; if ((m = u.match(/Firefox\/(\d+)/))) return 'Firefox ' + m[1];
    if ((m = u.match(/Chrome\/(\d+)/))) return 'Chrome ' + m[1]; if ((m = u.match(/Version\/(\d+).*Safari/))) return 'Safari ' + m[1];
    return 'Other';
  }
  function safe(fn) { try { var v = fn(); return typeof v === 'number' && isFinite(v) ? v : null; } catch (e) { return null; } }
  function bytesOf(points) { return (points || []).reduce(function (a, p) { return a + (Number(p.bytes) || 0); }, 0); }   // payload bytes actually transferred

  function start() {
    if (running) { toast('A test is already running.'); return; }
    if (navigator.onLine === false) { msg('err', 'You appear to be offline. Connect to the internet and try again.'); return; }
    if (!window.CFSpeedTest) { msg('err', 'The speed test engine did not load. Please refresh the page and try again.'); return; }
    if (navigator.locks && navigator.locks.request) {
      navigator.locks.request('socialtush-speed-test', { ifAvailable: true }, function (lock) {
        if (!lock) { msg('err', 'A speed test is already running in another tab or window of this browser. Finish or cancel it first, so the two tests do not slow each other down.'); return; }
        return runTest();
      });
    } else {
      var now = Date.now(), other = 0; try { other = Number(localStorage.getItem('st-sp-running') || 0); } catch (e) { /* ignore */ }
      if (now - other < 8000) { msg('err', 'A speed test is already running in another tab of this browser. Finish or cancel it first.'); return; }
      runTest();
    }
  }

  function runTest() {
    running = true; lastResult = null; testsStarted++;
    var done; var finished = new Promise(function (res) { done = res; });
    var hb = setInterval(function () { try { localStorage.setItem('st-sp-running', String(Date.now())); } catch (e) { /* ignore */ } }, 2000);
    var T = test = { key: randKey(), id: null, ref: null, saveError: null, startedAt: new Date(), t0: performance.now(), cancelled: false, over: false,
      phase: 'server', counts: { d: 0, u: 0, l: 0, ld: 0, lu: 0 }, lastProgressAt: Date.now(), saver: LOCAL && !!window.spSmall, done: done };
    msg(); resetTiles(); resetStages(); chart.reset(); $('#sp-results').hidden = true;
    $('#sp-start').hidden = true; $('#sp-cancel').hidden = false; verdict(null);
    setGauge('idle', null, 'Connecting'); $('#sp-big').textContent = '…';
    stage('server', 'active', 0.2, 'checking'); say('Speed test started. Finding the best available test server.');
    window.addEventListener('offline', onOffline);
    T.watchdog = setInterval(function () { if (!T.over && Date.now() - T.lastProgressAt > 45000) fail(T, 'stalled', 'The test stopped receiving data for 45 seconds. Your connection may have dropped.'); }, 3000);

    selectServer().then(function (srv) {
      if (T.over) return;
      T.server = srv; showServerChip(srv, true);
      stage('server', 'done', 1, Math.round(srv.rtt) + ' ms');
      // record start (does not block the measurement)
      var s = session(), histBox = $('#sp-save-hist');
      T.beginP = api('begin', { key: T.key, data_saver: T.saver, server_id: srv.id, browser: browserName(), device: deviceType(), save_history: !!(s && (!histBox || histBox.checked)) })
        .then(function (r) { T.id = r.id; T.ref = r.ref; T.savedToHistory = r.saved_to_history; }, function (e) { T.saveError = e.message || 'unavailable'; });
      var credsP = packetLossAvailable && !srv.server.backup ? withTimeout(api('turn'), 8000).catch(function () { return null; }) : Promise.resolve(null);
      stage('ping', 'active', 0, 'sizing');
      return Promise.all([credsP, sizeProbe(srv.server)]).then(function (x) { T.estimate = x[1]; if (!T.over) runEngine(T, srv, x[0]); });
    }).catch(function (e) {
      if (T.over) return;
      showServerChip(null, false);
      var why = e.code === 'server_unreachable' ? unreachableText(e.probes) : null;
      if (why) T.failKind = why.kind;
      fail(T, e.code || 'server_error', why ? why.text : 'The test could not start: ' + (e.message || 'unknown error') + '.');
    });
    return finished.then(function () { clearInterval(hb); try { localStorage.removeItem('st-sp-running'); } catch (e) { /* ignore */ } });
  }
  function onOffline() { if (test && !test.over) fail(test, 'offline', 'Your device went offline during the test, so the measurement could not be completed.'); }


  // Measuring engine for the SocialTush backup server. It offers the same interface as the Cloudflare engine
  // (results getters, onResultsChange, onFinish, onError, play, pause), so the page needs no other changes. The
  // backup server is limited per connection, so download and upload use 4 parallel streams to fill the line.
  function ParallelEngine(o) {
    var self = this, STREAMS = 4, DOWN_S = 7, UP_S = 8, PINGS = 15, stopped = false, t0 = 0, ctrls = [];
    var L = [], LD = [], LU = [], D = [], U = [], bytesD = 0, bytesU = 0, phase = 'latency';
    function now() { return performance.now(); }
    function pct(a, q) { if (!a.length) return null; var b = a.slice().sort(function (x, y) { return x - y; }); return b[Math.min(b.length - 1, Math.floor(q * (b.length - 1) + 0.5))]; }
    function med(a) { return pct(a, 0.5); }
    function jitter(a) { if (a.length < 2) return null; var s = 0; for (var i = 1; i < a.length; i++) s += Math.abs(a[i] - a[i - 1]); return s / (a.length - 1); }
    function url(b, n) { return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'bytes=' + n + '&r=' + Math.random().toString(36).slice(2); }
    function emit(type) { try { self.onResultsChange && self.onResultsChange({ type: type }); } catch (e) { /* ignore */ } }
    function ping() {
      var u = url(o.downloadApiUrl, 0), t = now(), c = new AbortController(); ctrls.push(c);
      var to = setTimeout(function () { c.abort(); }, 5000);
      return fetch(u, { cache: 'no-store', signal: c.signal }).then(function (r) { return r.arrayBuffer(); }).then(function () {
        clearTimeout(to);
        var e = performance.getEntriesByName(u).pop();
        var ms = e && e.responseStart > 0 && e.requestStart > 0 ? e.responseStart - e.requestStart : now() - t;
        return ms > 0 ? ms : now() - t;
      }, function () { clearTimeout(to); return null; });
    }
    function latencyPhase() {
      var i = 0;
      function next() {
        if (stopped) return Promise.reject(new Error('stopped'));
        if (i++ >= PINGS) return Promise.resolve();
        return ping().then(function (ms) { if (ms != null) { L.push(ms); emit('latency'); } return next(); });
      }
      return next().then(function () { if (L.length < 3) throw new Error('The backup server did not answer the latency checks.'); });
    }
    function loadedPings(arr, until) {
      function next() { if (stopped || now() > until) return Promise.resolve(); return ping().then(function (ms) { if (ms != null) arr.push(ms); return new Promise(function (r) { setTimeout(r, 700); }); }).then(next); }
      return next();
    }
    function downloadPhase() {
      phase = 'download'; var start = now(), end = start + DOWN_S * 1000, warm = start + 1500, lastT = start, lastB = 0;
      var tick = setInterval(function () {
        var t = now(); if (t > warm && t - lastT > 0) { var bps = (bytesD - lastB) * 8 / ((t - lastT) / 1000); if (bps > 0) D.push({ bps: bps, bytes: bytesD - lastB, duration: t - lastT }); emit('download'); }
        lastT = t; lastB = bytesD;
      }, 500);
      function stream() {
        if (stopped || now() > end) return Promise.resolve();
        var c = new AbortController(); ctrls.push(c);
        var stopAt = setTimeout(function () { c.abort(); }, Math.max(0, end - now()));
        return fetch(url(o.downloadApiUrl, 20000000), { cache: 'no-store', signal: c.signal }).then(function (r) {
          if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
          var rd = r.body.getReader();
          function pump() { return rd.read().then(function (x) { if (x.done) return; bytesD += x.value.byteLength; return pump(); }); }
          return pump();
        }).catch(function (e) { if (now() < end - 200 && !stopped) throw e; }).then(function () { clearTimeout(stopAt); return stream(); });
      }
      var ps = []; for (var i = 0; i < STREAMS; i++) ps.push(stream());
      return Promise.all([Promise.all(ps), loadedPings(LD, end)]).then(function () { clearInterval(tick); }, function (e) { clearInterval(tick); throw e; });
    }
    function uploadPhase() {
      phase = 'upload'; var start = now(), end = start + UP_S * 1000, warm = start + 1500;
      // The server needs about half a second per upload whatever its size, so small uploads read far too low. Each stream
      // grows its uploads until one takes about 3 s; slow lines start small so they still get a result.
      var MIN = 1e5, MAX = 4e6, first = !o.upMbps ? 3e5 : o.upMbps <= 1 ? MIN : o.upMbps < 2.5 ? 5e5 : 1.5e6;   // the 1 MB sizing upload itself reads low here
      var body = new Uint8Array(MAX); for (var k = 0; k < MAX; k += 65536) crypto.getRandomValues(body.subarray(k, Math.min(MAX, k + 65536)));
      var done = [], open = [];
      function measure() {       // only time slots that every running transfer has already passed
        var upTo = Math.min(end, open.length ? Math.min.apply(null, open) : now());
        var n = U.length; C.slotRates(done, warm, upTo, 500).slice(n).forEach(function (p) { if (p.bps > 0) U.push(p); });
        if (U.length > n) emit('upload');
      }
      function stream(size) {
        if (stopped || now() > end) return Promise.resolve();
        size = Math.round(size); var c = new AbortController(), s0 = now(); ctrls.push(c); open.push(s0);
        return fetch(o.uploadApiUrl, { method: 'POST', body: body.subarray(0, size), signal: c.signal }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          var t = now(); bytesU += size; done.push({ start: s0, end: t, bytes: size }); open.splice(open.indexOf(s0), 1); measure();
          return stream(Math.min(MAX, Math.max(MIN, size * Math.min(4, 3000 / Math.max(1, t - s0)))));
        });
      }
      var ps = []; for (var i = 0; i < STREAMS; i++) ps.push(stream(first));
      return Promise.all([Promise.all(ps), loadedPings(LU, end)]);
    }
    this.results = {
      getUnloadedLatencyPoints: function () { return L.slice(); }, getDownLoadedLatencyPoints: function () { return LD.slice(); }, getUpLoadedLatencyPoints: function () { return LU.slice(); },
      getDownloadBandwidthPoints: function () { return D.slice(); }, getUploadBandwidthPoints: function () { return U.slice(); },
      getUnloadedLatency: function () { return med(L); }, getUnloadedJitter: function () { return jitter(L); },
      getDownLoadedLatency: function () { return med(LD); }, getUpLoadedLatency: function () { return med(LU); },
      getDownloadBandwidth: function () { return C.bestAverage(D, 10); }, getUploadBandwidth: function () { return C.bestAverage(U, 6); },
      getPacketLoss: function () { return null; }, getTotalDurationMs: function () { return t0 ? Math.round(now() - t0) : null; },
      raw: {}
    };
    this.play = function () {
      t0 = now();
      latencyPhase().then(downloadPhase).then(uploadPhase).then(function () {
        emit('latency');
        if (!stopped && self.onFinish) self.onFinish(self.results);
      }, function (e) {
        if (stopped) return;
        self.results.raw.error = (e && e.message) || 'connection failed';
        if (self.onFinish) self.onFinish(self.results);
      });
    };
    this.pause = function () { stopped = true; ctrls.forEach(function (c) { try { c.abort(); } catch (e) { /* ignore */ } }); };
  }

  /** The main server answered at first but then refused requests: start again on the backup server. Nothing measured so
   *  far is mixed into the new result. Calls giveUp() when there is no backup to use or it does not answer either. */
  function switchToBackup(T, giveUp) {
    T.used = T.used || []; if (T.server && T.server.server.backup) T.used.push(T.server.server.download_url);
    if (navigator.onLine === false || !BACKUPS.some(function (b) { return T.used.indexOf(b.download_url) < 0; })) { giveUp(); return; }
    var old = T.engine, r = old && old.results; T.engine = null;      // callbacks of the old engine are ignored from here on
    try { if (old) old.pause(); } catch (e) { /* ignore */ }
    T.usedDown = (T.usedDown || 0) + bytesOf(safeArr(function () { return r.getDownloadBandwidthPoints(); })); T.usedUp = (T.usedUp || 0) + bytesOf(safeArr(function () { return r.getUploadBandwidthPoints(); }));
    T.switched = true; T.phase = 'server'; T.counts = { d: 0, u: 0, l: 0, ld: 0, lu: 0 }; T.lastProgressAt = Date.now();
    resetTiles(); resetStages(); chart.reset(); setGauge('idle', null, 'Connecting'); $('#sp-big').textContent = '…';
    stage('server', 'active', 0.2, 'switching');
    say('The main test server stopped answering. Starting again on the backup server.');
    probeBackups(T.used).then(function (all) {
      if (T.over) return;
      var b = all[all.length - 1], BACKUP = b && b.server;
      if (!b || !b.ok) { giveUp(); return; }
      T.server = { id: BACKUP.id, base: BACKUP.name, colo: null, name: BACKUP.name, city: null, country: null, lat: null, lon: null, rtt: b.rtt, checks: b.checks,
        method: 'The main test server (speed.cloudflare.com) stopped answering during the test, so the test was run again on the SocialTush backup server. It is far away, so its ping is not your normal ping.',
        server: BACKUP, skipped: servers.map(function (s) { return s.name; }), distance: null };
      showServerChip(T.server, true); stage('server', 'done', 1, Math.round(b.rtt) + ' ms');
      T.t0 = performance.now(); T.lastProgressAt = Date.now();
      // refused while the line was being sized: size it on the backup, or its uploads would start too small and read low
      if (T.estimate && T.estimate.up != null) { runEngine(T, T.server, null); return; }
      stage('ping', 'active', 0, 'sizing');
      sizeProbe(BACKUP).then(function (x) { T.estimate = x; if (!T.over) runEngine(T, T.server, null); });
    });
  }

  function runEngine(T, srv, creds) {
    var p = plan(T.saver || !!(srv.server && srv.server.backup), !!creds, T.estimate);
    T.plan = p; T.packetLoss = !!creds;
    var opts = { autoStart: false, downloadApiUrl: srv.server.download_url, uploadApiUrl: srv.server.upload_url, measurements: p.measurements,
      logAimApiUrl: null, logMeasurementApiUrl: null, measureDownloadLoadedLatency: true, measureUploadLoadedLatency: true };
    if (creds) { opts.turnServerUser = creds.username; opts.turnServerPass = creds.credential; opts.turnServerUri = 'turn.cloudflare.com:3478'; }
    var engine;
    try { engine = srv.server.backup ? new ParallelEngine(Object.assign({ upMbps: T.estimate && T.estimate.up }, opts)) : new window.CFSpeedTest(opts); if (srv.server.backup) { T.plan.downCount = 11; T.plan.upCount = 8; } } catch (e) { fail(T, 'engine_error', 'The speed test engine could not start in this browser.'); return; }
    T.engine = engine;
    stage('ping', 'active', 0, 'measuring'); setGauge('pg', null); say('Measuring ping.');
    engine.onResultsChange = function (ev) { if (!T.over && T.engine === engine) progress(T, ev && ev.type); };
    T.connErrors = 0; T.aborts = 0;
    engine.onFinish = function (results) {
      if (T.over || T.engine !== engine) return;
      var fatal = results && results.raw && results.raw.error;
      if (fatal) { switchToBackup(T, function () { fail(T, 'measurement_error', 'The measurement could not be completed (' + String(fatal).slice(0, 140) + '). No results are shown because the test did not finish.'); }); return; }
      if (T.connErrors && (safe(function () { return results.getDownloadBandwidth(); }) == null || safe(function () { return results.getUploadBandwidth(); }) == null)) {   // refused part of the test
        switchToBackup(T, function () { T.engine = engine; T.switched = false; T.usedDown = T.usedUp = 0; msg(); complete(T, results); }); return;
      }
      complete(T, results);
    };
    // The engine reports two kinds of errors here: requests it skips (and continues), and fatal ones (then onFinish
    // follows with results.raw.error). A size class stopped by the 3.5 s limit is expected on slow links and is not
    // an error. Repeated real connection failures mean the numbers would not be trustworthy, so the test is failed.
    engine.onError = function (e) {
      if (T.over || T.engine !== engine) return;
      var m = String(e && e.message ? e.message : e || '');
      if (/aborted\. Request exceeded abortRequestDuration/.test(m)) { T.aborts++; return; }
      if (/packet loss/i.test(m)) { T.packetLoss = false; return; }
      if (++T.connErrors >= 3) switchToBackup(T, function () { fail(T, 'connection_errors', 'The connection to the test server failed repeatedly during the measurement (' + m.slice(0, 120) + '). No results are shown because they would not be reliable. Please try again.'); });
    };
    engine.play();
  }

  function progress(T, type) {
    var r = T.engine.results, now = (performance.now() - T.t0) / 1000;
    T.lastProgressAt = Date.now();
    var dPts = safeArr(function () { return r.getDownloadBandwidthPoints(); }), uPts = safeArr(function () { return r.getUploadBandwidthPoints(); });
    var lPts = safeArr(function () { return r.getUnloadedLatencyPoints(); }), ldPts = safeArr(function () { return r.getDownLoadedLatencyPoints(); }), luPts = safeArr(function () { return r.getUpLoadedLatencyPoints(); });
    // phase from the measurement type
    var phase = type === 'download' ? (dPts.length > 1 || T.phase !== 'ping' ? 'download' : 'ping') : type === 'upload' ? 'upload' : type === 'packetLoss' ? 'stability' : type === 'latency' ? (uPts.length ? 'stability' : dPts.length > 1 ? T.phase : 'ping') : T.phase;
    if (phase !== T.phase) enterPhase(T, phase);
    // new real samples -> chart
    for (var i = T.counts.l; i < lPts.length; i++) chart.add('l', now, lPts[i], 'idle'); T.counts.l = lPts.length;
    for (i = T.counts.ld; i < ldPts.length; i++) chart.add('l', now, ldPts[i], 'down'); T.counts.ld = ldPts.length;
    for (i = T.counts.lu; i < luPts.length; i++) chart.add('l', now, luPts[i], 'up'); T.counts.lu = luPts.length;
    var newD = dPts.slice(T.counts.d), newU = uPts.slice(T.counts.u);
    newD.forEach(function (p) { if (p.bps) chart.add('d', now, p.bps / 1e6); }); T.counts.d = dPts.length;
    newU.forEach(function (p) { if (p.bps) chart.add('u', now, p.bps / 1e6); }); T.counts.u = uPts.length;
    // tiles (running reduced values from the engine)
    var lat = safe(function () { return r.getUnloadedLatency(); }), jit = safe(function () { return r.getUnloadedJitter(); });
    if (lat != null) msTile('t-ping', lat, C.remotePing(T) ? FAR : lPts.length + ' samples', T.phase === 'ping');
    if (jit != null) msTile('t-jit', jit, C.remotePing(T) ? FAR : '\u00a0', T.phase === 'ping');
    var ld = safe(function () { return r.getDownLoadedLatency(); }), lu = safe(function () { return r.getUpLoadedLatency(); });
    if (ld != null) msTile('t-ld', ld, C.remotePing(T) ? FAR : ldPts.length + ' samples', T.phase === 'download');
    if (lu != null) msTile('t-lu', lu, C.remotePing(T) ? FAR : luPts.length + ' samples', T.phase === 'upload');
    var down = safe(function () { return r.getDownloadBandwidth(); }), up = safe(function () { return r.getUploadBandwidth(); });
    if (down != null) speedTile('t-down', down, T.phase === 'download' ? 'measuring…' : '\u00a0', T.phase === 'download');
    if (up != null) speedTile('t-up', up, T.phase === 'upload' ? 'measuring…' : '\u00a0', T.phase === 'upload');
    // gauge follows the latest real sample of the current phase
    if (T.phase === 'ping' && lPts.length) { setGauge('pg', lPts[lPts.length - 1]); stage('ping', 'active', lPts.length / 21, lPts.length + '/21'); }
    if (T.phase === 'download' && newD.length) { setGauge('dl', newD[newD.length - 1].bps); stage('download', 'active', dPts.length / T.plan.downCount, C.formatSpeed(newD[newD.length - 1].bps).text); }
    if (T.phase === 'upload' && newU.length) { setGauge('ul', newU[newU.length - 1].bps); stage('upload', 'active', uPts.length / T.plan.upCount, C.formatSpeed(newU[newU.length - 1].bps).text); }
    if (T.phase === 'stability') stage('stability', 'active', 0.5, 'measuring');
  }
  function safeArr(fn) { try { var v = fn(); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function enterPhase(T, phase) {
    var order = ['ping', 'download', 'upload', 'stability'], from = order.indexOf(T.phase), to = order.indexOf(phase);
    if (to <= from && T.phase !== 'server') return;
    for (var i = Math.max(0, from); i < to; i++) {
      var s = order[i], r = T.engine.results;
      var text = s === 'ping' ? C.formatMs(safe(function () { return r.getUnloadedLatency(); })) : s === 'download' ? C.formatSpeed(safe(function () { return r.getDownloadBandwidth(); })).text : s === 'upload' ? C.formatSpeed(safe(function () { return r.getUploadBandwidth(); })).text : '';
      stage(s, 'done', 1, text);
    }
    T.phase = phase; stage(phase, 'active', 0, 'measuring');
    if (phase === 'download') { setGauge('dl', null); say('Measuring download speed.'); }
    if (phase === 'upload') { setGauge('ul', null); say('Measuring upload speed.'); }
    if (phase === 'stability') { say('Measuring connection stability.'); setGauge('idle', null, 'Stability'); }
  }

  function complete(T, results) {
    enterPhase(T, 'stability'); stage('stability', 'done', 1, ''); stage('final', 'active', 0.5, 'calculating');
    var dPts = safeArr(function () { return results.getDownloadBandwidthPoints(); }), uPts = safeArr(function () { return results.getUploadBandwidthPoints(); });
    var R = {
      download_bps: safe(function () { return results.getDownloadBandwidth(); }),
      upload_bps: safe(function () { return results.getUploadBandwidth(); }),
      latency_ms: safe(function () { return results.getUnloadedLatency(); }),
      jitter_ms: safe(function () { return results.getUnloadedJitter(); }),
      loaded_down_ms: safe(function () { return results.getDownLoadedLatency(); }),
      loaded_up_ms: safe(function () { return results.getUpLoadedLatency(); }),
      packet_loss: T.packetLoss ? safe(function () { return results.getPacketLoss(); }) : null,
      fluctuation_down: C.remotePing(T) ? null : C.fluctuation(dPts, 250)   /* browsers hand a distant server's data over in bursts */, fluctuation_up: C.remotePing(T) ? null : C.fluctuation(uPts, 250),
      bytes_down: bytesOf(dPts) + (T.usedDown || 0), bytes_up: bytesOf(uPts) + (T.usedUp || 0),
      duration_ms: safe(function () { return results.getTotalDurationMs(); }) || Math.round(performance.now() - T.t0),
      started_at: T.startedAt.toISOString(), finished_at: new Date().toISOString(), data_saver: T.saver,
      server: T.server, net: net ? Object.assign({}, net) : null, browser: browserName(), device: deviceType(),
      conn: navigator.connection ? { type: navigator.connection.type || null, effective: navigator.connection.effectiveType || null } : null,
      samples: { d: chart.d.slice(), u: chart.u.slice(), l: chart.l.slice() }
    };
    if (R.download_bps == null) { fail(T, 'no_download', 'The download measurement did not produce a valid result, so no results are shown. Please try again.'); return; }
    var o = C.overall(R, cfg); R.overall = o; R.classification = C.classify(R.download_bps, cfg);
    finishUi(T);
    speedTile('t-down', R.download_bps, C.remotePing(R) ? 'best 5 seconds' : '90th percentile'); speedTile('t-up', R.upload_bps, R.upload_bps == null ? 'not measured' : C.remotePing(R) ? 'best 3 seconds' : '90th percentile');
    var far = C.remotePing(R);
    msTile('t-ping', R.latency_ms, far ? FAR : 'median'); msTile('t-jit', R.jitter_ms, R.jitter_ms == null ? 'not measured' : far ? FAR : '\u00a0');
    msTile('t-ld', R.loaded_down_ms, R.loaded_down_ms == null ? 'not measured' : far ? FAR : '+' + C.formatMs(Math.max(0, R.loaded_down_ms - (R.latency_ms || 0))) + ' vs idle');
    msTile('t-lu', R.loaded_up_ms, R.loaded_up_ms == null ? 'not measured' : far ? FAR : '+' + C.formatMs(Math.max(0, R.loaded_up_ms - (R.latency_ms || 0))) + ' vs idle');
    tile('t-loss', C.formatLoss(R.packet_loss), null, R.packet_loss == null ? 'Not measurable in this test' : '');
    setGauge('dl', R.download_bps, 'Download');
    stage('final', 'done', 1, o.label);
    say('Test complete. Download ' + C.formatSpeed(R.download_bps).text + ', upload ' + C.formatSpeed(R.upload_bps).text + ', ' + pingName(R, 'ping') + ' ' + C.formatMs(R.latency_ms) + '. Connection quality: ' + o.label + '.');
    lastResult = R; verdict(R);
    var after = function () {
      R.ref = T.ref; R.id = T.id; R.key = T.key; R.saveError = T.saveError; R.savedToHistory = T.savedToHistory;
      renderResults(R, false);
      if (!T.id) return;
      api('finish', { id: T.id, key: T.key, data: payload(R, 'completed') }).then(function () { R.saved = true; renderHistory(); }, function (e) { R.saveError = e.message; renderResults(R, false); });
    };
    (T.beginP || Promise.resolve()).then(after, after);
    T.done();
  }
  function payload(R, status, err) {
    if (C.remotePing(R)) R = Object.assign({}, R, { latency_ms: null, jitter_ms: null, loaded_down_ms: null, loaded_up_ms: null });   // keeps history averages true
    var lossQ = R.overall ? R.overall.key : null, srv = R.server || {};
    function cap(arr) { arr = arr || []; var step = Math.ceil(arr.length / 150) || 1; return arr.filter(function (_, i) { return i % step === 0; }).map(function (p) { return p.map(function (v) { return typeof v === 'number' ? Math.round(v * 100) / 100 : v; }); }); }
    return { status: status, error_code: err && err.code, error_detail: err && err.detail,
      download_bps: R.download_bps, upload_bps: R.upload_bps, latency_ms: R.latency_ms, jitter_ms: R.jitter_ms, loaded_down_ms: R.loaded_down_ms, loaded_up_ms: R.loaded_up_ms,
      packet_loss: R.packet_loss, quality: lossQ, bytes_down: R.bytes_down, bytes_up: R.bytes_up, duration_ms: R.duration_ms,
      server_id: srv.id, server_name: srv.name, server_city: srv.city, server_country: srv.country, distance_km: srv.distance && srv.distance.km != null ? Math.round(srv.distance.km * 10) / 10 : null,
      samples: R.samples ? { d: cap(R.samples.d), u: cap(R.samples.u), l: cap(R.samples.l) } : null };
  }
  function finishUi(T) {
    T.over = true; running = false; clearInterval(T.watchdog); window.removeEventListener('offline', onOffline);
    $('#sp-start').hidden = false; $('#sp-cancel').hidden = true;
    $('#sp-start').setAttribute('aria-label', 'Test again');
  }
  function fail(T, code, text) {
    if (T.over) return;
    try { if (T.engine) T.engine.pause(); } catch (e) { /* ignore */ }
    finishUi(T);
    STAGES.forEach(function (s) { var li = $('#sp-stages li[data-stage="' + s + '"]'); if (li && li.classList.contains('active')) stage(s, 'fail', null, 'failed'); });
    resetTiles(); setGauge('idle', null, 'Test failed'); $('#sp-big').textContent = '–'; $('#sp-unit').textContent = '';
    msg('err', text, h('div', { style: 'margin-top:8px' }, h('button', { type: 'button', class: 'sp-iconbtn', onclick: start }, 'Try again')));
    say('The speed test failed. ' + text);
    var report = function () { if (T.id) api('finish', { id: T.id, key: T.key, data: { status: 'failed', error_code: code, error_detail: ((T.failKind ? '[' + T.failKind + '] ' : '') + text).slice(0, 200), server_id: T.server && T.server.id } }).catch(function () { /* ignore */ }); };
    (T.beginP || Promise.resolve()).then(report, report);
    if (!T.beginP && code === 'server_unreachable') {      // record the failure for server health statistics
      api('begin', { key: T.key, data_saver: T.saver, server_id: servers[0].id, browser: browserName(), device: deviceType() })
        .then(function (r) { T.id = r.id; report(); }).catch(function () { /* ignore */ });
    }
    T.done();
  }
  function cancel() {
    var T = test; if (!T || T.over) return;
    T.cancelled = true;
    try { if (T.engine) T.engine.pause(); } catch (e) { /* ignore */ }
    finishUi(T);
    STAGES.forEach(function (s) { var li = $('#sp-stages li[data-stage="' + s + '"]'); if (li && li.classList.contains('active')) stage(s, 'skip', null, 'cancelled'); });
    resetTiles(); setGauge('idle', null, 'Cancelled'); $('#sp-big').textContent = '–'; $('#sp-unit').textContent = '';
    msg('info', 'Test cancelled. No results were recorded for this test.');
    say('Speed test cancelled.');
    var report = function () { if (T.id) api('finish', { id: T.id, key: T.key, data: { status: 'cancelled' } }).catch(function () { /* ignore */ }); };
    (T.beginP || Promise.resolve()).then(report, report);
    T.done();
  }
  $('#sp-start').addEventListener('click', start);
  $('#sp-cancel').addEventListener('click', cancel);

  // ------------------------------------------------------------------ results view
  function kv(k, v, s) { return h('div', { class: 'sp-kv' }, h('div', { class: 'k', text: k }), h('div', { class: 'v', text: v }), s ? h('div', { class: 's', text: s }) : null); }
  function flagImg(cc) { return cc && /^[A-Za-z]{2}$/.test(cc) ? h('img', { class: 'sp-flag', src: 'https://flagcdn.com/w40/' + cc.toLowerCase() + '.png', alt: C.flagEmoji(cc) + ' ' + cc.toUpperCase(), width: 22, height: 16, loading: 'lazy' }) : null; }
  function dl(rows) { var d = h('dl', { class: 'sp-dl' }); rows.forEach(function (r) { if (!r) return; d.appendChild(h('dt', { text: r[0] })); d.appendChild(h('dd', null, r[1] == null || r[1] === '' ? 'Unavailable' : r[1])); }); return d; }

  function renderResults(R, shared) {
    var box = clear($('#sp-results')); box.hidden = false; if (!shared && !R.counted && (R.counted = true)) document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: (R.download_bps / 1e6).toFixed(1) + ' Mbps download, ' + (R.upload_bps / 1e6).toFixed(1) + ' Mbps upload', el: box } }));
    var o = R.overall || C.overall(R, cfg), cls = R.classification || C.classify(R.download_bps, cfg), srv = R.server || {}, n = R.net || {};
    var th = cfg.thresholds;
    var clsText = cls ? cls.label + (cls.key === 'low' ? ' (below ' + th.medium_from_mbps + ' Mbps)' : cls.key === 'medium' ? ' (' + th.medium_from_mbps + '–' + th.fast_from_mbps + ' Mbps)' : ' (' + th.fast_from_mbps + ' Mbps and above)') : 'Unavailable';
    var actions = shared
      ? h('div', { class: 'sp-actions' }, h('a', { class: 'btn btn-primary', href: 'speed-test' }, 'Test my own connection'))
      : h('div', { class: 'sp-actions' },
          h('button', { type: 'button', class: 'btn btn-primary', onclick: function () { window.scrollTo({ top: app.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' }); start(); } }, 'Run again'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: function () { pdfReport(R, this); } }, 'Download PDF'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: function () { copyResults(R); } }, 'Copy results'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: function () { imageReport(R); } }, 'Download image'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: function () { var s = $('#sp-share'); if (s) { s.scrollIntoView({ behavior: 'smooth', block: 'center' }); var b = s.querySelector('button'); if (b) b.focus(); } } }, 'Share'));
    box.appendChild(h('div', { class: 'sp-res-head' },
      h('div', null,
        h('h2', null, shared ? 'Shared speed test result ' : 'Your connection: ', h('span', { class: 'sp-badge ' + o.color, text: o.label })),
        h('p', { style: 'margin:.4rem 0 0' }, o.text),
        h('div', { class: 'sp-ladder', 'aria-label': 'Video qualities this connection can stream' },
          h('b', { text: 'Can it stream? ' }), C.ladder(R, cfg).map(function (q) { return h('span', { class: 'sp-pill ' + q.status, 'data-q': q.key, title: q.status_label }, (q.status === 'green' ? '✓ ' : q.status === 'yellow' ? '~ ' : '✗ ') + q.label); }),
          h('span', { class: 'sp-ladder-s', text: C.ladderSentence(R, cfg) })),
        h('p', { class: 'sp-meta' }, 'SocialTush speed category: ', h('span', { class: 'sp-pill ' + (cls ? cls.color : 'info'), 'data-cls': cls ? cls.key : 'none', text: clsText }), ' (SocialTush performance categories, not official ISP classifications)'),
        h('p', { class: 'sp-meta' }, [R.ref ? 'Test reference ' + R.ref : 'Not saved', fmtDate(R.finished_at || R.started_at), srv.name ? 'Server ' + srv.name + (srv.city ? ', ' + srv.city : '') : null].filter(Boolean).join(' · '))),
      actions));
    var g = h('div', { class: 'sp-grid' });
    g.appendChild(kv('Download', C.formatSpeed(R.download_bps).text, cls ? cls.label : null));
    g.appendChild(kv('Upload', C.formatSpeed(R.upload_bps).text));
    g.appendChild(kv('Ping (idle)', C.formatMs(R.latency_ms), farNote(R, R.latency_ms)));
    g.appendChild(kv('Jitter', C.formatMs(R.jitter_ms), farNote(R, R.jitter_ms)));
    g.appendChild(kv('Latency during download', C.formatMs(R.loaded_down_ms), farNote(R, R.loaded_down_ms)));
    g.appendChild(kv('Latency during upload', C.formatMs(R.loaded_up_ms), farNote(R, R.loaded_up_ms)));
    g.appendChild(kv('Packet loss', C.formatLoss(R.packet_loss), R.packet_loss == null ? 'Not measurable here' : null));
    if (R.bytes_down != null) g.appendChild(kv('Data used', C.formatBytes((R.bytes_down || 0) + (R.bytes_up || 0)), (R.data_saver ? 'Data saver on · ' : '') + Math.round((R.duration_ms || 0) / 1000) + ' s test'));
    box.firstChild.firstChild.appendChild(g);
    if (!shared && R.saveError) box.appendChild(h('p', { class: 'sp-hint' }, 'Your results are shown above but could not be saved (' + R.saveError + '), so sharing and history are not available for this test.'));

    // what can you watch
    var cards = C.useCases(R, cfg);
    box.appendChild(h('div', { class: 'sp-sec' }, h('h2', null, 'What can you do with this internet?'),
      h('p', { class: 'lead2' }, (C.remotePing(R) ? 'Calculated from your measured speed.' : 'Calculated from your measured speed, ping, jitter and latency under load.') + ' These are planning estimates, not guarantees: streaming platforms use different bitrates and other devices share your connection.'),
      h('div', { class: 'sp-cards' }, cards.map(function (c) {
        return h('div', { class: 'sp-card ' + c.status, 'data-card': c.key }, h('h3', null, c.title, h('span', { class: 'sp-pill ' + c.status, text: c.status_label })),
          h('div', { class: 'rec', text: 'Recommended: ' + c.recommended }), h('p', { text: c.text }));
      }))));
    // devices
    var dv = C.devices(R.download_bps, cfg);
    if (dv) box.appendChild(h('div', { class: 'sp-sec' }, h('h2', null, 'How many devices can stream at once?'),
      h('p', { class: 'lead2' }, dv.sentence + ' This is an estimate, not a guaranteed number: we count only ' + dv.headroom_pct + '% of your measured download speed (' + C.formatSpeed(dv.usable_mbps * 1e6).text + ') to leave room for other activity and network overhead.'),
      h('div', { class: 'sp-devices' }, ['p480', 'p720', 'p1080', 'p1440', 'p4k', 'p8k'].map(function (k) {
        var s = dv.streams[k]; return h('div', { class: 'sp-dev', 'data-dev': k }, h('div', { class: 'n', text: String(s.count) }), h('div', { class: 'l', text: s.label }), h('div', { class: 's', text: 'at ' + s.per_stream_mbps + ' Mbps each' }));
      }))));
    // stability
    var st = C.stability(R, cfg);
    box.appendChild(h('div', { class: 'sp-sec' }, h('h2', null, 'Connection stability'),
      h('ul', { class: 'sp-msgs' }, st.messages.map(function (m) { return h('li', { class: m.level, text: m.text }); }))));
    // provider / location / server
    var ipText = shared ? null : (n.ip ? n.ip : null);
    var connText = [n.connType, R.conn && R.conn.type ? 'browser reports ' + R.conn.type : null].filter(Boolean).join(' · ') || null;
    var vpnText = n.vpn === true ? (n.vpnLabel || 'VPN or proxy detected') : n.vpn === false ? 'No VPN or proxy detected' : null;
    var provPanel = h('div', { class: 'sp-panel no-save' }, h('h3', null, 'Internet provider'),
      shared && !R.share_isp ? h('p', { class: 'sp-hint', text: 'The person who shared this result chose not to include their provider.' }) :
      dl([['Provider (ISP)', providerName(n) || 'Provider unavailable'], ['Organisation', n.org], ['Network (ASN)', n.asn],
        shared ? null : ['Public IP address', ipText], shared ? null : ['IP version', n.version], shared ? null : ['Connection type', connText], shared ? null : ['VPN / proxy', vpnText]]));
    var locRows = [['Country', n.country || n.countryCode ? h('span', null, flagImg(n.countryCode), (n.country || '') + (n.countryCode ? ' (' + n.countryCode.toUpperCase() + ')' : '')) : null], ['Region / county', n.region], ['City or area', n.city]];
    if (!shared) locRows.push(['Time zone', n.timezone ? n.timezone + (Intl.DateTimeFormat().resolvedOptions().timeZone && Intl.DateTimeFormat().resolvedOptions().timeZone !== n.timezone ? ' (device: ' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')' : '') : null]);
    if (deviceLoc && !shared) locRows.push(['Device location', (deviceLoc.place || deviceLoc.lat.toFixed(3) + ', ' + deviceLoc.lon.toFixed(3)) + ' (±' + Math.round(deviceLoc.acc) + ' m, with your permission, not stored)']);
    var locPanel = h('div', { class: 'sp-panel no-save' }, h('h3', null, 'Approximate location'),
      shared && !R.share_location ? h('p', { class: 'sp-hint', text: 'The person who shared this result chose not to include their location.' }) :
      h('div', null, dl(locRows), h('p', { class: 'sp-hint', text: 'Estimated from the IP address, usually to city level. It is not your street address.' }),
        shared || deviceLoc || !navigator.geolocation ? null : h('button', { type: 'button', class: 'btn btn-ghost', style: 'padding:.45rem .9rem;font-size:.85rem;margin-top:6px', onclick: function () { askDeviceLocation(R, this); } }, 'Use my device location (optional)')));
    var dist = srv.distance && srv.distance.km != null ? '≈ ' + (srv.distance.km < 10 ? srv.distance.km.toFixed(1) : Math.round(srv.distance.km)) + ' km (based on ' + srv.distance.basis + ')' : (R.distance_km != null ? '≈ ' + Math.round(R.distance_km) + ' km (approximate)' : null);
    var srvPanel = h('div', { class: 'sp-panel' }, h('h3', null, 'Test server'),
      dl([['Server', srv.name || R.server_name], ['Location', srv.city || R.server_city], ['Country', (srv.country || R.server_country) ? h('span', null, flagImg(srv.country || R.server_country), srv.country || R.server_country) : null],
        ['Distance', dist], shared ? null : ['Selection method', srv.method], ['Test started', fmtDate(R.started_at || R.created_at)], ['Test completed', fmtDate(R.finished_at)],
        ['Engine', C.remotePing(R) ? 'SocialTush backup test' : 'Cloudflare speedtest 1.17 (open source)']]));
    box.appendChild(h('div', { class: 'sp-sec' }, h('h2', null, 'Network, location and server'), h('div', { class: 'sp-two' }, provPanel, locPanel, srvPanel)));
    // diagnostics
    var diag = C.diagnostics(R, cfg, { vpn: n.vpn === true });
    box.appendChild(h('div', { class: 'sp-sec' }, h('h2', null, 'Recommendations'),
      h('div', { class: 'sp-cards' }, diag.map(function (d) { return h('div', { class: 'sp-card ' + d.level }, h('h3', { text: d.title }), h('ul', null, d.tips.map(function (t) { return h('li', { text: t }); }))); }))));
    // share + history hint
    if (!shared) {
      var s = session();
      box.appendChild(h('div', { class: 'sp-sec', id: 'sp-share' }, h('h2', null, 'Share your result'),
        R.id && !R.saveError ? h('div', { class: 'sp-panel' },
          h('p', { style: 'margin:0 0 10px', text: 'Create a link to this result. The link never shows your IP address. Choose what else to include:' }),
          h('div', { class: 'sp-share' },
            h('label', null, h('input', { type: 'checkbox', id: 'sp-sh-isp' }), 'Include my internet provider'),
            h('label', null, h('input', { type: 'checkbox', id: 'sp-sh-loc' }), 'Include my approximate location (city)'),
            h('button', { type: 'button', class: 'btn btn-primary', style: 'padding:.55rem 1rem;font-size:.88rem', onclick: function () { shareResult(R, this); } }, 'Create share link')),
          h('div', { id: 'sp-sh-out' }))
          : h('p', { class: 'sp-hint', text: 'Sharing is available once a result has been saved.' }),
        s ? (R.savedToHistory ? h('p', { class: 'sp-hint', text: 'Saved to your test history (' + (s.email || 'your account') + ').' }) : null)
          : h('p', { class: 'sp-hint' }, h('a', { href: 'login?next=speed-test' }, 'Log in'), ' or ', h('a', { href: 'signup' }, 'create a free account'), ' to keep a history of your tests and compare them over time.')));
    }
    chart.load(R.samples);
  }

  function askDeviceLocation(R, btn) {
    btn.disabled = true; btn.textContent = 'Waiting for permission…';
    navigator.geolocation.getCurrentPosition(function (p) {
      deviceLoc = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
      var finish = function () { if (R.server) R.server.distance = distanceInfo(R.server); renderResults(R, false); };
      withTimeout(fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + deviceLoc.lat + '&longitude=' + deviceLoc.lon + '&localityLanguage=en').then(function (r) { return r.json(); }), 6000)
        .then(function (j) { deviceLoc.place = [j.locality, j.city !== j.locality ? j.city : null, j.principalSubdivision, j.countryName].filter(Boolean).join(', ') || null; }, function () { /* coordinates only */ })
        .then(finish);
    }, function () { btn.disabled = false; btn.textContent = 'Location permission was not given'; }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  }

  function shareResult(R, btn) {
    btn.disabled = true;
    api('share', { id: R.id, key: R.key, isp: $('#sp-sh-isp').checked, location: $('#sp-sh-loc').checked }).then(function (r) {
      btn.disabled = false; btn.textContent = 'Update share link';
      var url = location.origin + location.pathname.replace(/\/speed-test\/?(index\.html)?$/, '/speed-test').replace(/\.html$/, '') + '?r=' + r.token;
      var input = h('input', { type: 'text', readonly: true, value: url, 'aria-label': 'Share link' });
      var out = clear($('#sp-sh-out'));
      out.appendChild(h('div', { class: 'sp-linkrow' }, input,
        h('button', { type: 'button', class: 'btn btn-ghost', style: 'padding:.5rem .9rem', onclick: function () { copyText(url).then(function () { toast('Link copied'); }); } }, 'Copy link'),
        navigator.share ? h('button', { type: 'button', class: 'btn btn-ghost', style: 'padding:.5rem .9rem', onclick: function () { navigator.share({ title: 'My internet speed test', text: summaryLine(R), url: url }).catch(function () { /* dismissed */ }); } }, 'Share…') : null));
      out.appendChild(h('p', { class: 'sp-hint', text: 'Shows: speeds, ping, jitter, streaming guidance' + (r.share_isp ? ', provider' : '') + (r.share_location ? ', approximate city' : '') + '. Never your IP address.' }));
    }, function (e) { btn.disabled = false; toast(e.message); });
  }

  function summaryLine(R) { return 'Download ' + C.formatSpeed(R.download_bps).text + ', upload ' + C.formatSpeed(R.upload_bps).text + (C.remotePing(R) ? '' : ', ping ' + C.formatMs(R.latency_ms)) + ' (SocialTush speed test)'; }
  function textReport(R) {
    var n = R.net || {}, s = R.server || {}, o = R.overall || C.overall(R, cfg), dv = C.devices(R.download_bps, cfg);
    return ['SocialTush Internet Speed Test' + (R.ref ? ' – ' + R.ref : ''), fmtDate(R.finished_at), '',
      'Download: ' + C.formatSpeed(R.download_bps).text, 'Upload: ' + C.formatSpeed(R.upload_bps).text, pingName(R, 'Ping (idle)') + ': ' + C.formatMs(R.latency_ms),
      pingName(R, 'Jitter') + ': ' + C.formatMs(R.jitter_ms), pingName(R, 'Latency during download') + ': ' + C.formatMs(R.loaded_down_ms), pingName(R, 'Latency during upload') + ': ' + C.formatMs(R.loaded_up_ms),
      'Packet loss: ' + C.formatLoss(R.packet_loss), 'Connection quality: ' + o.label + ' – ' + o.text,
      'SocialTush category: ' + (C.classify(R.download_bps, cfg) || { label: '–' }).label + ' (not an official ISP classification)',
      'Can it stream? ' + C.ladder(R, cfg).map(function (q) { return q.label + ' ' + (q.status === 'green' ? 'yes' : q.status === 'yellow' ? 'borderline' : 'no'); }).join(', '),
      dv ? dv.sentence : '', 'Provider: ' + (providerName(n) || 'Provider unavailable') + (n.asn ? ' (' + n.asn + ')' : ''),
      'Approximate location: ' + ([n.city, n.region, n.country].filter(Boolean).join(', ') || 'Unavailable'),
      'Server: ' + (s.name || 'Unavailable') + (s.city ? ', ' + s.city : ''), 'https://socialtush.com/speed-test'].filter(function (x) { return x !== ''; }).join('\n');
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    return new Promise(function (res) { var ta = h('textarea', { style: 'position:fixed;left:-9999px' }); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { /* ignore */ } ta.remove(); res(); });
  }
  function copyResults(R) { copyText(textReport(R)).then(function () { toast('Results copied to the clipboard'); }, function () { toast('Copy failed'); }); }

  // results image (1200x630 PNG), drawn from the measured values
  function imageReport(R) {
    var c = document.createElement('canvas'); c.width = 1200; c.height = 630; var x = c.getContext('2d');
    var gr = x.createLinearGradient(0, 0, 1200, 630); gr.addColorStop(0, '#071a1a'); gr.addColorStop(1, '#0f3a37'); x.fillStyle = gr; x.fillRect(0, 0, 1200, 630);
    var o = R.overall || C.overall(R, cfg), col = { green: '#25c281', yellow: '#f5c22b', red: '#ef5350' };
    x.fillStyle = '#2fd1c5'; x.font = '800 34px system-ui, sans-serif'; x.fillText('SocialTush', 60, 80);
    x.fillStyle = '#93b3ad'; x.font = '600 24px system-ui, sans-serif'; x.fillText('Internet Speed Test', 250, 80);
    x.textAlign = 'right'; x.fillText(new Date(R.finished_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) + (R.ref ? '  ·  ' + R.ref : ''), 1140, 80); x.textAlign = 'left';
    function metric(label, val, unit, cx, cy, color) {
      x.fillStyle = '#93b3ad'; x.font = '700 22px system-ui, sans-serif'; x.fillText(label.toUpperCase(), cx, cy);
      x.fillStyle = color || '#eaf6f3'; x.font = '800 92px system-ui, sans-serif'; x.fillText(val, cx, cy + 96);
      var w = x.measureText(val).width; x.fillStyle = '#93b3ad'; x.font = '700 30px system-ui, sans-serif'; x.fillText(unit, cx + w + 12, cy + 96);
    }
    var d = C.formatSpeed(R.download_bps), u = C.formatSpeed(R.upload_bps);
    metric('Download', d.digits || '–', d.unit, 60, 180, '#2fd1c5'); metric('Upload', u.digits || '–', u.unit, 640, 180, '#9b8cff');
    function small(label, val, cx) { x.fillStyle = '#93b3ad'; x.font = '700 20px system-ui, sans-serif'; x.fillText(label.toUpperCase(), cx, 380); x.fillStyle = '#eaf6f3'; x.font = '800 44px system-ui, sans-serif'; x.fillText(val, cx, 430); }
    small('Ping', C.remotePing(R) ? 'Not rated' : C.formatMs(R.latency_ms), 60); small('Jitter', C.remotePing(R) ? 'Not rated' : C.formatMs(R.jitter_ms), 330); small('Loaded latency', C.remotePing(R) ? 'Not rated' : C.formatMs(C.grades(R, cfg).loaded_ms), 600); small('Packet loss', C.formatLoss(R.packet_loss), 920);
    x.fillStyle = col[o.color]; x.beginPath(); x.roundRect ? x.roundRect(60, 480, 300, 56, 28) : x.rect(60, 480, 300, 56); x.fill();
    x.fillStyle = '#052523'; x.font = '800 26px system-ui, sans-serif'; x.textAlign = 'center'; x.fillText('Quality: ' + o.label, 210, 517); x.textAlign = 'left';
    var dv = C.devices(R.download_bps, cfg); x.fillStyle = '#eaf6f3'; x.font = '600 22px system-ui, sans-serif';
    var lad = C.ladder(R, cfg).filter(function (q) { return q.status === 'green'; }); x.fillText((lad.length ? 'Streams up to ' + lad[lad.length - 1].label : 'Below 480p streaming') + (dv && dv.streams.p1080.count ? '  ·  ≈ ' + dv.streams.p1080.count + ' Full HD streams at once' : ''), 390, 517);
    var n = R.net || {}, srv = R.server || {};
    x.fillStyle = '#93b3ad'; x.font = '500 20px system-ui, sans-serif';
    x.fillText([providerName(n), srv.name ? 'Server: ' + srv.name + (srv.city ? ', ' + srv.city : '') : null].filter(Boolean).join('   ·   ').slice(0, 110), 60, 590);
    x.textAlign = 'right'; x.fillText('socialtush.com/speed-test', 1140, 590);
    c.toBlob(function (b) { download(b, 'SocialTush-speed-test-' + (R.ref || 'result') + '.png'); toast('Image downloaded'); }, 'image/png');
  }
  function download(blob, name) { var a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  // PDF report: pdf-lib is loaded only when the button is pressed
  function loadPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    return new Promise(function (res, rej) { var s = h('script', { src: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js', crossorigin: 'anonymous' }); s.onload = function () { res(window.PDFLib); }; s.onerror = function () { rej(new Error('PDF library could not be loaded')); }; document.head.appendChild(s); });
  }
  function pdfReport(R, btn) {
    btn.disabled = true; var old = btn.textContent; btn.textContent = 'Preparing PDF…';
    loadPdfLib().then(function (L) { return buildPdf(L, R); }).then(function (bytes) {
      download(new Blob([bytes], { type: 'application/pdf' }), 'SocialTush-speed-test-' + (R.ref || 'result') + '.pdf'); toast('PDF downloaded');
    }).catch(function (e) { toast(e.message || 'PDF failed'); }).then(function () { btn.disabled = false; btn.textContent = old; });
  }
  function ansi(s) { return String(s == null ? '' : s).replace(/[≈]/g, '~').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/±/g, '+/-').replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF]/g, ''); }
  function buildPdf(L, R) {
    return L.PDFDocument.create().then(function (doc) {
      return Promise.all([doc.embedFont(L.StandardFonts.Helvetica), doc.embedFont(L.StandardFonts.HelveticaBold)]).then(function (f) {
        var F = f[0], B = f[1], rgb = L.rgb, W = 595.28, H = 841.89, page = doc.addPage([W, H]), y = H;
        var teal = rgb(0.043, 0.498, 0.486), ink = rgb(0.08, 0.13, 0.12), muted = rgb(0.4, 0.47, 0.46), col = { green: rgb(0.1, 0.6, 0.36), yellow: rgb(0.75, 0.56, 0), red: rgb(0.76, 0.2, 0.17), info: muted };
        function newPage() { page = doc.addPage([W, H]); y = H - 50; }
        function need(hh) { if (y - hh < 50) newPage(); }
        function text(t, x, size, font, color) { page.drawText(ansi(t), { x: x, y: y, size: size, font: font || F, color: color || ink }); }
        function wrap(t, x, size, font, maxW, color) {
          var words = ansi(t).split(/\s+/), line = '', fnt = font || F;
          words.forEach(function (w) { var tt = line ? line + ' ' + w : w; if (fnt.widthOfTextAtSize(tt, size) > maxW && line) { need(size + 4); text(line, x, size, fnt, color); y -= size + 4; line = w; } else line = tt; });
          if (line) { need(size + 4); text(line, x, size, fnt, color); y -= size + 4; }
        }
        function heading(t) { need(34); y -= 14; text(t, 40, 13, B, teal); y -= 16; }
        page.drawRectangle({ x: 0, y: H - 70, width: W, height: 70, color: rgb(0.027, 0.10, 0.10) });
        y = H - 42; text('SocialTush', 40, 20, B, rgb(0.18, 0.82, 0.77)); text('Internet Speed Test report', 160, 14, F, rgb(0.85, 0.93, 0.91));
        y = H - 60; text((R.ref || 'Unsaved test') + '  |  ' + fmtDate(R.finished_at), 160, 9, F, rgb(0.6, 0.72, 0.7));
        y = H - 100;
        var o = R.overall || C.overall(R, cfg), cls = C.classify(R.download_bps, cfg);
        text('Connection quality: ' + o.label, 40, 16, B, col[o.color]); y -= 18; wrap(o.text, 40, 10, F, W - 80, ink);
        y -= 2; wrap('SocialTush category: ' + (cls ? cls.label : '-') + ' (SocialTush performance categories, not official ISP classifications)', 40, 9, F, W - 80, muted);
        heading('Measurements');
        [['Download', C.formatSpeed(R.download_bps).text], ['Upload', C.formatSpeed(R.upload_bps).text], [C.remotePing(R) ? 'Ping (backup server)' : 'Ping (idle)', C.formatMs(R.latency_ms)], [C.remotePing(R) ? 'Jitter (backup server)' : 'Jitter', C.formatMs(R.jitter_ms)],
          ['Latency during download', C.formatMs(R.loaded_down_ms)], ['Latency during upload', C.formatMs(R.loaded_up_ms)], ['Packet loss', C.formatLoss(R.packet_loss)],
          ['Data used', C.formatBytes((R.bytes_down || 0) + (R.bytes_up || 0)) + (R.data_saver ? ' (data saver)' : '')]].forEach(function (r, i) {
          var cx = i % 2 ? 310 : 40; if (i % 2 === 0) need(16);
          text(r[0], cx, 10, F, muted); text(r[1], cx + 140, 10, B, ink); if (i % 2) y -= 16;
        });
        heading('What can you do with this internet?');
        C.useCases(R, cfg).forEach(function (c) {
          need(30); page.drawCircle({ x: 45, y: y + 3.5, size: 3.5, color: col[c.status] });
          text(c.title, 55, 10, B); text(c.status_label, 210, 10, B, col[c.status]); text('Recommended: ' + c.recommended, 290, 8.5, F, muted); y -= 13;
          wrap(c.text, 55, 8.5, F, W - 100, ink); y -= 3;
        });
        var dv = C.devices(R.download_bps, cfg);
        heading('Can it stream?');
        wrap(C.ladder(R, cfg).map(function (q) { return q.label + ': ' + q.status_label; }).join('   |   '), 40, 9.5, F, W - 80); wrap(C.ladderSentence(R, cfg), 40, 9.5, F, W - 80, muted);
        heading('Simultaneous streams (estimate)');
        wrap(dv.sentence + ' Based on ' + dv.headroom_pct + '% of the measured download. 480p: ' + dv.streams.p480.count + ', 720p: ' + dv.streams.p720.count + ', 1080p: ' + dv.streams.p1080.count + ', 1440p: ' + dv.streams.p1440.count + ', 4K: ' + dv.streams.p4k.count + ', 8K: ' + dv.streams.p8k.count + '. Not a guaranteed number.', 40, 9.5, F, W - 80);
        heading('Connection stability');
        C.stability(R, cfg).messages.forEach(function (m) { wrap('- ' + m.text, 40, 9.5, F, W - 80, m.level === 'red' ? col.red : ink); });
        var n = R.net || {}, s = R.server || {};
        heading('Network, location and server');
        [['Provider (ISP)', providerName(n) || 'Provider unavailable'], ['Network (ASN)', n.asn || 'Unavailable'], ['IP version', n.version || 'Unavailable'],
          ['Approximate location', [n.city, n.region, n.country].filter(Boolean).join(', ') || 'Unavailable'], ['Test server', (s.name || '-') + (s.city ? ', ' + s.city : '') + (s.country ? ' (' + s.country + ')' : '')],
          ['Distance', s.distance && s.distance.km != null ? '~' + Math.round(s.distance.km) + ' km (approximate)' : 'Unavailable'], ['Started / completed', fmtDate(R.started_at) + ' / ' + fmtDate(R.finished_at)]]
          .forEach(function (r) { need(14); text(r[0], 40, 9.5, F, muted); wrap(r[1], 170, 9.5, B, W - 210); });
        heading('Recommendations');
        C.diagnostics(R, cfg, { vpn: n.vpn === true }).forEach(function (d) { need(20); text(d.title, 40, 10, B, col[d.level] || ink); y -= 13; d.tips.forEach(function (t) { wrap('- ' + t, 48, 9, F, W - 96); }); y -= 2; });
        need(40); y -= 10;
        wrap('Measured in your browser with the open-source Cloudflare speedtest engine against the Cloudflare global network. Results vary with Wi-Fi, other devices, time of day and routing. Streaming figures are planning estimates, not guarantees. IP-based location is approximate. https://socialtush.com/speed-test', 40, 8, F, W - 80, muted);
        return doc.save();
      });
    });
  }

  // ------------------------------------------------------------------ history (registered clients)
  function renderHistory() {
    var box = $('#sp-history'), s = session();
    if (!s) { box.hidden = true; return; }
    api('history').then(function (rows) {
      clear(box); box.hidden = false;
      box.appendChild(h('h2', { style: 'font-size:1.35rem;margin:0 0 6px' }, 'Your test history'));
      if (!rows.length) { box.appendChild(h('p', { class: 'sp-hint', text: 'Tests you run while logged in are saved here so you can compare them. Nothing saved yet.' })); return; }
      var last = rows.slice(0, 10), avg = function (k) { var xs = last.map(function (r) { return r[k]; }).filter(function (v) { return v != null; }); return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : null; };
      var aD = avg('download_bps'), aU = avg('upload_bps'), aL = avg('latency_ms'), latest = rows[0];
      var pct = function (v, a) { if (v == null || !a) return ''; var p = Math.round((v - a) / a * 100); return (p >= 0 ? '+' : '') + p + '%'; };
      box.appendChild(h('div', { class: 'sp-grid', style: 'margin:8px 0 14px' },
        kv('Average download', C.formatSpeed(aD).text, 'last ' + last.length + ' tests · latest ' + pct(latest.download_bps, aD)),
        kv('Average upload', C.formatSpeed(aU).text, 'latest ' + pct(latest.upload_bps, aU)),
        kv('Average ping', C.formatMs(aL), 'latest ' + C.formatMs(latest.latency_ms)),
        kv('Best download', C.formatSpeed(Math.max.apply(null, rows.map(function (r) { return r.download_bps || 0; }))).text, rows.length + ' saved tests')));
      var tb = h('tbody');
      rows.forEach(function (r, i) {
        var prev = rows[i + 1], changed = prev && r.isp && prev.isp && r.isp !== prev.isp;
        tb.appendChild(h('tr', { 'data-id': r.id }, h('td', { text: fmtDate(r.created_at) }), h('td', { class: 'num', text: C.formatSpeed(r.download_bps).text }), h('td', { class: 'num', text: C.formatSpeed(r.upload_bps).text }),
          h('td', { class: 'num', text: C.formatMs(r.latency_ms) }), h('td', { class: 'num', text: C.formatMs(r.jitter_ms) }),
          h('td', null, r.isp || 'Provider unavailable', changed ? h('span', { class: 'sp-pill yellow', style: 'margin-left:6px', text: 'provider changed' }) : null),
          h('td', null, r.classification ? h('span', { class: 'sp-pill ' + ({ low: 'red', medium: 'yellow', fast: 'green' })[r.classification], text: r.classification }) : '–'),
          h('td', null, h('button', { type: 'button', class: 'sp-linkbtn', onclick: function () { delHistory(r.id, this); } }, 'Delete'))));
      });
      box.appendChild(h('div', { class: 'sp-histwrap' }, h('table', { class: 'sp-hist' }, h('thead', null, h('tr', null, ['Date', 'Download', 'Upload', 'Ping', 'Jitter', 'Provider', 'Category', ''].map(function (t, i) { return h('th', { class: i >= 1 && i <= 4 ? 'num' : null, text: t }); }))), tb)));
      box.appendChild(h('p', { class: 'sp-hint' }, 'History is private to your account. ', h('button', { type: 'button', class: 'sp-linkbtn', onclick: function () { delHistory(null, this); } }, 'Delete all my history')));
    }, function () { box.hidden = true; });
  }
  function delHistory(id, btn) {
    if (btn.getAttribute('data-confirm') !== '1') { btn.setAttribute('data-confirm', '1'); btn.textContent = id ? 'Click again to delete' : 'Click again to delete everything'; setTimeout(function () { btn.removeAttribute('data-confirm'); btn.textContent = id ? 'Delete' : 'Delete all my history'; }, 4000); return; }
    api('history.delete', { id: id }).then(function (r) { toast(r.deleted + ' test' + (r.deleted === 1 ? '' : 's') + ' deleted'); renderHistory(); }, function (e) { toast(e.message); });
  }

  // ------------------------------------------------------------------ shared result view
  function showShared(token) {
    msg('info', 'Loading shared result…');
    api('shared', { token: token }).then(function (r) {
      msg();
      var R = Object.assign({}, r, { net: { isp: r.isp, asn: r.asn, country: r.country, countryCode: r.country_code, region: r.region, city: r.city },
        server: { name: r.server_name, city: r.server_city, country: r.server_country }, started_at: r.created_at });
      R.overall = C.overall(R, cfg);
      setGauge('dl', R.download_bps, 'Download (shared)');
      speedTile('t-down', R.download_bps, 'shared result'); speedTile('t-up', R.upload_bps, '\u00a0'); msTile('t-ping', R.latency_ms, farNote(R, R.latency_ms) || '\u00a0'); msTile('t-jit', R.jitter_ms, farNote(R, R.jitter_ms) || '\u00a0');
      msTile('t-ld', R.loaded_down_ms, '\u00a0'); msTile('t-lu', R.loaded_up_ms, '\u00a0'); tile('t-loss', C.formatLoss(R.packet_loss), null, R.packet_loss == null ? 'Not measured' : '');
      renderResults(R, true); verdict(R);
      document.title = 'Shared speed test ' + r.ref + ' | SocialTush';
    }, function (e) { msg('err', e.status === 404 ? 'This shared result was not found. It may have been deleted or the link is incomplete.' : 'The shared result could not be loaded: ' + e.message); });
  }

  // ------------------------------------------------------------------ boot
  setTheme(savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  resetTiles(); resetStages(); drawGauge(); chart.draw();
  net = { source: 'pending' }; showProvider();
  if (session()) {
    var hb = h('label', { class: 'sp-switch', title: 'Save this test to your private history' }, h('input', { type: 'checkbox', id: 'sp-save-hist', checked: true }), h('span', null, 'Save to history'));
    $('.sp-tools').insertBefore(hb, $('.sp-tools').firstChild);
  }
  var cfgP = api('config').then(function (c) {
    cfg = C.config(c); configLoaded = true; packetLossAvailable = !!c.packet_loss;
    if (!(LOCAL && QS.get('sp_server')) && Array.isArray(c.servers) && c.servers.length) servers = c.servers;
    drawGauge();
  }, function () { /* the built-in settings are used */ });
  loadNetwork();
  var shareTok = QS.get('r');
  if (shareTok && /^[A-Za-z0-9]{12}$/.test(shareTok)) cfgP.then(function () { showShared(shareTok); });
  renderHistory();

  // test hooks for the automated validation suite (read-only)
  window.STSpeedTestPage = { state: function () { return { running: running, started: testsStarted, last: lastResult, estimate: test && test.estimate, plan: test && test.plan && { down: test.plan.downCount, up: test.plan.upCount }, gauge: { pos: gauge.pos, target: gauge.target, value: gauge.value, mode: gauge.mode }, cfg: cfg, servers: servers, configLoaded: configLoaded, chart: { d: chart.d.length, u: chart.u.length, l: chart.l.length } }; } };
})();

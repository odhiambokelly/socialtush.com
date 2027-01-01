/* SocialTush Internet Speed Test: calculation library.
 * Pure functions only (no network, no DOM). Used by the page (window.STSpeedCore),
 * the admin section and the automated tests (Node: require()).
 *
 * Conventions
 *  - Speeds come from the engine in bits per second (bps). 1 Mbps = 1,000,000 bps, 1 Gbps = 1,000 Mbps
 *    (decimal units, as used by ISPs and every major speed test).
 *  - Latency and jitter are milliseconds. Packet loss is a ratio 0..1 from the engine, shown as %.
 *  - A value that was not measured is null and is shown as "Unavailable", never as 0.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.STSpeedCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------------ default configuration
  // Superadmin can change these in Control Centre > Speed test (stored in platform_settings.speedtest_config).
  var DEFAULTS = {
    thresholds: { medium_from_mbps: 5, fast_from_mbps: 25 },      // LOW < 5 <= MEDIUM < 25 <= FAST
    latency: { good_ms: 50, fair_ms: 100 },                         // idle latency (ping)
    jitter: { good_ms: 10, fair_ms: 30 },
    loss: { good_pct: 0.5, fair_pct: 2 },
    bloat: { good_ms: 30, fair_ms: 100 },                           // increase of latency under load
    headroom_pct: 70,                                               // share of download used for simultaneous-stream estimates
    streams: {                                                      // planning bitrates per stream, Mbps (min - recommended)
      p480: { label: '480p', min: 1, rec: 2.5 },
      p720: { label: '720p', min: 3, rec: 5 },
      p1080: { label: 'Full HD 1080p', min: 5, rec: 8 },
      p1440: { label: '1440p (2K)', min: 9, rec: 16 },
      p4k: { label: '4K Ultra HD (2160p)', min: 15, rec: 25 },
      p8k: { label: '8K (4320p)', min: 50, rec: 80 }
    },
    retention_days: 180,
    data_saver_default: false
  };

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /** Merge a stored config over the defaults, keeping only valid numbers in sane ranges. */
  function config(stored) {
    var c = JSON.parse(JSON.stringify(DEFAULTS)), s = stored && typeof stored === 'object' ? stored : {};
    function pick(obj, key, min, max) { var v = Number(obj && obj[key]); return isFinite(v) && v >= min && v <= max ? v : null; }
    if (s.thresholds) {
      var m = pick(s.thresholds, 'medium_from_mbps', 0.1, 10000), f = pick(s.thresholds, 'fast_from_mbps', 0.2, 100000);
      if (m != null && f != null && f > m) { c.thresholds.medium_from_mbps = m; c.thresholds.fast_from_mbps = f; }
    }
    [['latency', 1, 5000], ['jitter', 1, 5000], ['bloat', 1, 5000]].forEach(function (k) {
      if (!s[k[0]]) return;
      var g = pick(s[k[0]], 'good_ms', k[1], k[2]), fr = pick(s[k[0]], 'fair_ms', k[1], k[2]);
      if (g != null && fr != null && fr > g) { c[k[0]].good_ms = g; c[k[0]].fair_ms = fr; }
    });
    if (s.loss) {
      var lg = pick(s.loss, 'good_pct', 0, 100), lf = pick(s.loss, 'fair_pct', 0, 100);
      if (lg != null && lf != null && lf > lg) { c.loss.good_pct = lg; c.loss.fair_pct = lf; }
    }
    var h = pick(s, 'headroom_pct', 20, 100); if (h != null) c.headroom_pct = h;
    var r = pick(s, 'retention_days', 7, 3650); if (r != null) c.retention_days = Math.round(r);
    if (typeof s.data_saver_default === 'boolean') c.data_saver_default = s.data_saver_default;
    if (s.streams) Object.keys(c.streams).forEach(function (k) {
      var st = s.streams[k]; if (!st) return;
      var mn = pick(st, 'min', 0.1, 1000), rc = pick(st, 'rec', 0.1, 1000);
      if (mn != null && rc != null && rc >= mn) { c.streams[k].min = mn; c.streams[k].rec = rc; }
    });
    return c;
  }

  // ------------------------------------------------------------------ units
  function mbps(bps) { return num(bps) == null ? null : bps / 1e6; }

  /** {value, unit, text} for a speed in bps. Gbps from 1,000 Mbps. */
  function formatSpeed(bps) {
    var m = mbps(bps);
    if (m == null) return { value: null, unit: 'Mbps', text: 'Unavailable' };
    if (m >= 1000) { var g = m / 1000; return { value: g, unit: 'Gbps', text: g.toFixed(2) + ' Gbps', digits: g.toFixed(2) }; }
    var d = m < 10 ? 2 : m < 100 ? 1 : 0, s = m.toFixed(d);
    return { value: m, unit: 'Mbps', text: s + ' Mbps', digits: s };
  }
  function formatMs(ms) {
    if (num(ms) == null) return 'Unavailable';
    return (ms < 10 ? ms.toFixed(1) : String(Math.round(ms))) + ' ms';
  }
  function formatLoss(ratio) {
    if (num(ratio) == null) return 'Unavailable';
    var p = ratio * 100;
    return (p === 0 ? '0' : p < 1 ? p.toFixed(2) : p.toFixed(1)) + '%';
  }
  function formatBytes(b) {
    if (num(b) == null) return 'Unavailable';
    if (b >= 1e9) return (b / 1e9).toFixed(2) + ' GB';
    if (b >= 1e6) return (b / 1e6).toFixed(1) + ' MB';
    if (b >= 1e3) return Math.round(b / 1e3) + ' KB';
    return b + ' B';
  }
  /** Human duration for "a 10 GB file takes about ..." */
  function formatDuration(sec) {
    if (num(sec) == null || sec < 0) return 'Unavailable';
    if (sec < 60) return Math.max(1, Math.round(sec)) + ' seconds';
    if (sec < 3600) return Math.round(sec / 60) + ' minutes';
    var h = sec / 3600;
    return (h < 10 ? h.toFixed(1) : Math.round(h)) + ' hours';
  }
  function transferSeconds(bytes, bps) { return num(bps) && bps > 0 ? bytes * 8 / bps : null; }

  // ------------------------------------------------------------------ classification
  var CLASS_INFO = {
    low: { key: 'low', label: 'Low', color: 'red' },
    medium: { key: 'medium', label: 'Medium', color: 'yellow' },
    fast: { key: 'fast', label: 'Fast', color: 'green' }
  };
  /** SocialTush download speed category (not an official ISP classification). */
  function classify(downBps, cfg) {
    cfg = cfg || DEFAULTS; var m = mbps(downBps);
    if (m == null) return null;
    if (m < cfg.thresholds.medium_from_mbps) return CLASS_INFO.low;
    if (m < cfg.thresholds.fast_from_mbps) return CLASS_INFO.medium;
    return CLASS_INFO.fast;
  }
  function level(v, good, fair) { return v == null ? null : v <= good ? 'good' : v <= fair ? 'fair' : 'poor'; }

  /** True when the test ran on SocialTush's distant backup server. Its ping describes that far-away server, not the
   *  visitor's connection, so it is shown with a label and never used for ratings or advice. */
  function remotePing(r) { return !!r && /backup server/i.test((r.server && r.server.name) || r.server_name || ''); }
  function rated(r) { return remotePing(r) ? Object.assign({}, r, { latency_ms: null, jitter_ms: null, loaded_down_ms: null, loaded_up_ms: null }) : r; }

  /** Per-metric grades used by the overall assessment, cards and diagnostics. */
  function grades(r, cfg) {
    cfg = cfg || DEFAULTS; r = rated(r);
    var loaded = maxNum(r.loaded_down_ms, r.loaded_up_ms);
    var bloat = loaded != null && num(r.latency_ms) != null ? Math.max(0, loaded - r.latency_ms) : null;
    var lossPct = num(r.packet_loss) == null ? null : r.packet_loss * 100;
    return {
      speed: classify(r.download_bps, cfg),
      latency: level(num(r.latency_ms), cfg.latency.good_ms, cfg.latency.fair_ms),
      jitter: level(num(r.jitter_ms), cfg.jitter.good_ms, cfg.jitter.fair_ms),
      loss: level(lossPct, cfg.loss.good_pct, cfg.loss.fair_pct),
      bloat: level(bloat, cfg.bloat.good_ms, cfg.bloat.fair_ms),
      bloat_ms: bloat, loaded_ms: loaded, loss_pct: lossPct
    };
  }
  function maxNum(a, b) { a = num(a); b = num(b); return a == null ? b : b == null ? a : Math.max(a, b); }

  /** Overall connection quality: speed AND responsiveness. A fast but laggy line is never "Excellent". */
  function overall(r, cfg) {
    var g = grades(r, cfg);
    if (!g.speed) return null;
    var resp = [g.latency, g.jitter, g.loss, g.bloat].filter(Boolean);
    var poor = resp.filter(function (x) { return x === 'poor'; }).length, fair = resp.filter(function (x) { return x === 'fair'; }).length;
    var key, text;
    if (remotePing(r)) {   // speed only: without a nearby ping nothing can be called responsive
      key = g.speed.key === 'low' ? 'poor' : 'good';
      text = (g.speed.key === 'fast' ? 'Fast download speed: suitable for 4K streaming and large downloads.' : g.speed.key === 'medium' ? 'Good for HD streaming and browsing. 4K streaming or several heavy users at once may be limited.'
        : 'Low download speed. Browsing, music and standard-definition video should work, but HD streaming and large downloads will be slow.') + ' This rating uses speed only, because your ping could not be measured from a nearby server.';
    }
    else if (g.speed.key === 'fast' && poor === 0 && fair === 0) { key = 'excellent'; text = 'Fast and responsive: suitable for 4K streaming, video calls and online gaming.'; }
    else if (g.speed.key === 'fast' && poor === 0) { key = 'good'; text = 'Fast download speed with acceptable responsiveness. Some latency-sensitive activities may be affected.'; }
    else if (g.speed.key === 'fast') { key = 'fair'; text = 'Plenty of bandwidth, but the connection is not very responsive (' + poorList(g) + '). Downloads and streaming should work well; gaming and video calls may suffer.'; }
    else if (g.speed.key === 'medium' && poor === 0) { key = 'good'; text = 'Good for HD streaming, browsing and video calls. 4K streaming or several heavy users at once may be limited.'; }
    else if (g.speed.key === 'medium') { key = 'fair'; text = 'Moderate speed and limited responsiveness (' + poorList(g) + '). Everyday browsing and HD video should work; real-time activities may be affected.'; }
    else if (poor === 0) { key = 'poor'; text = 'Low download speed. Browsing, music and standard-definition video should work, but HD streaming and large downloads will be slow.'; }
    else { key = 'poor'; text = 'Low download speed and limited responsiveness (' + poorList(g) + '). Expect slow loading and interruptions.'; }
    var labels = { excellent: 'Excellent', good: 'Good', fair: 'Fair', poor: 'Poor' };
    var colors = { excellent: 'green', good: 'green', fair: 'yellow', poor: 'red' };
    return { key: key, label: labels[key], color: colors[key], text: text, grades: g };
  }
  function poorList(g) {
    var out = [];
    if (g.latency === 'poor') out.push('high ping'); if (g.jitter === 'poor') out.push('high jitter');
    if (g.loss === 'poor') out.push('packet loss'); if (g.bloat === 'poor') out.push('latency rises under load');
    return out.join(', ') || 'responsiveness';
  }

  // ------------------------------------------------------------------ what can you do with this connection
  function card(key, title, rec, status, text) { return { key: key, title: title, recommended: rec, status: status, text: text }; }
  var STATUS_LABEL = { green: 'Suitable', yellow: 'Borderline', red: 'Not suitable', info: 'Not checked' };

  /** One card per activity. status: green / yellow / red. Never a guarantee for a specific service. */
  function useCases(r, cfg) {
    cfg = cfg || DEFAULTS; var far = remotePing(r); r = rated(r);
    var d = mbps(r.download_bps), u = mbps(r.upload_bps), g = grades(r, cfg), L = num(r.latency_ms), J = num(r.jitter_ms);
    var lossKnown = g.loss != null, lossBad = g.loss === 'poor', lossFair = g.loss === 'fair';
    if (d == null) return [];
    var out = [], s = cfg.streams;

    // basic browsing
    out.push(card('browsing', 'Basic browsing', '1 Mbps or more',
      d >= 1 && (L == null || L < 300) ? 'green' : d >= 0.5 ? 'yellow' : 'red',
      d >= 1 ? 'Web pages, email and messaging should load normally' + (L != null && L >= 300 ? ', although the high ping (' + formatMs(L) + ') makes pages feel slow to start.' : '.') : 'Pages will load slowly at ' + formatSpeed(r.download_bps).text + '.'));
    // social media
    out.push(card('social', 'Social media', '3 Mbps download, 1 Mbps upload',
      d >= 3 && (u == null || u >= 1) ? 'green' : d >= 1.5 ? 'yellow' : 'red',
      d >= 3 && (u == null || u >= 1) ? 'Feeds, photos and short videos should load smoothly; posting photos and clips should be quick.'
        : d >= 1.5 ? 'Feeds will work, but videos may take a moment to start' + (u != null && u < 1 ? ' and uploading videos will be slow (' + formatSpeed(r.upload_bps).text + ' upload).' : '.')
          : 'Images and videos will load slowly.'));
    // music
    out.push(card('music', 'Music streaming', '0.5 Mbps (high-quality audio)',
      d >= 0.5 ? 'green' : d >= 0.16 ? 'yellow' : 'red',
      d >= 0.5 ? 'High-quality music streaming needs about 0.3 Mbps, well within this connection.' : 'Only low-quality audio is likely to play without pauses.'));
    // video qualities
    [['p480', 'YouTube 480p'], ['p720', 'YouTube 720p'], ['p1080', 'Full HD 1080p'], ['p1440', '1440p (2K / QHD)'], ['p4k', '4K Ultra HD (2160p)'], ['p8k', '8K (4320p)']].forEach(function (q) {
      var st = s[q[0]], status = d >= st.rec ? 'green' : d >= st.min ? 'yellow' : 'red';
      if (status === 'green' && lossBad) status = 'yellow';
      var text = status === 'green' ? 'One ' + st.label + ' stream (about ' + st.min + '–' + st.rec + ' Mbps) should play smoothly on this connection.'
        : status === 'yellow' ? (d >= st.rec ? 'Enough bandwidth for ' + st.label + ', but measured packet loss may cause buffering.' : st.label + ' may play, but with little spare capacity; the player may lower the quality when others use the connection.')
          : 'Below the ' + st.min + ' Mbps that ' + st.label + ' usually needs; expect a lower quality or buffering.';
      out.push(card(q[0], q[1], st.min + '–' + st.rec + ' Mbps per stream', status, text));
    });
    // IPTV (live, less buffering than on-demand)
    var iptvRec = s.p1080.rec + 2, iptvOk = d >= iptvRec && (J == null || J <= cfg.jitter.fair_ms) && !lossBad && !lossFair;
    out.push(card('iptv', 'IPTV (live TV)', s.p1080.min + '–' + iptvRec + ' Mbps per HD channel, low jitter',
      iptvOk ? 'green' : d >= s.p1080.min && !lossBad ? 'yellow' : 'red',
      iptvOk ? 'Live HD channels should play steadily. Live TV buffers less than on-demand video, so stable latency matters as much as speed.'
        : d >= s.p1080.min && !lossBad ? 'Live HD TV may work but could freeze at busy times' + (J != null && J > cfg.jitter.fair_ms ? ' because of high jitter (' + formatMs(J) + ').' : lossFair ? ' because of some packet loss.' : ' because there is little spare bandwidth.')
          : lossBad ? 'Packet loss on this connection is likely to cause frequent freezing on live channels.' : 'Below what a live HD channel normally needs.'));
    // video conferencing
    var vcGood = d >= 4 && (u == null || u >= 3) && (L == null || L <= 150) && (J == null || J <= cfg.jitter.fair_ms) && !lossBad && g.bloat !== 'poor';
    var vcOk = d >= 1.5 && (u == null || u >= 1.5) && (L == null || L <= 300) && (J == null || J <= 50);
    out.push(card('video_calls', 'Video conferencing', '4 Mbps down, 3 Mbps up, ping under 150 ms',
      vcGood ? 'green' : vcOk ? 'yellow' : 'red',
      vcGood ? 'HD video calls (Zoom, Teams, Google Meet) should be clear and stable.'
        : vcOk ? 'Video calls should connect, but ' + vcIssue(d, u, L, J, g, cfg) + '.'
          : 'Video calls are likely to freeze or drop: ' + vcIssue(d, u, L, J, g, cfg) + '.'));
    // gaming: bandwidth is minor, responsiveness is everything
    var gmGood = d >= 3 && (u == null || u >= 1) && g.latency === 'good' && (g.jitter == null || g.jitter === 'good') && !lossBad && !lossFair && g.bloat !== 'poor';
    var gmOk = d >= 1 && (L == null || L <= cfg.latency.fair_ms) && (g.jitter == null || g.jitter !== 'poor') && !lossBad;
    out.push(card('gaming', 'Online gaming', 'Ping under ' + cfg.latency.good_ms + ' ms, jitter under ' + cfg.jitter.good_ms + ' ms',
      gmGood ? 'green' : gmOk ? 'yellow' : 'red',
      gmGood ? 'Low ping and stable latency: good for competitive online games.'
        : gmOk ? 'Casual games should be fine; fast-paced competitive games may feel slightly delayed (ping ' + formatMs(L) + (J != null ? ', jitter ' + formatMs(J) : '') + ').'
          : 'Online games are likely to lag: ' + (L != null && L > cfg.latency.fair_ms ? 'ping is ' + formatMs(L) : g.jitter === 'poor' ? 'jitter is ' + formatMs(J) : lossBad ? 'packets are being lost' : 'the connection is very slow') + '. Download speed alone does not make a connection good for gaming.'));
    if (far) out.forEach(function (c) {   // these two depend on ping, which was not measured; a clear lack of speed still counts
      if (c.key === 'video_calls' && c.status !== 'red') { c.status = 'info'; c.text = 'Your speed is ' + (vcGood ? 'enough for HD video calls' : 'enough for basic video calls') + ', but your ping could not be measured from a nearby server, so call quality was not checked.'; }
      if (c.key === 'gaming' && c.status !== 'red') { c.status = 'info'; c.text = 'Games depend on ping, which could not be measured from a nearby server, so this was not checked.'; }
    });
    // large downloads
    var tDl = transferSeconds(10e9, r.download_bps);
    out.push(card('downloads', 'Large file downloads', '25 Mbps or more',
      d >= 25 ? 'green' : d >= 5 ? 'yellow' : 'red',
      'A 10 GB game or file would take about ' + formatDuration(tDl) + ' at the measured speed (real downloads also depend on the server you download from).'));
    // cloud backup: upload
    var tUp = transferSeconds(10e9, r.upload_bps);
    out.push(card('backup', 'Cloud backups', '10 Mbps upload or more',
      u == null ? 'yellow' : u >= 10 ? 'green' : u >= 3 ? 'yellow' : 'red',
      u == null ? 'Upload speed was not measured, so backup time cannot be estimated.' : 'Backing up 10 GB of photos or files would take about ' + formatDuration(tUp) + ' at ' + formatSpeed(r.upload_bps).text + ' upload.'));
    out.forEach(function (c) { c.status_label = STATUS_LABEL[c.status]; });
    return out;
  }
  function vcIssue(d, u, L, J, g, cfg) {
    if (u != null && u < 3) return 'your upload speed (' + formatSpeed(u * 1e6).text + ') may limit your outgoing video quality';
    if (L != null && L > 150) return 'the ping (' + formatMs(L) + ') may cause noticeable delays';
    if (J != null && J > cfg.jitter.fair_ms) return 'high jitter (' + formatMs(J) + ') may make audio choppy';
    if (g.loss === 'poor') return 'packet loss may cause frozen video';
    if (g.bloat === 'poor') return 'latency rises a lot when the connection is busy';
    if (d < 4) return 'HD video may drop to a lower quality';
    return 'quality may vary';
  }

  /** Short "can it stream?" ladder for the headline: [{key, label, status}] from 480p up to 8K. */
  var LADDER = [['p480', '480p'], ['p720', '720p'], ['p1080', '1080p'], ['p1440', '1440p'], ['p4k', '4K (2160p)'], ['p8k', '8K (4320p)']];
  function ladder(r, cfg) {
    var cards = {}; useCases(r, cfg).forEach(function (c) { cards[c.key] = c; });
    return LADDER.filter(function (q) { return cards[q[0]]; }).map(function (q) { return { key: q[0], label: q[1], status: cards[q[0]].status, status_label: cards[q[0]].status_label }; });
  }
  function ladderSentence(r, cfg) {
    var l = ladder(r, cfg), ok = l.filter(function (q) { return q.status === 'green'; }), maybe = l.filter(function (q) { return q.status === 'yellow'; });
    if (!l.length) return '';
    var best = ok.length ? ok[ok.length - 1].label : null, next = maybe.length ? maybe[maybe.length - 1].label : null;
    return best ? 'This connection can stream up to ' + best + ' comfortably' + (next ? ', and ' + next + ' may work with little spare capacity' : '') + '.'
      : next ? 'This connection may manage ' + next + ', but with little spare capacity.' : 'This connection is below what 480p video usually needs.';
  }

  // ------------------------------------------------------------------ simultaneous streams
  /** Conservative estimate: only headroom_pct of the download is counted, divided by the recommended (upper) bitrate. */
  function devices(downBps, cfg) {
    cfg = cfg || DEFAULTS; var d = mbps(downBps);
    if (d == null) return null;
    var usable = d * cfg.headroom_pct / 100, out = { usable_mbps: usable, headroom_pct: cfg.headroom_pct, streams: {} };
    Object.keys(cfg.streams).forEach(function (k) {
      var st = cfg.streams[k];
      out.streams[k] = { label: st.label, per_stream_mbps: st.rec, count: Math.max(0, Math.floor(usable / st.rec + 1e-9)) };
    });
    var n = out.streams.p1080.count;
    out.sentence = n > 0
      ? 'Your connection is estimated to support approximately ' + n + ' simultaneous Full HD stream' + (n === 1 ? '' : 's') + ' under these conditions.'
      : 'Your connection is not estimated to support a reliable Full HD stream under these conditions; lower qualities may still play.';
    return out;
  }

  // ------------------------------------------------------------------ stability
  /** Coefficient of variation of the download samples that actually loaded the connection. */
  function fluctuation(points, minDurationMs) {
    var xs = (points || []).filter(function (p) { return p && num(p.bps) && num(p.duration) != null && p.duration >= (minDurationMs || 250); }).map(function (p) { return p.bps; });
    if (xs.length < 3) return null;
    var mean = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
    if (!mean) return null;
    var sd = Math.sqrt(xs.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (xs.length - 1));
    return { cv: sd / mean, samples: xs.length, min: Math.min.apply(null, xs), max: Math.max.apply(null, xs) };
  }

  /** Throughput from whole parallel transfers: each one's bytes are spread evenly over its own time, then summed per time slot.
   *  (Counting bytes at the moment a transfer ends double-counts when transfers finish in groups.) Times in ms. */
  function slotRates(transfers, from, to, slotMs) {
    var out = [];
    for (var a = from; a + slotMs <= to + 0.5; a += slotMs) {
      var b = a + slotMs, bytes = 0;
      transfers.forEach(function (x) { var over = Math.min(b, x.end) - Math.max(a, x.start); if (over > 0 && x.end > x.start) bytes += x.bytes * over / (x.end - x.start); });
      out.push({ bps: bytes * 8 / (slotMs / 1000), bytes: bytes, duration: slotMs });
    }
    return out;
  }

  /** Best average over n slots in a row (all slots when there are fewer). Single slots are noisy when a server handles
   *  parallel uploads unevenly, so the fastest slot alone would overstate the speed. */
  function bestAverage(slots, n) {
    if (!slots.length) return null;
    n = Math.min(n, slots.length); var best = 0;
    for (var i = 0; i + n <= slots.length; i++) { var sum = 0; for (var j = 0; j < n; j++) sum += slots[i + j].bps; best = Math.max(best, sum / n); }
    return best;
  }

  function stability(r, cfg) {
    cfg = cfg || DEFAULTS; var far = remotePing(r);
    var g = grades(r, cfg), msgs = [], L = num(r.latency_ms);
    var fd = r.fluctuation_down || null, fu = r.fluctuation_up || null;
    if (g.bloat === 'poor' || g.bloat === 'fair') {
      var dir = num(r.loaded_down_ms) != null && num(r.loaded_up_ms) != null ? (r.loaded_down_ms >= r.loaded_up_ms ? 'downloading' : 'uploading') : num(r.loaded_down_ms) != null ? 'downloading' : 'uploading';
      var prefix = g.speed && g.speed.key !== 'low' ? 'Your internet speed is good, but latency' : 'Latency';
      msgs.push({ level: g.bloat === 'poor' ? 'red' : 'yellow', text: prefix + ' increases ' + (g.bloat === 'poor' ? 'significantly' : 'noticeably') + ' when ' + dir + ' (from ' + formatMs(L) + ' to ' + formatMs(g.loaded_ms) + '). Video calls and games may lag while someone downloads or uploads.' });
    }
    if (g.jitter === 'poor') msgs.push({ level: 'red', text: 'Your connection has high jitter (' + formatMs(r.jitter_ms) + '), which may affect video calls and online games.' });
    else if (g.jitter === 'fair') msgs.push({ level: 'yellow', text: 'Jitter is moderate (' + formatMs(r.jitter_ms) + '). Most activities are fine; real-time audio may occasionally stutter.' });
    if (g.loss === 'poor' || g.loss === 'fair') msgs.push({ level: g.loss === 'poor' ? 'red' : 'yellow', text: 'Your connection has packet loss (' + formatLoss(r.packet_loss) + '), which can cause interruptions in calls, games and live streams.' });
    if (g.latency === 'poor') msgs.push({ level: 'red', text: 'Idle latency is high (' + formatMs(L) + '). Pages and actions will feel slow to respond even when bandwidth is good.' });
    if (fd && fd.cv > 0.35) msgs.push({ level: fd.cv > 0.6 ? 'red' : 'yellow', text: 'Download speed fluctuated during the test (between ' + formatSpeed(fd.min).text + ' and ' + formatSpeed(fd.max).text + '), which suggests congestion or a variable wireless signal.' });
    if (fu && fu.cv > 0.35) msgs.push({ level: 'yellow', text: 'Upload speed varied during the test (between ' + formatSpeed(fu.min).text + ' and ' + formatSpeed(fu.max).text + ').' });
    var stable = msgs.every(function (m) { return m.level !== 'red'; }) && msgs.length <= 1 && !msgs.some(function (m) { return m.level === 'yellow' && /fluctuated|jitter/.test(m.text); });
    if (!msgs.length) msgs.push({ level: 'green', text: g.speed && g.speed.key === 'low' ? 'Your connection is stable, although the download speed is low.' : far ? 'Your speed stayed steady during the test.' : 'Your connection is stable and suitable for everyday streaming.' });
    if (far) msgs.push({ level: 'info', text: 'This test used a distant backup server, so its ping and jitter are not your normal ones and were not used to judge the connection.' });
    if (g.loss == null) msgs.push({ level: 'info', text: 'Packet loss was not measured in this test, so it is shown as unavailable rather than 0%.' });
    return { stable: stable && msgs[0].level !== 'red', messages: msgs, grades: g };
  }

  // ------------------------------------------------------------------ diagnostics
  function diagnostics(r, cfg, net) {
    cfg = cfg || DEFAULTS; net = net || {};
    var g = grades(r, cfg), out = [];
    if (g.speed && g.speed.key !== 'fast') out.push({ title: 'Low download speed', level: g.speed.color, tips: [
      'Restart your router or modem, then run the test again.',
      'Check whether other devices are downloading, updating or streaming at the same time.',
      'If you are on Wi-Fi, move closer to the router or test with a network cable to compare.',
      'Check the speed included in your internet package; you may be getting what your plan provides.'] });
    if (mbps(r.upload_bps) != null && mbps(r.upload_bps) < 3) out.push({ title: 'Low upload speed', level: mbps(r.upload_bps) < 1 ? 'red' : 'yellow', tips: [
      'Pause cloud backups, photo syncing and large uploads on other devices.',
      'Upload speed is often much lower than download on home plans; check your package details.'] });
    if (g.latency === 'poor' || g.latency === 'fair') out.push({ title: 'High ping', level: g.latency === 'poor' ? 'red' : 'yellow', tips: [
      'Check your connection to the router: a cable or a stronger Wi-Fi signal lowers latency.',
      'Reduce background network activity (downloads, updates, streaming) while gaming or calling.',
      'Test again later: a different network route or time of day can change latency.'] });
    if (g.jitter === 'poor' || g.jitter === 'fair') out.push({ title: 'High jitter', level: g.jitter === 'poor' ? 'red' : 'yellow', tips: [
      'Check for Wi-Fi interference: microwaves, thick walls and many nearby networks all affect stability.',
      'Reduce network congestion by limiting heavy use on other devices.',
      'Consider a wired Ethernet connection for calls and games.'] });
    if (g.bloat === 'poor') out.push({ title: 'Latency rises when the connection is busy', level: 'red', tips: [
      'This is often called bufferbloat: the router queues too much traffic when a download or upload is running.',
      'If your router offers QoS or "Smart Queue" (SQM), turning it on can keep ping low under load.',
      'Schedule large downloads and backups for times when nobody is gaming or on a call.'] });
    if (g.loss === 'poor' || g.loss === 'fair') out.push({ title: 'Packet loss', level: g.loss === 'poor' ? 'red' : 'yellow', tips: [
      'Check that router and modem cables are firmly connected and undamaged.',
      'Investigate Wi-Fi signal quality, or test with a cable to see whether the loss disappears.',
      'Contact your internet provider if the problem continues on a wired connection.'] });
    if (remotePing(r)) out.push({ title: 'See your real ping', level: 'info', tips: [
      'The main test server (speed.cloudflare.com) could not be reached, so a distant backup server was used.',
      'Wait a few minutes and run the test again: the main server sometimes pauses tests from a browser.',
      'If it keeps happening, pause any ad blocker, privacy extension or VPN for this page.'] });
    if (net.vpn) out.push({ title: 'VPN or proxy detected', level: 'yellow', tips: [
      'VPNs and proxies route your traffic through another server, which usually lowers speed and raises ping.',
      'Turn the VPN off and test again to see your direct connection speed.'] });
    if (!out.some(function (x) { return x.level !== 'info'; })) out.push({ title: 'No problems found', level: 'green', tips: [(remotePing(r) ? 'Your speed looks healthy.' : 'Your measurements look healthy.') + ' If a specific website or app is slow, the problem may be on its servers rather than your connection.'] });
    out.push({ title: 'Before blaming your provider', level: 'info', tips: [
      'Wi-Fi signal, older devices and network adapters, browser extensions, VPNs and network routing can all lower results.',
      'For the most reliable comparison, test with a cable, close other apps and run the test two or three times.'] });
    return out;
  }

  // ------------------------------------------------------------------ misc helpers
  /** Great-circle distance in km (haversine). */
  function distanceKm(lat1, lon1, lat2, lon2) {
    if ([lat1, lon1, lat2, lon2].some(function (v) { return num(v) == null; })) return null;
    var R = 6371, rad = Math.PI / 180, dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function flagEmoji(cc) {
    if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return '';
    return String.fromCodePoint.apply(null, cc.toUpperCase().split('').map(function (c) { return 0x1F1E6 + c.charCodeAt(0) - 65; }));
  }
  /** Gauge scale: logarithmic-ish piecewise mapping so 1, 5, 25, 100, 1000 Mbps are all readable. Returns 0..1. */
  var GAUGE_TICKS = [0, 1, 5, 10, 25, 50, 100, 250, 500, 1000];
  function gaugePos(m) {
    if (num(m) == null || m <= 0) return 0;
    var t = GAUGE_TICKS, n = t.length - 1;
    if (m >= t[n]) return 1;
    for (var i = 0; i < n; i++) if (m < t[i + 1]) return (i + (m - t[i]) / (t[i + 1] - t[i])) / n;
    return 1;
  }
  /** Mask an IP for display in shared results: 197.232.61.45 -> 197.232.x.x, IPv6 keeps the first 3 groups. */
  function maskIp(ip) {
    if (!ip || typeof ip !== 'string') return null;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.split('.').slice(0, 2).join('.') + '.x.x';
    if (ip.indexOf(':') >= 0) return ip.split(':').slice(0, 3).join(':') + ':…';
    return null;
  }
  function median(xs) {
    xs = (xs || []).filter(function (v) { return num(v) != null; }).slice().sort(function (a, b) { return a - b; });
    if (!xs.length) return null;
    var m = Math.floor(xs.length / 2); return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
  }

  return {
    DEFAULTS: DEFAULTS, config: config, mbps: mbps, formatSpeed: formatSpeed, formatMs: formatMs, formatLoss: formatLoss,
    formatBytes: formatBytes, formatDuration: formatDuration, transferSeconds: transferSeconds,
    classify: classify, remotePing: remotePing, slotRates: slotRates, bestAverage: bestAverage, grades: grades, overall: overall, useCases: useCases, devices: devices,
    ladder: ladder, ladderSentence: ladderSentence, fluctuation: fluctuation, stability: stability, diagnostics: diagnostics, distanceKm: distanceKm,
    flagEmoji: flagEmoji, gaugePos: gaugePos, GAUGE_TICKS: GAUGE_TICKS, maskIp: maskIp, median: median, clamp: clamp
  };
}));

/* SocialTush Control Centre: Speed Test Management.
 * Aggregate, anonymised statistics only (no IP addresses are stored; ISP / country groups under 3 tests are folded
 * into "Other"). Talks to the "speedtest" Edge Function; settings changes are superadmin-only on the server. */
(function () {
  'use strict';
  var A = window.STAdmin, U = window.STUI, C = window.STSpeedCore;
  if (!A || !U || !C) return;
  var h = U.h, clear = U.clear, toast = U.toast, field = U.field, inp = U.inp, view = A.view, routes = A.routes;
  var cfg = window.SOCIALTUSH_AUTH || {};
  var FN = (cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/speedtest';

  function token() { return A.sb.auth.getSession().then(function (r) { if (!r.data.session) { location.href = '/login?next=admin/index.html'; throw new Error('Please log in.'); } return r.data.session.access_token; }); }
  function api(action, params) {
    return token().then(function (t) {
      return fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + t }, body: JSON.stringify(Object.assign({ action: action }, params || {})) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) { if (!res.ok) throw new Error(j.error || 'Request failed (' + res.status + ')'); return j.data; }); },
          function () { throw new Error('Could not reach the server. Check your connection.'); });
    });
  }
  function page(load) { var body = h('div'); view.appendChild(body); function run() { U.loading(body); load(body).catch(function (e) { U.failBox(body, e, run); }); } run(); return run; }
  var sp = function (bps) { return C.formatSpeed(bps).text; }, ms = function (v) { return C.formatMs(v); }, pct = function (a, b) { return b ? Math.round(a / b * 1000) / 10 + '%' : '—'; };
  function bars(rows, labelKey, countKey, color) {
    var max = Math.max.apply(null, rows.map(function (r) { return Number(r[countKey]) || 0; }).concat([1]));
    return h('div', { class: 'sp-bars' }, rows.map(function (r) {
      var n = Number(r[countKey]) || 0;
      return h('div', { class: 'sp-barrow' }, h('span', { class: 'l', text: r[labelKey] }), h('span', { class: 'b' }, h('i', { style: 'width:' + (n / max * 100) + '%;background:' + (color || 'var(--teal,#0b7f7c)') })), h('span', { class: 'n', text: U.num(n) }));
    }));
  }
  var range = { key: '30' };
  function rangeDates() {
    if (range.key === 'custom' && range.from) return { from: range.from, to: range.to };
    var to = new Date(), from = new Date(to.getTime() - (range.key === 'today' ? 0 : Number(range.key)) * 864e5);
    if (range.key === 'today') from.setHours(0, 0, 0, 0);
    return { from: from.toISOString(), to: new Date(to.getTime() + 60e3).toISOString() };
  }

  routes.speedtest = function (tabArg) {
    var tab = tabArg === 'settings' ? 'settings' : 'overview';
    A.setHeader('Speed test', 'Tools · Internet speed test management', [h('a', { class: 'btn', href: '/speed-test', target: '_blank', rel: 'noopener', text: 'Open speed test' })]);
    view.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['overview', 'Statistics & health'], ['settings', 'Settings']], tab, function (k) { location.hash = '#/speedtest' + (k === 'settings' ? '/settings' : ''); })));
    if (tab === 'settings') return settingsTab();
    var fromI = inp({ type: 'date', style: 'width:auto', 'aria-label': 'From' }), toI = inp({ type: 'date', style: 'width:auto', 'aria-label': 'To' });
    var picker = h('div', { class: 'btns', style: 'margin-bottom:16px' });
    function drawPicker() {
      clear(picker).appendChild(U.tabs([['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months'], ['custom', 'Custom']], range.key, function (k) { range.key = k; drawPicker(); if (k !== 'custom') run(); }));
      if (range.key === 'custom') picker.appendChild(h('span', { class: 'btns' }, fromI, toI, h('button', { class: 'btn sm primary', type: 'button', text: 'Apply', onclick: function () {
        if (!fromI.value || !toI.value || fromI.value > toI.value) return toast('Choose a valid range.', true);
        range.from = new Date(fromI.value + 'T00:00:00').toISOString(); range.to = new Date(toI.value + 'T23:59:59').toISOString(); run();
      } })));
    }
    drawPicker(); view.appendChild(picker);
    var run = page(function (body) {
      var r = rangeDates();
      return api('admin.stats', r).then(function (s) {
        clear(body);
        var t = s.totals || {}, m = s.medians || {}, finished = (t.completed || 0) + (t.failed || 0) + (t.cancelled || 0) + (t.abandoned || 0);
        body.appendChild(h('div', { class: 'section-title', text: 'Tests in this period' }));
        body.appendChild(h('div', { class: 'grid g-cards' },
          U.card('Tests started', U.num(t.started), U.num(t.running) + ' running now'),
          U.card('Completion rate', pct(t.completed, finished), U.num(t.completed) + ' completed of ' + U.num(finished) + ' finished', '#137a46'),
          U.card('Failed tests', U.num(t.failed), pct(t.failed, finished) + ' of finished tests', '#c2412d'),
          U.card('Cancelled / abandoned', U.num((t.cancelled || 0) + (t.abandoned || 0)), U.num(t.cancelled) + ' cancelled · ' + U.num(t.abandoned) + ' left open'),
          U.card('Registered clients', U.num(t.registered), U.num(t.shared) + ' results shared · ' + U.num(t.data_saver) + ' data saver')));
        body.appendChild(h('div', { class: 'section-title', text: 'Median results (completed tests)' }));
        body.appendChild(h('div', { class: 'grid g-cards' },
          U.card('Download', sp(m.download_bps), null, '#0b7f7c'), U.card('Upload', sp(m.upload_bps), null, '#6a57e8'), U.card('Ping', ms(m.latency_ms), null, '#d9771a'),
          U.card('Jitter', ms(m.jitter_ms)), U.card('Latency increase under load', m.bloat_ms == null ? '—' : ms(Math.max(0, m.bloat_ms)))));

        var hs = s.health_24h || {}, latest = (s.health || [])[0];
        var healthPanel = U.panel('Test server health', h('div', null,
          h('div', { class: 'grid g-cards', style: 'margin-bottom:12px' },
            U.card('Status now', latest ? (latest.ok ? 'Healthy' : 'Unavailable') : 'No checks yet', latest ? 'Checked ' + U.dt(latest.at) : 'Probes run every 10 minutes', latest ? (latest.ok ? '#137a46' : '#c2412d') : null),
            U.card('Uptime (24 h)', hs.checks ? pct(hs.ok, hs.checks) : '—', U.num(hs.checks || 0) + ' checks'),
            U.card('Probe response (24 h)', hs.avg_rtt_ms == null ? '—' : ms(hs.avg_rtt_ms), 'From the Supabase region; visitors use their nearest data centre')),
          U.table([{ t: 'Checked', f: function (x) { return U.dt(x.at); } }, { t: 'Server', f: function (x) { return x.server + (x.colo ? ' (' + x.colo + ')' : ''); } },
            { t: 'Result', f: function (x) { return U.badge(x.ok ? 'active' : 'failed', { active: 'Healthy', failed: 'Unavailable' }); } }, { t: 'HTTP', f: function (x) { return x.status || '—'; } },
            { t: 'Response', cls: 'num', f: function (x) { return x.rtt_ms == null ? '—' : ms(x.rtt_ms); } }, { t: 'Error', f: function (x) { return x.error || '—'; } }], (s.health || []).slice(0, 12), { emptyTitle: 'No health checks yet' })),
          h('button', { class: 'btn sm', type: 'button', text: 'Check now', onclick: function () { var b = this; b.disabled = true; api('health').then(function (x) { toast(x.probed ? 'Health check done.' : 'Checked less than 5 minutes ago; showing the latest result.'); run(); }, function (e) { b.disabled = false; toast(e.message, true); }); } }));
        body.appendChild(h('div', { style: 'margin-top:16px' }, healthPanel));

        var g = h('div', { class: 'grid g-2', style: 'margin-top:16px' });
        g.appendChild(U.panel('Tests per day', (s.daily || []).length ? U.chart(s.daily, [{ key: 'started', cls: 'bar', label: 'Started' }, { key: 'completed', cls: 'bar2', label: 'Completed' }], 'bar') : h('p', { class: 'muted', text: 'No tests in this period.' })));
        g.appendChild(U.panel('Download speed distribution (Mbps)', bars(s.download_buckets || [], 'label', 'n', '#0b7f7c')));
        g.appendChild(U.panel('Upload speed distribution (Mbps)', bars(s.upload_buckets || [], 'label', 'n', '#6a57e8')));
        g.appendChild(U.panel('Ping distribution', bars(s.latency_buckets || [], 'label', 'n', '#d9771a')));
        var cls = s.classes || {}, q = s.quality || {};
        g.appendChild(U.panel('SocialTush speed categories', bars([{ l: 'Fast', n: cls.fast || 0 }, { l: 'Medium', n: cls.medium || 0 }, { l: 'Low', n: cls.low || 0 }], 'l', 'n', '#137a46')));
        g.appendChild(U.panel('Overall connection quality', bars([{ l: 'Excellent', n: q.excellent || 0 }, { l: 'Good', n: q.good || 0 }, { l: 'Fair', n: q.fair || 0 }, { l: 'Poor', n: q.poor || 0 }], 'l', 'n', '#2257a8')));
        g.appendChild(U.panel('Internet providers', U.table([{ t: 'Provider', f: function (x) { return x.isp; } }, { t: 'Tests', cls: 'num', f: function (x) { return U.num(x.tests); } },
          { t: 'Median download', cls: 'num', f: function (x) { return sp(x.median_down_bps); } }, { t: 'Median upload', cls: 'num', f: function (x) { return sp(x.median_up_bps); } }, { t: 'Median ping', cls: 'num', f: function (x) { return ms(x.median_latency_ms); } }],
          s.isps || [], { emptyTitle: 'No completed tests' })));
        g.appendChild(U.panel('Countries', U.table([{ t: 'Country', f: function (x) { return (x.country_code ? C.flagEmoji(x.country_code) + ' ' : '') + x.country; } }, { t: 'Tests', cls: 'num', f: function (x) { return U.num(x.tests); } },
          { t: 'Median download', cls: 'num', f: function (x) { return sp(x.median_down_bps); } }], s.countries || [], { emptyTitle: 'No completed tests' })));
        g.appendChild(U.panel('Errors and failed tests', U.table([{ t: 'Error', f: function (x) { return ({ server_unreachable: 'Test server unreachable', connection_errors: 'Repeated connection errors', measurement_error: 'Measurement could not complete', stalled: 'No data for 45 s', offline: 'Device went offline', no_download: 'No valid download result', engine_error: 'Engine could not start' })[x.code] || x.code; } },
          { t: 'Tests', cls: 'num', f: function (x) { return U.num(x.n); } }], s.errors || [], { emptyTitle: 'No failed tests in this period' })));
        var dv = s.devices || {}, ipv = s.ip_versions || {}, vpn = s.vpn || {};
        g.appendChild(U.panel('Devices and networks', U.kv([['Mobile / tablet / desktop', U.num(dv.mobile || 0) + ' / ' + U.num(dv.tablet || 0) + ' / ' + U.num(dv.desktop || 0)],
          ['IPv4 / IPv6', U.num(ipv.IPv4 || 0) + ' / ' + U.num(ipv.IPv6 || 0)], ['VPN or proxy detected', U.num(vpn['true'] || 0) + ' (' + U.num(vpn.unknown || 0) + ' unknown)']])));
        var rs = s.resources || {};
        g.appendChild(U.panel('Resource consumption', U.kv([['Stored results (all time)', U.num(rs.rows_total)], ['Database space used', U.size(rs.table_bytes)],
          ['Data moved by visitors\u2019 tests', C.formatBytes((Number(rs.bytes_down) || 0) + (Number(rs.bytes_up) || 0)) + ' (on the test network, not SocialTush servers)'],
          ['Average test duration', rs.avg_duration_ms == null ? '—' : Math.round(rs.avg_duration_ms / 1000) + ' s'], ['SocialTush API calls (estimate)', U.num(rs.api_calls_est)],
          ['Retention', (s.config && s.config.retention_days || 180) + ' days, then deleted automatically']])));
        body.appendChild(g);
        var stamp = r.from.slice(0, 10) + '_to_' + r.to.slice(0, 10);
        body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Anonymised export', h('div', null,
          h('p', { class: 'muted', style: 'margin-top:0', text: 'One row per test with the date (day only), status, measurements, provider, ASN and country. No IP addresses, accounts or share links are included.' }),
          h('button', { class: 'btn sm', type: 'button', onclick: function () { api('admin.export', r).then(function (rows) { U.downloadCSV('socialtush-speed-tests-' + stamp + '.csv', rows); }, function (e) { toast(e.message, true); }); } }, U.icon(U.I.dl), 'Download CSV')))));
      });
    });
  };

  function settingsTab() {
    var run = page(function (body) {
      return api('admin.stats', { from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString() }).then(function (s) {
        clear(body);
        var c = C.config(s.config), raw = s.config || {}, sup = A.isSuper();
        var f = {
          mid: inp({ type: 'number', min: '0.1', step: '0.1', value: c.thresholds.medium_from_mbps }), fast: inp({ type: 'number', min: '0.2', step: '0.1', value: c.thresholds.fast_from_mbps }),
          head: inp({ type: 'number', min: '20', max: '100', value: c.headroom_pct }), ret: inp({ type: 'number', min: '7', max: '3650', value: c.retention_days }),
          rh: inp({ type: 'number', min: '1', max: '1000', value: raw.rate_hour || 20 }), rd: inp({ type: 'number', min: '1', max: '1000', value: raw.rate_day || 60 }),
          saver: h('input', { type: 'checkbox', checked: c.data_saver_default }),
          servers: U.area({ value: JSON.stringify(raw.servers || [], null, 2), style: 'min-height:180px;font-family:ui-monospace,monospace;font-size:.82rem' })
        };
        var streams = {};
        ['p480', 'p720', 'p1080', 'p1440', 'p4k', 'p8k'].forEach(function (k) { streams[k] = { min: inp({ type: 'number', step: '0.1', min: '0.1', value: c.streams[k].min }), rec: inp({ type: 'number', step: '0.1', min: '0.1', value: c.streams[k].rec }) }; });
        var form = h('form', { class: 'stack' },
          U.panel('Speed categories (download)', h('div', null,
            h('p', { class: 'muted', style: 'margin-top:0', text: 'LOW is below the MEDIUM value, FAST is at or above the FAST value. Shown to visitors as SocialTush categories, not official ISP classifications.' }),
            h('div', { class: 'row2' }, field('MEDIUM from (Mbps)', f.mid), field('FAST from (Mbps)', f.fast)))),
          U.panel('Streaming recommendations (Mbps per stream)', h('div', null,
            h('p', { class: 'muted', style: 'margin-top:0', text: 'Minimum = the quality usually plays (borderline); recommended = plays comfortably (suitable). The device estimator divides the usable share of the download by the recommended value.' }),
            ['p480', 'p720', 'p1080', 'p1440', 'p4k', 'p8k'].map(function (k) { return h('div', { class: 'row2' }, field(c.streams[k].label + ' minimum', streams[k].min), field(c.streams[k].label + ' recommended', streams[k].rec)); }),
            field('Share of download counted for simultaneous streams (%)', f.head))),
          U.panel('Privacy, limits and data', h('div', null,
            h('div', { class: 'row2' }, field('Keep results for (days)', f.ret), h('label', { class: 'sp-switchrow' }, f.saver, ' Data saver on by default')),
            h('div', { class: 'row2' }, field('Tests per network per hour', f.rh), field('Tests per network per day', f.rd)))),
          U.panel('Test servers (advanced)', h('div', null,
            h('p', { class: 'muted', style: 'margin-top:0', text: 'JSON list (1 to 5). Each server needs id, name and HTTPS download_url / upload_url using the Cloudflare speed test API (GET ?bytes=N, POST). meta_url and locations_url are optional. The page picks the healthy server with the lowest response time and skips unavailable ones.' }),
            f.servers)),
          sup ? h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'submit', text: 'Save settings' })) : h('p', { class: 'muted', text: 'Only the superadmin can change these settings.' }));
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var servers; try { servers = JSON.parse(f.servers.value); } catch (er) { return toast('The server list is not valid JSON.', true); }
          var v = { thresholds: { medium_from_mbps: Number(f.mid.value), fast_from_mbps: Number(f.fast.value) }, headroom_pct: Number(f.head.value), retention_days: Number(f.ret.value),
            rate_hour: Number(f.rh.value), rate_day: Number(f.rd.value), data_saver_default: f.saver.checked, streams: {}, servers: servers };
          for (var k in streams) { var mn = Number(streams[k].min.value), rc = Number(streams[k].rec.value); if (!(mn > 0 && rc >= mn)) return toast(c.streams[k].label + ': recommended must be at least the minimum.', true); v.streams[k] = { min: mn, rec: rc }; }
          if (!(v.thresholds.fast_from_mbps > v.thresholds.medium_from_mbps && v.thresholds.medium_from_mbps > 0)) return toast('The FAST threshold must be higher than the MEDIUM threshold.', true);
          api('admin.settings.set', { value: v }).then(function () { toast('Speed test settings saved. New tests use them immediately.'); run(); }, function (er) { toast(er.message, true); });
        });
        if (!sup) Array.prototype.forEach.call(form.querySelectorAll('input,textarea'), function (x) { x.disabled = true; });
        body.appendChild(form);
      });
    });
  }
})();

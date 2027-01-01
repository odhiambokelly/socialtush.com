// Unit tests for assets/js/speedtest-core.js   Run: node --test tests/speedtest-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../assets/js/speedtest-core.js');
const M = 1e6;
const base = (o) => Object.assign({ download_bps: 50 * M, upload_bps: 20 * M, latency_ms: 20, jitter_ms: 3, loaded_down_ms: 35, loaded_up_ms: 30, packet_loss: null }, o);

test('units: bps to Mbps/Gbps with correct decimals', () => {
  assert.equal(C.formatSpeed(4.567 * M).text, '4.57 Mbps');
  assert.equal(C.formatSpeed(45.67 * M).text, '45.7 Mbps');
  assert.equal(C.formatSpeed(456.7 * M).text, '457 Mbps');
  assert.equal(C.formatSpeed(999.4 * M).text, '999 Mbps');
  assert.equal(C.formatSpeed(1000 * M).text, '1.00 Gbps');
  assert.equal(C.formatSpeed(2345 * M).text, '2.35 Gbps');
  assert.equal(C.formatSpeed(null).text, 'Unavailable');
  assert.equal(C.formatSpeed(NaN).text, 'Unavailable');
  assert.equal(C.mbps(8e6), 8);
});
test('units: ms, loss %, bytes, durations', () => {
  assert.equal(C.formatMs(4.26), '4.3 ms'); assert.equal(C.formatMs(41.6), '42 ms'); assert.equal(C.formatMs(null), 'Unavailable');
  assert.equal(C.formatLoss(0), '0%'); assert.equal(C.formatLoss(0.0042), '0.42%'); assert.equal(C.formatLoss(0.031), '3.1%');
  assert.equal(C.formatLoss(null), 'Unavailable', 'unmeasured packet loss must never show 0%');
  assert.equal(C.formatBytes(1.5e6), '1.5 MB'); assert.equal(C.formatBytes(2.25e9), '2.25 GB');
  assert.equal(C.transferSeconds(10e9, 100 * M), 800);
  assert.equal(C.formatDuration(800), '13 minutes'); assert.equal(C.formatDuration(30), '30 seconds'); assert.equal(C.formatDuration(5400), '1.5 hours');
});
test('classification boundaries: <5 low, 5..<25 medium, >=25 fast', () => {
  assert.equal(C.classify(4.999 * M).key, 'low');
  assert.equal(C.classify(5 * M).key, 'medium');
  assert.equal(C.classify(24.999 * M).key, 'medium');
  assert.equal(C.classify(25 * M).key, 'fast');
  assert.equal(C.classify(null), null);
  assert.equal(C.classify(25 * M).color, 'green'); assert.equal(C.classify(1 * M).color, 'red'); assert.equal(C.classify(10 * M).color, 'yellow');
});
test('configurable thresholds are honoured and invalid ones rejected', () => {
  const cfg = C.config({ thresholds: { medium_from_mbps: 10, fast_from_mbps: 50 } });
  assert.equal(C.classify(9 * M, cfg).key, 'low'); assert.equal(C.classify(30 * M, cfg).key, 'medium'); assert.equal(C.classify(50 * M, cfg).key, 'fast');
  const bad = C.config({ thresholds: { medium_from_mbps: 50, fast_from_mbps: 10 } });
  assert.deepEqual(bad.thresholds, C.DEFAULTS.thresholds, 'fast must be above medium');
  assert.deepEqual(C.config({ thresholds: { medium_from_mbps: 'x', fast_from_mbps: -1 } }).thresholds, C.DEFAULTS.thresholds);
  assert.equal(C.config({ headroom_pct: 5 }).headroom_pct, 70, 'out-of-range headroom ignored');
  assert.equal(C.config({ streams: { p1080: { min: 6, rec: 10 } } }).streams.p1080.rec, 10);
  assert.equal(C.config({ streams: { p1080: { min: 10, rec: 6 } } }).streams.p1080.rec, 8, 'rec below min rejected');
});
test('overall: fast but high latency is never Excellent (and gaming is not green)', () => {
  const r = base({ download_bps: 300 * M, latency_ms: 180, jitter_ms: 40 });
  const o = C.overall(r);
  assert.notEqual(o.key, 'excellent'); assert.equal(o.key, 'fair');
  assert.match(o.text, /high ping/);
  const gaming = C.useCases(r).find((c) => c.key === 'gaming');
  assert.equal(gaming.status, 'red');
  assert.equal(C.overall(base({ download_bps: 300 * M })).key, 'excellent');
});
test('overall uses latency, jitter, loss and bufferbloat, not just speed', () => {
  assert.equal(C.overall(base({ loaded_down_ms: 400 })).key, 'fair', 'bufferbloat');
  assert.equal(C.overall(base({ packet_loss: 0.05 })).key, 'fair', 'packet loss');
  assert.equal(C.overall(base({ jitter_ms: 20 })).key, 'good', 'moderate jitter');
  assert.equal(C.overall(base({ download_bps: 2 * M })).key, 'poor');
  assert.equal(C.overall(base({ download_bps: null })), null);
});
test('streaming cards follow the planning bitrates exactly', () => {
  const at = (mb) => Object.fromEntries(C.useCases(base({ download_bps: mb * M })).map((c) => [c.key, c.status]));
  assert.deepEqual([at(0.9).p480, at(1).p480, at(2.49).p480, at(2.5).p480], ['red', 'yellow', 'yellow', 'green']);
  assert.deepEqual([at(2.9).p720, at(3).p720, at(5).p720], ['red', 'yellow', 'green']);
  assert.deepEqual([at(4.9).p1080, at(5).p1080, at(7.9).p1080, at(8).p1080], ['red', 'yellow', 'yellow', 'green']);
  assert.deepEqual([at(14).p4k, at(15).p4k, at(25).p4k], ['red', 'yellow', 'green']);
  assert.deepEqual([at(8.9).p1440, at(9).p1440, at(16).p1440], ['red', 'yellow', 'green']);
  assert.deepEqual([at(49).p8k, at(50).p8k, at(79).p8k, at(80).p8k], ['red', 'yellow', 'yellow', 'green']);
  const keys = C.useCases(base({})).map((c) => c.key);
  assert.deepEqual(keys, ['browsing', 'social', 'music', 'p480', 'p720', 'p1080', 'p1440', 'p4k', 'p8k', 'iptv', 'video_calls', 'gaming', 'downloads', 'backup'], '14 activity cards');
  for (const c of C.useCases(base({}))) { assert.ok(c.recommended && c.text && c.status_label); assert.doesNotMatch(c.text, /guarantee/i); }
});
test('packet loss downgrades streaming and live TV; unknown loss does not', () => {
  const lossy = Object.fromEntries(C.useCases(base({ download_bps: 100 * M, packet_loss: 0.05 })).map((c) => [c.key, c.status]));
  assert.equal(lossy.p4k, 'yellow'); assert.equal(lossy.iptv, 'red'); assert.equal(lossy.gaming, 'red');
  const unknown = Object.fromEntries(C.useCases(base({ download_bps: 100 * M, packet_loss: null })).map((c) => [c.key, c.status]));
  assert.equal(unknown.p4k, 'green'); assert.equal(unknown.iptv, 'green');
});
test('video calls depend on upload and latency', () => {
  const vc = (o) => C.useCases(base(o)).find((c) => c.key === 'video_calls');
  assert.equal(vc({}).status, 'green');
  assert.equal(vc({ upload_bps: 2 * M }).status, 'yellow'); assert.match(vc({ upload_bps: 2 * M }).text, /upload/);
  assert.equal(vc({ upload_bps: 1 * M }).status, 'red');
  assert.equal(vc({ latency_ms: 400 }).status, 'red');
});
test('download/backup times are computed from the measured speed', () => {
  const dl = C.useCases(base({ download_bps: 100 * M })).find((c) => c.key === 'downloads');
  assert.match(dl.text, /13 minutes/);
  const bk = C.useCases(base({ upload_bps: 10 * M })).find((c) => c.key === 'backup');
  assert.match(bk.text, /2\.2 hours/); assert.equal(bk.status, 'green');
});
test('device estimator keeps a safety margin (not total / bitrate)', () => {
  const d = C.devices(100 * M);
  assert.equal(d.usable_mbps, 70);
  assert.equal(d.streams.p1080.count, 8, '70/8 = 8.75 -> 8, while 100/8 would give 12');
  assert.equal(d.streams.p4k.count, 2); assert.equal(d.streams.p720.count, 14); assert.equal(d.streams.p480.count, 28);
  assert.match(d.sentence, /approximately 8 simultaneous Full HD streams/);
  assert.equal(C.devices(10 * M).streams.p1080.count, 0); assert.match(C.devices(10 * M).sentence, /not estimated/);
  assert.equal(C.devices(80 / 7 * M * 1).streams.p1080.count, 1);
  assert.equal(C.devices(null), null);
  assert.match(C.devices(12 * M).sentence, /approximately 1 simultaneous Full HD stream /);
});
test('stability messages come from the measurements', () => {
  const s1 = C.stability(base({ loaded_down_ms: 300 }));
  assert.match(s1.messages[0].text, /Your internet speed is good, but latency increases significantly when downloading/);
  assert.match(C.stability(base({ jitter_ms: 45 })).messages.map((m) => m.text).join(' '), /high jitter/);
  assert.match(C.stability(base({ packet_loss: 0.03 })).messages.map((m) => m.text).join(' '), /packet loss \(3\.0%\)/);
  const ok = C.stability(base({}));
  assert.equal(ok.stable, true); assert.match(ok.messages[0].text, /stable and suitable for everyday streaming/);
  assert.ok(ok.messages.some((m) => /not measured/.test(m.text)), 'unmeasured loss explained');
  const fl = C.fluctuation([{ bps: 10 * M, duration: 900 }, { bps: 40 * M, duration: 900 }, { bps: 12 * M, duration: 900 }, { bps: 5 * M, duration: 100 }]);
  assert.equal(fl.samples, 3, 'short requests are ignored');
  assert.ok(fl.cv > 0.6);
  assert.match(C.stability(base({ fluctuation_down: fl })).messages.map((m) => m.text).join(' '), /fluctuated/);
  assert.equal(C.fluctuation([{ bps: 1, duration: 900 }]), null);
});
test('diagnostics are triggered by real problems and never blame only the ISP', () => {
  const titles = (o, n) => C.diagnostics(base(o), null, n).map((d) => d.title);
  assert.deepEqual(titles({}), ['No problems found', 'Before blaming your provider']);
  assert.ok(titles({ download_bps: 3 * M }).includes('Low download speed'));
  assert.ok(titles({ latency_ms: 150 }).includes('High ping'));
  assert.ok(titles({ jitter_ms: 50 }).includes('High jitter'));
  assert.ok(titles({ packet_loss: 0.04 }).includes('Packet loss'));
  assert.ok(titles({ loaded_up_ms: 500 }).includes('Latency rises when the connection is busy'));
  assert.ok(titles({}, { vpn: true }).includes('VPN or proxy detected'));
  const tips = C.diagnostics(base({ download_bps: 2 * M })).flatMap((d) => d.tips).join(' ');
  assert.match(tips, /Restart your router/); assert.match(tips, /Wi-Fi signal/);
});
test('helpers: distance, flags, gauge scale, IP masking, median', () => {
  const nbo = C.distanceKm(-1.2921, 36.8219, -1.3192, 36.9278); // Nairobi CBD -> JKIA approx 12 km
  assert.ok(nbo > 10 && nbo < 14, String(nbo));
  assert.equal(C.distanceKm(null, 1, 2, 3), null);
  assert.equal(C.flagEmoji('ke'), '🇰🇪'); assert.equal(C.flagEmoji('xx1'), '');
  assert.equal(C.gaugePos(0), 0); assert.equal(C.gaugePos(1000), 1); assert.equal(C.gaugePos(5000), 1);
  assert.ok(Math.abs(C.gaugePos(25) - 4 / 9) < 1e-9);
  let prev = -1; for (let m = 0; m <= 1200; m += 0.5) { const p = C.gaugePos(m); assert.ok(p >= prev, 'gauge must be monotonic at ' + m); prev = p; }
  assert.equal(C.maskIp('197.232.61.45'), '197.232.x.x'); assert.equal(C.maskIp('2c0f:fe38:2400:1::5'), '2c0f:fe38:2400:…'); assert.equal(C.maskIp('nope'), null);
  assert.equal(C.median([5, 1, 3]), 3); assert.equal(C.median([4, 1, 3, 2]), 2.5); assert.equal(C.median([]), null);
});
test('property: cards, class and devices always agree with the measured download', () => {
  let n = 0;
  for (let mb = 0.1; mb < 2000; mb *= 1.07) {
    const r = base({ download_bps: mb * M });
    const cls = C.classify(r.download_bps).key;
    assert.equal(cls, mb < 5 ? 'low' : mb < 25 ? 'medium' : 'fast');
    const cards = Object.fromEntries(C.useCases(r).map((c) => [c.key, c.status]));
    assert.equal(cards.p4k === 'green', mb >= 25); assert.equal(cards.p1080 === 'red', mb < 5);
    const d = C.devices(r.download_bps);
    assert.equal(d.streams.p1080.count, Math.floor(mb * 0.7 / 8 + 1e-9));
    assert.ok(d.streams.p4k.count <= d.streams.p1080.count && d.streams.p1080.count <= d.streams.p720.count);
    n++;
  }
  assert.ok(n > 100);
});

test('streaming ladder: 480p to 8K follows the cards and reads naturally', () => {
  const L = (mb) => C.ladder(base({ download_bps: mb * M }));
  assert.deepEqual(L(30).map((q) => q.label), ['480p', '720p', '1080p', '1440p', '4K (2160p)', '8K (4320p)']);
  assert.deepEqual(L(30).map((q) => q.status), ['green', 'green', 'green', 'green', 'green', 'red']);
  assert.match(C.ladderSentence(base({ download_bps: 30 * M })), /up to 4K \(2160p\) comfortably/);
  assert.match(C.ladderSentence(base({ download_bps: 60 * M })), /up to 4K \(2160p\) comfortably, and 8K \(4320p\) may work/);
  assert.match(C.ladderSentence(base({ download_bps: 6 * M })), /up to 720p comfortably, and 1080p may work/);
  assert.match(C.ladderSentence(base({ download_bps: 0.5 * M })), /below what 480p/);
  assert.match(C.ladderSentence(base({ download_bps: 100 * M })), /up to 8K \(4320p\) comfortably\./);
  const d = C.devices(100 * M);
  assert.equal(d.streams.p1440.count, 4); assert.equal(d.streams.p8k.count, 0); assert.equal(C.devices(120 * M).streams.p8k.count, 1);
});

test('backup server: its ping is never used for ratings or advice', () => {
  const far = (o) => base(Object.assign({ download_bps: 51.4 * M, upload_bps: 25.6 * M, latency_ms: 315, jitter_ms: 558, loaded_down_ms: 387, loaded_up_ms: 373, server: { name: 'SocialTush backup server' } }, o));
  const near = far({ server: { name: 'Cloudflare global network' } });
  assert.equal(C.overall(near).key, 'fair'); assert.equal(C.overall(far()).key, 'good'); assert.match(C.overall(far()).text, /speed only/);
  assert.equal(C.overall(far({ download_bps: 2 * M })).key, 'poor', 'slow is still slow');
  assert.equal(C.overall(far({ server: null, server_name: 'SocialTush backup server' })).key, 'good', 'shared results too');
  const card = (r, k) => C.useCases(r).find((c) => c.key === k);
  for (const k of ['gaming', 'video_calls']) { assert.equal(card(far(), k).status, 'info'); assert.equal(card(far(), k).status_label, 'Not checked'); assert.doesNotMatch(card(far(), k).text, /315|558/); }
  assert.equal(card(far({ download_bps: 0.5 * M, upload_bps: 0.2 * M }), 'video_calls').status, 'red');
  assert.ok(!C.diagnostics(far()).some((d) => /High ping|High jitter/.test(d.title))); assert.ok(C.diagnostics(far()).some((d) => d.title === 'See your real ping'));
  assert.doesNotMatch(C.stability(far()).messages.map((m) => m.text).join(' '), /315|558/);
  assert.equal(C.grades(near).latency, 'poor', 'a normal test still counts its ping');
});

test('slotRates: parallel uploads that finish together are not counted twice', () => {
  const T = [];                                   // 4 streams at 7 Mbps each = 28 Mbps, 2 MB per transfer
  const ms = 2e6 * 8 / 7e6 * 1000 / 1;
  for (let s = 0; s < 4; s++) for (let k = 0; k < 3; k++) T.push({ start: k * ms, end: (k + 1) * ms, bytes: 2e6 });
  const r = C.slotRates(T, 1500, 6000, 500);
  assert.equal(r.length, 9);
  for (const p of r) assert.ok(Math.abs(p.bps / 1e6 - 28) < 0.01, String(p.bps));
  assert.deepEqual(C.slotRates([], 1500, 1700, 500), []);
});

test('bestAverage: uneven slots do not overstate the speed', () => {
  const s = [10, 60, 0, 60, 0, 30].map((m) => ({ bps: m * M }));
  assert.equal(C.bestAverage(s, 4), 32.5 * M); assert.equal(C.bestAverage(s.slice(0, 2), 6), 35 * M); assert.equal(C.bestAverage([], 6), null);
});

test('every SocialTush server name keeps its ping out of ratings', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../assets/js/speed-test.js', import.meta.url), 'utf8');
  const names = [...js.matchAll(/backupServer\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 3); names.forEach((n) => assert.equal(C.remotePing({ server: { name: n } }), true, n));
});

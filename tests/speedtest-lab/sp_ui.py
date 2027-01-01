"""SocialTush speed test: functional, failure, security-in-the-browser and agreement tests (Chromium).
Runs the real page (served locally) against the controlled lab servers and the real database functions (st_ui)."""
import json, re, time, random, subprocess, urllib.request, os
from playwright.sync_api import sync_playwright
import sp_bridge, sp_common as S

A_ID, B_ID = '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'
LAB, LAB2, LAB6 = 'http://127.0.0.1:9100', 'http://127.0.0.1:9101', 'http://[::1]:9102'
PDFLIB = open('/home/claude/speedbuild/node_modules/pdf-lib/dist/pdf-lib.min.js').read()
UMD = open('/home/claude/uitest/node_modules/@supabase/supabase-js/dist/umd/supabase.js').read()
results, errors = [], []
IGNORE = ('wputilityhub', 'supabase.co', 'ERR_TUNNEL', 'Failed to load resource', 'falling-stars')

def check(name, ok, extra=''):
    results.append((name, bool(ok))); print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  -> ' + str(extra)[:300]), flush=True)
def ctl(base=LAB, **kw):
    q = '&'.join('%s=%s' % (k, v) for k, v in kw.items()); return json.loads(urllib.request.urlopen(base + '/__ctl?' + q).read())
def lab_ok(base=LAB): ctl(base, mode='ok', jitter_ms=0, delay_ms=0, rate_down_mbps=0, rate_up_mbps=0, reset=1)
def db(sql):
    out = subprocess.run(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', 'st_ui', '-tAc', sql], capture_output=True, text=True)
    return out.stdout.strip()
def page(ctx, url, user=None):
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(('pageerror', url, str(e))))
    pg.on('console', lambda m: errors.append(('console', url, m.text)) if m.type == 'error' and not any(x in m.text for x in IGNORE) else None)
    if user: S.login(pg, user)
    pg.goto(S.SITE + url); pg.wait_for_function('window.STSpeedTestPage && window.STSpeedTestPage.state().configLoaded', timeout=10000)
    return pg
def new_ctx(br, **kw):
    ctx = br.new_context(viewport=kw.pop('viewport', {'width': 1400, 'height': 1000}), accept_downloads=True, **kw)
    S.routes(ctx, ipcheck=kw.get('ipcheck', True))
    ctx.route('**/cdn.jsdelivr.net/npm/pdf-lib*/**', lambda r: r.fulfill(status=200, body=PDFLIB, headers={'Content-Type': 'application/javascript', 'Access-Control-Allow-Origin': '*'}))
    return ctx
def settle(pg): pg.wait_for_timeout(2500)
def last_ref(): return db("select ref||'|'||status||'|'||coalesce(error_code,'')||'|'||coalesce(classification,'')||'|'||coalesce(round(download_bps)::text,'') from speedtest_results order by created_at desc limit 1")

sp_bridge.NET = dict(sp_bridge.NET)
os.makedirs('/tmp/spdl', exist_ok=True)
with sync_playwright() as p:
    br = p.chromium.launch()
    # ---------------------------------------------------------------- F1-F4: full test, agreement of every displayed value
    lab_ok(); ctl(rate_down_mbps=40, rate_up_mbps=12, delay_ms=30)
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB)
    check('F1 gauge drawn with 10 scale labels and 3 colour zones', pg.locator('#sp-gsvg .tlabel').count() == 10 and pg.locator('#sp-gsvg .zone').count() == 3)
    check('F1 provider chip shows the detected ISP and ASN', 'Validation Lab ISP (AS64500)' in pg.inner_text('#sp-isp'))
    check('F2 data warning under GO removed (data use still explained in the FAQ)', pg.locator('#sp-data-note').count() == 0 and 'How much data does a speed test use' in pg.inner_text('main'))
    check('F2 nothing measured before pressing GO', pg.inner_text('#t-down [data-v]') == '–' and pg.evaluate('window.STSpeedTestPage.state().chart.d') == 0)
    st = S.run_test(pg); settle(pg); L = st['last']
    check('F3 test completed with download, upload, ping, jitter, loaded latency', L and all(L.get(k) is not None for k in ['download_bps', 'upload_bps', 'latency_ms', 'jitter_ms', 'loaded_down_ms', 'loaded_up_ms']), L and {k: L.get(k) for k in ['download_bps', 'upload_bps']})
    check('F3 packet loss shown as Unavailable (not 0%)', L['packet_loss'] is None and pg.inner_text('#t-loss [data-v]') == 'Unavailable')
    check('F3 measured download within 5% of the 40 Mbps line', abs(L['download_bps'] / 40e6 - 1) < 0.05, L['download_bps'])
    check('F3 measured upload within 5% of the 12 Mbps line', abs(L['upload_bps'] / 12e6 - 1) < 0.05, L['upload_bps'])
    check('F3 all six stages completed', pg.locator('#sp-stages li.done').count() == 6)
    agree = pg.evaluate('''() => { const C = STSpeedCore, s = STSpeedTestPage.state(), L = s.last, cfg = s.cfg;
      const f = C.formatSpeed(L.download_bps);
      const cards = C.useCases(L, cfg).every(c => document.querySelector('[data-card="' + c.key + '"]').classList.contains(c.status));
      const dev = C.devices(L.download_bps, cfg); const devOk = ['p480','p720','p1080','p1440','p4k','p8k'].every(k => document.querySelector('[data-dev="' + k + '"] .n').textContent === String(dev.streams[k].count));
      return { big: document.querySelector('#sp-big').textContent, digits: f.digits, unit: document.querySelector('#sp-unit').textContent, fu: f.unit,
        pos: s.gauge.pos, target: C.gaugePos(C.mbps(L.download_bps)), tileDown: document.querySelector('#t-down [data-v]').textContent,
        tileUp: document.querySelector('#t-up [data-v]').textContent, upDigits: C.formatSpeed(L.upload_bps).digits,
        tilePing: document.querySelector('#t-ping [data-v]').textContent, pingTxt: C.formatMs(L.latency_ms).replace(' ms',''),
        badge: document.querySelector('.sp-res-head [data-cls]').textContent, cls: C.classify(L.download_bps, cfg).label,
        overall: document.querySelector('.sp-res-head .sp-badge').textContent, ov: C.overall(L, cfg).label, cards: cards, devOk: devOk,
        sentence: document.querySelector('.sp-results').textContent.includes(dev.sentence) }; }''')
    check('F3 gauge digits end exactly at the final download result', agree['big'] == agree['digits'] and agree['unit'] == agree['fu'], agree)
    check('F3 needle rests at the final download position', abs(agree['pos'] - agree['target']) < 0.002, agree)
    check('F3 tiles equal the final results (download, upload, ping)', agree['tileDown'] == agree['digits'] and agree['tileUp'] == agree['upDigits'] and agree['tilePing'] == agree['pingTxt'], agree)
    check('F3 category badge agrees with the configured thresholds', agree['badge'].startswith(agree['cls']), agree)
    check('F3 overall quality label agrees with the analysis', agree['overall'] == agree['ov'], agree)
    check('F3 all 14 activity cards agree with the measured values', agree['cards'] and pg.locator('[data-card]').count() == 14)
    lad = pg.evaluate("() => STSpeedCore.ladder(STSpeedTestPage.state().last, STSpeedTestPage.state().cfg).every(q => document.querySelector('.sp-ladder [data-q=\"' + q.key + '\"]').classList.contains(q.status))")
    check('F3 "Can it stream?" row shows 480p to 8K and agrees with the cards', lad and pg.locator('.sp-ladder [data-q]').count() == 6)
    check('F3 device estimates agree (and the sentence is shown)', agree['devOk'] and agree['sentence'])
    ch = pg.evaluate('window.STSpeedTestPage.state().chart')
    check('F3 chart drawn from real samples (download, upload, latency)', ch['d'] >= 10 and ch['u'] >= 5 and ch['l'] >= 20, ch)
    row = last_ref().split('|')
    check('F3 result saved: completed, server-computed category, same download', row[1] == 'completed' and row[3] == 'fast' and abs(int(row[4]) - L['download_bps']) < 2, row)
    check('F3 reference shown on the page matches the database', row[0] in pg.inner_text('.sp-res-head'))
    samples = db("select jsonb_array_length(samples->'d') from speedtest_results order by created_at desc limit 1")
    check('F3 chart samples stored with the result (for shared links)', samples and int(samples) >= 5, samples)
    rt = pg.inner_text('.sp-results')
    check('F4 provider, ASN, IP version and connection type shown', 'Validation Lab ISP' in rt and 'AS64500' in rt and 'IPv4' in rt and 'Residential' in rt)
    check('F4 location shown as approximate (country, county, city, time zone)', 'Kenya' in rt and 'Nairobi County' in rt and 'Africa/Nairobi' in rt and 'not your street address' in rt)
    check('F4 server, location, distance, method and times shown', 'Local test server 1 (LAB)' in rt and 'Validation lab (localhost)' in rt and 'km' in rt and 'Test started' in rt and 'Test completed' in rt)
    check('F4 low/medium/fast labelled as SocialTush categories, not ISP classifications', 'not official ISP classifications' in rt)
    check('F4 no guarantee wording in streaming cards', 'guarantee' not in ''.join(pg.locator('[data-card]').all_inner_texts()).lower())

    # ---------------------------------------------------------------- F5 share privacy
    pg.click('#sp-share button:has-text("Create share link")'); pg.wait_for_selector('#sp-sh-out input', timeout=8000)
    link = pg.input_value('#sp-sh-out input'); tok = link.split('r=')[-1]
    check('F5 share link created (12-character token)', re.fullmatch(r'[A-Za-z0-9]{12}', tok) is not None, link)
    c2 = new_ctx(br); sh = page(c2, '/speed-test.html?r=' + tok); sh.wait_for_selector('.sp-results:not([hidden]) .sp-res-head', timeout=10000)
    stx = sh.inner_text('.sp-results')
    check('F5 shared page shows the same download result', agree['digits'] in stx)
    check('F5 shared page hides provider, location and IP unless allowed', 'Validation Lab ISP' not in stx and 'Nairobi County' not in stx and '198.51.100.7' not in stx and 'chose not to include' in stx)
    check('F5 shared chart drawn from stored samples', sh.evaluate('window.STSpeedTestPage.state().chart.d') >= 5)
    pg.check('#sp-sh-isp'); pg.check('#sp-sh-loc'); pg.click('#sp-share button:has-text("Update share link")'); pg.wait_for_timeout(800)
    sh.reload(); sh.wait_for_selector('.sp-results:not([hidden]) .sp-res-head', timeout=10000); stx = sh.inner_text('.sp-results')
    check('F5 after opting in: provider and city shown on the same link, still no IP', 'Validation Lab ISP' in stx and 'Nairobi' in stx and '198.51.100.7' not in stx)
    sh.goto(S.SITE + '/speed-test.html?r=ZZZZZZZZZZZZ'); sh.wait_for_timeout(1500)
    check('F5 unknown share link shows "not found"', 'not found' in sh.inner_text('#sp-msg').lower())
    c2.close()

    # ---------------------------------------------------------------- F6-F8 copy, PDF, image
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=S.SITE)
    pg.click('.sp-actions button:has-text("Copy results")'); pg.wait_for_timeout(400)
    clip = pg.evaluate('navigator.clipboard.readText()')
    check('F6 copied text contains the measured results and reference', agree['digits'] in clip and row[0] in clip and 'Ping' in clip, clip[:200])
    with pg.expect_download(timeout=20000) as d: pg.click('.sp-actions button:has-text("Download PDF")')
    pdfp = '/tmp/spdl/report.pdf'; d.value.save_as(pdfp)
    txt = subprocess.run(['pdftotext', pdfp, '-'], capture_output=True, text=True).stdout
    check('F7 PDF report downloads and contains the measured values', open(pdfp, 'rb').read(5) == b'%PDF-' and agree['digits'] in txt and 'What can you do' in txt and row[0] in txt, txt[:300])
    with pg.expect_download(timeout=20000) as d: pg.click('.sp-actions button:has-text("Download image")')
    imgp = '/tmp/spdl/result.png'; d.value.save_as(imgp)
    from PIL import Image
    im = Image.open(imgp)
    check('F8 results image is a 1200x630 PNG', im.size == (1200, 630) and im.format == 'PNG', im.size)
    pg.screenshot(path='/home/claude/uitest/sp-full.png', full_page=True)
    im.save('/home/claude/uitest/sp-result-image.png')
    ctx.close()

    # ---------------------------------------------------------------- F9 cancel
    lab_ok(); ctl(rate_down_mbps=8, rate_up_mbps=3)
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB)
    pg.click('#sp-start'); pg.wait_for_function("document.querySelector('#sp-stages li[data-stage=download]').classList.contains('active')", timeout=60000)
    pg.click('#sp-cancel'); pg.wait_for_timeout(1500)
    check('F9 cancel stops the test: message, no results, GO back', 'cancelled' in pg.inner_text('#sp-msg').lower() and pg.is_hidden('#sp-results') and pg.is_visible('#sp-start'))
    check('F9 cancelled test recorded as cancelled (no speeds stored)', last_ref().split('|')[1] == 'cancelled' and last_ref().split('|')[4] == '', last_ref())
    check('F9 gauge reset after cancel', pg.evaluate('window.STSpeedTestPage.state().gauge.target') == 0)

    # ---------------------------------------------------------------- F10 server down: clear error, no fake results
    ctl(mode='down')
    pg.click('#sp-start'); pg.wait_for_selector('#sp-msg .sp-alert.err', timeout=40000)
    m = pg.inner_text('#sp-msg')
    check('F10 unreachable server: clear error, nothing measured, no results', 'could not reach a test server' in m and pg.is_hidden('#sp-results') and pg.inner_text('#t-down [data-v]') == '–', m)
    pg.wait_for_timeout(1200)
    check('F10 failure recorded as server_unreachable for health statistics', last_ref().split('|')[1:3] == ['failed', 'server_unreachable'], last_ref())
    ctx.close()

    # ---------------------------------------------------------------- F11 failover to a healthy server
    lab_ok(); lab_ok(LAB2); ctl(LAB2, mode='down')
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=%s&sp_server2=%s' % (LAB2, LAB))
    pg.evaluate('window.spSmall = true'); st = S.run_test(pg)
    srv = (st['last'] or {}).get('server') or {}
    check('F11 unavailable server skipped, healthy server used automatically', st['last'] and srv.get('id') == 'local2' and 'Local test server 1' in (srv.get('method') or ''), srv.get('method'))
    ctx.close(); lab_ok(LAB2)

    # ---------------------------------------------------------------- F12 connection failure mid-test
    lab_ok(); ctl(mode='fail_mid')
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB)
    st = S.run_test(pg, 120)
    m = pg.inner_text('#sp-msg')
    check('F12 broken transfers mid-test: test failed, no results shown', st['last'] is None and pg.is_hidden('#sp-results') and ('failed' in m.lower() or 'could not be completed' in m.lower()), m)
    ctx.close(); lab_ok()

    # ---------------------------------------------------------------- F13 device goes offline during the test
    ctl(rate_down_mbps=5, rate_up_mbps=2)
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB)
    pg.click('#sp-start'); pg.wait_for_function("document.querySelector('#sp-stages li[data-stage=download]').classList.contains('active')", timeout=60000)
    ctx.set_offline(True); pg.wait_for_selector('#sp-msg .sp-alert.err', timeout=60000)
    check('F13 going offline mid-test gives a clear error and no results', 'offline' in pg.inner_text('#sp-msg').lower() or 'failed' in pg.inner_text('#sp-msg').lower(), pg.inner_text('#sp-msg'))
    ctx.set_offline(False); ctx.close(); lab_ok()

    # ---------------------------------------------------------------- F14-F15 one test at a time
    ctl(rate_down_mbps=20, rate_up_mbps=5)
    ctx = new_ctx(br); p1 = page(ctx, '/speed-test.html?sp_server=' + LAB); p2 = page(ctx, '/speed-test.html?sp_server=' + LAB)
    before = int(db('select count(*) from speedtest_results'))
    p1.click('#sp-start'); p1.wait_for_timeout(600); p2.click('#sp-start'); p2.wait_for_timeout(800)
    check('F14 second tab cannot start a parallel test', 'already running in another tab' in p2.inner_text('#sp-msg'), p2.inner_text('#sp-msg'))
    p1.evaluate("document.querySelector('#sp-start').hidden = false"); p1.click('#sp-start', force=True); p1.wait_for_timeout(500)
    check('F15 pressing GO again during a test does not start a second one', 'already running' in p1.inner_text('body'))
    p1.click('#sp-cancel'); p1.wait_for_timeout(1500)
    check('F15 only one test record was created', int(db('select count(*) from speedtest_results')) - before == 1)
    ctx.close(); lab_ok()

    # ---------------------------------------------------------------- F16 history for registered clients
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB, user=B_ID)
    check('F16 logged-in client sees "Save to history"', pg.is_checked('#sp-save-hist'))
    pg.evaluate('window.spSmall = true'); S.run_test(pg); pg.wait_for_selector('#sp-history:not([hidden]) table', timeout=10000)
    S.run_test(pg); pg.wait_for_function("document.querySelectorAll('#sp-history tbody tr').length === 2", timeout=10000)
    check('F16 history lists both tests with averages and comparison', pg.locator('#sp-history tbody tr').count() == 2 and 'average download' in pg.inner_text('#sp-history').lower())
    pg.click('#sp-history tbody tr >> nth=0 >> button'); pg.click('#sp-history tbody tr >> nth=0 >> button'); pg.wait_for_timeout(1200)
    check('F16 delete one test (two-step confirm)', pg.locator('#sp-history tbody tr').count() == 1)
    pg.click('#sp-history button:has-text("Delete all")'); pg.click('#sp-history button:has-text("Click again")'); pg.wait_for_timeout(1200)
    check('F16 delete all history', db("select count(*) from speedtest_results where user_id = '%s'" % B_ID) == '0' and 'Nothing saved yet' in pg.inner_text('#sp-history'))
    ctx.close()
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB)
    check('F16 visitors (not logged in) see no history and no save option', pg.is_hidden('#sp-history') and pg.locator('#sp-save-hist').count() == 0)
    ctx.close()

    # ---------------------------------------------------------------- F17 rate limit: test still works, saving refused politely
    db("insert into speedtest_results (ref, edit_key_hash, ip_hash, status) select 'RL-'||g, repeat('a',64), '%s', 'completed' from generate_series(1,20) g" % sp_bridge.sha('day|198.51.100.7')[:40])
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.evaluate('window.spSmall = true'); st = S.run_test(pg); pg.wait_for_timeout(800)
    check('F17 rate-limited network: results still shown, clearly not saved, no share', st['last'] is not None and 'could not be saved' in pg.inner_text('.sp-results') and pg.locator('#sp-share button:has-text("Create share link")').count() == 0)
    db("delete from speedtest_results where ref like 'RL-%'"); ctx.close()

    # ---------------------------------------------------------------- F18-F19 provider detection honesty and VPN
    ctx = br.new_context(viewport={'width': 1400, 'height': 1000}); S.routes(ctx, ipcheck=False)
    ctx.route('**/functions/v1/ip-check', lambda r: r.fulfill(status=503, body='{}', headers={'Access-Control-Allow-Origin': '*'}))
    pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.wait_for_timeout(1500)
    check('F18 provider lookup unavailable -> "Provider unavailable" (never invented)', pg.inner_text('#sp-isp') == 'Provider unavailable', pg.inner_text('#sp-isp'))
    pg.evaluate('window.spSmall = true'); S.run_test(pg)
    check('F18 results show "Provider unavailable" when no source identified it', 'Provider unavailable' in pg.inner_text('.sp-results'))
    ctx.close()
    vpn = json.loads(json.dumps(S.IPCHECK_FIXTURE)); vpn['verdict'] = {'status': 'vpn', 'color': 'red', 'label': 'VPN / PROXY DETECTED'}
    ctx = br.new_context(viewport={'width': 1400, 'height': 1000}); S.routes(ctx, ipcheck=False)
    ctx.route('**/functions/v1/ip-check', lambda r: r.fulfill(status=200, body=json.dumps(vpn), headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}))
    pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.evaluate('window.spSmall = true'); S.run_test(pg)
    t = pg.inner_text('.sp-results')
    check('F19 VPN detection shown and reflected in recommendations', 'VPN / PROXY DETECTED' in t and 'VPN or proxy detected' in t)
    ctx.close()

    # ---------------------------------------------------------------- F20-F21 jitter and high latency drive the assessment
    lab_ok(); ctl(rate_down_mbps=60, rate_up_mbps=20, delay_ms=20, jitter_ms=80)
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.evaluate('window.spSmall = true'); st = S.run_test(pg); L = st['last']
    t = pg.inner_text('.sp-results')
    check('F20 jittery path measured as high jitter (>15 ms)', L['jitter_ms'] > 15, L['jitter_ms'])
    check('F20 stability section explains the measured jitter; gaming not green', ('high jitter' in t if L['jitter_ms'] > 30 else 'Jitter is moderate' in t) and 'green' not in pg.locator('[data-card="gaming"]').get_attribute('class'), (L['jitter_ms'], t[:200]))
    lab_ok(); ctl(rate_down_mbps=80, rate_up_mbps=20, delay_ms=300)
    pg.reload(); pg.wait_for_function('window.STSpeedTestPage.state().configLoaded'); pg.evaluate('window.spSmall = true'); st = S.run_test(pg); L = st['last']
    check('F21 300 ms path: ping measured ~300 ms', 290 < L['latency_ms'] < 330, L['latency_ms'])
    check('F21 fast but laggy connection is not "Excellent" and gaming is red', pg.inner_text('.sp-res-head .sp-badge') != 'Excellent' and 'red' in pg.locator('[data-card="gaming"]').get_attribute('class'))
    ctx.close(); lab_ok()

    # ---------------------------------------------------------------- F22-F23 data saver, very fast connection, IPv6
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.evaluate('window.spSmall = true'); st = S.run_test(pg); L = st['last']
    used = (L['bytes_down'] + L['bytes_up']) / 1e6
    check('F22 data saver keeps the test to about 50 MB even on an unlimited link', used <= 55, used)
    pg.evaluate('window.spSmall = false'); st = S.run_test(pg); L = st['last']; settle(pg)
    f = pg.evaluate('STSpeedCore.formatSpeed(%r)' % L['download_bps'])
    check('F23 very fast (unshaped loopback) test completes; unit and digits consistent (%s)' % f['text'], pg.inner_text('#sp-big') == f['digits'] and pg.inner_text('#sp-unit') == f['unit'], (pg.inner_text('#sp-big'), f))
    ctx.close()
    # IPv6: not testable here (the container has no IPv6 networking); see delivery notes.

    # ---------------------------------------------------------------- F24-F25 screen sizes, theme
    lab_ok(); ctl(rate_down_mbps=30, rate_up_mbps=10)
    for w, hgt in [(360, 740), (414, 896), (768, 1024), (1024, 768), (1440, 900)]:
        ctx = new_ctx(br, viewport={'width': w, 'height': hgt}); pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.evaluate('window.spSmall = true'); S.run_test(pg)
        sw = pg.evaluate('document.documentElement.scrollWidth')
        check('F24 %dx%d: test completes, no sideways scrolling' % (w, hgt), sw <= w + 1 and pg.is_visible('#sp-results'), sw)
        if w == 360: pg.screenshot(path='/home/claude/uitest/sp-mobile.png', full_page=False); pg.locator('#sp-results').screenshot(path='/home/claude/uitest/sp-mobile-results.png')
        ctx.close()
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB)
    th = pg.get_attribute('#sp-app', 'data-theme'); pg.click('#sp-theme'); pg.reload(); pg.wait_for_function('window.STSpeedTestPage.state().configLoaded')
    check('F25 theme switch works and is remembered', pg.get_attribute('#sp-app', 'data-theme') != th)
    ctx.close()

    # ---------------------------------------------------------------- F26 admin speed test management
    actx = br.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True)
    def sp_admin(route):
        r = route.request
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        b = json.loads(r.post_data or '{}'); me = (r.headers.get('authorization') or '').split(' ')[-1].split('.')[1]
        try: out = sp_bridge.handle(b.get('action'), b, me); route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'data': out}, default=str))
        except sp_bridge.E as e: route.fulfill(status=e.status, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'error': e.msg}))
    actx.route('**/functions/v1/speedtest', sp_admin)
    actx.route('**/cdn.jsdelivr.net/**', lambda r: r.fulfill(status=200, body=UMD, headers={'Content-Type': 'application/javascript'}))
    actx.route('**/fonts.googleapis.com/**', lambda r: r.fulfill(status=200, body='', headers={'Content-Type': 'text/css'}))
    actx.route('**/functions/v1/admin-api', lambda r: r.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'id': A_ID, 'email': 'owner@example.test', 'role': 'superadmin'} if 'me' in (r.request.post_data or '') else {'ok': True})))
    actx.route('**/functions/v1/portal', lambda r: r.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'data': {}})))
    actx.route('**/auth/v1/**', lambda r: r.fulfill(status=200, body='{}', headers={'Content-Type': 'application/json'}))
    actx.route('**/rest/v1/**', lambda r: r.fulfill(status=200, body='[]', headers={'Content-Type': 'application/json'}))
    ap = actx.new_page(); ap.on('pageerror', lambda e: errors.append(('pageerror', 'admin', str(e))))
    sess = json.dumps({'access_token': 'x.%s.y' % A_ID, 'refresh_token': 'r', 'expires_at': int(time.time()) + 36000, 'expires_in': 36000, 'token_type': 'bearer', 'user': {'id': A_ID, 'email': 'owner@example.test', 'aud': 'authenticated', 'role': 'authenticated'}})
    ap.add_init_script("localStorage.setItem('sb-uqkwygjmhpegfwaxejut-auth-token', %s)" % json.dumps(sess))
    ap.goto(S.SITE + '/admin/index.html#/speedtest'); ap.wait_for_selector('#app:not([hidden])', timeout=10000); ap.wait_for_timeout(2500)
    vt = ap.inner_text('#view').lower()
    check('F26 admin: Speed test nav item and statistics page load', ap.locator('[data-nav="speedtest"]').count() == 1 and 'completion rate' in vt and 'test server health' in vt, vt[:300])
    check('F26 admin: distributions, ISP and country tables, errors, resources', all(x in vt for x in ['download speed distribution', 'internet providers', 'countries', 'errors and failed tests', 'resource consumption']))
    check('F26 admin: no individual IP addresses shown', '198.51.100.7' not in vt)
    with ap.expect_download() as d: ap.click('button:has-text("Download CSV")')
    csvp = '/tmp/spdl/export.csv'; d.value.save_as(csvp); csv = open(csvp, encoding='utf-8-sig').read()
    check('F26 admin: anonymised CSV export (no hashes, users, tokens, IPs)', 'download_mbps' in csv and 'ip_hash' not in csv and 'user_id' not in csv and 'share_token' not in csv and '198.51.100' not in csv, csv[:200])
    ap.screenshot(path='/home/claude/uitest/sp-admin.png', full_page=True)
    ap.goto(S.SITE + '/admin/index.html#/speedtest/settings'); ap.wait_for_timeout(2000)
    ap.fill('form input >> nth=0', '10'); ap.fill('form input >> nth=1', '50'); ap.click('form button[type=submit]'); ap.wait_for_timeout(1500)
    cfgv = json.loads(db("select value::text from platform_settings where key='speedtest_config'"))
    check('F27 admin: thresholds saved (10 / 50 Mbps) and audited', cfgv['thresholds'] == {'medium_from_mbps': 10, 'fast_from_mbps': 50} and db("select count(*) from admin_audit_log where action='speedtest.settings'") != '0', cfgv['thresholds'])
    ap.fill('form input >> nth=0', '60'); ap.click('form button[type=submit]'); ap.wait_for_timeout(1200)
    check('F27 admin: invalid thresholds refused (FAST must be above MEDIUM)', json.loads(db("select value::text from platform_settings where key='speedtest_config'"))['thresholds']['medium_from_mbps'] == 10)
    ap.screenshot(path='/home/claude/uitest/sp-admin-settings.png', full_page=True)
    ctx = new_ctx(br); pg = page(ctx, '/speed-test.html?sp_server=' + LAB); pg.evaluate('window.spSmall = true'); ctl(rate_down_mbps=30, rate_up_mbps=10); st = S.run_test(pg)
    check('F27 new thresholds used by the page (30 Mbps is now Medium)', pg.inner_text('.sp-res-head [data-cls]').startswith('Medium'), pg.inner_text('.sp-res-head [data-cls]'))
    check('F27 saved category also follows the new thresholds', last_ref().split('|')[3] == 'medium', last_ref())
    db("update platform_settings set value = value || '{\"thresholds\":{\"medium_from_mbps\":5,\"fast_from_mbps\":25}}' where key='speedtest_config'")
    try: sp_bridge.handle('admin.stats', {}, B_ID); check('F28 clients blocked from admin statistics', False)
    except sp_bridge.E as e: check('F28 clients blocked from admin statistics', e.status == 403)
    ctx.close(); actx.close(); br.close()

bad = [e for e in errors if not any(x in e[2] for x in IGNORE)]
check('No JavaScript errors on any page', not bad, bad[:5])
print('\n%d/%d passed' % (sum(1 for r in results if r[1]), len(results)))

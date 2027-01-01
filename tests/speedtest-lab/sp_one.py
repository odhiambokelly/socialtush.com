import sys, json, time, urllib.request
from playwright.sync_api import sync_playwright
import sp_common as S
down, up, lat = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]); saver = 'saver' in sys.argv; shaper = 'server' if 'server' in sys.argv else 'cdp'
urllib.request.urlopen('http://127.0.0.1:9100/__ctl?mode=ok&jitter_ms=0&delay_ms=%s&reset=1&rate_down_mbps=%s&rate_up_mbps=%s' % ((lat, down, up) if shaper == 'server' else (0, 0, 0))).read()
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 1400, 'height': 1000}); S.routes(ctx)
    pg = ctx.new_page(); pg.goto(S.SITE + '/speed-test.html?sp_server=http://127.0.0.1:9100'); pg.wait_for_timeout(1200)
    if saver: pg.evaluate('window.spSmall = true')
    (S.throttle(pg, down, up, lat) if shaper == 'cdp' else None); t = time.time()
    st = S.run_test(pg, 400); l = st['last'] or {}
    print(json.dumps({'shaper': shaper, 'set': [down, up, lat], 'down': round((l.get('download_bps') or 0) / 1e6, 3), 'up': round((l.get('upload_bps') or 0) / 1e6, 3), 'ping': l.get('latency_ms'), 'secs': round(time.time() - t, 1), 'MB': round(((l.get('bytes_down') or 0) + (l.get('bytes_up') or 0)) / 1e6, 1), 'est': st.get('estimate'), 'plan': st.get('plan'), 'msg': pg.inner_text('#sp-msg')[:120]}))
    br.close()

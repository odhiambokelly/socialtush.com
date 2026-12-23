import json, time
import sp_bridge
SITE = 'http://localhost:8765'
IPCHECK_FIXTURE = {'ip': '198.51.100.7', 'version': 'IPv4', 'verdict': {'status': 'clean', 'color': 'green', 'label': 'NO VPN DETECTED'},
  'details': {'isp': 'Validation Lab ISP', 'organisation': 'Validation Lab', 'asn': 'AS64500', 'country': 'Kenya', 'countryCode': 'KE', 'region': 'Nairobi County',
  'city': 'Nairobi', 'timezone': 'Africa/Nairobi', 'connectionType': 'Residential', 'geo': {'lat': -1.2921, 'lon': 36.8219}}}
calls = []
def routes(ctx, user=None, ipcheck=True):
    def sp(route):
        r = route.request
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        b = json.loads(r.post_data or '{}'); calls.append(b)
        auth = r.headers.get('authorization') or ''
        me = auth.split(' ')[-1].split('.')[1] if auth.count('.') == 2 else None
        try:
            out = sp_bridge.handle(b.get('action'), b, me)
            route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'data': out}, default=str))
        except sp_bridge.E as e:
            route.fulfill(status=e.status, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'error': e.msg}))
    ctx.route('**/functions/v1/speedtest', sp)
    if ipcheck:
        ctx.route('**/functions/v1/ip-check', lambda route: route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps(IPCHECK_FIXTURE)))
    ctx.route('**/flagcdn.com/**', lambda route: route.fulfill(status=200, headers={'Content-Type': 'image/png'}, body=b''))
    ctx.route('https://fonts.googleapis.com/**', lambda route: route.fulfill(status=200, body=''))
    ctx.route('**/falling-stars.js*', lambda route: route.fulfill(status=200, body=''))
def login(page, user):
    tok = 'h.%s.s' % user
    page.add_init_script("localStorage.setItem('sb-uqkwygjmhpegfwaxejut-auth-token', JSON.stringify({access_token:%s, expires_at: Math.floor(Date.now()/1000)+3600, user:{email:'client.one@example.test'}}))" % json.dumps(tok))
def throttle(page, down_mbps=None, up_mbps=None, latency_ms=0, offline=False):
    cdp = page.context.new_cdp_session(page)
    cdp.send('Network.enable')
    cdp.send('Network.emulateNetworkConditions', {'offline': offline, 'latency': latency_ms,
        'downloadThroughput': (down_mbps * 1e6 / 8) if down_mbps else -1, 'uploadThroughput': (up_mbps * 1e6 / 8) if up_mbps else -1})
    return cdp
def run_test(page, timeout=240):
    before = page.evaluate('window.STSpeedTestPage.state().started')
    page.click('#sp-start')
    page.wait_for_function("(b) => { const s = window.STSpeedTestPage && window.STSpeedTestPage.state(); return s && s.started > b && !s.running && (s.last || document.querySelector('#sp-msg .sp-alert')); }", arg=before, timeout=timeout * 1000, polling=300)
    return page.evaluate('window.STSpeedTestPage.state()')

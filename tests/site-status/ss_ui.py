import json, psycopg2, re
from playwright.sync_api import sync_playwright
conn = psycopg2.connect(host='/tmp/pg', port=5433, user='postgres', dbname='st_ui'); conn.autocommit = True
def q(sql, *a):
    with conn.cursor() as c: c.execute(sql, a); return c.fetchone()[0]
reports = []; results = []
def check(n, c, x=''): results.append(c); print(('PASS ' if c else 'FAIL ') + n, '' if c else x)
def fn(route, req=None):
    r = route.request
    if r.method == 'OPTIONS': return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
    b = json.loads(r.post_data or '{}')
    if b['action'] == 'board': out = q('select public.st_ss_board()')
    else:
        reports.append(b); q("select public.st_ss_record(%s,'visitor',true,200,321,null,%s,%s,'pw')", b['host'], b.get('up'), b.get('total')); out = {'ok': True}
    route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps(out, default=str))
GP = {'n': 0}
def gp(route, req=None):
    r = route.request
    if r.method == 'POST': return route.fulfill(status=202, body=json.dumps({'id': 'm1'}), headers={'Content-Type': 'application/json'})
    res = [{'probe': {'city': c, 'country': 'XX', 'continent': 'EU', 'network': 'Net', 'latitude': 10 + i, 'longitude': 20 + i}, 'result': {'status': 'finished', 'statusCode': 200, 'statusCodeName': 'OK', 'timings': {'total': 100 + i}, 'resolvedAddress': '93.184.216.34'}} for i, c in enumerate(['Paris', 'Berlin', 'Lagos'])]
    route.fulfill(status=200, body=json.dumps({'status': 'finished', 'results': res}), headers={'Content-Type': 'application/json'})
errors = []
with sync_playwright() as p:
    br = p.chromium.launch()
    for w in (1366, 390):
        ctx = br.new_context(viewport={'width': w, 'height': 900})
        ctx.route(lambda u: not u.startswith('http://localhost'), lambda r, req=None: r.abort())
        ctx.route('**/functions/v1/site-status', fn)
        ctx.route('https://api.globalping.io/**', gp)
        ctx.route('https://dns.google/**', lambda r, req=None: r.fulfill(status=200, body=json.dumps({'Status': 0, 'Answer': [{'type': 1, 'data': '93.184.216.34'}]}), headers={'Content-Type': 'application/json'}))
        ctx.route('https://api.ipapi.is/**', lambda r, req=None: r.fulfill(status=200, body=json.dumps({'lat': 40, 'lon': -70, 'city': 'X', 'country': 'US', 'company': {'name': 'Edgecast'}}), headers={'Content-Type': 'application/json'}))
        ctx.route('https://wputilityhub.net/**', lambda r, req=None: r.fulfill(status=200, body=json.dumps({'status': 200, 'ms': 210}), headers={'Content-Type': 'application/json'}))
        ctx.route('**/falling-stars*', lambda r, req=None: r.fulfill(status=200, body='', headers={'Content-Type': 'application/javascript'}))
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:8765/website-status-checker.html', wait_until='domcontentloaded'); pg.wait_for_selector('.ssb-card', timeout=8000)
        if w == 1366:
            check('popular: 24 websites with status, 30-check bars and 24h uptime', pg.locator('.ssb-card').count() == 24 and pg.locator('.ssb-card').first.locator('.ssb-bars i').count() == 30 and '% online (24 h)' in pg.inner_text('.ssb-grid'))
            tk = pg.locator('.ssb-card', has_text='TikTok')
            check('popular: a site that failed shows red bars and lower uptime (TikTok 80%)', tk.locator('.ssb-bars i.down').count() == 6 and '80% online' in tk.inner_text(), tk.inner_text())
            t = pg.inner_text('[data-recent]')
            check('recent: offline and online visitor checks shown to everyone', 'deadsite-example.com' in t and 'OFFLINE' in t.upper() and 'kenyanshop.co.ke' in t and '15/16 cities' in t, t)
            pg.fill('#tool-root input', 'https://www.Example-Shop.com/some/page?x=1'); pg.click('#tool-root button[type=submit]')
            pg.wait_for_function("document.querySelector('[data-recent]').innerText.includes('www.example-shop.com')", timeout=15000)
            check('a visitor check is reported (domain only) and appears at the top for everyone', bool(reports) and reports[-1]['host'] == 'www.example-shop.com' and reports[-1]['state'] == 'online' and pg.locator('[data-recent] li').first.inner_text().startswith('www.example-shop.com'), reports[-1:] )
            check('report carries no path or query', 'some/page' not in json.dumps(reports))
            pg.screenshot(path='/home/claude/uitest/ss-desktop.png', full_page=True)
        else:
            check('390px: no sideways scrolling', pg.evaluate('document.documentElement.scrollWidth') <= 391)
            pg.locator('#ss-board').screenshot(path='/home/claude/uitest/ss-mobile.png')
        ctx.close()
    br.close()
check('no JavaScript errors', not errors, errors[:3])
print('%d/%d passed' % (sum(results), len(results)))

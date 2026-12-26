import json, time, re, sys
from email.parser import BytesParser
from email.policy import HTTP
from playwright.sync_api import sync_playwright
import bridge
UMD = open('/home/claude/uitest/node_modules/@supabase/supabase-js/dist/umd/supabase.js').read()
SITE = 'http://localhost:8765'
A_ID, B_ID, C_ID = '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c'
EMAIL = {A_ID: 'owner@example.test', B_ID: 'client.one@example.test', C_ID: 'client.two@example.test'}
errors, calls, results = [], [], []

def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (' — ' + str(extra)[:300] if extra and not cond else ''), flush=True)

def parse_multipart(req):
    ct = req.headers.get('content-type'); raw = req.post_data_buffer
    boundary = ('--' + ct.split('boundary=')[1].strip().strip('"')).encode()
    fields, data = {}, b''
    for part in raw.split(boundary)[1:-1]:
        head, _, body = part.partition(b'\r\n\r\n'); body = body[:-2] if body.endswith(b'\r\n') else body
        hd = head.decode('utf-8', 'replace')
        name = re.search(r'name="([^"]*)"', hd).group(1); fn = re.search(r'filename="([^"]*)"', hd)
        if fn: data = body; fields['_filename'] = fn.group(1)
        else: fields[name] = body.decode()
    return fields, data

def portal_route(route):
    r = route.request
    if r.method == 'OPTIONS': return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
    if r.method == 'POST' and (r.post_data or '').find('"checkout.') >= 0:
        b = json.loads(r.post_data); calls.append(b)
        try: out = bridge.public(b); return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps(out, default=str))
        except bridge.E as e: return route.fulfill(status=e.status, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'error': e.msg}))
    me = (r.headers.get('authorization') or '').split('.')[1]
    try:
        if (r.headers.get('content-type') or '').startswith('multipart/form-data'):
            fields, data = parse_multipart(r); b = {'action': 'file.upload'}; calls.append({'action': 'file.upload', **fields})
            out = bridge.handle('file.upload', b, me, {'fields': fields, 'data': data})
        else:
            b = json.loads(r.post_data or '{}'); calls.append(b)
            out = bridge.handle(b.get('action'), b, me)
        route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps(out, default=str))
    except bridge.E as e:
        print('   [api error]', (b if 'b' in dir() else {}).get('action'), e.status, e.msg, flush=True)
        route.fulfill(status=e.status, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps({'error': e.msg}))

def adminapi_route(route):
    r = route.request
    if r.method == 'OPTIONS': return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
    b = json.loads(r.post_data or '{}'); calls.append(b); a = b.get('action')
    if a == 'me': body = {'id': A_ID, 'email': EMAIL[A_ID], 'role': 'superadmin'}
    elif a == 'settings.get': body = {'settings': {k: {'value': v} for k, v in bridge.rpc('st_portal_affiliate_get', p_user=A_ID).items() if False} or {'affiliate_rate': {'value': 15}, 'affiliate_min_payout': {'value': 10}, 'affiliate_enabled': {'value': True}}, 'plans': [], 'team': []}
    elif a == 'clients.list': body = {'rows': [{'id': B_ID, 'email': EMAIL[B_ID], 'full_name': 'Client One', 'status': 'active', 'email_confirmed_at': '2026-12-01'}], 'total': 1}
    else: body = {'ok': True}
    route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body=json.dumps(body))

def new_page(ctx, user):
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(('pageerror', user, str(e))))
    pg.on('console', lambda m: errors.append(('console', user, m.text)) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.route('**/cdn.jsdelivr.net/**', lambda r: r.fulfill(status=200, body=UMD, headers={'Content-Type': 'application/javascript'}))
    pg.route('**/fonts.googleapis.com/**', lambda r: r.fulfill(status=200, body='', headers={'Content-Type': 'text/css'}))
    pg.route('**/functions/v1/portal', portal_route)
    pg.route('**/functions/v1/admin-api', adminapi_route)
    pg.route('**/auth/v1/**', lambda r: r.fulfill(status=200, body='{}', headers={'Content-Type': 'application/json'}))
    pg.route('**/rest/v1/**', lambda r: r.fulfill(status=200, body='[]', headers={'Content-Type': 'application/json'}))
    pg.route('https://jamesinvoicing.com/**', lambda r: r.fulfill(status=200, body='<h1>JamesInvoicing pay page (test)</h1>', headers={'Content-Type': 'text/html'}))
    sess = json.dumps({'access_token': 'x.%s.y' % user, 'refresh_token': 'r', 'expires_at': int(time.time()) + 36000, 'expires_in': 36000, 'token_type': 'bearer',
                       'user': {'id': user, 'email': EMAIL[user], 'aud': 'authenticated', 'role': 'authenticated'}})
    pg.add_init_script("localStorage.setItem('sb-uqkwygjmhpegfwaxejut-auth-token', %s)" % json.dumps(sess))
    return pg

def has(pg, text, sel='#view'): return text.lower() in pg.inner_text(sel).lower()
def wait_idle(pg, ms=350): pg.wait_for_timeout(ms); pg.wait_for_selector('#view .spin', state='detached', timeout=8000)
def go(pg, url): pg.goto(SITE + url); pg.wait_for_selector('#app:not([hidden])', timeout=8000); wait_idle(pg)
def hashgo(pg, h):
    if pg.evaluate('location.hash') == h: pg.reload(); pg.wait_for_selector('#app:not([hidden])', timeout=8000)
    else: pg.evaluate("location.hash = %s" % json.dumps(h))
    wait_idle(pg)
def modal_submit(pg): pg.click('.modal button[type=submit]'); pg.wait_for_selector('.modal-bg', state='detached', timeout=6000); wait_idle(pg)
def last(action):
    for c in reversed(calls):
        if c.get('action') == action: return c


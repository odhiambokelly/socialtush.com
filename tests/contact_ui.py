import json
from playwright.sync_api import sync_playwright
res=[]; sent=[]; errs=[]
def check(n,c,x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n,'' if c else x)
def fn(route, req=None):
    r=route.request
    if r.method=='OPTIONS': return route.fulfill(status=200, headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
    b=json.loads(r.post_data); sent.append(b)
    route.fulfill(status=200, headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'}, body=json.dumps({'ok':True,'ref':'ST-C261226-TEST','email_sent':True}))
with sync_playwright() as p:
    br=p.chromium.launch(); ctx=br.new_context(viewport={'width':1280,'height':900})
    ctx.route(lambda u: not u.startswith('http://localhost'), lambda r, q=None: r.abort())
    ctx.route('**/functions/v1/submit-inquiry', fn)
    pg=ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8765/contact-us.html', wait_until='domcontentloaded'); pg.wait_for_timeout(400)
    check('topic list shows the current services', 'SEO & Google visibility' in pg.inner_text('#f-service') and 'Backlink building' not in pg.inner_text('#f-service'))
    check('"What is it about?" box hidden until Other is chosen', not pg.locator('.f-other').is_visible())
    pg.select_option('#f-service', 'Other'); pg.wait_for_timeout(100)
    check('choosing Other shows a required box', pg.locator('.f-other').is_visible() and pg.locator('.f-other input').evaluate('e=>e.required'))
    pg.fill('#f-name','Test Person'); pg.fill('#f-email','person@example.com'); pg.fill('#f-message','Hello, I would like to ask about something.')
    pg.wait_for_timeout(3100); pg.click('form button[type=submit]'); pg.wait_for_timeout(300)
    check('cannot send with Other and no details', not sent and 'Tell us what your message is about' in pg.inner_text('.f-other'), pg.inner_text('.f-other'))
    pg.fill('.f-other input','A press interview'); pg.click('form button[type=submit]'); pg.wait_for_selector('#done-contact:not([hidden])', timeout=5000)
    check('sends the Other details with the message', sent and sent[-1]['service']=='Other' and sent[-1]['details'].get('Other topic')=='A press interview', sent[-1:] )
    check('thank-you says the team aims to reply within 10 minutes and a copy was sent', '10 minutes' in pg.inner_text('#done-contact') and 'copy of your message' in pg.inner_text('#done-contact'))
    pg.goto('http://localhost:8765/contact-us.html', wait_until='domcontentloaded'); pg.wait_for_timeout(300)
    pg.select_option('#f-service','Other'); pg.select_option('#f-service','Websites & email')
    pg.fill('#f-name','A B'); pg.fill('#f-email','ab@example.com'); pg.fill('#f-message','A normal message about a website.'); pg.wait_for_timeout(3100)
    n=len(sent); pg.click('form button[type=submit]'); pg.wait_for_timeout(800)
    check('switching away from Other removes the requirement and the field', len(sent)==n+1 and 'Other topic' not in sent[-1]['details'])
    br.close()
check('no JS errors', not errs, errs)
print('%d/%d passed'%(sum(res),len(res)))

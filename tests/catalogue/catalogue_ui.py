"""Fixed-price catalogue: browser tests (portal checkout, verified email, public pages)."""
import json, time, subprocess
from playwright.sync_api import sync_playwright
from portal_harness import *

def db(sql): return subprocess.run(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', 'st_ui', '-tAc', sql], capture_output=True, text=True).stdout.strip()
db("update auth.users set email_confirmed_at = now() where id in ('%s','%s'); update auth.users set email_confirmed_at = null where id = '%s'; update profiles set status='active' where id in ('%s','%s','%s')" % (A_ID, B_ID, C_ID, A_ID, B_ID, C_ID))

with sync_playwright() as p:
    br = p.chromium.launch()
    # ---------------- portal catalogue
    ctx = br.new_context(viewport={'width': 1366, 'height': 900}); pg = new_page(ctx, B_ID)
    go(pg, '/portal/index.html#/services')
    cards = pg.locator('#view .svc[data-slug]')
    check('P1 portal lists 25 products, each with a "Buy now – $price" button', cards.count() == 25 and pg.locator('#view .svc a:has-text("Buy now")').count() == 25, cards.count())
    prices = sorted(set(int(float(x.replace('$', '').replace(',', ''))) for x in pg.locator('#view .svc .price').all_inner_texts()))
    check('P1 prices shown are exactly the requested ones', prices == [15, 17, 25, 35, 40, 42, 45, 56, 60, 70, 75, 82, 90, 95, 124, 125, 140, 220], prices)
    check('P1 5 categories as tabs', pg.locator('#view .tabs button, #view [role=tab]').count() >= 6)
    check('P1 no retired services shown', not has(pg, 'Backlink building') and not has(pg, 'Request this service'))
    # ---------------- checkout (verified client)
    pg.click('#view .svc[data-slug="logo-design-pack"] a:has-text("Buy now")'); wait_idle(pg)
    check('P2 checkout shows product, $40 and what you get', has(pg, 'Logo design') and has(pg, '$40.00') and has(pg, '3 original logo concepts') and pg.locator('[data-email-unconfirmed]').count() == 0)
    pg.fill('#view textarea', 'Bakery in Kisumu, green and gold colours please.'); pg.fill('#view input[type=url]', 'https://example.com')
    pg.click('#view button[type=submit]'); pg.wait_for_function("location.hash.startsWith('#/invoices/')", timeout=8000); wait_idle(pg, 600)
    inv_id = pg.evaluate('location.hash').split('/')[-1]
    check('P2 order placed -> invoice opens for $40 with crypto and card payment buttons', has(pg, '$40.00') and has(pg, 'Pay with crypto') and has(pg, 'Pay with card'))
    b = last('buy')
    check('P2 browser sends only product id + notes (no price)', b and set(b.keys()) <= {'action', 'service_id', 'notes', 'website_url'} and 'price' not in json.dumps(b), b)
    row = db("select i.total||'|'||i.status||'|'||q.status||'|'||r.status||'|'||r.requirements from invoices i join quotations q on q.id=i.quotation_id join service_requests r on r.id=q.request_id where i.id='%s'" % inv_id)
    check('P2 database: invoice $40 issued, quotation approved, order approved with client notes', row.startswith('40.00|issued|approved|approved|Bakery in Kisumu'), row)
    hashgo(pg, '#/buy/logo-design-pack'); pg.click('#view button[type=submit]'); pg.wait_for_function("location.hash.startsWith('#/invoices/')", timeout=8000); wait_idle(pg)
    check('P3 ordering the same unpaid product again reopens the same invoice', pg.evaluate('location.hash').split('/')[-1] == inv_id)
    hashgo(pg, '#/buy/no-such-product')
    check('P3 unknown product shows "no longer available"', has(pg, 'no longer available'))
    ctx.close()
    # ---------------- unverified email
    ctx = br.new_context(viewport={'width': 1366, 'height': 900}); pg = new_page(ctx, C_ID)
    go(pg, '/portal/index.html#/buy/strategy-consultation')
    btn = pg.locator('#view button[type=submit]')
    check('P4 unconfirmed email: warning shown and the order button is disabled', pg.locator('[data-email-unconfirmed]').count() == 1 and btn.is_disabled() and has(pg, 'Confirm your email address to buy'))
    pg.click('[data-email-unconfirmed] button'); pg.wait_for_timeout(600)
    check('P4 "Resend confirmation email" works', 'Confirmation email sent' in pg.inner_text('body'))
    # bypass the UI: call the API directly -> server refuses
    res = pg.evaluate("""async () => { const r = await fetch('%s/functions/v1/portal', {method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer x.%s.y'}, body: JSON.stringify({action:'buy', service_id: '%s'})}); return [r.status, await r.text()]; }""" % (
        'https://uqkwygjmhpegfwaxejut.supabase.co', C_ID, db("select id from services where slug='strategy-consultation'")))
    check('P4 server refuses a purchase without a confirmed email even when the UI is bypassed', res[0] == 400 and 'confirm your email' in res[1].lower(), res)
    check('P4 no invoice created for the unconfirmed client', db("select count(*) from invoices where user_id='%s' and created_at > now() - interval '10 minutes'" % C_ID) == '0')
    ctx.close()
    # ---------------- Buy now from the public site, through login
    ctx = br.new_context(viewport={'width': 1366, 'height': 900})
    ctx.route(lambda u: not u.startswith('http://localhost') and 'supabase.co' not in u, lambda r, req=None: r.abort())
    for pat, body, ct in [('**/cdn.jsdelivr.net/**', UMD, 'application/javascript'), ('**/fonts.googleapis.com/**', '', 'text/css'), ('**/auth/v1/**', '{}', 'application/json'), ('**/rest/v1/**', '[]', 'application/json')]:
        ctx.route(pat, lambda r, req=None, body=body, ct=ct: r.fulfill(status=200, body=body, headers={'Content-Type': ct}))
    ctx.route('**/functions/v1/portal', portal_route)
    ctx.route('**/falling-stars*', lambda r, req=None: r.fulfill(status=200, body='', headers={'Content-Type': 'application/javascript'}))
    pg = ctx.new_page(); pg.goto(SITE + '/services.html', wait_until='domcontentloaded'); pg.wait_for_timeout(800)
    check('S1 Services page: 25 product cards with price and Buy now', pg.locator('article.pc').count() == 25 and pg.locator('article.pc a.pc-buy').count() == 25)
    check('S1 Services page shows no "$7" and no "$5,000"', '$7 ' not in pg.inner_text('main') and '$5,000' not in pg.inner_text('main'))
    pg.click('article#seo-health-audit a.pc-buy'); pg.wait_for_timeout(1500)
    check('S2 Buy now while logged out -> login gate, product remembered', pg.evaluate("localStorage.getItem('st-buy-next')") == '#/buy/seo-health-audit' and 'Log in' in pg.inner_text('body'))
    sess = json.dumps({'access_token': 'x.%s.y' % B_ID, 'refresh_token': 'r', 'expires_at': int(time.time()) + 36000, 'expires_in': 36000, 'token_type': 'bearer', 'user': {'id': B_ID, 'email': EMAIL[B_ID], 'aud': 'authenticated', 'role': 'authenticated'}})
    pg.evaluate("localStorage.setItem('sb-uqkwygjmhpegfwaxejut-auth-token', %s)" % json.dumps(sess))
    pg.goto(SITE + '/portal/index.html', wait_until='domcontentloaded'); pg.wait_for_selector('#app:not([hidden])', timeout=8000); wait_idle(pg, 800)
    check('S2 after logging in the client lands on that product checkout ($35)', pg.evaluate('location.hash') == '#/buy/seo-health-audit' and has(pg, 'SEO health audit') and has(pg, '$35.00'))
    pg.goto(SITE + '/pricing.html', wait_until='domcontentloaded'); pg.wait_for_timeout(500)
    check('S3 Pricing page: 25 menu items with Buy, 3 packages (Recommended in the middle), no "$7" or ranges', pg.locator('.pp-item').count() == 25 and pg.locator('.pp-item a.pp-item-buy[href*="#/buy/"]').count() == 25 and pg.locator('.pp-pack').count() == 3 and pg.locator('.pp-pack').nth(1).get_attribute('class').endswith('is-featured') and '$7 ' not in pg.inner_text('main') and '$220 –' not in pg.inner_text('main'))
    hrefs = pg.eval_on_selector_all('.pp-pack a, .pp-reco a', 'els => els.map(e => e.getAttribute("href"))')
    check('S3 package and consultation buttons open the right checkouts', hrefs == ['portal/index.html#/buy/social-management-lite', 'portal/index.html#/buy/growth-month', 'portal/index.html#/buy/seo-growth-month', 'portal/index.html#/buy/strategy-consultation'], hrefs)
    for page_ in ['index.html', 'login.html', 'order.html', 'team.html', 'refund-policy.html', 'terms-and-conditions.html']:
        pg.goto(SITE + '/' + page_, wait_until='domcontentloaded'); pg.wait_for_timeout(300)
        t = pg.inner_text('body')
        check('S4 %s has no "$7" pricing' % page_, '$7 ' not in t and '$7,' not in t and 'from $7' not in t)
    for w in (360, 768):
        m = br.new_context(viewport={'width': w, 'height': 800}); m.route(lambda u: not u.startswith('http://localhost'), lambda r, req=None: r.abort()); mp = m.new_page()
        mp.route('**/fonts.googleapis.com/**', lambda r: r.fulfill(status=200, body='', headers={'Content-Type': 'text/css'}))
        for page_ in ['services.html', 'pricing.html']:
            mp.goto(SITE + '/' + page_, wait_until='domcontentloaded'); mp.wait_for_timeout(600)
            sw = mp.evaluate('document.documentElement.scrollWidth')
            check('S5 %s at %dpx: no sideways scrolling' % (page_, w), sw <= w + 1, sw)
            if w == 360: mp.screenshot(path='/home/claude/uitest/cat-%s-mobile.png' % page_.split('.')[0], full_page=False)
        m.close()
    pg.goto(SITE + '/services.html', wait_until='domcontentloaded'); pg.wait_for_timeout(800); pg.screenshot(path='/home/claude/uitest/cat-services.png', full_page=True)
    pg.goto(SITE + '/pricing.html', wait_until='domcontentloaded'); pg.wait_for_timeout(800); pg.screenshot(path='/home/claude/uitest/cat-pricing.png', full_page=True)
    br.close()
bad = [e for e in errors if 'favicon' not in e[2]]
check('No JavaScript errors', not bad, bad[:4])
print('\n%d/%d passed' % (sum(1 for r in results if r[1]), len(results)))

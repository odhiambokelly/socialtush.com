import re
from playwright.sync_api import sync_playwright
res=[]; errs=[]
def check(n,c,x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n, '' if c else x)
S='http://localhost:8765'
with sync_playwright() as p:
    br=p.chromium.launch()
    for w in (1366, 390):
        ctx=br.new_context(viewport={'width':w,'height':900}); ctx.route(lambda u: not u.startswith('http://localhost'), lambda r, q=None: r.abort())
        pg=ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(S+'/blog.html', wait_until='domcontentloaded'); pg.wait_for_timeout(500)
        if w==1366:
            check('blog index: 1 featured + 6 cards, 5 topic pills', pg.locator('.bp-feature').count()==1 and pg.locator('.bp-grid .bp-card').count()==6 and pg.locator('.bp-pill').count()==6)
            imgs=pg.evaluate("[...document.images].filter(i=>i.closest('.bp')).map(i=>i.naturalWidth)")
            check('all card images load', imgs and all(x>0 for x in imgs), imgs)
            pg.screenshot(path='/home/claude/uitest/blog-index.png', full_page=True)
        for f in ['is-your-website-quietly-losing-you-customers','who-really-owns-your-business-online','should-you-pay-for-ads-before-fixing-your-google-business-profile','10-rules-to-build-a-wildly-successful-business','email-marketing-for-small-businesses-getting-started','why-your-business-emails-land-in-spam','are-website-visitors-leaving-without-asking']:
            pg.goto(S+'/blog/'+f+'.html', wait_until='domcontentloaded'); pg.wait_for_timeout(300)
            if w==1366:
                links=pg.eval_on_selector_all('.bp-body a[href]','els=>els.map(a=>a.getAttribute("href"))')
                internal=[l for l in links if not l.startswith('http') and not l.startswith('#')]; external=[l for l in links if l.startswith('http')]
                bad=[]
                for l in set(internal):
                    u=l.replace('../','')
                    path=u.split('#')[0].split('?')[0]
                    import os
                    fp='/home/claude/socialtush.com/'+path+('' if path.endswith('.html') else '.html')
                    if not os.path.exists(fp): bad.append(l)
                check(f+': %d internal + %d external links, none broken' % (len(set(internal)), len(set(external))), len(set(internal))>=4 and len(set(external))>=2 and not bad, bad)
                toc=pg.locator('.bp-toc ol a').count(); h2=pg.locator('.bp-body > h2[id]').count()
                check(f+': table of contents matches sections, question box, FAQ, CTA, sources', toc==h2 and toc>=5 and pg.locator('.bp-question').count()==1 and pg.locator('.bp-faq details').count()>=3 and pg.locator('.bp-cta a[href*="pay/"]').count()==1 and pg.locator('.bp-sources li').count()>=2)
                ext=pg.eval_on_selector_all('.bp-body a[href^="http"]','els=>els.every(a=>a.target=="_blank"&&a.rel.includes("noopener"))')
                check(f+': external links open safely in a new tab', ext)
                if f.startswith('is-your'): pg.screenshot(path='/home/claude/uitest/blog-article.png', full_page=True)
            else:
                sw=pg.evaluate('document.documentElement.scrollWidth')
                check(f+' at 390px: no sideways scroll', sw<=391, sw)
                if f.startswith('should'): pg.screenshot(path='/home/claude/uitest/blog-mobile.png', full_page=True)
        ctx.close()
    br.close()
check('no JS errors', not errs, errs[:3])
print('%d/%d passed'%(sum(res),len(res)))

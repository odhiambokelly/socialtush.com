# python3 tests/adstudio/adblock_test.py — the studio must stay usable with ad blockers that hide "ads"-named elements.
from playwright.sync_api import sync_playwright
# Typical cosmetic rules from ad-blocker filter lists (EasyList-style generic hiding).
RULES = '[class^="ads-"],[class*=" ads-"],[class*="-ads "],[class$="-ads"],[id^="ads-"],[id$="-ads"],[id*="-ads-"],.ads,.ad,.adsbox,.ad-banner,.ads-panel,.ads-card,[class*="advert"],[id*="advert"]{display:none!important}'
res=[]
def check(n,c,x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n, '' if c else x)
with sync_playwright() as p:
    br=p.chromium.launch(); pg=br.new_page(viewport={'width':1280,'height':900})
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://localhost') else r.abort())
    pg.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=%r;document.head.appendChild(s);});" % RULES)
    pg.goto('http://localhost:8765/ai-ad-generator.html'); pg.wait_for_timeout(1500)
    for t in ['builder','improve','research','planner','assistant','results']:
        pg.click(f'[data-tab={t}]'); pg.wait_for_timeout(150)
        h=pg.evaluate(f"document.querySelector('[data-panel={t}]').getBoundingClientRect().height")
        check(f'{t} panel visible with ad-blocker rules', h>100, h)
    check('engine card visible', pg.evaluate("document.getElementById('stu-engine').getBoundingClientRect().height")>40)
    pg.click('[data-tab=builder]'); pg.wait_for_timeout(150)
    check('business form visible', pg.evaluate("document.getElementById('f-business').getBoundingClientRect().height")>10)
    br.close()
print(f'{sum(res)}/{len(res)} passed')

#!/usr/bin/env python3
"""Build the product sections of services.html and pricing.html from supabase/catalogue-2026.sql,
so the public pages always show exactly the prices that the database charges.
Usage: python3 tools/build-catalogue-pages.py"""
import re, json, html, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SQL = open(os.path.join(ROOT, 'supabase/catalogue-2026.sql'), encoding='utf-8').read()

CATS = [('social-media', 'Social media'), ('design-branding', 'Design & branding'), ('seo', 'SEO & Google visibility'),
        ('websites-email', 'Websites & email'), ('content-ads', 'Content, ads & growth')]
CAT_INTRO = {
    'social-media': 'Look professional on social media and turn followers into customers.',
    'design-branding': 'A brand people remember, from your first business card to a full identity.',
    'seo': 'Get found on Google Search and Google Maps by people looking for what you sell.',
    'websites-email': 'Websites, online stores and email that work and keep working.',
    'content-ads': 'Content and ads that bring visitors, leads and sales.'}

rx = re.compile(r"\('([a-z-]+)', '((?:[^']|'')+)', '([a-z0-9-]+)', (\d+),\s*'((?:[^']|'')+)',\s*E'((?:[^']|'')+)', (\d+)\)", re.S)
products = [dict(cat=m[0], name=m[1].replace("''", "'"), slug=m[2], price=int(m[3]), summary=m[4].replace("''", "'"),
                 items=[x for x in m[5].replace("''", "'").split('\\n') if x], sort=int(m[6])) for m in rx.findall(SQL)]
assert len(products) == 25, len(products)
products.sort(key=lambda p: p['sort'])
e = html.escape
def buy_url(p): return 'portal/index.html#/buy/' + p['slug']

# ---------------------------------------------------------------- services.html
def card(p):
    ticks = ''.join('<li>%s</li>' % e(i) for i in p['items'])
    return ('<article class="pc reveal" id="%s"><div class="pc-top"><h3>%s</h3><p class="pc-price"><b>$%d</b><span>%s</span></p></div>'
            '<p class="pc-sum">%s</p><ul class="ticks">%s</ul><a class="btn btn-primary pc-buy" href="%s">Buy now &ndash; $%d</a></article>') % (
        p['slug'], e(p['name']), p['price'], 'per month' if '(per month)' in p['name'] else 'fixed price', e(p['summary']), ticks, buy_url(p), p['price'])

sections = []
for slug, title in CATS:
    ps = [p for p in products if p['cat'] == slug]
    sections.append('<section class="pc-sec" id="cat-%s" aria-labelledby="h-%s"><div class="wrap"><div class="pc-head"><h2 id="h-%s">%s</h2><p>%s</p></div><div class="pc-grid">%s</div></div></section>'
                    % (slug, slug, slug, e(title), e(CAT_INTRO[slug]), ''.join(card(p) for p in ps)))
chips = '<nav class="chips" aria-label="Jump to a category"><ul class="wrap" style="padding-left:20px;padding-right:20px">%s</ul></nav>' % ''.join(
    '<li><a href="#cat-%s">%s</a></li>' % (s, e(t)) for s, t in CATS)

FAQ = [
    ('How much do your services cost?', 'Every service has one fixed price, from $15 to $220. The price you see is the full price you pay: nothing is added at checkout. Ad spend, hosting, domains and payment provider fees are paid separately where they apply.'),
    ('How do I buy a service?', 'Choose a service and press Buy now. Create a free account (or log in) and confirm your email address. Then place the order and pay the invoice with crypto or card. Our team starts as soon as the payment is confirmed, and you get a receipt by email.'),
    ('Why do I need to confirm my email address?', 'We send your invoice, receipts, project updates and finished files by email, so every order needs a working email address. Confirming it also protects your account from fake sign-ups.'),
    ('How do monthly services work?', 'Services marked "per month" cover one month of work. There is no automatic charge: they renew only if you order again for the next month.'),
    ('Can I buy more than one service?', 'Yes. Buy each service you need, or send us a request for a larger custom project and we will quote it as one job.'),
    ('What is your refund policy?', 'Please read our refund policy before ordering. If something is not right, contact us and we will work with you to fix it.'),
]
faq_html = ''.join('<details><summary>%s</summary><p>%s</p></details>' % (e(q), e(a).replace('refund policy', '<a href="refund-policy">refund policy</a>', 1) if 'refund policy' in a else e(a)) for q, a in FAQ)

services_main = '''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / Services</nav>
  <h1>Fixed-price digital marketing services</h1>
  <p class="lead">25 services with clear, fixed prices from $15 to $220. Buy online in minutes, and our team starts as soon as your payment is confirmed.</p>
  <div class="hero-ctas" style="margin:0"><a class="btn btn-primary" href="#cat-social-media">Browse services</a><a class="btn btn-ghost" href="order">Request a custom quote</a></div>
</div></section>
%s
%s
<section class="alt"><div class="wrap">
  <div class="section-head reveal"><span class="kicker">How it works</span><h2>Buy in four simple steps</h2></div>
  <ol class="pc-steps">
    <li><b>Choose a service</b><span>Every price is the full price you pay.</span></li>
    <li><b>Create your account</b><span>Sign up free and confirm your email address.</span></li>
    <li><b>Pay your invoice</b><span>Crypto or card. You get a receipt by email.</span></li>
    <li><b>We get to work</b><span>Follow progress and download files in your dashboard.</span></li>
  </ol>
  <p class="pc-note">Ad spend, hosting, domains and payment provider fees are paid separately where they apply. Monthly services renew only if you order again.</p>
</div></section>
<section><div class="wrap">
  <div class="section-head reveal"><span class="kicker">Questions</span><h2>Frequently asked questions</h2></div>
  <div class="faq reveal">%s</div>
</div></section>
<section style="padding-top:0"><div class="wrap"><div class="pricing-band reveal">
  <div><h2>Ready to get started?</h2><p>Pick a service above, or tell us about a bigger project and get a custom quote.</p><div class="hero-ctas" style="margin:0"><a class="btn btn-yellow" href="#cat-social-media">Browse services</a><a class="btn btn-ghost" href="order">Request a custom quote</a></div></div>
  <ul class="checks"><li>Fixed prices from $15</li><li>Pay with crypto or card</li><li>Receipt for every payment</li><li>Track progress in your dashboard</li></ul>
</div></div></section>
</main>''' % (chips, '\n'.join(sections), faq_html)

def offer_catalog():
    return {"@type": "OfferCatalog", "name": "SocialTush services", "url": "https://socialtush.com/services",
            "itemListElement": [{"@type": "OfferCatalog", "name": t, "itemListElement": [
                {"@type": "Offer", "price": str(p['price']), "priceCurrency": "USD", "availability": "https://schema.org/InStock", "url": "https://socialtush.com/services#" + p['slug'],
                 "itemOffered": {"@type": "Service", "name": p['name'], "description": p['summary'], "provider": {"@type": "Organization", "name": "SocialTush", "url": "https://socialtush.com/"}}}
                for p in products if p['cat'] == s]} for s, t in CATS]}

def patch(path, main_html, title, desc, graph_extra, faq=None):
    s = open(path, encoding='utf-8').read()
    s = re.sub(r'<main id="main">.*?</main>', lambda m: main_html, s, count=1, flags=re.S)
    s = re.sub(r'<title>.*?</title>', '<title>%s</title>' % title, s, count=1)
    for pat in (r'(<meta name="description" content=")[^"]*', r'(<meta property="og:description" content=")[^"]*', r'(<meta name="twitter:description" content=")[^"]*'):
        s = re.sub(pat, lambda m: m.group(1) + desc, s, count=1)
    for pat in (r'(<meta property="og:title" content=")[^"]*', r'(<meta name="twitter:title" content=")[^"]*'):
        s = re.sub(pat, lambda m: m.group(1) + title, s, count=1)
    scripts = re.findall(r'<script type="application/ld\+json">.*?</script>', s, flags=re.S)
    g = json.loads(scripts[0][len('<script type="application/ld+json">'):-len('</script>')])
    g['@graph'] = [x for x in g['@graph'] if x.get('@type') == 'BreadcrumbList'] + graph_extra
    s = s.replace(scripts[0], '<script type="application/ld+json">' + json.dumps(g, ensure_ascii=False) + '</script>', 1)
    for old in scripts[1:]:
        s = s.replace(old, '', 1)
    if faq:
        s = s.replace('</head>', '<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in faq]}, ensure_ascii=False) + '</script>\n</head>', 1)
    if 'catalogue.css' not in s:
        s = s.replace('<link rel="stylesheet" href="assets/css/home.css?v=18">', '<link rel="stylesheet" href="assets/css/home.css?v=18">\n<link rel="stylesheet" href="assets/css/catalogue.css?v=1">', 1)
    open(path, 'w', encoding='utf-8').write(s)

patch(os.path.join(ROOT, 'services.html'), services_main, 'Fixed-Price Social Media, SEO &amp; Website Services | SocialTush',
      'Buy 25 fixed-price digital marketing services from $15 to $220: social media, logo and branding, SEO, Google Business Profile, websites, email, ads and content.',
      [offer_catalog()], FAQ)

# ---------------------------------------------------------------- pricing.html
rows = []
for slug, title in CATS:
    trs = ''.join('<tr><td><a href="services#%s">%s</a></td><td class="pr">$%d%s</td><td><a class="btn btn-primary btn-sm" href="%s">Buy now</a></td></tr>' % (
        p['slug'], e(p['name'].replace(' (per month)', '')), p['price'], ' <small>/ month</small>' if '(per month)' in p['name'] else '', buy_url(p))
        for p in products if p['cat'] == slug)
    rows.append('<div class="pt-block reveal"><h2>%s</h2><table class="pt"><thead><tr><th scope="col">Service</th><th scope="col">Price</th><th scope="col"><span class="sr-only">Buy</span></th></tr></thead><tbody>%s</tbody></table></div>' % (e(title), trs))
pricing_main = '''<main id="main">
<section class="page-hero"><div class="wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / Pricing</nav>
<h1>Simple, fixed pricing</h1><p class="lead" style="margin:0">25 services from $15 to $220. The price you see is the full price you pay. Create a free account, confirm your email and buy online.</p></div></section>
<section><div class="wrap"><div class="pt-wrap">%s</div>
<p class="pc-note">Prices in US dollars. Ad spend, hosting, domains and payment provider fees are paid separately where they apply. Monthly services renew only if you order again. Pay with crypto or card; you get a receipt for every payment. <a href="services">See what each service includes</a>.</p>
</div></section>
<section class="alt"><div class="wrap"><div class="contact-cta" style="max-width:820px;margin:0 auto">
<h2>Need something bigger?</h2><p>For larger or ongoing projects that are not listed, tell us what you need and we will send a custom quote.</p>
<div class="hero-ctas"><a class="btn btn-yellow" href="order">Request a custom quote</a><a class="btn btn-ghost" href="contact-us">Send us a message</a></div></div></div></section>
</main>''' % '\n'.join(rows)
patch(os.path.join(ROOT, 'pricing.html'), pricing_main, 'Pricing: Fixed-Price Services from $15 | SocialTush',
      'SocialTush pricing: 25 fixed-price services from $15 to $220 for social media, branding, SEO, websites, email, ads and content. The price you see is the price you pay.',
      [offer_catalog()])
print('built services.html and pricing.html from', len(products), 'products')

#!/usr/bin/env python3
# After running this generator, run tools/seo-keywords.py: it sets each page's target keyword in titles, descriptions and H1s.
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
def buy_url(p): return 'pay/' + p['slug']

# ---------------------------------------------------------------- services.html
def card(p):
    ticks = ''.join('<li>%s</li>' % e(i) for i in p['items'])
    return ('<article class="pc reveal" id="%s"><div class="pc-top"><h3>%s</h3><p class="pc-price"><b>$%d</b><span>%s</span></p></div>'
            '<p class="pc-sum">%s</p><ul class="ticks">%s</ul><a class="btn btn-primary pc-buy" href="%s">Buy now &ndash; $%d</a><p class="pc-pay">Pay by card or crypto</p></article>') % (
        p['slug'], e(p['name']), p['price'], 'fixed price', e(p['summary']), ticks, buy_url(p), p['price'])

sections = []
for slug, title in CATS:
    ps = [p for p in products if p['cat'] == slug]
    sections.append('<section class="pc-sec" id="cat-%s" aria-labelledby="h-%s"><div class="wrap"><div class="pc-head"><h2 id="h-%s">%s</h2><p>%s</p></div><div class="pc-grid">%s</div></div></section>'
                    % (slug, slug, slug, e(title), e(CAT_INTRO[slug]), ''.join(card(p) for p in ps)))
chips = '<nav class="chips" aria-label="Jump to a category"><ul class="wrap" style="padding-left:20px;padding-right:20px">%s</ul></nav>' % ''.join(
    '<li><a href="#cat-%s">%s</a></li>' % (s, e(t)) for s, t in CATS)

FAQ = [
    ('How much do your services cost?', 'Every service has one fixed price, starting from $15. The price you see is the full price you pay: nothing is added at checkout. Ad spend, hosting, domains and payment provider fees are paid separately where they apply.'),
    ('How do I buy a service?', 'Every service has its own payment page. Press Buy now, enter your name and email address, and type the 6-digit code we email you. Then pay by card or crypto. Our team starts as soon as the payment is confirmed, and you get a receipt by email.'),
    ('Why do you email me a code?', 'We send your invoice, receipts, project updates and finished files by email, so every order needs a working email address. The code confirms the address is yours before you pay.'),
    ('Can I pay by card?', 'Yes. Every service can be paid by debit or credit card, or with crypto, on a secure payment page from our payment partner. We never see or store your card details.'),
    ('Can I buy more than one service?', 'Yes. Buy each service you need, or send us a request for a larger custom project and we will quote it as one job.'),
    ('What is your refund policy?', 'Please read our refund policy before ordering. If something is not right, contact us and we will work with you to fix it.'),
]
faq_html = ''.join('<details><summary>%s</summary><p>%s</p></details>' % (e(q), e(a).replace('refund policy', '<a href="refund-policy">refund policy</a>', 1) if 'refund policy' in a else e(a)) for q, a in FAQ)

services_main = '''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / Services</nav>
  <h1>Fixed-price digital marketing services</h1>
  <p class="lead">25 services with clear, fixed prices starting from $15. Buy online in minutes, and our team starts as soon as your payment is confirmed.</p>
  <div class="hero-ctas" style="margin:0"><a class="btn btn-primary" href="#cat-social-media">Browse services</a><a class="btn btn-ghost" href="order">Request a custom quote</a></div>
</div></section>
%s
%s
<section class="alt"><div class="wrap">
  <div class="section-head reveal"><span class="kicker">How it works</span><h2>Buy in four simple steps</h2></div>
  <ol class="pc-steps">
    <li><b>Choose a service</b><span>Every price is the full price you pay.</span></li>
    <li><b>Enter your name and email</b><span>Confirm your email with the code we send you.</span></li>
    <li><b>Pay by card or crypto</b><span>Secure checkout. You get a receipt by email.</span></li>
    <li><b>We get to work</b><span>Follow progress and download files in your dashboard.</span></li>
  </ol>
  <p class="pc-note">Ad spend, hosting, domains and payment provider fees are paid separately where they apply.</p>
</div></section>
<section><div class="wrap">
  <div class="section-head reveal"><span class="kicker">Questions</span><h2>Frequently asked questions</h2></div>
  <div class="faq reveal">%s</div>
</div></section>
<section style="padding-top:0"><div class="wrap"><div class="pricing-band reveal">
  <div><h2>Ready to get started?</h2><p>Pick a service above, or tell us about a bigger project and get a custom quote.</p><div class="hero-ctas" style="margin:0"><a class="btn btn-yellow" href="#cat-social-media">Browse services</a><a class="btn btn-ghost" href="order">Request a custom quote</a></div></div>
  <ul class="checks"><li>Fixed prices from $15</li><li>Pay by card or crypto</li><li>Receipt for every payment</li><li>Track progress in your dashboard</li></ul>
</div></div></section>
</main>''' % (chips, '\n'.join(sections), faq_html)

def offer_catalog():
    return {"@type": "OfferCatalog", "name": "SocialTush services", "url": "https://socialtush.com/services",
            "itemListElement": [{"@type": "OfferCatalog", "name": t, "itemListElement": [
                {"@type": "Offer", "price": str(p['price']), "priceCurrency": "USD", "availability": "https://schema.org/InStock", "url": "https://socialtush.com/pay/" + p['slug'],
                 "itemOffered": {"@type": "Service", "name": p['name'], "description": p['summary'], "provider": {"@type": "Organization", "name": "SocialTush", "url": "https://socialtush.com/"}}}
                for p in products if p['cat'] == s]} for s, t in CATS]}

def patch(path, main_html, title, desc, graph_extra, faq=None):
    s = open(path, encoding='utf-8').read()
    s = re.sub(r'<main id="main"[^>]*>.*?</main>', lambda m: main_html, s, count=1, flags=re.S)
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
        s = s.replace('<link rel="stylesheet" href="assets/css/home.css?v=18">', '<link rel="stylesheet" href="assets/css/home.css?v=18">\n<link rel="stylesheet" href="assets/css/catalogue.css?v=2">', 1)
    open(path, 'w', encoding='utf-8').write(s)

patch(os.path.join(ROOT, 'services.html'), services_main, 'Fixed-Price Social Media, SEO &amp; Website Services | SocialTush',
      'Buy fixed-price digital marketing services from $15: social media, logo and branding, SEO, Google Business Profile, websites, email, ads and content.',
      [offer_catalog()], FAQ)

# ---------------------------------------------------------------- pricing.html (premium agency layout)
BY = {p['slug']: p for p in products}
PACKS = [('Starter', 'social-management-lite', False), ('Recommended', 'growth-package', True), ('Visibility', 'seo-growth-package', False)]
def pack(label, slug, featured):
    p = BY[slug]
    items = p['items']
    return ('<article class="pp-pack%s"><div class="pp-pack-label">%s%s</div><h3>%s</h3><p class="pp-pack-sum">%s</p>'
            '<p class="pp-pack-price"><span class="cur">$</span>%d<span class="per">fixed price</span></p>'
            '<ul class="pp-list">%s</ul><a class="pp-btn%s" href="%s">Choose %s</a><p class="pp-pack-pay">Pay by card or crypto</p></article>') % (
        ' is-featured' if featured else '', e(label), '<span class="pp-ribbon">Most complete</span>' if featured else '',
        e(p['name']), e(p['summary']), p['price'], ''.join('<li>%s</li>' % e(i) for i in items),
        ' pp-btn-gold' if featured else '', buy_url(p), e(p['name'].replace('Done-for-you ', '')))
def menu_row(p):
    return ('<li class="pp-item"><div class="pp-item-main"><a class="pp-item-name" href="services#%s">%s</a><span class="pp-item-sum">%s</span></div>'
            '<span class="pp-dots" aria-hidden="true"></span><span class="pp-item-price">$%d</span><a class="pp-item-buy" href="%s" aria-label="Buy %s">Buy</a></li>') % (
        p['slug'], e(p['name']), e(p['summary']), p['price'], buy_url(p), e(p['name']))
menu = ''.join('<section class="pp-cat" id="menu-%s"><h3>%s</h3><ul class="pp-menu">%s</ul></section>' % (
    slug, e(title), ''.join(menu_row(p) for p in products if p['cat'] == slug)) for slug, title in CATS)
cons = BY['strategy-consultation']
ICON = {
 'team': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
 'tag': '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/>',
 'doc': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h6"/>',
 'chart': '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
 'lock': '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
 'mail': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
 'card': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
 'shield': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'}
def ic(k): return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">%s</svg>' % ICON[k]
PFAQ = [
 ('Are these the full prices?', 'Yes. Each service has one fixed price, shown in US dollars. Nothing is added at checkout. Ad spend, hosting, domains and payment provider fees are paid separately where they apply, and we always say so on the service.'),
 ('How do I pay?', 'Every service has its own secure payment page. Enter your name and email, type the 6-digit code we email you, then pay by card or crypto. You receive a PDF receipt by email for every payment.'),
 ('Can I pay by card?', 'Yes. Debit and credit cards are accepted on every service, as well as crypto. Payments go through our payment partner, so we never see or store your card details.'),
 ('Why do you confirm my email address?', 'Your invoice, receipts, progress updates and finished files are sent to your email address, so we confirm it with a code before you pay.'),
 ('Are there automatic or recurring charges?', 'No. Each price is a single payment for the service. Nothing is charged again unless you place a new order yourself.'),
 ('What if I need something not listed?', 'Tell us about your project and we will send a custom quote before any work starts.'),
]
pricing_main = """<main id="main" class="pp">
<section class="pp-hero"><div class="wrap">
  <nav class="crumbs pp-crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / Pricing</nav>
  <p class="pp-eyebrow">Pricing</p>
  <h1>Premium digital services, <em>honestly</em> priced.</h1>
  <p class="pp-lead">Fixed prices, a dedicated team and no surprises. Choose a package or pick exactly the service you need, starting from $%(min)d.</p>
  <div class="pp-cta"><a class="pp-btn pp-btn-gold" href="#packages">View packages</a><a class="pp-btn pp-btn-line" href="#menu">Full service menu</a></div>
  <ul class="pp-trust"><li>%(i_tag)s Fixed prices from $%(min)d</li><li>%(i_card)s Pay by card or crypto</li><li>%(i_doc)s Invoice and receipt for every payment</li><li>%(i_chart)s Track progress in your dashboard</li></ul>
</div></section>

<section class="pp-sec" id="packages"><div class="wrap">
  <div class="pp-head"><p class="pp-eyebrow dark">Growth packages</p><h2>Growth, handled for you</h2><p>Hand your marketing to our team. One fixed payment, no contracts and no automatic charges.</p></div>
  <div class="pp-packs">%(packs)s</div>
  <p class="pp-fine">Ad spend is paid directly to Meta or Google.</p>
  <div class="pp-reco"><div class="pp-reco-badge">Recommended first step</div><div class="pp-reco-body"><h3>Not sure where to start?</h3><p>Book a strategy consultation. We review your social media, website or ads and send you a written action plan.</p></div><div class="pp-reco-price"><b>$%(cons_price)d</b><a class="pp-btn pp-btn-dark" href="%(cons_url)s">Book consultation</a></div></div>
</div></section>

<section class="pp-sec pp-menu-sec" id="menu"><div class="wrap">
  <div class="pp-head"><p class="pp-eyebrow dark">Service menu</p><h2>Every service, one clear price</h2><p>Choose exactly what you need. Every price below is the full price you pay, by card or crypto.</p></div>
  <div class="pp-paybar">%(i_card)s<span><b>Card</b> Debit and credit cards</span><span class="sep"></span>%(i_lock)s<span><b>Crypto</b> Pay with cryptocurrency</span><span class="sep"></span>%(i_mail)s<span><b>Own payment link</b> for every service</span></div>
  <nav class="pp-tabs" aria-label="Service categories">%(tabs)s</nav>
  <div class="pp-cats">%(menu)s</div>
</div></section>

<section class="pp-sec pp-incl"><div class="wrap">
  <div class="pp-head"><p class="pp-eyebrow dark">With every order</p><h2>What you can count on</h2></div>
  <div class="pp-incl-grid">
    <div>%(i_team)s<h3>A dedicated team</h3><p>Designers, writers and marketers work on your order, and you can reach us through your dashboard or support.</p></div>
    <div>%(i_tag)s<h3>One fixed price</h3><p>The price you see is the price you pay. Anything extra, like ad spend, is stated up front.</p></div>
    <div>%(i_doc)s<h3>Proper paperwork</h3><p>Every order has an invoice, and every payment gets a numbered PDF receipt by email.</p></div>
    <div>%(i_chart)s<h3>Progress you can see</h3><p>Follow your project, approve work and download files in your client dashboard.</p></div>
  </div>
</div></section>

<section class="pp-sec"><div class="wrap"><div class="pp-safe">
  <div class="pp-safe-main"><p class="pp-eyebrow dark">Pay with confidence</p><h2>Secure, transparent payments</h2>
  <ul class="pp-safe-list"><li>%(i_lock)s<span><b>Secure checkout.</b> Pay by card or crypto through our payment partner. We never see or store your card details.</span></li>
  <li>%(i_mail)s<span><b>Confirmed email only.</b> We email you a code before payment, so your invoices, receipts and files always reach you.</span></li>
  <li>%(i_shield)s<span><b>Clear policies.</b> Read our <a href="refund-policy">refund policy</a> and <a href="terms-and-conditions">terms</a> before you order.</span></li></ul></div>
  <div class="pp-safe-side"><h3>Talk to us first</h3><p>Questions about a service or a bigger project? We reply quickly.</p><a class="pp-btn pp-btn-dark" href="contact-us">Contact us</a><a class="pp-link" href="order">Request a custom quote &rarr;</a></div>
</div></div></section>

<section class="pp-sec pp-faq-sec"><div class="wrap">
  <div class="pp-head"><p class="pp-eyebrow dark">Questions</p><h2>Pricing questions</h2></div>
  <div class="faq pp-faq">%(faq)s</div>
</div></section>

<section class="pp-final"><div class="wrap"><h2>Ready when you are.</h2><p>Pick a package or a single service and our team gets started as soon as your payment is confirmed.</p>
<div class="pp-cta"><a class="pp-btn pp-btn-gold" href="#packages">View packages</a><a class="pp-btn pp-btn-line" href="services">See what each service includes</a></div></div></section>
</main>""" % dict(min=min(p['price'] for p in products), packs=''.join(pack(*x) for x in PACKS), cons_price=cons['price'], cons_url=buy_url(cons),
    tabs=''.join('<a href="#menu-%s">%s</a>' % (s_, e(t)) for s_, t in CATS), menu=menu,
    faq=''.join('<details><summary>%s</summary><p>%s</p></details>' % (e(q), e(a)) for q, a in PFAQ),
    **{'i_' + k: ic(k) for k in ICON})
patch(os.path.join(ROOT, 'pricing.html'), pricing_main, 'Pricing: Premium Digital Marketing Services from $%d | SocialTush' % min(p['price'] for p in products),
      'Fixed-price social media, branding, SEO, website and ads services from $%d. Packages or single services, paid securely by card or crypto with a receipt for every payment.' % min(p['price'] for p in products),
      [offer_catalog()], PFAQ)
ps = open(os.path.join(ROOT, 'pricing.html'), encoding='utf-8').read()
if 'pricing-premium.css' not in ps:
    ps = ps.replace('<link rel="stylesheet" href="assets/css/catalogue.css?v=2">', '<link rel="stylesheet" href="assets/css/catalogue.css?v=2">\n<link rel="stylesheet" href="assets/css/pricing-premium.css?v=2">', 1)
if 'family=Fraunces' not in ps:
    ps = ps.replace('family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap', 'family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,500&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap', 1)
open(os.path.join(ROOT, 'pricing.html'), 'w', encoding='utf-8').write(ps)
print('built services.html and pricing.html from', len(products), 'products')

# ---------------------------------------------------------------- pay/<slug>.html: one payment page (and link) per service
CAT_NAME = dict(CATS)
base = open(os.path.join(ROOT, 'pricing.html'), encoding='utf-8').read()
base = re.sub(r'<script type="application/ld\+json">.*?</script>\n?', '', base, flags=re.S)
base = base.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">', 1)
base = base.replace('<link rel="stylesheet" href="assets/css/pricing-premium.css?v=2">', '<link rel="stylesheet" href="assets/css/pricing-premium.css?v=2">\n<link rel="stylesheet" href="assets/css/pay.css?v=1">', 1)
base = base.replace('<script src="assets/js/auth-nav.js?v=3"></script>', '<script src="assets/js/auth-nav.js?v=3"></script>\n<script src="assets/js/pay.js?v=1"></script>', 1)
assert 'pay.js' in base and 'pay.css' in base and '<base href="/">' in base
os.makedirs(os.path.join(ROOT, 'pay'), exist_ok=True)
for name in os.listdir(os.path.join(ROOT, 'pay')):
    if name.endswith('.html'): os.remove(os.path.join(ROOT, 'pay', name))

def pay_page(p):
    url = 'https://socialtush.com/pay/' + p['slug']
    title = '%s: $%d | Pay online by card or crypto | SocialTush' % (p['name'], p['price'])
    desc = '%s Fixed price $%d. Pay securely by card or crypto and get a receipt by email.' % (p['summary'], p['price'])
    extras = [i for i in p['items'] if re.search(r'paid separately', i, re.I)]
    main_html = '''<main id="main" class="pp pay" data-service="%(slug)s">
<section class="pay-sec"><div class="wrap">
  <nav class="crumbs pay-crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="pricing">Pricing</a> / %(name)s</nav>
  <div class="pay-grid">
    <div class="pay-intro">
      <p class="pp-eyebrow dark">%(cat)s</p>
      <h1>%(name)s</h1>
      <p class="pay-sum">%(sum)s</p>
    </div>
    <aside class="pay-card" aria-label="Payment">
      <div class="pay-total"><span>Total</span><b><small>$</small>%(price)d</b><em>USD &middot; fixed price</em></div>
      <ul class="pay-methods" aria-label="Accepted payment methods"><li>%(i_card)s Card</li><li>%(i_lock)s Crypto</li></ul>

      <form class="pay-step" id="pay-start" novalidate>
        <div class="pay-field"><label for="pay-name">Full name</label><input id="pay-name" name="name" autocomplete="name" required minlength="2" maxlength="100"></div>
        <div class="pay-field"><label for="pay-email">Email address</label><input id="pay-email" name="email" type="email" inputmode="email" autocomplete="email" required maxlength="254"></div>
        <div class="pay-hp" aria-hidden="true"><label for="pay-website">Leave empty</label><input id="pay-website" name="website" tabindex="-1" autocomplete="off"></div>
        <button class="pp-btn pp-btn-gold pay-btn" type="submit">Continue to payment</button>
        <p class="pay-small">We email you a 6-digit code to confirm your address. By continuing you agree to our <a href="terms-and-conditions">terms</a> and <a href="refund-policy">refund policy</a>.</p>
      </form>

      <form class="pay-step" id="pay-verify" novalidate hidden>
        <p class="pay-note">We sent a 6-digit code to <b data-email></b>. It is valid for 15 minutes. Check your spam folder if you do not see it.</p>
        <div class="pay-field"><label for="pay-code">Confirmation code</label><input id="pay-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required class="pay-code"></div>
        <button class="pp-btn pp-btn-gold pay-btn" type="submit">Confirm and continue</button>
        <p class="pay-links"><button type="button" class="pay-link" data-resend>Send a new code</button><button type="button" class="pay-link" data-change>Change name or email</button></p>
      </form>

      <div class="pay-step" id="pay-ready" hidden>
        <p class="pay-ok">%(i_shield)s<span>Email confirmed. Invoice <b data-invoice></b> is ready.</span></p>
        <p class="pay-choose">Choose how you want to pay $%(price)d:</p>
        <a class="pp-btn pp-btn-gold pay-btn" data-card href="#" rel="noopener">%(i_card)s Pay by card</a>
        <a class="pp-btn pp-btn-dark pay-btn" data-crypto href="#" rel="noopener">%(i_lock)s Pay with crypto</a>
        <p class="pay-small">After payment you get a PDF receipt by email and our team starts work. Follow your order in your <a href="portal/">dashboard</a>. First time? Use <a href="forgot-password">Forgot password</a> with this email to set your password.</p>
      </div>

      <p class="pay-err" role="alert" hidden></p>
      <noscript><p class="pay-err">Please turn on JavaScript to pay online, or <a href="contact-us">contact us</a>.</p></noscript>
      <p class="pay-secure">%(i_lock)s Secure checkout by our payment partner. We never see or store your card details.</p>
    </aside>
    <div class="pay-details">
      <h2>What you get</h2>
      <ul class="pp-list">%(items)s</ul>
      <ul class="pay-assure">
        <li>%(i_tag)s<span><b>One fixed price.</b> $%(price)d is the full price; nothing is added at checkout.%(extra)s</span></li>
        <li>%(i_doc)s<span><b>Proper paperwork.</b> An invoice for your order and a numbered PDF receipt by email.</span></li>
        <li>%(i_chart)s<span><b>Progress you can see.</b> Follow your order and download files in your client dashboard.</span></li>
      </ul>
      <p class="pay-more">Need something else? <a href="pricing">See all prices</a> or <a href="order">request a custom quote</a>.</p>
    </div>
  </div>
</div></section>
</main>''' % dict(slug=p['slug'], name=e(p['name']), cat=e(CAT_NAME[p['cat']]), sum=e(p['summary']), price=p['price'],
                  items=''.join('<li>%s</li>' % e(i) for i in p['items']),
                  extra=' Third-party costs marked &ldquo;paid separately&rdquo; are not included.' if extras else '',
                  **{'i_' + k: ic(k) for k in ICON})
    s = re.sub(r'<main id="main"[^>]*>.*?</main>', lambda m: main_html, base, count=1, flags=re.S)
    s = re.sub(r'<title>.*?</title>', '<title>%s</title>' % e(title), s, count=1)
    for pat in (r'(<meta name="description" content=")[^"]*', r'(<meta property="og:description" content=")[^"]*', r'(<meta name="twitter:description" content=")[^"]*'):
        s = re.sub(pat, lambda m: m.group(1) + e(desc), s, count=1)
    for pat in (r'(<meta property="og:title" content=")[^"]*', r'(<meta name="twitter:title" content=")[^"]*'):
        s = re.sub(pat, lambda m: m.group(1) + e(title), s, count=1)
    s = s.replace('<link rel="canonical" href="https://socialtush.com/pricing"/>', '<link rel="canonical" href="%s"/>' % url, 1)
    s = s.replace('<meta property="og:url" content="https://socialtush.com/pricing">', '<meta property="og:url" content="%s">' % url, 1)
    s = s.replace('href="#main"', 'href="pay/%s#main"' % p['slug'])
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": "https://socialtush.com/"},
            {"@type": "ListItem", "position": 2, "name": "Pricing", "item": "https://socialtush.com/pricing"},
            {"@type": "ListItem", "position": 3, "name": p['name'], "item": url}]},
        {"@type": "Service", "name": p['name'], "description": p['summary'], "serviceType": CAT_NAME[p['cat']], "url": url,
         "provider": {"@type": "Organization", "name": "SocialTush", "url": "https://socialtush.com/"},
         "offers": {"@type": "Offer", "price": str(p['price']), "priceCurrency": "USD", "availability": "https://schema.org/InStock", "url": url}}]}
    s = s.replace('</head>', '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>\n</head>', 1)
    assert 'canonical" href="%s"' % url in s and 'data-service="%s"' % p['slug'] in s
    open(os.path.join(ROOT, 'pay', p['slug'] + '.html'), 'w', encoding='utf-8').write(s)
for p in products: pay_page(p)
print('built', len(products), 'payment pages in pay/')

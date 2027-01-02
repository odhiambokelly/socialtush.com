#!/usr/bin/env python3
"""SocialTush footer and internal links: one footer for every page, plus contextual links between related pages.

Run LAST, after any generator that rewrites pages (build-blog.py, build-catalogue-pages.py, build-seo-tools.py ...):
    python3 tools/site-links.py          # apply
    python3 tools/site-links.py --check  # report only, exit 1 if a page would change
Idempotent: running it twice changes nothing the second time. Edit the footer here, not in the pages.
"""
import collections, html, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
if sys.platform == 'win32': ROOT = pathlib.Path('\\\\?\\' + str(ROOT))   # some blog paths are over 260 characters
SKIP = {'_fctest', 'email-templates', 'server', 'tests', 'tools', 'supabase', 'assets', 'extension'}
CHECK = '--check' in sys.argv

# ---------------------------------------------------------------- footer
COLS = [
  ('Services', [('services#cat-social-media', 'Social media marketing'), ('services#cat-seo', 'SEO &amp; backlinks'),
                ('services#cat-websites-email', 'Websites &amp; business email'), ('services#cat-design-branding', 'Logo &amp; brand design'),
                ('services#cat-content-ads', 'Content &amp; online ads'), ('schedule-booking', 'Book a consultation')]),
  ('Company', [('about-us', 'About us'), ('team', 'Our team'), ('pricing', 'Pricing'), ('blog', 'Blog'), ('affiliate', 'Affiliate program')]),
  ('Support', [('contact-us', 'Contact us'), ('order', 'Request a custom quote'), ('login', 'Log in'), ('signup', 'Create an account')]),
]
TOOLS = [
  ('Images &amp; files', [('image-compressor', 'Image compressor'), ('file-compressor', 'File compressor'), ('image-resizer', 'Image resizer &amp; cropper'),
                      ('file-converter', 'File converter'), ('pdf-tools', 'PDF tools'), ('qr-code-generator', 'QR code generator')]),
  ('SEO &amp; websites', [('seo-checker', 'SEO checker'), ('website-status-checker', 'Website status checker'), ('url-shortener', 'URL shortener'), ('url-link-extract', 'URL link extract'),
                      ('seo-checklist', 'SEO checklist'), ('html-viewer', 'HTML viewer'), ('code-minifier', 'HTML, CSS &amp; JS minifier')]),
  ('AI tools', [('ai-ad-generator', 'AI ad generator'), ('ai-humanizer', 'AI humanizer &amp; summarizer'), ('ai-image-upscaler', 'AI image upscaler'),
                ('ai-background-remover', 'AI background remover'), ('youtube-seo-generator', 'YouTube SEO generator')]),
  ('Text &amp; code', [('word-counter', 'Word counter'), ('json-formatter', 'JSON formatter'), ('base64-encoder-decoder', 'Base64 encoder &amp; decoder'),
                   ('url-encoder-decoder', 'URL encoder &amp; decoder'), ('color-picker', 'Color picker &amp; gradients')]),
  ('Internet &amp; security', [('domain-age-checker', 'Domain age &amp; availability'), ('ssl-checker', 'SSL certificate checker'), ('ssl-certificate-generator', 'Free SSL certificate'), ('speed-test', 'Internet speed test'), ('ip-checker', 'IP address checker'), ('email-checker', 'Email checker'),
                           ('password-generator', 'Password generator')]),
]
SEO = [('keywords', 'Keyword research'), ('serp', 'SERP analysis'), ('ranks', 'Rank tracking'), ('backlinks', 'Backlink checker'), ('explorer', 'Site explorer'), ('content', 'Content explorer'), ('brand', 'Brand radar'), ('batch', 'Batch analysis'), ('portfolios', 'Portfolios'), ('api', 'Free SEO API')]   # tabs of /seo
ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">%s</svg>'
MAIL = ICON % '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'
TEL = ICON % '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'
PIN = ICON % '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'

def ul(items, pre): return '<ul>' + ''.join(f'<li><a href="{pre}{h}">{t}</a></li>' for h, t in items) + '</ul>'

def footer(pre):
    cols = '\n'.join(f'      <nav class="ft-col" aria-label="{t}"><h3>{t}</h3>{ul(i, pre)}</nav>' for t, i in COLS)
    tools = '\n'.join(f'        <div class="ft-col"><h4>{t}</h4>{ul(i, pre)}</div>' for t, i in TOOLS)
    seo = ''.join(f'<li><a href="{pre}seo#{h}">{t}</a></li>' for h, t in SEO)
    return f'''<footer class="site-footer">
  <div class="wrap">
    <div class="ft-top">
      <div class="ft-brand">
        <a class="brand" href="{pre or './'}"><img src="{pre}assets/images/400_640c7883f383c.png" alt="" width="44" height="44">SocialTush</a>
        <p>Digital marketing for businesses of every size: social media, SEO, websites and ads at fixed prices.</p>
        <ul class="ft-contact">
          <li>{MAIL}<a href="mailto:support@socialtush.com">support@socialtush.com</a></li>
          <li>{TEL}<a href="tel:+254727424569">+254 727 424 569</a></li>
          <li>{PIN}<span>Homa Bay, Kenya</span></li>
        </ul>
      </div>
{cols}
    </div>
    <nav class="ft-tools ft-seo" aria-label="SEO">
      <h3><a href="{pre}seo">SEO</a></h3>
      <ul>{seo}</ul>
    </nav>
    <nav class="ft-tools" aria-label="Free tools">
      <div class="ft-tools-head"><h3>Free tools</h3><a href="{pre}seo-tools">See all SEO tools</a></div>
      <div class="ft-tools-grid">
{tools}
      </div>
    </nav>
    <div class="ft-bottom">
      <span>&copy; <span id="year">2026</span> SocialTush, a brand of Kokombo Fast. All rights reserved.</span>
      <a href="{pre}website-status-checker?url=socialtush.com" class="st-status-foot" data-st-status><span class="st-dot" aria-hidden="true"></span><span data-st-text>Website status</span></a>
      <ul class="ft-legal"><li><a href="{pre}privacy-policy">Privacy policy</a></li><li><a href="{pre}terms-and-conditions">Terms &amp; conditions</a></li><li><a href="{pre}refund-policy">Refund policy</a></li></ul>
    </div>
  </div>
</footer>'''

# ---------------------------------------------------------------- contextual links
# page: [(text now, text with the link)]. Skipped when the new text is already there; an error if neither is found.
HOME = [('social-media-marketing', 'services#cat-social-media', 'See social media services'), ('seo', 'services#cat-seo', 'See SEO services'),
        ('backlink-building', 'pay/seo-growth-package', 'See the SEO growth package'), ('live-website', 'services#cat-websites-email', 'See website packages'),
        ('custom-email-address', 'pay/professional-email-setup', 'See professional email setup'), ('articles-content', 'pay/seo-article-pack', 'See the SEO article pack'),
        ('logo-design', 'pay/logo-design-pack', 'See the logo design pack')]
JI = lambda t: f'<a href="https://jamesinvoicing.com/" target="_blank" rel="noopener">{t}</a>'
HV = lambda t: f'<a href="https://htshieldvpn.com/" target="_blank" rel="noopener">{t}</a>'
EDITS = {
  'pricing.html': [('Pay by card or crypto through our payment partner. We never', f'Pay by card or crypto through our payment partner, {JI("JamesInvoicing")}. We never')],
  'speed-test.html': [('<li>Compare your result with the speed included in your package before contacting your provider.</li>',
     f'<li>Compare your result with the speed included in your package before contacting your provider.</li>\n<li>If you use a VPN, such as {HV("HTShieldVPN for Android and Fire TV")}, test once with it on and once with it off to see how much it changes your speed.</li>')],
  'index.html': [(f'<a class="more" href="services#{a}">Learn more &rarr;</a>', f'<a class="more" href="{h}">{t} &rarr;</a>') for a, h, t in HOME],
  'about-us.html': [
    ('<p>Our services include search engine optimization (SEO), social media marketing, content marketing, email marketing and other digital marketing solutions',
     '<p>Our services include <a href="services#cat-seo">search engine optimization (SEO)</a>, <a href="services#cat-social-media">social media marketing</a>, <a href="services#cat-content-ads">content marketing</a>, email marketing and other <a href="services">digital marketing services</a>'),
    ('<p>For questions about our services or business, please use our <a href="contact-us">contact page</a>.</p>',
     '<p>Meet <a href="team">the people behind SocialTush</a>, see our <a href="pricing">fixed prices</a>, or earn 15% on every client you refer with our <a href="affiliate">affiliate program</a>. For questions about our services or business, please use our <a href="contact-us">contact page</a>.</p>'),
    ('<li>Registered business name: <strong>Kokombo Fast</strong></li>', f'<li>Registered business name: <strong>Kokombo Fast</strong></li>\n<li>Payment partner: {JI("JamesInvoicing")}, for card and crypto invoices</li>\n<li>VPN we recommend: {HV("HTShieldVPN")}, for Android phones, Android TV and Fire TV Stick</li>')],
  'team.html': [
    ('We work with businesses of every size on social media marketing, search engine optimization and backlinks, websites, content and logos.',
     'We work with businesses of every size on <a href="services#cat-social-media">social media marketing</a>, <a href="services#cat-seo">search engine optimization and backlinks</a>, <a href="services#cat-websites-email">websites</a>, content and <a href="services#cat-design-branding">logos</a>. Read more <a href="about-us">about SocialTush</a>.')],
  'affiliate.html': [('<li>Refer clients to SocialTush.</li>', '<li>Refer clients to SocialTush. See the <a href="services">services</a> and <a href="pricing">prices</a> you can offer.</li>')],
  'contact-us.html': [('<p>Brand name: SocialTush<br>Registered business: Kokombo Fast</p>',
     '<p>Brand name: SocialTush<br>Registered business: Kokombo Fast</p><p>Read <a href="about-us">about us</a>, compare our <a href="pricing">prices</a> or <a href="schedule-booking">book a 30-minute consultation</a>.</p>')],
  'schedule-booking.html': [('with crypto or card (JamesInvoicing).', f'with crypto or card ({JI("JamesInvoicing")}).'), ("<br>We'll confirm your time by email.</p>",
     "<br>We'll confirm your time by email.</p><p>Planning paid ads? Book a <a href=\"schedule-booking/social-media-advertising\">social media advertising session</a>, or see all <a href=\"services\">services</a> and <a href=\"pricing\">prices</a>.</p>")],
  'ip-checker.html': [
    ('<a href="password-generator">password generator</a>, learn about our <a href="services#seo">SEO services</a>',
     '<a href="password-generator">password generator</a> or <a href="speed-test">internet speed test</a>, learn about our <a href="services#cat-seo">SEO services</a>'),
    ("so websites see the VPN server's IP address instead of yours. Detection", f"so websites see the VPN server's IP address instead of yours. To hide your own address on an Android phone or TV, you can use {HV('a VPN such as HTShieldVPN')}. Detection")],
  'email-checker.html': [('<a href="services#custom-email-address">custom email address service</a>', '<a href="pay/professional-email-setup">professional email setup</a>')],
  'password-generator.html': [('<a href="ip-checker">IP address checker</a>.</p>', '<a href="ip-checker">IP address checker</a>. You can also run an <a href="speed-test">internet speed test</a>.</p>'),
    ('and save it in your manager.</p>', f'and save it in your manager.</p>\n<p>On public Wi-Fi, {HV("an Android VPN like HTShieldVPN")} also encrypts your connection, but it does not replace strong, unique passwords.</p>')],
  'image-compressor.html': [('<p>Change a file to another format with the <a href="file-converter">file converter</a>.',
     '<p>Shrink PDFs, Office files, video and audio with the <a href="file-compressor">file compressor</a>, or change a file to another format with the <a href="file-converter">file converter</a>.')],
  'qr-code-generator.html': [('<a href="ip-checker">IP address checker</a>.</p>', '<a href="ip-checker">IP address checker</a>. Shorten a long link first with the <a href="url-shortener">URL shortener</a>. To make a file smaller, use the <a href="file-compressor">file compressor</a>.</p>')],
  'keyword-combination-generator.html': [('seo-checker#keywords', 'seo-checker#kw-title')],
  'seo-checklist.html': [('seo-checker#keywords', 'seo-checker#kw-title')],
}
RELATED = {'ssl-checker': [('ssl-certificate-generator', 'Free SSL Certificate Generator'), ('domain-age-checker', 'Domain Age Checker')], 'website-status-checker': [('domain-age-checker', 'Domain Age Checker'), ('url-link-extract', 'URL Link Extract'), ('speed-test', 'Internet Speed Test')], 'url-extractor': [('url-link-extract', 'URL Link Extract')],
           'bulk-url-status-checker': [('url-link-extract', 'URL Link Extract')], 'meta-tag-checker': [('seo-checklist', 'SEO Checklist'), ('seo-chrome-extension', 'SEO Chrome Extension')],
           'heading-structure-analyzer': [('seo-checklist', 'SEO Checklist'), ('seo-chrome-extension', 'SEO Chrome Extension')], 'page-speed-test': [('speed-test', 'Internet Speed Test'), ('seo-checklist', 'SEO Checklist')],
           'mobile-seo-test': [('seo-checklist', 'SEO Checklist')], 'utm-builder': [('url-shortener', 'URL Shortener')], 'redirect-checker': [('url-shortener', 'URL Shortener')], 'link-analyzer': [('seo-chrome-extension', 'SEO Chrome Extension')]}
MOVED = [('https://support.google.com/a/answer/14229414', 'https://support.google.com/mail/answer/14229414')]   # Google's own redirect target

pages = {}
for p in ROOT.rglob('*.html'):
    r = p.relative_to(ROOT)
    if SKIP & set(r.parts[:-1]): continue
    with open(p, encoding='utf-8', newline='') as f: pages[r.as_posix()] = [p, f.read()]
before = {k: v[1] for k, v in pages.items()}
errors = []

for name, v in pages.items():
    s = v[1]; crlf = '\r\n' in s; s = s.replace('\r\n', '\n')
    m = re.search(r'<footer class="site-footer">.*?</footer>', s, re.S)
    if m:
        pre = re.search(r'href="([^"]*?)about-us"', m.group(0)).group(1)
        s = s.replace(m.group(0), footer(pre), 1)
        s = re.sub(r'home\.css\?v=(19|20)\b', 'home.css?v=21', s).replace('auth-nav.js?v=6', 'auth-nav.js?v=8').replace('auth-nav.js?v=7', 'auth-nav.js?v=8').replace('auth-nav.js?v=8', 'auth-nav.js?v=9')
        if '>URL Shortener</a></li>' not in s.split('<main')[0]:   # menu without JavaScript; auth-nav.js builds the grouped panel
            cur = ' aria-current="page"' if name == 'url-shortener.html' else ''
            s = re.sub(r'(<li><a href="([^"]*?)url-link-extract"[^>]*>URL Link Extract</a></li>)', lambda k: f'<li><a href="{k[2]}url-shortener"{cur}>URL Shortener</a></li>{k[1]}', s, count=1)
        if '>Domain Age &amp; Availability</a></li>' not in s.split('<main')[0]:
            dom = [('domain-age-checker', 'Domain Age &amp; Availability'), ('ssl-checker', 'SSL Certificate Checker'), ('ssl-certificate-generator', 'Free SSL Certificate Generator')]
            s = re.sub(r'(<li><a href="([^"]*?)url-shortener"[^>]*>URL Shortener</a></li>)', lambda k: k[1] + ''.join(f'<li><a href="{k[2]}{h}"' + (' aria-current="page"' if name == h + '.html' else '') + f'>{t}</a></li>' for h, t in dom), s, count=1)
        # the SEO page stands on its own in the header, next to Blog: never inside the Free tools list
        s = re.sub(r'<li><a href="[^"]*"[^>]*>SEO Suite</a></li>', '', s)
        if 'class="nav-seo"' not in s.split('<main')[0]:
            cur = ' aria-current="page"' if name == 'seo.html' else ''
            s, n = re.subn(r'(\n *)(<li class="has-sub[^>]*>)', lambda k: f'{k[1]}<li><a class="nav-seo" href="{pre}seo"{cur}>SEO</a></li>{k[1]}{k[2]}', s, count=1)
            if not n: errors.append(f'{name}: no place for the SEO link in the header')
    for a, b in EDITS.get(name, []):
        if b in s: continue
        if a not in s: errors.append(f'{name}: text not found: {a[:70]}'); continue
        s = s.replace(a, b)
    for slug, label in RELATED.get(name[:-5], []):
        li = f'<li><a href="{slug}">{label}</a></li>'
        rel = re.search(r'<ul class="stt-related">.*?</ul>', s, re.S)   # look only in this list: the menu has the same links
        if rel and li not in rel.group(0): s = re.sub(r'(<ul class="stt-related">(?:(?!</ul>).)*?)(<li><a href="seo-tools">)', lambda k: k.group(1) + li + k.group(2), s, count=1, flags=re.S)
    # "Try our ..." tool list: add the newer tools, never link a page to itself
    k = re.search(r'<p>Try our <a href="image-resizer">.*?</p>|<p>Try our <a href="image-compressor">.*?</p>', s)
    if k:
        t = k.group(0)
        for after, slug, label in (('image compressor</a>, ', 'file-compressor', 'file compressor'), ('code minifier</a>, ', 'html-viewer', 'HTML viewer')):
            if f'href="{slug}"' not in t and slug != name[:-5]: t = t.replace(after, f'{after}<a href="{slug}">{label}</a>, ', 1)
        t = re.sub(r'<a href="%s">[^<]*</a>, ' % re.escape(name[:-5]), '', t)
        s = s.replace(k.group(0), t, 1)
    for a, b in MOVED: s = s.replace(a, b)
    v[1] = s.replace('\n', '\r\n') if crlf else s

# converter pages: chips go to the real page for that conversion when there is one, and every converter page gets links from its siblings
conv = {n[8:-5]: n for n in pages if n.startswith('convert/')}
label = {}
for h, t in re.findall(r'<a [^>]*href="/convert/([a-z0-9-]+)"[^>]*>([^<]+)</a>', pages['file-converter.html'][1]):
    if ' to ' in t or h not in label: label[h] = t
CHIPS = re.compile(r'(<p class="fc-chips">)(.*?)(</p>)', re.S)
for slug, n in conv.items():
    def fix(m):
        body = re.sub(r'href="/file-converter#from=([a-z0-9-]+)&amp;to=([a-z0-9-]+)"', lambda q: f'href="/convert/{q[1]}-to-{q[2]}"' if f'{q[1]}-to-{q[2]}' in conv else q[0], m.group(2))
        if '/file-compressor"' not in body: body += ' <a class="fc-chip" href="/file-compressor">Compress files</a>'
        return m.group(1) + body + m.group(3)
    pages[n][1] = CHIPS.sub(fix, pages[n][1], count=1)
def links():
    c = collections.defaultdict(set)
    for n, (_, s) in pages.items():
        for h in re.findall(r'href="/convert/([a-z0-9-]+)"', s): 
            if n != conv.get(h): c[h].add(n)
    return c
parts = lambda s: set(s.split('-to-')) if '-to-' in s else {s.split('-')[0]}
MEDIA = {'mp4', 'mov', 'mkv', 'webm', 'avi', '3gp', 'mp3', 'wav', 'm4a'}; CODE = {'css', 'js', 'sql', 'json', 'xml', 'html'}
kin = lambda s: 'media' if parts(s) & MEDIA else 'code' if parts(s) & CODE else 'other'
have = links()
for slug in sorted(conv):
    sib = sorted((x for x in conv if x != slug and (parts(x) & parts(slug) or kin(x) == kin(slug) != 'other')), key=lambda x: (-len(parts(x) & parts(slug)), pages[conv[x]][1].count('fc-chip"'), x))
    for x in sib:
        if len(have[slug]) >= 4: break
        n = conv[x]
        if n in have[slug] or slug not in label: continue
        pages[n][1] = CHIPS.sub(lambda m: m.group(1) + m.group(2).replace(' <a class="fc-chip" href="/file-compressor">', f' <a class="fc-chip" href="/convert/{slug}">{label[slug]}</a> <a class="fc-chip" href="/file-compressor">', 1) + m.group(3), pages[n][1], count=1)
        have[slug].add(n)

# package pages: link the other packages in the same category
sv = pages['services.html'][1]
for sec in re.findall(r'<section class="pc-sec" id="cat-[^"]*".*?</section>', sv, re.S):
    cat = html.unescape(re.search(r'<h2[^>]*>(.*?)</h2>', sec).group(1)); ids = [i for i in re.findall(r'\bid="([a-z0-9-]+)"', sec) if f'pay/{i}.html' in pages]
    for i in ids:
        n = f'pay/{i}.html'; s = pages[n][1]; o = [x for x in ids if x != i]
        o = (o[ids.index(i):] + o[:ids.index(i)])[:4]
        name = lambda x: re.search(r'<h1[^>]*>(.*?)</h1>', pages[f'pay/{x}.html'][1], re.S).group(1).strip()
        new = f'<p class="pay-more" data-related><b>More in {html.escape(cat)}:</b> ' + ', '.join(f'<a href="pay/{x}">{name(x)}</a>' for x in o) + '.</p>'
        nl = '\r\n' if '\r\n' in s else '\n'
        s = re.sub(r'(?:\r*\n)? *<p class="pay-more" data-related>.*?</p>', '', s)
        pages[n][1] = re.sub(r'( *)(<p class="pay-more">Need something else\?)', lambda m: f'{m[1]}{new}{nl}{m[1]}{m[2]}', s, count=1)

changed = [n for n, (_, s) in pages.items() if s != before[n]]
if errors: print('\n'.join(errors))
if not CHECK:
    for n in changed:
        with open(pages[n][0], 'w', encoding='utf-8', newline='') as f: f.write(pages[n][1])
print(('would change' if CHECK else 'changed'), len(changed), 'of', len(pages), 'pages', changed[:5] if CHECK else '')
sys.exit(1 if errors or (CHECK and changed) else 0)

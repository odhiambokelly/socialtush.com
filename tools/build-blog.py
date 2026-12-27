#!/usr/bin/env python3
# After running this generator, run tools/seo-keywords.py: it sets each page's target keyword in titles, descriptions and H1s.
"""Build the SocialTush blog (blog.html, blog/<slug>.html, blog/tag/<tag>.html, sitemap and RSS entries)
from tools/blog_posts.py. Usage: python3 tools/build-blog.py"""
import os, re, sys, json, html
from datetime import date
sys.path.insert(0, os.path.dirname(__file__))
from blog_posts import POSTS, TAGS, SRC, x
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://socialtush.com'
e = html.escape
TEMPLATE = open(os.path.join(ROOT, 'blog.html'), encoding='utf-8').read()
BY = {p['slug']: p for p in POSTS}
ORDER = sorted(POSTS, key=lambda p: (p['published'], p['slug']), reverse=True)
TAG_ORDER = ['websites', 'business-strategy', 'googleranking', 'email-marketing', 'social-marketing']

def nice(d): y, m, dd = map(int, d.split('-')); return date(y, m, dd).strftime('%-d %b %Y')
def words(htm): return len(re.sub(r'<[^>]+>', ' ', htm).split())
def read_mins(p): return max(3, round((words(body_html(p)) + sum(words(q + ' ' + a) for q, a in p['faq']) + sum(words(t) for t in p['takeaways'])) / 200))
def body_html(p): return p['body'] % dict({k: x(k) for k in SRC}, psi_short=x('psi', 'PageSpeed Insights'), gmail_short=x('gmail', 'Gmail sender guidelines'), htsend_link=x('htsend', 'HTsend (htsend.com)'), htchat_link=x('htchat', 'HTchat (htchat.app)'))

def prefix(s, depth):
    """make root-relative links work from a page `depth` folders deep (keeps http, /, #, mailto, tel and data links)"""
    if depth == 0: return s
    up = '../' * depth
    def fix(m):
        attr, q, url = m.group(1), m.group(2), m.group(3)
        if re.match(r'^(https?:|/|#|mailto:|tel:|data:|javascript:)', url): return m.group(0)
        if url in ('./', ''): url = ''
        return '%s=%s%s%s%s' % (attr, q, up, url, q)
    return re.sub(r'\b(href|src)=(["\'])([^"\']*)\2', fix, s)

def page(main_html, title, desc, canonical, og_type, image, ld, depth, extra_head=''):
    s = TEMPLATE
    s = re.sub(r'<main id="main"[^>]*>.*?</main>', lambda m: main_html, s, count=1, flags=re.S)
    s = re.sub(r'<script type="application/ld\+json">.*?</script>', lambda m: '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>', s, count=1, flags=re.S)
    s = re.sub(r'<title>.*?</title>', '<title>%s</title>' % e(title), s, count=1)
    reps = {r'<meta name="description" content="[^"]*">': '<meta name="description" content="%s">' % e(desc),
            r'<link rel="canonical" href="[^"]*"/>': '<link rel="canonical" href="%s"/>' % canonical,
            r'<meta property="og:type" content="[^"]*">': '<meta property="og:type" content="%s">' % og_type,
            r'<meta property="og:url" content="[^"]*">': '<meta property="og:url" content="%s">' % canonical,
            r'<meta property="og:title" content="[^"]*">': '<meta property="og:title" content="%s">' % e(title),
            r'<meta property="og:description" content="[^"]*">': '<meta property="og:description" content="%s">' % e(desc),
            r'<meta property="og:image" content="[^"]*">': '<meta property="og:image" content="%s">' % image,
            r'<meta property="og:image:alt" content="[^"]*">': '<meta property="og:image:alt" content="%s">' % e(title),
            r'<meta name="twitter:title" content="[^"]*">': '<meta name="twitter:title" content="%s">' % e(title),
            r'<meta name="twitter:description" content="[^"]*">': '<meta name="twitter:description" content="%s">' % e(desc),
            r'<meta name="twitter:image" content="[^"]*">': '<meta name="twitter:image" content="%s">' % image}
    for pat, rep in reps.items():
        s, n = re.subn(pat, lambda m, rep=rep: rep, s, count=1)
        assert n == 1, pat
    head_add = ('<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,500&display=swap" rel="stylesheet">\n'
                '<link rel="stylesheet" href="assets/css/blog-premium.css?v=1">\n' + extra_head)
    s = re.sub(r'<link href="https://fonts.googleapis.com/css2\?family=Fraunces[^>]*>\n<link rel="stylesheet" href="assets/css/blog-premium.css[^>]*>\n', '', s)
    s = s.replace('<link rel="stylesheet" href="assets/css/home.css?v=18">', '<link rel="stylesheet" href="assets/css/home.css?v=18">\n' + head_add, 1)
    s = s.replace('<script src="/assets/js/falling-stars.js?v=2" defer></script>', '')
    return prefix(s, depth)

def card(p, cls='bp-card'):
    return ('<a class="%s" href="blog/%s"><span class="bp-img"><img src="assets/images/blog/%s-600.jpg" alt="" width="600" height="315" loading="lazy"></span>'
            '<span class="bp-card-body"><span class="bp-eyebrow">%s</span><span class="bp-card-title">%s</span><span class="bp-card-dek">%s</span>'
            '<span class="bp-meta">%s &middot; %d min read</span></span></a>') % (
        cls, p['slug'], p['slug'], e(TAGS[p['tag']]), e(p['title']), e(p['description']), nice(p['updated'] if p['updated'] != p['published'] else p['published']), read_mins(p))

def pills(active):
    out = ['<a class="bp-pill%s" href="blog"%s>All articles</a>' % (' on' if active is None else '', ' aria-current="page"' if active is None else '')]
    for t in TAG_ORDER:
        if not any(p['tag'] == t for p in POSTS): continue
        out.append('<a class="bp-pill%s" href="blog/tag/%s"%s>%s</a>' % (' on' if active == t else '', t, ' aria-current="page"' if active == t else '', e(TAGS[t])))
    return '<nav class="bp-pills" aria-label="Topics">%s</nav>' % ''.join(out)

PUBLISHER = {"@type": "Organization", "name": "SocialTush", "url": SITE + "/", "logo": {"@type": "ImageObject", "url": SITE + "/assets/images/400_640c7883f383c.png"}}
CTA_BAND = '''<section class="bp-band"><div class="wrap"><div class="bp-band-in"><div><p class="bp-eyebrow light">Work with us</p><h2>Ready to grow? Let&rsquo;s talk.</h2>
<p>Tell us about your business and goals. We reply with a clear plan and a fixed price, with no obligation.</p></div>
<div class="bp-band-cta"><a class="bp-btn bp-btn-gold" href="contact-us">Send us a message</a><a class="bp-btn bp-btn-line" href="pricing">See our prices</a></div></div></div></section>'''

# ---------------------------------------------------------------- articles
for p in POSTS:
    b = body_html(p)
    url = '%s/blog/%s' % (SITE, p['slug'])
    img = '%s/assets/images/blog/%s.jpg' % (SITE, p['slug'])
    mins = read_mins(p)
    toc = re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', b)
    updated_line = ('<span>Updated <time datetime="%s">%s</time></span>' % (p['updated'], nice(p['updated']))) if p['updated'] != p['published'] else ''
    faq = ''.join('<details><summary>%s</summary><p>%s</p></details>' % (q, a) for q, a in p['faq'])
    sources = ''.join('<li><a href="%s" target="_blank" rel="noopener">%s</a></li>' % (SRC[k][1], e(SRC[k][0])) for k in p['sources'])
    related = ''.join(card(BY[s]) for s in p['related'])
    c_title, c_text, c_url, c_btn = p['cta']
    main = '''<main id="main" class="bp bp-article">
<div class="bp-progress" aria-hidden="true"><span></span></div>
<header class="bp-hero"><div class="wrap bp-narrow">
  <nav class="bp-crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="blog">Blog</a> / <a href="blog/tag/%(tag)s">%(tagname)s</a></nav>
  <p class="bp-eyebrow">%(tagname)s</p>
  <h1>%(title)s</h1>
  <p class="bp-dek">%(dek)s</p>
  <p class="bp-byline"><span class="bp-avatar" aria-hidden="true">ST</span><span><b>SocialTush Team</b><span class="bp-bymeta"><span>Published <time datetime="%(pub)s">%(pubn)s</time></span>%(upd)s<span>%(mins)d min read</span></span></span></p>
</div></header>
<div class="wrap bp-cover"><img src="assets/images/blog/%(slug)s.jpg" alt="%(title_attr)s" width="1200" height="630" fetchpriority="high"></div>
<div class="wrap bp-layout">
  <aside class="bp-toc" aria-label="On this page"><p class="bp-toc-h">On this page</p><ol>%(toc)s</ol>
    <div class="bp-share"><p class="bp-toc-h">Share</p><a href="https://www.linkedin.com/sharing/share-offsite/?url=%(urlq)s" target="_blank" rel="noopener">LinkedIn</a><a href="https://twitter.com/intent/tweet?url=%(urlq)s&amp;text=%(titleq)s" target="_blank" rel="noopener">X</a><a href="https://www.facebook.com/sharer/sharer.php?u=%(urlq)s" target="_blank" rel="noopener">Facebook</a><a href="https://wa.me/?text=%(titleq)s%%20%(urlq)s" target="_blank" rel="noopener">WhatsApp</a></div>
  </aside>
  <article class="bp-body">
    <section class="bp-takeaways" aria-label="Key takeaways"><p class="bp-toc-h">Key takeaways</p><ul>%(take)s</ul></section>
    %(body)s
    <figure class="bp-question"><p class="bp-eyebrow">The question to ask yourself</p><blockquote>%(question)s</blockquote></figure>
    <section class="bp-faq" aria-labelledby="faq"><h2 id="faq">Frequently asked questions</h2>%(faq)s</section>
    <aside class="bp-cta"><div><h2>%(ctitle)s</h2><p>%(ctext)s</p></div><a class="bp-btn bp-btn-gold" href="%(curl)s">%(cbtn)s</a></aside>
    <section class="bp-sources" aria-labelledby="sources"><h2 id="sources">Sources</h2><ul>%(sources)s</ul></section>
  </article>
</div>
<section class="bp-related"><div class="wrap"><h2>Keep reading</h2><div class="bp-grid">%(related)s</div></div></section>
%(band)s
</main>''' % dict(tag=p['tag'], tagname=e(TAGS[p['tag']]), title=e(p['title']), title_attr=e(p['title']), dek=p['dek'], pub=p['published'], pubn=nice(p['published']),
                  upd=updated_line, mins=mins, slug=p['slug'], toc=''.join('<li><a href="#%s">%s</a></li>' % (i, re.sub(r'^\d+\.\s*', '', t)) for i, t in toc),
                  urlq=url.replace(':', '%3A').replace('/', '%2F'), titleq=re.sub(r'[^A-Za-z0-9]+', '%20', p['title']).strip('%20'),
                  take=''.join('<li>%s</li>' % t for t in p['takeaways']), body=b, question=e(p['question']), faq=faq,
                  ctitle=e(c_title), ctext=e(c_text), curl=c_url, cbtn=e(c_btn), sources=sources, related=related, band=CTA_BAND)
    main += '''
<script>(function(){var b=document.querySelector('.bp-progress span');if(!b)return;function u(){var a=document.querySelector('.bp-body'),r=a.getBoundingClientRect(),h=a.offsetHeight-innerHeight;b.style.width=Math.max(0,Math.min(100,(-r.top/(h>0?h:1))*100))+'%';}addEventListener('scroll',u,{passive:true});u();
var links=[].slice.call(document.querySelectorAll('.bp-toc a'));var io='IntersectionObserver' in window&&new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){links.forEach(function(l){l.classList.toggle('on',l.getAttribute('href')==='#'+en.target.id);});}});},{rootMargin:'0px 0px -70% 0px'});
if(io)document.querySelectorAll('.bp-body h2[id]').forEach(function(h){io.observe(h);});})();</script>'''
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": "Blog", "item": SITE + "/blog"},
            {"@type": "ListItem", "position": 3, "name": TAGS[p['tag']], "item": SITE + "/blog/tag/" + p['tag']},
            {"@type": "ListItem", "position": 4, "name": p['title'], "item": url}]},
        {"@type": "BlogPosting", "headline": p['title'], "description": p['description'], "image": [img], "datePublished": p['published'] + "T09:00:00+00:00",
         "dateModified": p['updated'] + "T09:00:00+00:00", "author": {"@type": "Organization", "name": "SocialTush Team", "url": SITE + "/team"}, "publisher": PUBLISHER,
         "mainEntityOfPage": {"@type": "WebPage", "@id": url}, "articleSection": TAGS[p['tag']], "keywords": ", ".join(p['keywords']), "wordCount": words(b), "inLanguage": "en",
         "citation": [SRC[k][1] for k in p['sources']]},
        {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": html.unescape(q), "acceptedAnswer": {"@type": "Answer", "text": html.unescape(a)}} for q, a in p['faq']]}]}
    extra = ('<meta property="article:published_time" content="%sT09:00:00+00:00">\n<meta property="article:modified_time" content="%sT09:00:00+00:00">\n'
             '<meta property="article:section" content="%s">\n') % (p['published'], p['updated'], e(TAGS[p['tag']]))
    out = page(main, p['seo_title'], p['description'], url, 'article', img, ld, 1, extra)
    open(os.path.join(ROOT, 'blog', p['slug'] + '.html'), 'w', encoding='utf-8').write(out)

# ---------------------------------------------------------------- index and topic pages
def listing(active, depth):
    posts = [p for p in ORDER if active is None or p['tag'] == active]
    feat, rest = posts[0], posts[1:]
    if active is None:
        head = '''<header class="bp-hero bp-hero-index"><div class="wrap"><nav class="bp-crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / Blog</nav>
  <p class="bp-eyebrow">The SocialTush Journal</p><h1>Straight answers for <em>growing</em> businesses.</h1>
  <p class="bp-dek">Practical guides on websites, Google, social media and email, written for business owners everywhere. No fluff, no invented numbers, and a serious question at the end of every article.</p></div></header>'''
        title, desc, canon = 'SocialTush Blog: Website, Google & Email Marketing Guides', 'Practical marketing guides for business owners worldwide: website health, Google Business Profile, online account ownership, email marketing and growth.', SITE + '/blog'
    else:
        n = len(posts)
        head = '''<header class="bp-hero bp-hero-index"><div class="wrap"><nav class="bp-crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="blog">Blog</a> / %s</nav>
  <p class="bp-eyebrow">Topic</p><h1>%s</h1><p class="bp-dek">%d article%s on this topic.</p></div></header>''' % (e(TAGS[active]), e(TAGS[active]), n, '' if n == 1 else 's')
        title, desc, canon = '%s Articles | SocialTush Blog' % TAGS[active], 'SocialTush articles about %s: practical guides for business owners worldwide.' % TAGS[active].lower(), SITE + '/blog/tag/' + active
    featured = card(feat, 'bp-card bp-feature')
    grid = '<div class="bp-grid">%s</div>' % ''.join(card(p) for p in rest) if rest else ''
    main = '<main id="main" class="bp bp-index">%s<section class="bp-list"><div class="wrap">%s%s%s</div></section>%s</main>' % (head, pills(active), featured, grid, CTA_BAND)
    crumbs = [{"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"}, {"@type": "ListItem", "position": 2, "name": "Blog", "item": SITE + "/blog"}]
    if active: crumbs.append({"@type": "ListItem", "position": 3, "name": TAGS[active], "item": canon})
    ld = {"@context": "https://schema.org", "@graph": [{"@type": "BreadcrumbList", "itemListElement": crumbs},
          {"@type": "Blog" if active is None else "CollectionPage", "name": title, "url": canon, "publisher": PUBLISHER,
           ("blogPost" if active is None else "hasPart"): [{"@type": "BlogPosting", "headline": p['title'], "url": SITE + "/blog/" + p['slug'], "datePublished": p['published'], "dateModified": p['updated'], "image": SITE + "/assets/images/blog/" + p['slug'] + ".jpg"} for p in posts]}]}
    return page(main, title, desc, canon, 'website', SITE + '/assets/images/blog/' + feat['slug'] + '.jpg', ld, depth)

open(os.path.join(ROOT, 'blog.html'), 'w', encoding='utf-8').write(listing(None, 0))
os.makedirs(os.path.join(ROOT, 'blog/tag'), exist_ok=True)
for t in TAG_ORDER:
    if any(p['tag'] == t for p in POSTS):
        open(os.path.join(ROOT, 'blog/tag', t + '.html'), 'w', encoding='utf-8').write(listing(t, 2))

# ---------------------------------------------------------------- sitemap and RSS
sm = open(os.path.join(ROOT, 'sitemap.xml'), encoding='utf-8').read()
sm = re.sub(r'\s*<url><loc>https://socialtush\.com/blog[^<]*</loc>.*?</url>', '', sm)
today = max(p['updated'] for p in POSTS)
entries = ['  <url><loc>%s/blog</loc><lastmod>%s</lastmod><priority>0.7</priority></url>' % (SITE, today)]
entries += ['  <url><loc>%s/blog/%s</loc><lastmod>%s</lastmod><priority>0.6</priority></url>' % (SITE, p['slug'], p['updated']) for p in ORDER]
entries += ['  <url><loc>%s/blog/tag/%s</loc><lastmod>%s</lastmod><priority>0.4</priority></url>' % (SITE, t, today) for t in TAG_ORDER if any(p['tag'] == t for p in POSTS)]
sm = sm.replace('</urlset>', '\n'.join(entries) + '\n</urlset>')
open(os.path.join(ROOT, 'sitemap.xml'), 'w', encoding='utf-8').write(sm)
def rfc(d): y, m, dd = map(int, d.split('-')); return date(y, m, dd).strftime('%a, %d %b %Y 09:00:00 +0000')
items = ''.join('<item><title>%s</title><link>%s/blog/%s</link><guid isPermaLink="true">%s/blog/%s</guid><pubDate>%s</pubDate><category>%s</category><description>%s</description></item>' % (
    e(p['title']), SITE, p['slug'], SITE, p['slug'], rfc(p['published']), e(TAGS[p['tag']]), e(p['description'])) for p in ORDER)
open(os.path.join(ROOT, 'rss.xml'), 'w', encoding='utf-8').write('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>SocialTush Blog</title><link>%s/blog</link>'
    '<description>Practical guides on websites, Google, social media and email marketing for business owners worldwide.</description><language>en</language><lastBuildDate>%s</lastBuildDate>%s</channel></rss>\n' % (SITE, rfc(today), items))
print('built blog:', len(POSTS), 'articles,', sum(1 for t in TAG_ORDER if any(p['tag'] == t for p in POSTS)), 'topic pages')

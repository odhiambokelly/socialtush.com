#!/usr/bin/env python3
"""SocialTush keyword pass: one primary keyword per indexable page, placed in the <title>, meta description,
Open Graph and Twitter titles/descriptions and (where needed) the H1, plus hreflang tags that target English
speakers in the United States, Canada, the United Kingdom and Kenya.

Keywords were chosen from what each page really offers and checked against Google autocomplete suggestions
(Dec 2026). No search volumes are claimed: none were available.

Run after any generator that rewrites pages (tools/build-catalogue-pages.py, tools/build-blog.py, ...):
    python3 tools/seo-keywords.py          # apply
    python3 tools/seo-keywords.py --check  # report only, exit 1 if a page is missing its keyword
Idempotent: running it twice changes nothing the second time.
"""
import html, os, re, sys, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GEO = 'USA, Canada, UK and Kenya'
HREFLANG = ['en-US', 'en-CA', 'en-GB', 'en-KE']

# ---------------------------------------------------------------- business pages (written by hand)
# path: (keyword, title, description, (old H1 inner HTML, new H1 inner HTML) or None)
PAGES = {
  'index.html': ('digital marketing agency',
    'Digital Marketing Agency for Small Businesses | SocialTush',
    'SocialTush is a digital marketing agency for small businesses in the USA, Canada, UK and Kenya: social media, SEO, websites and ads at fixed prices from $15.',
    ('Engage and grow your business <em>online</em>', 'Digital marketing agency to grow your business <em>online</em>')),
  'services.html': ('digital marketing services',
    'Digital Marketing Services at Fixed Prices | SocialTush',
    'Fixed-price digital marketing services from $15: social media, logo and branding, SEO, Google Business Profile, websites, email and ads. USA, Canada, UK, Kenya.',
    None),
  'pricing.html': ('digital marketing packages',
    'Digital Marketing Packages & Pricing from $15 | SocialTush',
    'Digital marketing packages and single services from $15: social media, branding, SEO, websites and ads. Pay by card or crypto. USA, Canada, UK and Kenya.',
    ('Premium digital services, <em>honestly</em> priced.', 'Digital marketing packages, <em>honestly</em> priced.')),
  'about-us.html': ('digital marketing agency in kenya',
    'About SocialTush | Digital Marketing Agency in Kenya',
    'SocialTush is a digital marketing agency in Kenya by Kokombo Fast, helping businesses in the USA, Canada, UK and Kenya grow with SEO, social media and email.',
    ('About SocialTush', 'About SocialTush, a digital marketing agency in Kenya')),
  'team.html': ('digital marketing experts',
    'Meet the SocialTush Team | Digital Marketing Experts',
    'Meet the digital marketing experts behind SocialTush, led by founder and SEO specialist Odhiambo Vincent Kelly, helping brands grow online.',
    ('Meet the team', 'Meet our digital marketing experts')),
  'contact-us.html': ('contact a digital marketing agency',
    'Contact a Digital Marketing Agency | SocialTush',
    'Contact a digital marketing agency in Homa Bay, Kenya, serving the USA, Canada and UK. Call +254-727424569 or email support@socialtush.com, 24 hours.',
    ('Contact SocialTush', 'Contact our digital marketing agency')),
  'blog.html': ('digital marketing blog',
    'Digital Marketing Blog for Small Businesses | SocialTush',
    'Digital marketing blog for small business owners: website health, Google Business Profile, account ownership, email marketing and growth guides.',
    ('Straight answers for <em>growing</em> businesses.', 'Digital marketing blog: straight answers for <em>growing</em> businesses.')),
  'affiliate.html': ('marketing affiliate program',
    'Marketing Affiliate Program: Earn 15% | SocialTush',
    'Join the SocialTush marketing affiliate program and earn 15% commission on every client you refer. Open to partners in the USA, Canada, UK and Kenya.',
    ('Earn 15% commission with SocialTush', 'Marketing affiliate program: earn 15% commission')),
  'order.html': ('order digital marketing services',
    'Order Digital Marketing Services Online | SocialTush',
    'Order digital marketing services online: social media marketing, SEO, websites, logos, content or custom email. Get a clear quote before any work begins.',
    ('Start your order', 'Order digital marketing services')),
  'schedule-booking.html': ('social media consultation',
    'Book a Social Media Consultation | SocialTush',
    'Book a 30-minute social media consultation with SocialTush to plan your platforms, audience targeting, ad content and ROI tracking.',
    ('Book a 30-minute consultation', 'Book a 30-minute social media consultation')),
  'schedule-booking/social-media-advertising.html': ('social media advertising consultation',
    'Social Media Advertising Consultation | SocialTush',
    'A 30-minute social media advertising consultation: platform selection, audience targeting, ad creative, optimization and ROI.',
    ('Book a 30-minute consultation', 'Book a social media advertising consultation')),
}

# ---------------------------------------------------------------- service payment pages (pay/<slug>.html)
# slug: (keyword, title, description, new H1)
PAY = {
  'brand-starter-kit': ('brand kit design', 'Brand Kit Design for New Businesses – $70 | SocialTush',
    'Brand kit design for new businesses: everything you need to look consistent online and in print. Fixed price $70, card or crypto. USA, Canada, UK, Kenya.', 'Brand kit design (starter kit)'),
  'business-card-email-signature': ('business card design', 'Business Card Design & Email Signature – $17 | SocialTush',
    'Business card design plus a clickable email signature, print-ready. Fixed price $17, pay by card or crypto. For businesses in the USA, Canada, UK and Kenya.', 'Business card design and email signature'),
  'business-website': ('small business website design', 'Small Business Website Design – $95 | SocialTush',
    'Small business website design with up to five professional pages. Fixed price $95, pay by card or crypto. For businesses in the USA, Canada, UK and Kenya.', 'Small business website design'),
  'facebook-instagram-ad-setup': ('facebook ads setup', 'Facebook Ads Setup (Facebook & Instagram) – $60 | SocialTush',
    'Facebook ads setup: one Facebook and Instagram campaign built properly, ready to bring customers. Fixed price $60. USA, Canada, UK and Kenya.', 'Facebook ads setup for Facebook and Instagram'),
  'full-brand-identity': ('brand identity design', 'Brand Identity Design with Guidelines – $90 | SocialTush',
    'Brand identity design with guidelines and ready-made templates. Fixed price $90, pay by card or crypto. For businesses in the USA, Canada, UK and Kenya.', 'Brand identity design'),
  'google-ads-launch': ('google ads setup service', 'Google Ads Setup Service – $125 | SocialTush',
    'Google Ads setup service: a Search campaign built, tracked and optimised after launch. Fixed price $125. For businesses in the USA, Canada, UK and Kenya.', 'Google Ads setup service'),
  'google-business-profile-setup': ('google business profile setup', 'Google Business Profile Setup Service – $56 | SocialTush',
    'Google Business Profile setup so you get found on Google Maps and local search. Fixed price $56, card or crypto. USA, Canada, UK and Kenya.', 'Google Business Profile setup service'),
  'growth-package': ('digital marketing package', 'Done-for-You Digital Marketing Package – $220 | SocialTush',
    'Done-for-you digital marketing package: social media, ads and content together. Fixed price $220, card or crypto. For the USA, Canada, UK and Kenya.', 'Done-for-you digital marketing package'),
  'logo-design-pack': ('logo design services', 'Logo Design Services – $40 Fixed Price | SocialTush',
    'Logo design services: a custom logo with three concepts and two rounds of revisions. Fixed price $40. For businesses in the USA, Canada, UK and Kenya.', 'Logo design services'),
  'on-page-seo-fix-pack': ('on-page seo services', 'On-Page SEO Services for 5 Pages – $82 | SocialTush',
    'On-page SEO services: keyword research and hands-on optimisation of five important pages. Fixed price $82. For businesses in the USA, Canada, UK and Kenya.', 'On-page SEO services (5 pages)'),
  'one-page-landing-page': ('landing page design', 'Landing Page Design Service – $60 | SocialTush',
    'Landing page design: a mobile-friendly page that turns visitors into WhatsApp chats, calls and enquiries. Fixed price $60. USA, Canada, UK and Kenya.', 'Landing page design (one page)'),
  'online-store-starter': ('online store setup', 'Online Store Setup Service – $140 | SocialTush',
    'Online store setup: a shop ready to take orders, with M-Pesa or card payments connected. Fixed price $140. For businesses in the USA, Canada, UK and Kenya.', 'Online store setup'),
  'post-design-pack': ('social media post design', 'Social Media Post Design: 10 Posts – $25 | SocialTush',
    'Social media post design: ten branded posts with captions, ready to publish. Fixed price $25, card or crypto. For businesses in the USA, Canada, UK and Kenya.', 'Social media post design (10 posts)'),
  'professional-email-setup': ('professional email setup', 'Professional Email Setup on Your Domain – $42 | SocialTush',
    'Professional email setup: addresses on your own domain, configured so messages reach the inbox. Fixed price $42. USA, Canada, UK and Kenya.', 'Professional email setup'),
  'seo-article-pack': ('seo article writing', 'SEO Article Writing: 2 Articles – $45 | SocialTush',
    'SEO article writing: two well-researched articles written to rank on Google and bring visitors. Fixed price $45. For the USA, Canada, UK and Kenya.', 'SEO article writing (2 articles)'),
  'seo-growth-package': ('seo package', 'SEO Package: Backlinks, Articles & Fixes – $124 | SocialTush',
    'SEO package that grows your Google rankings and traffic: backlinks, articles and fixes. Fixed price $124. For businesses in the USA, Canada, UK and Kenya.', 'SEO growth package'),
  'seo-health-audit': ('seo audit service', 'SEO Audit Service – $35 Fixed Price | SocialTush',
    'SEO audit service: a full audit of your website with a clear, prioritised list of what to fix. Fixed price $35. For businesses in the USA, Canada, UK and Kenya.', 'SEO audit service'),
  'short-video-pack': ('short form video editing service', 'Short Form Video Editing Service – $75 | SocialTush',
    'Short form video editing service: four edited videos for Reels, TikTok or YouTube Shorts from your clips. Fixed price $75. USA, Canada, UK and Kenya.', 'Short form video editing service'),
  'social-management-lite': ('social media management for small business', 'Social Media Management for Small Business | SocialTush',
    'Social media management for small business: 12 posts designed, written and scheduled on two platforms. Fixed price $70. USA, Canada, UK and Kenya.', 'Social media management for small business (Lite)'),
  'social-media-setup': ('social media account setup', 'Social Media Account Setup: 3 Accounts – $35 | SocialTush',
    'Social media account setup: up to three accounts created or fixed and branded consistently. Fixed price $35. For businesses in the USA, Canada, UK and Kenya.', 'Social media account setup'),
  'social-profile-makeover': ('social media profile optimization', 'Social Media Profile Optimization – $15 | SocialTush',
    'Social media profile optimization: a full makeover of one profile so it looks professional and converts visitors. Fixed price $15. USA, Canada, UK, Kenya.', 'Social media profile optimization'),
  'strategy-consultation': ('marketing strategy consultation', 'Marketing Strategy Consultation – $15 | SocialTush',
    'Marketing strategy consultation by video or WhatsApp call about your social media, website or ads, plus a written action list. Fixed price $15.', 'Marketing strategy consultation'),
  'website-care-plan': ('website maintenance services', 'Website Maintenance Services – $60 | SocialTush',
    'Website maintenance services so your site stays updated, backed up and online. Fixed price $60, card or crypto. For businesses in the USA, Canada, UK and Kenya.', 'Website maintenance services (care plan)'),
  'website-speed-security-tune-up': ('website speed optimization', 'Website Speed Optimization & Security – $45 | SocialTush',
    'Website speed optimization and security hardening, with before-and-after proof. Fixed price $45, card or crypto. For the USA, Canada, UK and Kenya.', 'Website speed optimization and security tune-up'),
  'whatsapp-business-setup': ('whatsapp business setup', 'WhatsApp Business Setup Service – $25 | SocialTush',
    'WhatsApp Business setup so customers can browse, ask and buy. Fixed price $25, pay by card or crypto. For businesses in the USA, Canada, UK and Kenya.', 'WhatsApp Business setup service'),
}

# ---------------------------------------------------------------- free tools, converters and blog posts
# path: (keyword, new title or None, description or None). A description is only rewritten where the page's
# own description did not contain its keyword; the wording keeps the page's existing claims.
TOOLS = {
  'ai-ad-generator.html': ('ai ad generator', None, 'Free AI ad generator: create social media and Google ads with headlines, ad copy, keywords, hashtags and campaign ideas, written on your own device.'),
  'ai-background-remover.html': ('ai background remover', None, 'Free AI background remover: make a transparent PNG or a new background colour in your browser. Your photo is never uploaded.'),
  'ai-humanizer.html': ('ai humanizer', 'Free AI Humanizer & Text Summarizer | SocialTush', 'Free AI humanizer and text summarizer: rewrite stiff text so it reads naturally, or shorten it to the key points, in your browser.'),
  'ai-image-upscaler.html': ('ai image upscaler', None, 'Free AI image upscaler: upscale photos 2x or 4x with Real-ESRGAN, with noise reduction and sharpening. Your image never leaves your device.'),
  'base64-encoder-decoder.html': ('base64 encoder', None, 'Free Base64 encoder and decoder for text and files: encode or decode instantly in your browser, with URL-safe output and nothing uploaded.'),
  'bulk-url-status-checker.html': ('bulk url status checker', 'Free Bulk URL Status Checker (200 URLs) | SocialTush', 'Free bulk URL status checker: paste up to 200 URLs and see each HTTP status code, redirect and final URL, then export the results.'),
  'canonical-checker.html': ('canonical tag checker', None, 'Free canonical tag checker: validate rel=canonical on any page, spot missing, conflicting or redirected canonicals and fix duplicate content.'),
  'code-minifier.html': ('code minifier', 'Code Minifier: HTML, CSS & JavaScript | SocialTush', 'Free code minifier and beautifier for HTML, CSS and JavaScript: shrink files for faster pages or format them for reading, in your browser.'),
  'color-picker.html': ('color picker', None, 'Free color picker and CSS gradient generator: pick colours, convert HEX, RGB and HSL, check contrast and copy gradient CSS.'),
  'content-similarity-checker.html': ('content similarity checker', None, 'Free content similarity checker: compare two texts or web pages to find copied passages and how much wording they share.'),
  'convert/css-minifier.html': ('css minifier', None, 'Free CSS minifier online: shrink stylesheets for faster pages in your browser. No upload, no sign-up and nothing stored.'),
  'convert/extract-7z.html': ('extract 7z files', None, 'Extract 7Z files online for free: open 7-Zip archives and download the files inside, in your browser with no upload.'),
  'convert/extract-iso.html': ('extract iso files', None, 'Extract ISO files online for free: open disc images and download the files inside, in your browser with no upload.'),
  'convert/extract-rar.html': ('extract rar files', None, 'Extract RAR files online for free: open RAR archives and download the files inside, in your browser with no upload.'),
  'convert/extract-zip.html': ('extract zip files', None, 'Extract ZIP files online for free: open ZIP archives and download the files inside, in your browser with no upload.'),
  'convert/html-minifier.html': ('html minifier', None, 'Free HTML minifier online: remove whitespace and comments for faster pages, in your browser. No upload and nothing stored.'),
  'convert/ics-to-csv.html': ('ics to csv', 'Convert ICS to CSV (Calendar) – Free, No Upload | SocialTush', 'Convert ICS to CSV online for free: turn iCalendar (ICS) files into spreadsheets in your browser. Never uploaded, no sign-up, no watermark.'),
  'convert/js-minifier.html': ('javascript minifier', None, 'Free JavaScript minifier online: shrink JS files for faster pages, in your browser. No upload, no sign-up and nothing stored.'),
  'convert/json-formatter.html': ('json beautifier', 'JSON Beautifier & Formatter – Free, No Upload | SocialTush', 'Free JSON beautifier online: format and indent JSON so it is easy to read, in your browser. No upload and nothing stored.'),
  'convert/mp4-thumbnail.html': ('video thumbnail maker', None, 'Free video thumbnail maker: grab a full-resolution JPG thumbnail from any MP4 video. Instant and private: the video never leaves your device.'),
  'convert/sql-formatter.html': ('sql formatter', None, 'Free SQL formatter online: beautify and indent SQL queries so they are easy to read, in your browser. Nothing uploaded.'),
  'convert/xls-to-xlsx.html': ('xls to xlsx', None, 'Convert XLS to XLSX online for free: turn old Excel 97-2003 files into modern Excel workbooks in your browser, with no upload.'),
  'convert/xml-formatter.html': ('xml formatter', None, 'Free XML formatter online: beautify and indent XML so it is easy to read, in your browser. No upload and nothing stored.'),
  'favicon-checker.html': ('favicon checker', 'Favicon Checker: Google, Apple & Manifest Icons | SocialTush', 'Free favicon checker: see the icons Google, Apple devices and web app manifests use for your site, and what is missing or the wrong size.'),
  'file-compressor.html': ('file compressor', None, 'Free file compressor for PDF, Word, Excel, PowerPoint, photos, video, audio and ZIP. Many files get 80% smaller. Works in your browser, no upload.'),
  'domain-age-checker.html': ('domain age checker', None, 'Free domain age checker: see how old a domain is in years, months, days and seconds, when it expires, and whether it is taken or still available to register.'),
  'ssl-certificate-generator.html': ('free ssl certificate generator', None, 'Free SSL certificate generator: get a trusted Let’s Encrypt certificate for your website in minutes, or make a CSR, private key or self-signed certificate.'),
  'url-shortener.html': ('url shortener', None, 'Free URL shortener: turn long links into short, professional ones like socialtush.com/go/your-name. Custom names, QR codes and click counts. No sign-up.'),
  'file-converter.html': ('file converter', None, 'Free online file converter for 72 formats: images, documents, audio, video and archives, converted in your browser with no upload.'),
  'heading-structure-analyzer.html': ('heading checker', None, 'Free H1–H6 heading checker and outline analyzer: see every heading on a page, skipped levels, missing H1s and duplicates.'),
  'hreflang-checker.html': ('hreflang checker', None, 'Free hreflang checker: validate language and region codes, x-default and return links so the right page shows in each country.'),
  'html-viewer.html': ('html viewer', None, 'Free HTML viewer: open HTML, MHTML and ZIP website files and read them safely in your browser, with the code beside the preview.'),
  'image-resizer.html': ('image resizer', None, 'Free image resizer and cropper for social media: resize to exact sizes for Instagram, Facebook, X and more, in your browser.'),
  'image-seo-checker.html': ('image seo checker', None, 'Free image SEO checker: find images missing alt text, oversized files, old formats and missing dimensions on any page.'),
  'ip-checker.html': ('ip address checker', None, 'Free IP address checker and VPN detection tool: see your IP, location, network provider and whether a VPN or proxy is in use.'),
  'json-formatter.html': ('json formatter', None, 'Free JSON formatter and validator online: beautify, minify and check JSON for errors with line numbers, in your browser.'),
  'keyword-clustering-tool.html': ('keyword clustering tool', None, 'Free keyword clustering tool: group a keyword list by topic so each page targets one cluster. Paste your keywords and export.'),
  'keyword-combination-generator.html': ('keyword combination generator', None, 'Free keyword combination generator: combine word lists into every keyword variation for search ads and SEO, then copy or export.'),
  'keyword-density-checker.html': ('keyword density checker', None, 'Free keyword density checker for 1, 2 and 3-word phrases: see how often each keyword appears on a page or in your text.'),
  'link-analyzer.html': ('link analyzer', None, 'Free link analyzer: list every internal, external and nofollow link on a page, with anchor text and broken-link checks.'),
  'meta-tag-checker.html': ('meta tag checker', 'Meta Tag Checker: Title, Description & SERP Preview', 'Free meta tag checker: check title and description length in characters and pixels, see a Google desktop and mobile SERP preview.'),
  'mobile-seo-test.html': ('mobile seo test', None, 'Free mobile SEO test with a phone preview: check viewport, tap targets, font sizes and mobile-friendly issues on any page.'),
  'open-graph-checker.html': ('open graph checker', None, 'Free Open Graph checker and social share preview: see how a link looks on Facebook, LinkedIn, X and WhatsApp, and fix missing tags.'),
  'page-speed-test.html': ('page speed test', None, 'Free page speed test: Core Web Vitals and Lighthouse scores for mobile and desktop, with the fixes that will speed your page up.'),
  'pdf-tools.html': ('pdf tools', None, 'Free PDF tools: merge, split, rotate, reorder and compress PDF files. Files are processed in your browser and never uploaded.'),
  'readability-checker.html': ('readability checker', None, 'Free readability checker: Flesch Reading Ease, Flesch–Kincaid grade level, Gunning Fog and more, plus sentences that are too long.'),
  'redirect-checker.html': ('redirect checker', None, 'Free redirect checker: follow every redirect of up to 20 URLs, see each hop\u2019s status code, redirect chains and temporary 302s.'),
  'robots-txt-tester.html': ('robots.txt tester', None, 'Free robots.txt tester and validator: check whether Googlebot can crawl a URL, find syntax errors and test rules before you publish.'),
  'schema-generator.html': ('schema markup generator', None, 'Free schema markup generator for JSON-LD: build Organization, LocalBusiness, Product, FAQ and Article schema and copy the code.'),
  'schema-validator.html': ('schema markup validator', None, 'Free schema markup validator for JSON-LD: check structured data on any page for errors and missing required properties.'),
  'seo-checker.html': ('seo checker', None, 'Free SEO checker and website audit: crawl any website and find broken links, title, meta, redirect, sitemap, robots.txt and HTTPS issues, with fixes.'),
  'seo-chrome-extension.html': ('seo chrome extension', None, 'Free SEO Chrome extension: check any page for titles, descriptions, headings, canonical, links and schema with one click.'),
  'sitemap-generator.html': ('xml sitemap generator', None, 'Free XML sitemap generator for up to 500 pages: crawl your site and download a sitemap.xml ready to submit to Google.'),
  'sitemap-validator.html': ('xml sitemap validator', None, 'Free XML sitemap validator and checker: find invalid URLs, wrong status codes and format errors in your sitemap.xml.'),
  'speed-test.html': ('internet speed test', 'Free Internet Speed Test: Download, Upload & Ping | SocialTush', 'Free internet speed test: check your download and upload speed, ping and jitter in seconds, with a shareable result and history.'),
  'ssl-checker.html': ('ssl certificate checker', None, 'Free SSL certificate checker: see expiry date, issuer, certificate chain and HTTPS problems for any domain.'),
  'url-encoder-decoder.html': ('url encoder', None, 'Free URL encoder and decoder online: percent-encode or decode URLs and query strings instantly in your browser.'),
  'url-extractor.html': ('url extractor', None, 'Free URL extractor: pull every link from a page or a sitemap, filter internal and external URLs and export the list.'),
  'url-link-extract.html': ('url link extract', None, 'Free URL link extract tool: get every URL of a domain from its pages and sitemaps, then filter and export the list.'),
  'utm-builder.html': ('utm builder', None, 'Free UTM builder for Google Analytics 4: build campaign links with utm_source, utm_medium and utm_campaign, with warnings about capitals and spaces.'),
  'website-status-checker.html': ('website status checker', None, 'Free website status checker: is it down for everyone or just you? Live checks with response time and public history.'),
  'word-counter.html': ('word counter', 'Free Word Counter & Character Counter | SocialTush', 'Free word counter and character counter: count words, characters, sentences and reading time as you type.'),
  'youtube-seo-generator.html': ('youtube title generator', 'YouTube Title Generator & Description Generator | SocialTush', 'Free YouTube title generator and description generator for SEO: get video titles, descriptions and tags from your topic.'),
  'blog/10-rules-to-build-a-wildly-successful-business.html': ('successful business', None, 'Ten practical rules to build a successful business that lasts, from knowing your customer and your numbers to owning your channels and protecting trust.'),
  'blog/are-website-visitors-leaving-without-asking.html': ('live chat for small business', 'Live Chat for Small Business Websites, With AI | SocialTush', 'Live chat for small business websites: most visitors with a question leave rather than fill in a form. How live chat and AI chatbots help and what to look for.'),
  'blog/email-marketing-for-small-businesses-getting-started.html': ('email marketing for small businesses', None, 'Email marketing for small businesses: choose a platform, build a list with permission, meet Gmail and Yahoo sender rules and know what to send first.'),
  'blog/is-your-website-quietly-losing-you-customers.html': ('website health check', 'Website Health Check: Is Your Site Losing Customers?', 'Website health check in 15 minutes: test uptime, mobile speed, Google visibility, forms and security, because a site can look fine and still fail customers.'),
  'blog/should-you-pay-for-ads-before-fixing-your-google-business-profile.html': ('google business profile', None, None),
  'blog/who-really-owns-your-business-online.html': ('who owns your domain', None, 'Who owns your domain, email, social pages and Google profile? Check these 7 accounts today and make sure your business, not someone else, owns them.'),
  'blog/why-your-business-emails-land-in-spam.html': ('business emails go to spam', None, 'Why business emails go to spam: if your invoices, replies or newsletters land in spam, customers never see them. The real reasons, and the steps that fix it.'),
}

def esc(s): return html.escape(s, quote=True)

def set_meta(s, title, desc):
    if title:
        s = re.sub(r'<title>.*?</title>', '<title>%s</title>' % esc(title), s, count=1, flags=re.S)
        for pat in (r'(<meta property="og:title" content=")[^"]*', r'(<meta name="twitter:title" content=")[^"]*'):
            s = re.sub(pat, lambda m: m.group(1) + esc(title), s, count=1)
    if desc:
        for pat in (r'(<meta name="description" content=")[^"]*', r'(<meta property="og:description" content=")[^"]*', r'(<meta name="twitter:description" content=")[^"]*'):
            s = re.sub(pat, lambda m: m.group(1) + esc(desc), s, count=1)
    return s

def set_h1(s, old, new):
    m = re.search(r'(<h1[^>]*>)(.*?)(</h1>)', s, re.S)
    if not m: return s
    if m.group(2).strip() == new: return s
    if old is not None and m.group(2).strip() != old: raise SystemExit('H1 changed unexpectedly in page: %r' % m.group(2))
    return s[:m.start(2)] + new + s[m.end(2):]

def add_hreflang(s):
    can = re.search(r'<link rel="canonical" href="([^"]+)"\s*/?>', s)
    if not can or re.search(r'<meta name="robots" content="[^"]*noindex', s): return s
    url = can.group(1)
    s = re.sub(r'\n?<link rel="alternate" hreflang="[^"]+" href="[^"]*"\s*/?>', '', s)
    tags = ''.join('\n<link rel="alternate" hreflang="%s" href="%s"/>' % (h, url) for h in HREFLANG + ['x-default'])
    return s[:can.end()] + tags + s[can.end():]

def page_facts(s):
    t = html.unescape(re.search(r'<title>(.*?)</title>', s, re.S).group(1))
    d = html.unescape(re.search(r'<meta name="description" content="([^"]*)"', s).group(1))
    h = html.unescape(re.sub(r'<[^>]+>', '', re.search(r'<h1[^>]*>(.*?)</h1>', s, re.S).group(1))).strip()
    return t, d, h

def main(check=False):
    jobs = {}
    for p, (kw, t, d, h1) in PAGES.items(): jobs[p] = (kw, t, d, h1)
    for slug, (kw, t, d, h1) in PAY.items(): jobs['pay/%s.html' % slug] = (kw, t, d, (None, esc(h1)))
    for p, (kw, t, d) in TOOLS.items(): jobs[p] = (kw, t, d, None)
    problems, changed = [], 0
    for path, (kw, title, desc, h1) in jobs.items():
        f = os.path.join(ROOT, path); s0 = open(f, encoding='utf-8').read(); s = s0
        if not check:
            s = set_meta(s, title, desc)
            if h1: s = set_h1(s, h1[0], h1[1])
        t, d, h = page_facts(s)
        for where, text in (('title', t), ('description', d)):
            if kw not in text.lower(): problems.append('%s: keyword "%s" missing from %s' % (path, kw, where))
        if len(t) > 62: problems.append('%s: title %d characters' % (path, len(t)))
        if len(d) > 160: problems.append('%s: description %d characters' % (path, len(d)))
        if not check and s != s0: open(f, 'w', encoding='utf-8').write(s); changed += 1
    # hreflang on every indexable page of the site
    for f in sorted(glob.glob(os.path.join(ROOT, '**', '*.html'), recursive=True)):
        rel = os.path.relpath(f, ROOT)
        if rel.split(os.sep)[0] in ('tests', 'assets', 'node_modules', 'email-templates', 'extension', 'admin', 'portal', 'server', 'downloads', 'supabase'): continue
        s0 = open(f, encoding='utf-8').read(); s = add_hreflang(s0)
        if s != s0:
            if check: problems.append('%s: hreflang tags missing' % rel)
            else: open(f, 'w', encoding='utf-8').write(s); changed += 1
    # one keyword per page: no two pages may target the same keyword
    seen = {}
    for path, job in jobs.items():
        if job[0] in seen: problems.append('keyword "%s" used by %s and %s' % (job[0], seen[job[0]], path))
        seen.setdefault(job[0], path)
    print(('%d files changed. ' % changed if not check else '') + ('%d problems' % len(problems)))
    for p in problems: print(' -', p)
    return 1 if problems else 0

if __name__ == '__main__':
    sys.exit(main('--check' in sys.argv))

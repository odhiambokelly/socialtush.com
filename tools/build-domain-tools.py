"""Writes domain-age-checker.html and ssl-certificate-generator.html. The header, footer and scripts come from url-shortener.html.
Run:  python tools/build-domain-tools.py && python tools/site-links.py"""
import html, json, pathlib, re
ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = 'https://socialtush.com/'
SHELL = (ROOT / 'url-shortener.html').read_text(encoding='utf-8')
E = lambda s: html.escape(s, quote=True)

def page(slug, name, title, desc, lead, feats, app, prose, faqs, script, steps):
    s = SHELL.replace(SITE + 'url-shortener', SITE + slug)
    full = E(title + ' | SocialTush')
    s = re.sub(r'<title>.*?</title>', lambda m: f'<title>{full}</title>', s, count=1)
    for k in ('property="og:title"', 'name="twitter:title"'): s = re.sub(f'<meta {k} content="[^"]*">', lambda m: f'<meta {k} content="{full}">', s, count=1)
    for k in ('name="description"', 'property="og:description"', 'name="twitter:description"'): s = re.sub(f'<meta {k} content="[^"]*">', lambda m: f'<meta {k} content="{E(desc)}">', s, count=1)
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'WebApplication', 'name': 'SocialTush ' + name, 'url': SITE + slug, 'applicationCategory': 'UtilitiesApplication', 'operatingSystem': 'Any (web browser)', 'isAccessibleForFree': True,
         'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'}, 'description': desc, 'featureList': feats},
        {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': name, 'item': SITE + slug}]},
        {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in faqs]}]}
    s = re.sub(r'<script type="application/ld\+json">.*?</script>', lambda m: f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>', s, count=1, flags=re.S)
    s = re.sub(r'<link rel="stylesheet" href="assets/css/tools\.css[^>]*>', '<link rel="stylesheet" href="assets/css/domain-tools.css?v=1">', s, count=1)
    s = re.sub(r'<style>.*?</style>\n?', '', s, flags=re.S)
    s = s.replace('<a href="url-shortener" aria-current="page">', '<a href="url-shortener">')
    s = re.sub(rf'(<li><a href="{slug}")>(?=(Domain Age &amp; Availability|Free SSL Certificate Generator)</a></li>)', r'\1 aria-current="page">', s, count=1)   # the no-JS menu entry
    faq = '\n'.join(f'<details><summary>{E(q)}</summary><p>{E(a)}</p></details>' for q, a in faqs)
    main = f'''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / {E(name)}</nav>
  <h1>{E(steps['h1'])}</h1>
  <p class="lead" style="margin:0">{E(lead)}</p>
</div></section>

<section class="dm-wrap"><div class="wrap"><div class="dm-card">
{app}
</div></div></section>

<section class="alt"><div class="wrap prose">
{prose}
  <h2>Frequently asked questions</h2>
  <div class="faq" style="margin:0">{faq}</div>
  <h2>More free tools</h2>
  <p>{steps['more']}</p>
</div></section>

</main>'''
    a, b = s.index('<main'), s.index('</main>') + 7
    s = s[:a] + main + s[b:]
    s = re.sub(r'<script type="module" src="assets/js/url-shortener\.js[^>]*></script>', f'<script type="module" src="assets/js/{script}"></script>', s, count=1)
    assert script in s and 'us-form' not in s
    (ROOT / f'{slug}.html').write_text(s, encoding='utf-8', newline='\n'); print('wrote', slug)

page('domain-age-checker', 'Domain Age Checker', 'Domain Age Checker & Domain Availability',
  'Free domain age checker: see how old a domain is in years, months, days and seconds, when it expires, and whether it is taken or still available to register.',
  'See how old any domain is, down to the second, and whether a name is taken or still free to register.',
  ['Age in years, months, days, hours, minutes and seconds', 'Registered or available', 'Expiry date and registrar', 'SSL certificate check', 'Same name with other endings'],
  '''  <form id="dm-form" novalidate>
    <label for="dm-q">Domain name</label>
    <div class="dm-row"><input id="dm-q" name="domain" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" placeholder="example.com" aria-describedby="dm-err"><button id="dm-go" class="btn btn-primary" type="submit">Check domain</button></div>
    <p id="dm-err" class="dm-err" role="alert" hidden></p>
  </form>
  <div id="dm-out" class="dm-out" hidden></div>
  <p id="dm-live" class="dm-sr" role="status" aria-live="polite"></p>
  <noscript><p>This tool needs JavaScript turned on.</p></noscript>''',
  '''  <h2>What the check shows</h2>
  <ul><li><strong>Age:</strong> the time since the registry created the current registration, counting live.</li><li><strong>Availability:</strong> whether the registry has the name on record. If it does not, you can normally register it.</li><li><strong>Expiry date, registrar and status:</strong> when the registration ends, where it is registered and whether it is locked.</li><li><strong>SSL certificate:</strong> whether the website opens securely and how long its certificate lasts.</li></ul>
  <h2>Check if a domain name is available</h2>
  <p>Type the name you want, such as yourbusiness.com or yourbusiness.co.ke. If it is available, we link to registrars where you can buy it. If it is taken, choose Check other endings to see which versions of the name are still free.</p>
  <h2>Where the data comes from</h2>
  <p>We ask the official registry of each domain ending, such as Verisign for .com or KeNIC for .ke, through its public lookup services (RDAP and WHOIS). If a registry limits our server, your browser asks that registry directly. We keep answers for a short time so that we do not ask twice, and we never show owner names or contact details.</p>
  <h2>Before you buy an old domain</h2>
  <p>Age alone does not make a website rank higher. What matters is how the domain was used. Look at who links to it with the <a href="seo#backlinks">backlink checker</a>, and check that it was not used for spam.</p>''',
  [('What does domain age mean?', 'It is the time since the domain was last registered as new. If a domain was dropped and bought again later, the registry counts from the newer registration.'),
   ('How do I know if a domain is available?', 'Type the name and choose Check domain. We ask the official registry. Available means the registry has no registration for it. The registrar makes the final check when you buy, because a few names are reserved or sold at a higher price.'),
   ('Why is there no creation date for some domains?', 'Some registries, such as those for .de and .eu, do not publish it. In that case we show when the Internet Archive first saved the website, which gives a minimum age.'),
   ('Which domain endings work?', 'Almost all of them, including .com, .net, .org, .co.ke, .co.za, .co.uk, .io, .app and .online. A few country registries have no public lookup or limit it. Then we say that there is no clear answer instead of guessing.'),
   ('Can I buy the domain here?', 'No. We only check it. The buttons open the price page of a registrar, where you can buy it.'),
   ('Does an older domain rank better on Google?', 'Not because of its age. Older sites often rank well because they have had time to earn links and publish useful pages.')],
  'domain-age.js?v=1',
  dict(h1='Domain Age Checker', more='Check a certificate in detail with the <a href="ssl-checker">SSL certificate checker</a>, get one with the <a href="ssl-certificate-generator">free SSL certificate generator</a>, or see if a site is up with the <a href="website-status-checker">website status checker</a>. Need a website for your new domain? See our <a href="services#cat-websites-email">website packages</a>.'))

KEYSEL = lambda i: f'<div><label for="{i}">Key type</label><select id="{i}"><option value="rsa2048">RSA 2048-bit (works everywhere)</option><option value="ec256">ECDSA P-256 (faster, modern)</option><option value="rsa4096">RSA 4096-bit</option></select></div>'
page('ssl-certificate-generator', 'SSL Certificate Generator', 'Free SSL Certificate Generator & Download',
  'Get a free SSL certificate for your website: generate it online, download the files and install them on cPanel, Nginx or Apache. Trusted by major browsers.',
  'Generate a free SSL certificate that browsers trust, download it and install it on your website. It comes from Let’s Encrypt, and your private key is made on your device and never leaves it.',
  ['Trusted certificates from Let’s Encrypt', 'Several names and wildcards in one certificate', 'CSR and private key generator', 'Self-signed certificates for testing', 'Private key never leaves your device'],
  f'''  <div class="ct-tabs" role="tablist" aria-label="What to make">
    <button type="button" role="tab" id="ct-t1" data-k="free" aria-controls="ct-p1" aria-selected="true">Free trusted SSL</button>
    <button type="button" role="tab" id="ct-t2" data-k="csr" aria-controls="ct-p2" aria-selected="false">CSR &amp; private key</button>
    <button type="button" role="tab" id="ct-t3" data-k="self-signed" aria-controls="ct-p3" aria-selected="false">Self-signed</button>
  </div>
  <div id="ct-p1" role="tabpanel" aria-labelledby="ct-t1">
    <p id="ct-practice" class="ct-practice" hidden>Practice mode: this makes a test certificate that browsers do not trust.</p>
    <div id="ct-resume" class="ct-resume" hidden></div>
    <form id="ct-free" class="ct-form" novalidate>
      <div><label for="ct-names">Domain name</label><input id="ct-names" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2000" placeholder="example.com"><p class="dm-note">For several names, separate them with commas. For all subdomains, use *.example.com with the DNS method.</p></div>
      <label class="ct-pick"><input type="checkbox" id="ct-www" checked><span>Also cover the www address</span></label>
      <fieldset><legend>How will you prove that the domain is yours?</legend>
        <label class="ct-pick"><input type="radio" name="ct-method" value="http" checked><span><b>Upload a small file</b> to your website. Easiest when you already have hosting.</span></label>
        <label class="ct-pick"><input type="radio" name="ct-method" value="dns"><span><b>Add a DNS record.</b> Works without a website, and is needed for *.example.com.</span></label>
      </fieldset>
      {KEYSEL('ct-key')}
      <label class="ct-pick"><input type="checkbox" id="ct-agree"><span>I accept the <a id="ct-terms" href="https://letsencrypt.org/repository/" target="_blank" rel="noopener">Let’s Encrypt terms of service</a></span></label>
      <p class="dm-err" role="alert" hidden></p>
      <p><button class="btn btn-primary" type="submit">Start</button></p>
    </form>
    <div id="ct-steps" hidden></div>
  </div>
  <div id="ct-p2" role="tabpanel" aria-labelledby="ct-t2" hidden>
    <form id="ct-csr" class="ct-form" novalidate>
      <div><label for="cs-names">Domain names</label><input id="cs-names" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2000" placeholder="example.com, www.example.com"></div>
      <div class="ct-two"><div><label for="cs-o">Organization <small>(optional)</small></label><input id="cs-o" type="text" maxlength="64" autocomplete="organization"></div><div><label for="cs-c">Country code <small>(optional)</small></label><input id="cs-c" type="text" maxlength="2" placeholder="KE" autocomplete="off"></div>
      <div><label for="cs-l">City <small>(optional)</small></label><input id="cs-l" type="text" maxlength="128" autocomplete="off"></div><div><label for="cs-st">State or county <small>(optional)</small></label><input id="cs-st" type="text" maxlength="128" autocomplete="off"></div></div>
      {KEYSEL('cs-key')}
      <p class="dm-err" role="alert" hidden></p>
      <p><button class="btn btn-primary" type="submit">Make CSR and key</button></p>
    </form>
    <div id="cs-out" class="ct-out" hidden></div>
  </div>
  <div id="ct-p3" role="tabpanel" aria-labelledby="ct-t3" hidden>
    <form id="ct-self" class="ct-form" novalidate>
      <div><label for="se-names">Names or IP addresses</label><input id="se-names" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2000" value="localhost, 127.0.0.1"></div>
      <div class="ct-two"><div><label for="se-days">Valid for (days)</label><input id="se-days" type="number" min="1" max="3650" value="365"></div>{KEYSEL('se-key')}</div>
      <p class="dm-err" role="alert" hidden></p>
      <p><button class="btn btn-primary" type="submit">Make test certificate</button></p>
    </form>
    <div id="se-out" class="ct-out" hidden></div>
  </div>
  <p id="ct-live" class="dm-sr" role="status" aria-live="polite"></p>
  <noscript><p>This tool needs JavaScript turned on.</p></noscript>''',
  '''  <h2>How to get a free SSL certificate</h2>
  <ol><li>Type your domain and choose how to prove that it is yours.</li><li>Upload the small file to your website, or add the DNS record we show you.</li><li>Choose Check and get my certificate, then download the files.</li><li>Install them on your hosting and open your site with https://.</li></ol>
  <h2>How to download and install your SSL certificate</h2>
  <p>When the certificate is ready, choose Download all files (ZIP). Then follow the steps for your hosting.</p>
  <h3>cPanel and similar hosting panels</h3>
  <p>Open SSL/TLS, then Manage SSL sites. Choose your domain and paste certificate.crt into Certificate (CRT), private.key into Private Key (KEY) and ca_bundle.crt into Certificate Authority Bundle. In other panels, look for “Import SSL” or “Custom SSL”. If your hosting already offers a free SSL button, use that: it renews by itself.</p>
  <h3>Nginx</h3>
  <pre class="ct-code"><code>ssl_certificate     /etc/ssl/example/fullchain.pem;
ssl_certificate_key /etc/ssl/example/private.key;</code></pre>
  <h3>Apache 2.4.8 or newer</h3>
  <pre class="ct-code"><code>SSLEngine on
SSLCertificateFile    /etc/ssl/example/fullchain.pem
SSLCertificateKeyFile /etc/ssl/example/private.key</code></pre>
  <h2>Your private key stays with you</h2>
  <p>Your browser makes the private key and we never receive it. Your browser talks to Let’s Encrypt directly. Our server only looks at whether your proof file or DNS record is visible, and it does not save that. Let’s Encrypt lists every certificate it issues in public logs, so the domain names in it can be seen by anyone.</p>''',
  [('Is the certificate really free and trusted?', 'Yes. It is issued by Let’s Encrypt, a non-profit certificate authority trusted by all major browsers. Neither they nor we charge for it.'),
   ('Can I download the SSL certificate and install it myself?', 'Yes. You download a ZIP with the certificate, the private key and the CA bundle, and install them in your hosting panel or on your server. Your hosting must allow custom SSL. Website builders such as Wix and Shopify usually add SSL for you instead.'),
   ('How long is the certificate valid?', 'Let’s Encrypt certificates are short-lived, up to about three months. We show the exact end date when yours is issued. It does not renew by itself, so add the reminder and make a new one before that date.'),
   ('What is the difference between a trusted and a self-signed certificate?', 'A trusted certificate is checked and signed by a certificate authority, so browsers open your site without a warning. A self-signed one encrypts the connection too, but browsers warn visitors. Use it only for testing.'),
   ('What is a CSR?', 'A certificate signing request is a small text file with your domain names and public key. You send it to a company when you buy a certificate. Keep the private key that is made with it.'),
   ('I lost my private key. Can you send it to me?', 'No. It is made on your device and we never have a copy. Make a new certificate and save both files.'),
   ('Can I get a wildcard certificate?', 'Yes. Type *.example.com, and example.com too if you want to cover both, then choose the DNS method.')],
  'cert-page.js?v=2',
  dict(h1='Free SSL Certificate Generator', more='After installing, test your site with the <a href="ssl-checker">SSL certificate checker</a>. See when a domain was registered with the <a href="domain-age-checker">domain age checker</a>, or make a strong password with the <a href="password-generator">password generator</a>. Would you like us to set it up for you? See our <a href="services#cat-websites-email">website services</a>.'))

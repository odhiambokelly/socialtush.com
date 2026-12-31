# SocialTush blog articles (content). Built into HTML by tools/build-blog.py.
# Rules: facts only from the linked sources, no invented statistics, global examples, every article ends with a real question.
# Internal links are written root-relative without a leading slash (e.g. "pay/seo-health-audit"); the builder fixes the depth.

SRC = {
    'vitals': ('Web Vitals (web.dev, Google)', 'https://web.dev/articles/vitals'),
    'psi': ('PageSpeed Insights (Google)', 'https://pagespeed.web.dev/'),
    'seo_guide': ('SEO Starter Guide (Google Search Central)', 'https://developers.google.com/search/docs/fundamentals/seo-starter-guide'),
    'icann': ('Information for Domain Name Registrants (ICANN)', 'https://www.icann.org/registrants'),
    'gdpr': ('Data protection and the GDPR (European Commission)', 'https://commission.europa.eu/law/law-topic/data-protection_en'),
    'gbp_rules': ('Guidelines for representing your business on Google', 'https://support.google.com/business/answer/3038177'),
    'gbp_rank': ('Tips to improve your local ranking on Google', 'https://support.google.com/business/answer/7091'),
    'gbp_reviews': ('Tips to get more reviews (Google Business Profile Help)', 'https://support.google.com/business/answer/3474122'),
    'gmail': ('Email sender guidelines FAQ (Gmail Help)', 'https://support.google.com/mail/answer/14229414'),
    'yahoo': ('Sender Best Practices (Yahoo Sender Hub)', 'https://senders.yahooinc.com/best-practices/'),
    'canspam': ('CAN-SPAM Act: A Compliance Guide for Business (FTC)', 'https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business'),
    'htsend': ('HTsend: email API and deliverability infrastructure', 'https://htsend.com/'),
    'htchat': ('HTchat: live chat and AI chatbot for websites', 'https://htchat.app/'),
}

def x(key, text=None):
    """external link to a source"""
    name, url = SRC[key]
    return '<a href="%s" target="_blank" rel="noopener">%s</a>' % (url, text or name)

POSTS = [
# ------------------------------------------------------------------------------------------------ 1
dict(
slug='is-your-website-quietly-losing-you-customers',
title='Is Your Website Quietly Losing You Customers? A 15-Minute Health Check',
seo_title='Is Your Website Losing Customers? 15-Minute Health Check',
description='Your website can look fine to you and still fail customers. Use this 15-minute check to test uptime, mobile speed, Google visibility, forms and security.',
dek='A website rarely breaks loudly. It slows down, drops a form, slips out of Google or sends your replies to spam, and customers simply leave. Here is how to check yours in fifteen minutes.',
tag='websites', published='2026-12-26', updated='2026-12-26', cover='website-health',
keywords=['website health check', 'is my website down', 'website speed test', 'Core Web Vitals', 'small business website'],
takeaways=[
  'A site that opens on your laptop can still fail for customers on other networks, phones or countries.',
  'Google defines a good experience with three Core Web Vitals: loading within 2.5 seconds, responding within 200 milliseconds and a layout shift of 0.1 or less.',
  'Most lost enquiries come from small, fixable things: a broken form, a dead WhatsApp link, a missing page title or an expired certificate.',
  'Put a 15-minute check in your calendar every month and act on what it finds.'],
question='When did someone last use your website exactly the way a new customer would, on a phone, from start to finish?',
body='''
<p>Ask most business owners whether their website works and they will say yes. They opened it this morning and it loaded. But your customers are not using your laptop, your Wi-Fi or your saved password. They arrive on a phone, from a search result, in another city or another country, and they decide within moments whether to stay.</p>
<p>The uncomfortable truth is that a website can lose customers for months without anyone noticing. Nobody emails you to say your contact form stopped sending, or that your homepage takes too long to appear on a mobile connection. They just go to the next result.</p>
<p>This check takes about fifteen minutes. You do not need to be technical, and every tool mentioned is free.</p>

<h2 id="online">1. Is it online for everyone, not only for you?</h2>
<p>A site can be reachable from your office and failing elsewhere: a hosting outage in one region, a DNS problem, a firewall blocking some networks, or a certificate that expired overnight. Seeing it load on your own device proves very little.</p>
<p>Run your domain through our <a href="website-status-checker">Website Status Checker</a>. It opens your site from cities across North and South America, Europe, Asia, Africa and Oceania at the same time and shows which locations got an answer. If even a few locations fail, you have a problem some customers are already seeing.</p>
<div class="callout"><b>Do this now:</b> check your main domain and the version with <code>www</code>. Both should open, and one should redirect to the other.</div>

<h2 id="speed">2. Does it load quickly on a phone?</h2>
<p>Speed is not a vanity metric. A slow page is a page people abandon before they read your offer. Google measures real-world experience with three Core Web Vitals, and publishes what &ldquo;good&rdquo; looks like (%(vitals)s):</p>
<table><thead><tr><th>Metric</th><th>What it measures</th><th>Good</th></tr></thead><tbody>
<tr><td>Largest Contentful Paint (LCP)</td><td>How quickly the main content appears</td><td>2.5 seconds or less</td></tr>
<tr><td>Interaction to Next Paint (INP)</td><td>How quickly the page responds when someone taps or clicks</td><td>200 milliseconds or less</td></tr>
<tr><td>Cumulative Layout Shift (CLS)</td><td>How much the page jumps around while loading</td><td>0.1 or less</td></tr>
</tbody></table>
<p>Paste your homepage into %(psi)s and look at the mobile result first. Then test your connection with our <a href="speed-test">Internet Speed Test</a> so you know whether a slow experience is your site or your network.</p>
<p>The usual culprits are oversized images, too many plugins or scripts, and cheap hosting. Compressing your images is often the quickest win: our free <a href="image-compressor">Image Compressor</a> does it in the browser.</p>

<h2 id="google">3. Can Google find and understand it?</h2>
<p>If your pages have no clear titles, duplicate descriptions or are hidden from search engines by mistake, people searching for exactly what you sell will never see you. Google&rsquo;s own %(seo_guide)s comes back to the same basics again and again: useful original content, a unique and descriptive title for every page, a short summary in the meta description, and making sure Google can actually access your pages.</p>
<p>Run your homepage and your most important service page through our <a href="seo-checker">SEO Checker</a>. It flags missing titles and descriptions, heading problems, images without alt text and broken links. Then search Google for your business name and your main service plus your city or country. Do you appear? Does the result describe you correctly?</p>

<h2 id="contact">4. Does every route to you actually work?</h2>
<p>This is where most quiet losses happen. Test each one as a stranger would:</p>
<ul>
<li><b>Contact form:</b> send yourself a real message. Did it arrive, and did it land in the inbox rather than spam?</li>
<li><b>Phone number:</b> on a phone, tap it. It should start a call, not just sit there as text.</li>
<li><b>WhatsApp or chat button:</b> tap it and confirm it opens the right number.</li>
<li><b>Email address:</b> check it is spelled correctly everywhere. Our <a href="email-checker">Email Checker</a> confirms an address can receive mail.</li>
<li><b>Booking or checkout:</b> go all the way to the last step.</li>
</ul>
<p>And ask yourself what happens when a visitor has a quick question and does not want to fill in a form. We cover that in <a href="blog/are-website-visitors-leaving-without-asking">are your website visitors leaving without asking?</a></p>
<p>If replies from your business email keep landing in spam, that is a deliverability problem, and it usually comes down to how your domain&rsquo;s email is set up. We explain the rules mailbox providers now enforce in our guide to <a href="blog/email-marketing-for-small-businesses-getting-started">email marketing for small businesses</a>.</p>

<h2 id="security">5. Is it secure and up to date?</h2>
<p>Browsers warn visitors loudly when a site has no valid certificate, and most people leave when they see that warning. Open your site and look for the padlock in the address bar. Click it to see when the certificate expires. If your site runs on WordPress or another system with plugins, check when it was last updated: outdated plugins are one of the most common ways small business sites get hacked.</p>

<h2 id="next-step">6. Does it tell visitors what to do next?</h2>
<p>A working website can still lose customers if it leaves them guessing. Within a few seconds a new visitor should understand what you offer, who it is for, roughly what it costs and how to take the next step. If your homepage has no clear button such as &ldquo;Get a quote&rdquo;, &ldquo;Book a call&rdquo; or &ldquo;Buy now&rdquo;, add one.</p>

<h2 id="routine">Your monthly 15-minute routine</h2>
<table><thead><tr><th>Check</th><th>Tool</th><th>Time</th></tr></thead><tbody>
<tr><td>Online from around the world</td><td><a href="website-status-checker">Website Status Checker</a></td><td>2 min</td></tr>
<tr><td>Mobile speed</td><td>%(psi_short)s</td><td>3 min</td></tr>
<tr><td>Titles, descriptions and broken links</td><td><a href="seo-checker">SEO Checker</a></td><td>3 min</td></tr>
<tr><td>Form, phone, WhatsApp and email</td><td>Your own phone</td><td>5 min</td></tr>
<tr><td>Certificate and updates</td><td>Your browser and site admin</td><td>2 min</td></tr>
</tbody></table>
<p>If the check finds problems you would rather not fix yourself, our team can do it at a fixed price: an <a href="pay/seo-health-audit">SEO health audit</a>, a <a href="pay/website-speed-security-tune-up">website speed and security tune-up</a>, or ongoing <a href="pay/website-care-plan">website care</a>.</p>
''',
faq=[
  ('How often should I check my website?', 'Once a month is enough for most small businesses, plus any time you change your hosting, theme, plugins or contact details.'),
  ('My site opens for me. Why would customers see it as down?', 'Outages can affect one region, one network or one type of connection. DNS changes, regional hosting problems and expired certificates can all make a site fail for some visitors and not others, which is why checking from many locations matters.'),
  ('What is a good page speed?', 'Google treats the main content appearing within 2.5 seconds, a response to taps within 200 milliseconds and a layout shift of 0.1 or less as good, measured on real visits.'),
  ('Do I need to be technical to run this check?', 'No. Every step uses a free tool and your own phone. You only need technical help to fix what the check finds.')],
related=['who-really-owns-your-business-online', 'should-you-pay-for-ads-before-fixing-your-google-business-profile'],
cta=('Want us to run the full check for you?', 'Our SEO health audit reviews your site the way Google and your customers see it and gives you a clear list of fixes.', 'pay/seo-health-audit', 'Get the SEO health audit'),
sources=['vitals', 'psi', 'seo_guide'],
),

# ------------------------------------------------------------------------------------------------ 2
dict(
slug='who-really-owns-your-business-online',
title='Who Really Owns Your Business Online? 7 Accounts to Check Today',
seo_title='Who Owns Your Domain and Social Pages? 7 Accounts to Check',
description='Your domain, email, social pages and Google profile may not be in your name. Check these 7 accounts today and make sure your business owns them.',
dek='Many owners find out the hard way that their domain, their Facebook page or their Google profile belongs to a former employee, a freelancer or an old agency. Here is how to make sure everything is truly yours.',
tag='business-strategy', published='2026-12-26', updated='2026-12-26', cover='ownership',
keywords=['who owns my domain', 'business account ownership', 'domain registrant', 'social media admin access', 'business email domain'],
takeaways=[
  'The person named as the registrant of your domain controls it, whoever paid for it.',
  'Every important account should have the business as owner and at least two people from the business with admin access.',
  'A simple ownership register, with logins stored in a password manager, protects you when staff or suppliers change.',
  'Customer lists are personal data: in many countries, and under the GDPR for people in the EU, you are responsible for how they are stored and used.'],
question='If the person who built your website disappeared tomorrow, could you still log in to everything your business depends on?',
body='''
<p>It usually starts innocently. A nephew registers the domain on his own account. A freelancer sets up the Facebook page and adds you later as an editor. A former marketing manager created the Google profile with a personal Gmail address. Everything works, until that person leaves, gets busy or stops answering. Then a renewal is missed, a page is lost or an advert account is locked, and the business has no way back in.</p>
<p>This is one of the most serious and least discussed risks for small and growing businesses everywhere. The fix is not expensive or technical. It is simply knowing who owns what, and putting it right before you need it.</p>

<h2 id="domain">1. Your domain name</h2>
<p>Your domain is the foundation of your website and your business email. What matters is not who paid for it but who is listed as the <b>registrant</b>: the person or organisation that holds the registration under contract with the registrar. ICANN, which coordinates the domain name system, publishes plain-language guidance and a lookup tool for registrants (%(icann)s).</p>
<ul>
<li>Log in to your registrar account. Is the account itself in the business&rsquo;s name and email?</li>
<li>Check the registrant name and contact email are correct and that you can receive mail there.</li>
<li>Turn on auto-renew and note the expiry date. A lapsed domain can be registered by someone else.</li>
<li>Country-code domains (such as .uk, .de, .ca, .com.au or .co.ke) are run by national registries with their own rules, so check the details with your registrar.</li>
</ul>

<h2 id="hosting">2. Hosting and DNS</h2>
<p>Whoever controls your DNS controls where your website and email point. Make sure the hosting account and the DNS provider (often the same company, sometimes a service such as Cloudflare) are in the business&rsquo;s name, with your own login. Ask your web developer for a list of everything they set up, with the account each one is under.</p>

<h2 id="email">3. Business email</h2>
<p>An address like <i>you@yourbusiness.com</i> looks more professional than a free webmail address, and it also keeps customer conversations inside the business. The admin account for your email service should belong to the business, not to whoever configured it. Use our <a href="email-checker">Email Checker</a> to confirm your addresses are set up to receive mail, and if you are still using a free address for the business, our <a href="pay/professional-email-setup">professional email setup</a> moves you to your own domain.</p>

<h2 id="social">4. Social media pages</h2>
<p>For Facebook and Instagram, the page should sit in a business portfolio that you own, not on a freelancer&rsquo;s personal profile. The same principle applies to LinkedIn pages, TikTok business accounts, YouTube channels and X accounts: the business should be the owner, and at least two trusted people from the business should have full admin access. Remove people who no longer work with you.</p>

<h2 id="google">5. Your Google Business Profile</h2>
<p>The profile that shows your business on Google Search and Maps has a <b>primary owner</b>. If that is an ex-employee&rsquo;s personal account, you can lose control of your reviews, hours and photos. Make sure the primary owner is a business-controlled account and add a second owner. We explain why this profile matters so much in <a href="blog/should-you-pay-for-ads-before-fixing-your-google-business-profile">should you pay for ads before fixing your Google Business Profile?</a></p>

<h2 id="ads">6. Advertising and payment accounts</h2>
<p>Ad accounts on Google, Meta and other platforms hold your payment methods, your spend history and the data your campaigns have learned from. If an agency runs your ads, ask for the accounts to be owned by you with the agency given access, rather than your ads running inside the agency&rsquo;s account. The same goes for payment providers and online shop platforms.</p>

<h2 id="data">7. Website admin, analytics and your customer data</h2>
<p>Check that you have your own administrator login to the website itself, to Google Analytics and to Google Search Console. Then think about your customer list: your email subscribers, enquiries and orders. In many countries this is regulated personal data. If you serve people in the European Union, the GDPR applies (%(gdpr)s), and many other countries have similar laws. Knowing where that data lives and who can access it is part of owning your business online.</p>

<h2 id="register">Build a simple ownership register</h2>
<p>Create one private document or spreadsheet and keep it up to date. Store the actual passwords in a password manager, not in the document.</p>
<table><thead><tr><th>Asset</th><th>Provider</th><th>Owner account</th><th>Second admin</th><th>Renews on</th></tr></thead><tbody>
<tr><td>Domain</td><td>Your registrar</td><td>Business email</td><td>Director</td><td>Date</td></tr>
<tr><td>Hosting and DNS</td><td>Your host</td><td>Business email</td><td>Director</td><td>Date</td></tr>
<tr><td>Business email</td><td>Email provider</td><td>Business admin</td><td>Director</td><td>Date</td></tr>
<tr><td>Social pages</td><td>Each platform</td><td>Business portfolio</td><td>Two people</td><td>&mdash;</td></tr>
<tr><td>Google Business Profile</td><td>Google</td><td>Business account</td><td>Second owner</td><td>&mdash;</td></tr>
<tr><td>Ads and payments</td><td>Each platform</td><td>Business</td><td>Finance lead</td><td>&mdash;</td></tr>
</tbody></table>

<h2 id="offboarding">When someone leaves</h2>
<p>Make account handover part of every exit, for staff and for suppliers: remove their access, change shared passwords, confirm you can still log in everywhere and update the register. It takes an hour and can save months of recovery work.</p>
<p>Not sure where to start? Book a <a href="pay/strategy-consultation">strategy consultation</a> and we will go through your accounts with you, or let us set up your <a href="pay/social-media-setup">social media accounts</a> properly in your business&rsquo;s name.</p>
''',
faq=[
  ('How do I find out who owns my domain?', 'Log in to the account where the domain is registered and check the registrant details. You can also use the lookup tool linked from ICANN&rsquo;s registrant information page to find which registrar manages it.'),
  ('My developer registered my domain in their name. What should I do?', 'Ask them to transfer the registration to the business, or to change the registrant details to the business. Registrars have a standard process for this. Do it while the relationship is good.'),
  ('How many admins should a business page have?', 'At least two trusted people from inside the business, with the business itself as the owner. Agencies and freelancers can be added with the access they need and removed when the work ends.'),
  ('Is my customer email list personal data?', 'Yes. Names and email addresses are personal data. If you serve people in the EU the GDPR applies, and many other countries have their own data protection laws, so store the list securely and use it only as people agreed.')],
related=['is-your-website-quietly-losing-you-customers', 'email-marketing-for-small-businesses-getting-started'],
cta=('Want your accounts set up the right way?', 'We create and repair business accounts so the business owns them, with your team as admins.', 'pay/social-media-setup', 'Set up my social media'),
sources=['icann', 'gdpr'],
),

# ------------------------------------------------------------------------------------------------ 3
dict(
slug='should-you-pay-for-ads-before-fixing-your-google-business-profile',
title='Should You Pay for Ads Before Fixing Your Google Business Profile?',
seo_title='Google Ads or Google Business Profile: Which Comes First?',
description='Before you spend on ads, fix your Google Business Profile. See how Google ranks local businesses, what its rules say and when ads are the right next step.',
dek='Ads can bring people to your business within hours. But if your Google profile is incomplete, has old hours or no recent reviews, you may be paying to send customers somewhere that does not convince them.',
tag='googleranking', published='2026-12-26', updated='2026-12-26', cover='local-search',
keywords=['Google Business Profile', 'Google Ads for small business', 'local SEO', 'local ranking factors', 'get more Google reviews'],
takeaways=[
  'Google says local results are based mainly on relevance, distance and prominence, and that you cannot pay for a better local ranking.',
  'A complete, accurate profile that follows Google&rsquo;s guidelines is free and keeps working after an ad budget runs out.',
  'Reviews matter: ask every happy customer, reply to every review, and never offer incentives for them.',
  'Ads make sense once the profile and the page they lead to are ready to convert.'],
question='If a customer found your business on Google today, would your profile convince them to call you instead of the competitor next to you?',
body='''
<p>Picture three businesses: a dental clinic in Manchester, a plumber in Texas and a beauty salon in Nairobi. Each wants more customers this month, and each is tempted by the same shortcut: run some ads. Ads are a legitimate tool and can work very well. But for a business that serves people in a local area, there is a free asset that often matters more and is usually neglected: the Google Business Profile.</p>
<p>So here is the serious question every local business should ask before spending money: <b>are you about to pay to send people to a profile that does not persuade them?</b></p>

<h2 id="ranking">How Google decides which local businesses to show</h2>
<p>Google explains that local results are based mainly on three things (%(gbp_rank)s):</p>
<ul>
<li><b>Relevance:</b> how well your profile matches what someone searched for. Complete, detailed information helps.</li>
<li><b>Distance:</b> how far your business is from the person searching, or from the location in their search.</li>
<li><b>Prominence:</b> how well known your business is, which Google says includes information from across the web such as links and the number of reviews and ratings.</li>
</ul>
<p>The same page is clear on one point that surprises many owners: there is no way to request or pay for a better local ranking. Ads appear in their own labelled spaces. Your position in the free local results has to be earned.</p>

<h2 id="rules">Get the basics right, by Google&rsquo;s own rules</h2>
<p>Google publishes guidelines for how a business may be represented (%(gbp_rules)s). The ones that trip people up most often:</p>
<ul>
<li><b>Use your real business name</b>, the one on your signage, website and stationery. Adding keywords, taglines or locations to the name breaks the guidelines and can get a profile suspended.</li>
<li><b>Use a real, precise address.</b> P.O. boxes and remote mailboxes are not acceptable, and virtual offices are not eligible.</li>
<li><b>If you visit customers</b> rather than receiving them, set a service area and hide your address if you have no storefront.</li>
<li><b>One profile per location.</b></li>
</ul>
<p>Then fill in everything else: categories, hours (including holiday hours), phone, website, services, products and recent photos of your actual premises and work.</p>

<h2 id="reviews">Reviews: the part you cannot fake</h2>
<p>Reviews influence both prominence and the decision a customer makes when they compare you with others. Google&rsquo;s own advice (%(gbp_reviews)s) is to ask customers for reviews, make it easy for them to leave one, and reply to reviews, including negative ones, in a calm and helpful way. Offering incentives in exchange for reviews is not allowed.</p>
<div class="callout"><b>Simple habit:</b> after every finished job or sale, send the customer a short message thanking them, with the direct link to leave a review. Reply to every new review within a day or two.</div>

<h2 id="ads">Where ads fit</h2>
<p>None of this means ads are a bad idea. Ads are excellent when you need results quickly, when you are launching in a new area, promoting a specific offer, or testing which services people actually want. They also let you reach people searching from outside your immediate neighbourhood.</p>
<p>But an ad only buys the click. What happens next depends on what people find: your profile, your reviews and the page the ad leads to. If that page is slow on a phone, has no clear price or no obvious way to contact you, the ad money leaks away. Our <a href="blog/is-your-website-quietly-losing-you-customers">15-minute website health check</a> shows you how to test that page first. And before launching any campaign, set up conversion tracking so you know which clicks turned into calls, messages or sales.</p>

<h2 id="decide">So which comes first?</h2>
<table><thead><tr><th>Your situation</th><th>Start with</th></tr></thead><tbody>
<tr><td>No Google profile, or it is incomplete or unverified</td><td>The profile</td></tr>
<tr><td>Few or no recent reviews</td><td>The profile and a review habit</td></tr>
<tr><td>Strong profile, good reviews, website ready</td><td>Ads, to grow faster</td></tr>
<tr><td>A time-limited offer, launch or event</td><td>Ads, with the profile kept up to date</td></tr>
<tr><td>Online-only business with no local customers</td><td>Your website and ads (a profile may not apply)</td></tr>
</tbody></table>
<p>For most local businesses the honest answer is: fix the profile first, then use ads to amplify something that already works. We can help with both, at fixed prices: a complete <a href="pay/google-business-profile-setup">Google Business Profile setup</a>, a properly tracked <a href="pay/google-ads-launch">Google Ads launch</a>, or a <a href="pay/strategy-consultation">strategy consultation</a> if you want advice on where your budget should go.</p>
''',
faq=[
  ('Can I pay Google to rank higher on Maps?', 'No. Google states there is no way to request or pay for a better local ranking. Ads appear separately and are labelled as ads.'),
  ('Can I add keywords to my business name on Google?', 'No. Google&rsquo;s guidelines say the name should match the real-world name you use on your signage, website and stationery, without taglines, keywords or locations added.'),
  ('Can I give discounts in exchange for reviews?', 'No. Google does not allow incentives for reviews. Ask every customer honestly and make it easy for them to leave one.'),
  ('My business has no shop. Can I still have a profile?', 'Yes. Businesses that visit or deliver to customers can set a service area and hide their address, as long as they follow Google&rsquo;s guidelines for service-area businesses.')],
related=['is-your-website-quietly-losing-you-customers', '10-rules-to-build-a-wildly-successful-business'],
cta=('Let us fix your Google profile', 'We set up or repair your Google Business Profile: categories, services, photos, hours and a review link you can share.', 'pay/google-business-profile-setup', 'Set up my Google profile'),
sources=['gbp_rank', 'gbp_rules', 'gbp_reviews'],
),

# ------------------------------------------------------------------------------------------------ 4 (rewrite)
dict(
slug='10-rules-to-build-a-wildly-successful-business',
title='10 Rules to Build a Wildly Successful Business',
seo_title='10 Rules to Build a Wildly Successful Business | SocialTush',
description='Ten practical rules for building a business that lasts, from knowing your customer and your numbers to owning your channels and protecting trust.',
dek='There is no secret formula, but the businesses that last tend to follow the same handful of rules. Here are ten of them, each with one action you can take this week.',
tag='social-marketing', published='2020-06-16', updated='2026-12-26', cover='ten-rules',
keywords=['how to build a successful business', 'small business growth', 'business rules', 'social media marketing for business', 'grow a small business'],
takeaways=[
  'Growth comes from a clear customer, healthy margins and a buying process with no friction.',
  'Own the channels you depend on, such as your domain and email list, instead of renting all your attention from platforms.',
  'Consistency and quick, honest service build the reputation that marketing cannot buy.',
  'Measure what matters, decide from evidence and protect trust above all.'],
question='Which of these ten rules is your business breaking right now, and what would change if you fixed just that one?',
body='''
<p>Every year, countless businesses start with energy and a good idea, and many of them stall. The ones that keep growing are rarely the ones with the flashiest marketing. They are the ones that get a few fundamentals right, then keep doing them long after the excitement fades.</p>
<p>These ten rules apply whether you sell handmade goods online, run a consultancy, own a restaurant or offer software. Each one ends with a single action for this week.</p>

<h2 id="rule-1">1. Solve one painful problem for one clear customer</h2>
<p>&ldquo;Everyone&rdquo; is not a customer. The more precisely you can describe who you serve and the problem you remove for them, the easier everything else becomes: your message, your pricing, where you advertise and what you post.</p>
<p class="action"><b>This week:</b> write one sentence: &ldquo;We help [specific customer] to [result] without [frustration].&rdquo; Put it at the top of your homepage.</p>

<h2 id="rule-2">2. Know your numbers</h2>
<p>Know your margin on each product or service, what it costs you to win a customer and how much a typical customer spends with you over time. Without these, you cannot tell whether a marketing channel is making you money or quietly losing it.</p>
<p class="action"><b>This week:</b> calculate the profit on your three best-selling offers after all direct costs.</p>

<h2 id="rule-3">3. Make it easy to buy</h2>
<p>Hidden prices, long forms and slow replies cost sales. Show clear prices where you can (we publish ours on our <a href="pricing">pricing page</a> for exactly this reason), offer the payment methods your customers actually use and make the next step obvious on every page.</p>
<p class="action"><b>This week:</b> try to buy from your own business on your phone and remove one step that annoyed you.</p>

<h2 id="rule-4">4. Own your channels</h2>
<p>Social platforms change their rules and their reach constantly. Your own domain, website and email list are assets nobody can switch off. Make sure they are registered and administered in your business&rsquo;s name: our guide <a href="blog/who-really-owns-your-business-online">who really owns your business online?</a> walks you through the accounts to check.</p>
<p class="action"><b>This week:</b> add an email sign-up to your website and start collecting subscribers with their permission.</p>

<h2 id="rule-5">5. Be consistent everywhere</h2>
<p>Your name, logo, colours, tone of voice and contact details should match across your website, social profiles, Google listing and printed material. Consistency builds recognition and makes you look established.</p>
<p class="action"><b>This week:</b> open every profile your business has and correct anything out of date. If your website has drifted too, run our free <a href="seo-checker">SEO Checker</a> on it.</p>

<h2 id="rule-6">6. Publish useful content, not noise</h2>
<p>Posting every day means little if the posts do not help anyone. Answer the questions your customers ask you most, show your work and explain your process. Google&rsquo;s own %(seo_guide)s puts helpful, original content at the centre of being found in search.</p>
<p class="action"><b>This week:</b> list the five questions customers ask most and turn one of them into a post or article.</p>

<h2 id="rule-7">7. Answer quickly and treat reviews as gold</h2>
<p>Speed of reply is often what separates the business that wins the job from the one that loses it. And every review, good or bad, is public proof of how you treat people. Ask happy customers to review you and reply to every review calmly. Google&rsquo;s advice on getting more reviews is a good starting point (%(gbp_reviews)s).</p>
<p class="action"><b>This week:</b> set a rule that every enquiry gets a reply the same working day.</p>

<h2 id="rule-8">8. Measure, then decide</h2>
<p>Use the analytics in your website, social platforms and ad accounts to see what actually brings enquiries and sales (and make sure the website itself is healthy: our <a href="blog/is-your-website-quietly-losing-you-customers">15-minute website health check</a> shows how), then put more effort there and less elsewhere. Opinions are cheap; evidence saves money.</p>
<p class="action"><b>This week:</b> find out which channel brought your last ten customers.</p>

<h2 id="rule-9">9. Build partnerships</h2>
<p>Businesses that serve the same customers without competing with you are natural partners: a wedding photographer and a florist, an accountant and a lawyer, a gym and a nutritionist. Shared offers, referrals and joint content reach new people with built-in trust.</p>
<p class="action"><b>This week:</b> contact one complementary business and suggest a simple referral arrangement.</p>

<h2 id="rule-10">10. Protect trust above everything</h2>
<p>Be honest in your claims, clear about prices and terms, careful with customer data and quick to put things right when you make a mistake. Trust takes years to build and moments to lose, and it is the one asset competitors cannot copy.</p>
<p class="action"><b>This week:</b> read your website as a sceptical stranger and remove any claim you cannot back up.</p>

<h2 id="start">Where to start</h2>
<p>Do not try to fix everything at once. Pick the rule where you are weakest and work on it for a month. If you want an outside view, our <a href="pay/strategy-consultation">strategy consultation</a> reviews your social media, website or ads and gives you a written action list. If consistency is your weak point, our <a href="pay/brand-starter-kit">brand starter kit</a> gives you a logo, colours and templates to use everywhere.</p>
''',
faq=[
  ('What is the most important rule for a new business?', 'Knowing exactly who your customer is and what problem you solve for them. Every other decision, from pricing to marketing, depends on it.'),
  ('Do I need to be on every social media platform?', 'No. Be excellent on the one or two platforms your customers actually use, and keep your own website and email list as the base you control.'),
  ('How do I know if my marketing is working?', 'Track where each enquiry and sale came from. If you cannot connect a channel to real enquiries or sales after a fair test, change the approach or move the budget.')],
related=['who-really-owns-your-business-online', 'should-you-pay-for-ads-before-fixing-your-google-business-profile'],
cta=('Want an outside view of your business?', 'Book a strategy consultation: we review your social media, website or ads and send you a written action list.', 'pay/strategy-consultation', 'Book a consultation'),
sources=['seo_guide', 'gbp_reviews'],
),

# ------------------------------------------------------------------------------------------------ 5 (rewrite)
dict(
slug='email-marketing-for-small-businesses-getting-started',
title='Email Marketing for Small Businesses: Getting Started',
seo_title='Email Marketing for Small Businesses: Getting Started',
description='Start email marketing the right way: choose a platform, build a list with permission, meet Gmail and Yahoo sender rules and know what to send first.',
dek='Email is one of the few marketing channels you truly own. This guide covers how to start properly: the right platform, a list built with permission, the sender rules Gmail and Yahoo now enforce, and the first emails to send.',
tag='email-marketing', published='2024-03-04', updated='2026-12-26', cover='email',
keywords=['email marketing for small business', 'how to start email marketing', 'email deliverability', 'SPF DKIM DMARC', 'build an email list'],
takeaways=[
  'Your email list is an audience you own; no algorithm decides whether subscribers see your message.',
  'Build the list with clear permission. Never buy lists.',
  'Gmail and Yahoo require authentication, easy unsubscribing and low spam complaint rates, with stricter rules for bulk senders.',
  'Measure clicks, replies and sales rather than relying on open rates alone.'],
question='If social media reach disappeared tomorrow, how many of your customers could you still contact directly, with their permission?',
body='''
<p>Social media is where people discover you. Email is where you build a relationship with them. When someone joins your email list, your message goes to their inbox without an algorithm deciding who sees it. For a small business, that direct line is valuable, and it is one of the cheapest channels to run well.</p>
<p>It is also a channel with real rules. Mailbox providers have tightened what they accept, and privacy laws protect your subscribers. This guide covers how to start properly.</p>

<h2 id="platform">1. Choose an email platform</h2>
<p>Do not send marketing emails from your personal inbox. A dedicated email marketing platform handles sign-up forms, unsubscribes, templates and reporting, and helps you meet the technical rules below. Well-known options include Mailchimp, Brevo (formerly Sendinblue) and HTsend. When comparing them, look at:</p>
<ul>
<li>the price at the list size you expect in a year, not just today;</li>
<li>easy sign-up forms you can add to your website;</li>
<li>automation, such as a welcome series sent to every new subscriber;</li>
<li>support for authenticating your own domain;</li>
<li>simple reporting on clicks, unsubscribes and complaints.</li>
</ul>

<h2 id="list">2. Build your list with permission</h2>
<p>Buying or scraping email lists is tempting and always a mistake: those people never agreed to hear from you, they complain, and complaints damage your ability to reach anyone. Build the list yourself:</p>
<ul>
<li>Add a sign-up form to your website, especially your homepage, blog and checkout.</li>
<li>Offer something useful in return: a guide, a checklist or early access to offers.</li>
<li>Invite customers to join at the point of purchase, with a clear choice.</li>
<li>Say plainly what you will send and how often.</li>
</ul>
<p>The law in your customers&rsquo; countries matters. In the United States, the CAN-SPAM Act requires, among other things, honest subject lines and sender details, a valid postal address in every marketing email, and a clear way to opt out, with opt-outs honoured within 10 business days (%(canspam)s). For people in the European Union, the GDPR governs how you collect and use their personal data (%(gdpr)s). Many other countries have similar laws, so check the rules where your subscribers live.</p>

<h2 id="inbox">3. Make sure your emails reach the inbox</h2>
<p>Since February 2024, Gmail and Yahoo have enforced sender requirements, and Gmail says enforcement has been stepping up since November 2025 (%(gmail)s; %(yahoo)s). In short:</p>
<table><thead><tr><th>Requirement</th><th>All senders</th><th>Bulk senders (about 5,000+ messages a day to Gmail)</th></tr></thead><tbody>
<tr><td>Authentication</td><td>SPF or DKIM at minimum (Yahoo)</td><td>SPF and DKIM, plus a DMARC record of at least p=none, with the From domain aligned</td></tr>
<tr><td>Spam complaints</td><td>Keep the rate below 0.3%%</td><td>Gmail advises staying below 0.1%% and never reaching 0.3%%</td></tr>
<tr><td>Unsubscribing</td><td>Easy and honoured promptly</td><td>One-click unsubscribe for marketing email, honoured within about two days</td></tr>
</tbody></table>
<p>SPF, DKIM and DMARC are DNS records that prove your emails really come from your domain. Your email platform gives you the exact records to add. If your business still uses a free webmail address, move to an address on your own domain first; our <a href="pay/professional-email-setup">professional email setup</a> handles the records for you. You can confirm an address is able to receive mail with our free <a href="email-checker">Email Checker</a>. If your emails already land in spam, start with <a href="blog/why-your-business-emails-land-in-spam">why business emails land in spam and how to fix it</a>.</p>

<h2 id="first-emails">4. What to send first</h2>
<p>Start with an automated welcome series. It reaches people when their interest is highest:</p>
<ol>
<li><b>Welcome (immediately):</b> thank them, deliver what you promised and say what to expect.</li>
<li><b>Your story (a few days later):</b> who you are, who you help and what makes you different.</li>
<li><b>Most useful content or best offer (about a week later):</b> one clear next step.</li>
</ol>
<p>After that, send regularly enough that people remember you, and only when you have something worth reading: a useful tip, a new product, a genuine offer or a story from your business.</p>

<h2 id="measure">5. Measure what actually matters</h2>
<p>Open rates have become unreliable as some email apps load images automatically for privacy, which can count as an open even when nobody read the email. Focus instead on:</p>
<ul>
<li><b>Clicks:</b> did people act on the email?</li>
<li><b>Replies and enquiries:</b> did it start conversations?</li>
<li><b>Sales:</b> did it bring revenue?</li>
<li><b>Unsubscribes and complaints:</b> are you sending too often or the wrong content?</li>
</ul>

<h2 id="plan">A 30-day plan to get started</h2>
<ul>
<li><b>Week 1:</b> choose a platform, authenticate your domain and create a sign-up form.</li>
<li><b>Week 2:</b> add the form to your website and invite existing customers who have agreed to hear from you.</li>
<li><b>Week 3:</b> write and switch on your three-email welcome series.</li>
<li><b>Week 4:</b> send your first regular email and review clicks, replies and unsubscribes.</li>
</ul>
<p>Email works best alongside a website that converts. Before sending traffic to it, run our <a href="blog/is-your-website-quietly-losing-you-customers">15-minute website health check</a>. And make sure the account that holds your list belongs to the business: see <a href="blog/who-really-owns-your-business-online">who really owns your business online?</a></p>
''',
faq=[
  ('How often should a small business send marketing emails?', 'Often enough to stay remembered and only when you have something useful. For many small businesses that means somewhere between every week and every month. Watch unsubscribes and complaints to tell you if it is too often.'),
  ('Can I email customers who bought from me?', 'It depends on the law where they live and what they agreed to. Ask for permission at checkout and always include a clear way to unsubscribe.'),
  ('What are SPF, DKIM and DMARC?', 'They are DNS records that prove your emails really come from your domain. Gmail and Yahoo use them to decide whether to trust your mail, and bulk senders must have all three.'),
  ('Should I buy an email list to grow faster?', 'No. People who never agreed to hear from you complain, which harms your ability to reach your real subscribers, and it may break privacy laws.')],
related=['who-really-owns-your-business-online', 'is-your-website-quietly-losing-you-customers'],
cta=('Get a professional email on your own domain', 'We set up your business email on your domain, with SPF, DKIM and DMARC configured so your messages reach the inbox.', 'pay/professional-email-setup', 'Set up my business email'),
sources=['gmail', 'yahoo', 'canspam', 'gdpr'],
),
# ------------------------------------------------------------------------------------------------ 6
dict(
slug='why-your-business-emails-land-in-spam',
title='Why Do Your Business Emails Land in Spam? A Plain-English Fix',
seo_title='Why Business Emails Go to Spam and How to Fix It',
description='If your invoices, replies or newsletters land in spam, customers never see them. Learn the real reasons business email goes to spam and the steps that fix it.',
dek='An email in the spam folder is an email your customer never read: a missed invoice, an unanswered quote, a newsletter nobody saw. The causes are usually technical, fixable and the same everywhere in the world.',
tag='email-marketing', published='2026-12-26', updated='2026-12-26', cover='deliverability',
keywords=['why do my emails go to spam', 'email deliverability', 'SPF DKIM DMARC setup', 'business email spam folder', 'email sending platform'],
takeaways=[
  'Mailbox providers decide where your email lands based mostly on who you are (authentication), how recipients react (complaints) and how clean your list is.',
  'Gmail and Yahoo now require authentication and easy unsubscribing, and treat a spam complaint rate of 0.3% as a hard line.',
  'Sending business email from a free webmail address, to old or bought lists, is the fastest way into the spam folder.',
  'A sending platform built around deliverability does much of this work for you, but your list and your content still matter.'],
question='How many of your customers never saw your last email, and how would you even know?',
body="""
<p>You sent the quote. The customer never replied. Weeks later you find out it was sitting in their spam folder the whole time. Every business that relies on email has a version of this story, and most never find out how many messages went missing.</p>
<p>The good news: spam filtering is not random. Gmail, Outlook, Yahoo and the rest look for the same signals, and almost all of them are within your control.</p>

<h2 id="identity">1. Mailbox providers cannot confirm who you are</h2>
<p>Anyone can type any &ldquo;From&rdquo; address into an email. To stop impersonation, mailbox providers check three DNS records on your domain:</p>
<ul>
<li><b>SPF</b> lists the servers allowed to send email for your domain.</li>
<li><b>DKIM</b> adds a digital signature proving the message was not altered and really came from your domain.</li>
<li><b>DMARC</b> tells receivers what to do when SPF or DKIM fail, and sends you reports.</li>
</ul>
<p>These are no longer optional extras. Gmail requires bulk senders to have SPF, DKIM and a DMARC record, with the From domain aligned (%(gmail)s), and Yahoo asks every sender for SPF or DKIM at minimum (%(yahoo)s). If you send from a free webmail address, you cannot set these up for your business at all, which is one reason a professional address on your own domain matters. Our <a href="pay/professional-email-setup">professional email setup</a> configures all three records for you.</p>

<h2 id="complaints">2. People are marking you as spam</h2>
<p>Every time a recipient clicks &ldquo;Report spam&rdquo;, your reputation drops. Gmail advises keeping the reported spam rate below 0.1%% and never reaching 0.3%%, and Yahoo uses the same 0.3%% line (%(gmail_short)s). Complaints usually come from people who do not remember signing up, cannot find the unsubscribe link, or get emails far more often than they expected.</p>
<div class="callout"><b>Make leaving easy:</b> a clear unsubscribe link costs you one subscriber. A spam complaint costs you deliverability for everyone else on your list.</div>

<h2 id="list">3. Your list is old, bought or full of bad addresses</h2>
<p>Addresses that no longer exist bounce. Abandoned addresses can be turned into spam traps that providers use to catch careless senders. Bought lists contain people who never agreed to hear from you. All three tell mailbox providers that you do not look after your list. Remove addresses that bounce, stop emailing people who have not opened or clicked in a long time, and never buy lists. Before adding an address by hand, you can check it can receive mail with our free <a href="email-checker">Email Checker</a>.</p>

<h2 id="behaviour">4. Your sending looks suspicious</h2>
<p>A domain that sends nothing for months and then suddenly sends thousands of emails looks exactly like a compromised account. Increase volume gradually, send at a steady rhythm and keep transactional email (invoices, receipts, password resets) separate from marketing where your platform allows it. And make sure the forms on your website that collect these addresses actually work: our <a href="blog/is-your-website-quietly-losing-you-customers">15-minute website health check</a> covers that.</p>

<h2 id="content">5. The content triggers filters</h2>
<p>Content matters less than identity and reputation, but it still counts. Avoid misleading subject lines (they are also illegal under laws such as the US CAN-SPAM Act: %(canspam)s), image-only emails with no text, link shorteners and attachments nobody expected. Write like a person, include your real business address and make the purpose of the email obvious.</p>

<h2 id="platform">6. Use a platform built for deliverability</h2>
<p>Sending marketing or bulk email from your normal inbox is asking for trouble. A dedicated sending platform handles authentication, unsubscribes and bounces properly. As one example, %(htsend_link)s is an email API and deliverability platform that runs live SPF, DKIM and DMARC checks on your domain, filters out invalid, disposable and suppressed addresses before sending, adds one-click unsubscribe headers to marketing email and paces sending with daily limits. It offers 3,000 free emails with no card required, which is enough to test it properly. Whichever platform you choose, look for the same essentials.</p>
<p class="disclosure"><b>Disclosure:</b> HTsend and SocialTush were founded by the same person. We mention it because it fits the problem described here; check any platform against your own needs.</p>

<h2 id="checklist">Your deliverability checklist</h2>
<table><thead><tr><th>Check</th><th>Why it matters</th></tr></thead><tbody>
<tr><td>Email sent from your own domain</td><td>Lets you authenticate and builds your own reputation</td></tr>
<tr><td>SPF, DKIM and DMARC published</td><td>Required by Gmail for bulk senders; expected by everyone</td></tr>
<tr><td>One-click unsubscribe on marketing email</td><td>Required for bulk senders; prevents complaints</td></tr>
<tr><td>Bounces and inactive contacts removed</td><td>Protects you from spam traps and bad reputation</td></tr>
<tr><td>Steady, gradual sending volume</td><td>Sudden spikes look like a hacked account</td></tr>
<tr><td>Honest subject lines and a postal address</td><td>Legal requirements in many countries and a trust signal</td></tr>
</tbody></table>
<p>For the bigger picture of building a list and what to send, read our guide to <a href="blog/email-marketing-for-small-businesses-getting-started">email marketing for small businesses</a>.</p>
""",
faq=[
  ('Why do my emails go to spam even though I am not spamming?', 'Usually because your domain is not authenticated with SPF, DKIM and DMARC, you send from a free webmail address, your list contains old or invalid addresses, or recipients have marked earlier emails as spam.'),
  ('What spam complaint rate is too high?', 'Gmail advises staying below 0.1% and never reaching 0.3%. Yahoo also uses 0.3% as its limit.'),
  ('Do I need DMARC if I only send a few emails?', 'Gmail requires DMARC for bulk senders, but every business benefits from it because it helps prove your emails are genuine and protects your domain from impersonation.'),
  ('Can I send newsletters from Gmail or Outlook directly?', 'For a handful of people, yes. For a real list, use a sending platform that handles authentication, unsubscribes and bounces, otherwise you risk your normal business email landing in spam too.')],
related=['email-marketing-for-small-businesses-getting-started', 'who-really-owns-your-business-online'],
cta=('Get your business email set up properly', 'We set up email on your own domain with SPF, DKIM and DMARC, so your replies and invoices reach the inbox.', 'pay/professional-email-setup', 'Set up my business email'),
sources=['gmail', 'yahoo', 'canspam', 'htsend'],
),

# ------------------------------------------------------------------------------------------------ 7
dict(
slug='are-website-visitors-leaving-without-asking',
title='Are Your Website Visitors Leaving Without Asking? Live Chat and AI, Done Right',
seo_title='Live Chat and AI Chatbots for Small Business Websites',
description='Most visitors with a question leave instead of filling in a form. Learn how live chat and AI chatbots help, how to use them well and what to look for in a tool.',
dek='Every day, people land on your website with one small question: does it ship to my country, is it available on Saturday, how much is it really? If nobody answers, most of them simply leave.',
tag='websites', published='2026-12-26', updated='2026-12-26', cover='live-chat',
keywords=['live chat for website', 'AI chatbot for small business', 'website chat widget', 'convert website visitors', 'customer support chat'],
takeaways=[
  'A contact form asks visitors to wait; a chat lets them ask at the moment they are deciding.',
  'An AI chatbot is useful when it answers from your own pages and hands over to a person when it cannot help.',
  'Chat only builds trust if replies are fast, honest and respectful of privacy.',
  'Measure first-reply time, how many chats the AI resolves and how satisfied customers are.'],
question='When a visitor has a question at eleven at night, or on a public holiday, who answers it on your website today?',
body="""
<p>Think about how you shop online. When you have a small question, you rarely fill in a form and wait a day for the answer. You look for a quick reply, and if you cannot find one, you open the next result. Your own visitors behave the same way, wherever in the world they are.</p>
<p>That is the problem live chat solves: it lets people ask at the exact moment they are deciding. Done badly, it is an annoying pop-up. Done well, it is one of the most direct ways to turn visitors into customers.</p>

<h2 id="why">Why visitors leave without asking</h2>
<ul>
<li><b>Forms feel slow.</b> &ldquo;We will get back to you&rdquo; means waiting, and people are comparing several options at once.</li>
<li><b>The answer is hidden.</b> Shipping, prices or availability are buried several pages deep, or not on the site at all.</li>
<li><b>Time zones.</b> Your visitors browse in their evening, which may be your night.</li>
<li><b>Hesitation.</b> Some people need a little reassurance before buying from a business they do not know yet.</li>
</ul>
<p>If your site also has slow pages or broken contact links, fix those first: our <a href="blog/is-your-website-quietly-losing-you-customers">15-minute website health check</a> walks you through it.</p>

<h2 id="live-chat">What live chat does well</h2>
<p>A chat window lets visitors ask in their own words, and lets you answer while they are still on the page. It also shows you what people actually want to know. Those questions are gold: each one is a sign that your website should explain something better.</p>

<h2 id="ai">Where an AI chatbot fits, and where it does not</h2>
<p>An AI chatbot can answer common questions instantly, at any hour. The good ones answer from your own content (your pages, your FAQs, your past replies) rather than inventing answers, and hand the conversation to a person when they are unsure. The bad ones guess, loop or pretend to be human. Three rules:</p>
<ol>
<li><b>Feed it your real information</b> and keep that information up to date.</li>
<li><b>Always offer a person.</b> A clear handoff to your team is what keeps a chatbot from becoming a wall.</li>
<li><b>Be honest that it is an assistant,</b> not a human pretending.</li>
</ol>

<h2 id="well">How to do chat well</h2>
<ul>
<li><b>Reply fast</b> during the hours you say you are available, and say clearly when you are not.</li>
<li><b>Do not ambush visitors</b> with a pop-up the moment the page opens; a gentle greeting on the right page works better.</li>
<li><b>Respect privacy.</b> Chat transcripts contain personal data. If you serve people in the EU the GDPR applies (%(gdpr)s), and many other countries have their own rules.</li>
<li><b>Keep the page fast.</b> A chat widget should load without slowing your page down; check your speed against Google&rsquo;s Core Web Vitals (%(vitals)s).</li>
<li><b>Capture the lead.</b> When a visitor is interested, ask for the best way to follow up, with their permission.</li>
</ul>

<h2 id="choose">What to look for in a chat tool</h2>
<table><thead><tr><th>Feature</th><th>Why it matters</th></tr></thead><tbody>
<tr><td>AI that answers from your own content, with human handoff</td><td>Instant answers without making things up</td></tr>
<tr><td>Shared team inbox, saved replies and notes</td><td>Several people can answer consistently</td></tr>
<tr><td>Lead capture and follow-up</td><td>Interested visitors do not slip away</td></tr>
<tr><td>Easy install on your platform</td><td>Works with WordPress, Shopify and other builders</td></tr>
<tr><td>Reports on reply times and satisfaction</td><td>You can see whether it is working</td></tr>
<tr><td>A free plan to test</td><td>Try it on real visitors before paying</td></tr>
</tbody></table>
<p>One option that ticks these boxes is %(htchat_link)s. It combines a live chat widget, an AI chatbot that answers from your pages, Q&amp;A and past team replies with handoff to a person, a shared team inbox with saved replies and notes, leads rated hot, warm or cold, and reports on first-reply times, AI resolution and customer satisfaction. It installs with one script tag or official plugins for WordPress, WooCommerce and WHMCS, has a free-forever plan with no card needed, and paid plans start at $12 a month.</p>
<p class="disclosure"><b>Disclosure:</b> HTchat and SocialTush were founded by the same person. Compare it with other tools against the checklist above.</p>

<h2 id="measure">How to know it is working</h2>
<ul>
<li><b>First-reply time:</b> how long visitors wait for a first answer.</li>
<li><b>Resolution:</b> how many questions the AI answers without needing a person.</li>
<li><b>Satisfaction:</b> a quick rating at the end of each chat.</li>
<li><b>Leads and sales:</b> how many chats turn into enquiries or orders.</li>
</ul>
<p>Review the most common questions every month and add the answers to your website (our free <a href="seo-checker">SEO Checker</a> helps you keep those pages clear for Google too). Over time your site gets clearer, and your chat gets quieter for the right reasons. If you want your site itself improved first, see our fixed-price <a href="pay/business-website">business website</a> and <a href="pay/one-page-landing-page">landing page</a> services.</p>
""",
faq=[
  ('Is live chat worth it for a small business?', 'If visitors often have questions before buying, yes. Chat lets them ask while they are deciding, and the questions show you what your website should explain better.'),
  ('Will an AI chatbot give customers wrong answers?', 'It can if it guesses. Choose a chatbot that answers from your own content and hands over to a person when it is not sure, and keep your information up to date.'),
  ('Does a chat widget slow down my website?', 'A well-built widget should load without hurting your page speed. Check your pages against Google&rsquo;s Core Web Vitals after installing any widget.'),
  ('Do I need someone online all the time?', 'No. An AI chatbot can answer common questions at any hour, and visitors can leave a message for your team when nobody is available.')],
related=['is-your-website-quietly-losing-you-customers', 'should-you-pay-for-ads-before-fixing-your-google-business-profile'],
cta=('Want a website that turns visitors into customers?', 'We build fast, mobile-friendly business websites with clear calls to action, ready for chat and analytics.', 'pay/business-website', 'Get a business website'),
sources=['htchat', 'gdpr', 'vitals'],
),
]

TAGS = {
    'websites': 'Websites',
    'business-strategy': 'Business Strategy',
    'googleranking': 'Google Ranking',
    'email-marketing': 'Email Marketing',
    'social-marketing': 'Social Marketing',
}

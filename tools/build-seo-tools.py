"""Builds the free SEO tool pages and the seo-tools hub from the manifest below.

Run from the site root:  python tools/build-seo-tools.py
Header and footer are copied from word-counter.html so every page matches the site.
It also adds the "All SEO tools" link to the Free tools menu on every page and updates sitemap.xml.
"""
import html, json, pathlib, re, datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = 'https://socialtush.com/'
OG_IMAGE = SITE + 'assets/images/800_644bfdbb815de.png'
TODAY = datetime.date.today().isoformat()
E = lambda s: html.escape(s, quote=True)

CATS = [
    ('audit', 'Site audits'),
    ('keywords', 'Keywords & content'),
    ('onpage', 'On-page SEO'),
    ('technical', 'Technical SEO'),
    ('links', 'Links & URLs'),
    ('speed', 'Speed, mobile & security'),
    ('marketing', 'Marketing'),
]

# Existing tools listed on the hub (pages already exist).
EXISTING = [
    dict(slug='seo-checker', cat='audit', name='Website SEO Checker', blurb='Crawl up to 500 pages: broken links, titles, canonicals, sitemaps, speed and a fix list.'),
    dict(slug='seo-checker#broken', cat='links', name='Broken Link Checker', blurb='Find broken internal, external and image links across your whole site (part of the SEO Checker).', href='seo-checker'),
    dict(slug='seo-checklist', cat='audit', name='SEO Checklist', blurb='42 steps for technical, on-page, content, speed, local SEO and launches, each with a free tool to check it.'),
    dict(slug='seo-chrome-extension', cat='audit', name='SEO Chrome Extension', blurb='Check the SEO of any page you visit with one click: tags, headings, indexing, images, links and schema.'),
    dict(slug='domain-age-checker', cat='technical', name='Domain Age Checker', blurb='See how old a domain is, when it expires and whether the name is taken or still available.'),
    dict(slug='ssl-certificate-generator', cat='speed', name='Free SSL Certificate Generator', blurb='Get a trusted Let’s Encrypt certificate, or make a CSR, private key or self-signed certificate.'),
    dict(slug='word-counter', cat='keywords', name='Word Counter', blurb='Count words, characters and reading time as you type.'),
]

T = []  # manifest
def tool(**k): T.append(k)

tool(slug='meta-tag-checker', key='meta-tags', cat='onpage', name='Meta Tag Checker & SERP Preview',
     title='Free Meta Title & Description Checker with SERP Preview',
     desc='Check meta title and description length in characters and pixels, see a Google desktop and mobile preview, and load the tags from any live page.',
     lead='See how a page will look in Google before you publish. Type a title and description, or load them from a live page, and check length in characters and pixels.',
     feats=['Title and description length in characters and pixels', 'Desktop and mobile Google previews', 'Load tags from a live page', 'Duplicate tag and noindex detection'],
     steps=[('Enter a page address', 'Load the current title and description from a live page, or type your own.'), ('Edit', 'Change the text and watch the preview and length meters update.'), ('Copy', 'Use the title and description that fit without being cut.')],
     about='<p>Google shows roughly the first 600 pixels of a title on desktop and about 920 pixels (two lines) of a description. Wide letters such as W and M use more space than i or l, so pixel width matters more than a character count. This tool measures both and shows where Google would cut the text with an ellipsis.</p><p>Google can rewrite titles and snippets when it thinks another line on the page matches the search better, so the preview shows what you are asking Google to display.</p>',
     faqs=[('How long should a meta title be?', 'About 30 to 60 characters, which usually fits within Google’s roughly 600-pixel desktop limit. Put the main keyword near the start.'), ('How long should a meta description be?', 'About 70 to 160 characters. Longer descriptions are cut off on desktop, and Google may write its own snippet if yours does not match the search.'), ('Does the meta description affect rankings?', 'Not directly. It affects how many people click your result, which is why it is worth writing well.'), ('Why does my live title look different in Google?', 'Google sometimes rewrites titles that are too long, stuffed with keywords or that do not describe the page. Clear, unique titles are rewritten less often.')],
     related=['open-graph-checker', 'heading-structure-analyzer', 'keyword-density-checker', 'seo-checker'])

tool(slug='keyword-density-checker', key='keyword-density', cat='keywords', name='Keyword Density Checker',
     title='Free Keyword Density Checker: 1, 2 & 3-Word Phrases',
     desc='Find how often each word and 2 or 3-word phrase appears in your text or on any web page, with density percentages and a focus keyword check.',
     lead='Paste text or enter a page address to see the most used words and phrases, how often they appear and what share of the text they make up.',
     feats=['Single words, 2-word and 3-word phrases', 'Focus keyword count and density', 'Analyse pasted text or a live page', 'CSV download'],
     steps=[('Add text', 'Paste text, or enter a web page address to read its main content.'), ('Set a focus keyword', 'Optionally enter the phrase the page should rank for.'), ('Review', 'See counts and density for every repeated word and phrase.')],
     about='<p>Density is the number of times a phrase appears, multiplied by the number of words in the phrase, divided by the total word count. A two-word phrase that appears 5 times in 1,000 words has a density of 1%.</p><p>There is no ideal keyword density, and Google does not use one. Use the numbers to check that the topic is clear and that no phrase is repeated so often that it reads unnaturally. When reading a web page, menus, headers, footers and scripts are left out so the count reflects the main content.</p>',
     faqs=[('What is a good keyword density?', 'There is no target number. Write naturally; if one phrase is above about 3% of the words, the text often reads as repetitive.'), ('Why are words like “the” missing?', 'Common words are hidden by default because they would top every list. Untick “Ignore common words” to include them.'), ('Which part of a web page is analysed?', 'The main content: the article or main element when there is one, without menus, headers, footers, forms or scripts.'), ('Is my text stored?', 'No. Pasted text is analysed in your browser. Web pages are downloaded through our checker only to read them.')],
     related=['readability-checker', 'keyword-combination-generator', 'content-similarity-checker', 'word-counter'])

tool(slug='keyword-combination-generator', key='keyword-combinations', cat='keywords', name='Keyword Combination Generator',
     title='Free Keyword Combination Generator (Keyword Mixer)',
     desc='Combine up to three keyword lists into every possible phrase, with broad, "phrase" or [exact] match formatting for Google Ads. Copy or download as CSV.',
     lead='Type words into up to three lists and get every combination instantly, ready for ad groups, long-tail keyword ideas or landing page planning.',
     feats=['Up to three lists, any number of words', 'Broad, phrase and exact match formatting', 'Up to 20,000 combinations', 'Copy or CSV download'],
     steps=[('Fill the lists', 'One word or phrase per line, for example modifiers, products and places.'), ('Choose a format', 'Pick how to join words and which Google Ads match type to use.'), ('Copy', 'Copy the list or download it as CSV.')],
     about='<p>The generator makes every combination of one item from each list, in order. Three lists of 3, 2 and 2 items give 12 phrases. Empty lists are skipped, and duplicate lines are removed.</p><p>Combinations are ideas, not proof of demand. Check search volume in Google Ads Keyword Planner or our <a href="seo-checker#kw-title">keyword research</a> before building pages around them.</p>',
     faqs=[('What are match types?', 'In Google Ads, "phrase" match (in quotes) and [exact] match (in brackets) control how closely a search must match your keyword. Broad match is the plain phrase.'), ('Is there a limit?', 'The first 20,000 combinations are shown. The total is shown when there are more.'), ('Does it check search volume?', 'No. It only builds phrases. Use the keyword research in our SEO Checker to see volume and competition.'), ('Is anything uploaded?', 'No. Everything runs in your browser.')],
     related=['keyword-clustering-tool', 'keyword-density-checker', 'utm-builder', 'seo-checker'])

tool(slug='keyword-clustering-tool', key='keyword-clustering', cat='keywords', name='Keyword Clustering Tool',
     title='Free Keyword Clustering Tool: Group Keywords by Topic',
     desc='Group a list of up to 2,000 keywords into clusters that share the same main words, so you can plan one page per topic. Free, instant, CSV export.',
     lead='Paste a keyword list and get groups of keywords that share their main words, a quick way to plan which keywords belong on the same page.',
     feats=['Up to 2,000 keywords at a time', 'Loose, balanced or strict grouping', 'Handles plurals and -ing endings', 'CSV export'],
     steps=[('Paste keywords', 'One keyword per line.'), ('Pick grouping', 'Loose makes bigger groups, strict makes smaller ones.'), ('Plan pages', 'Each group is a candidate for one page.')],
     about='<p>Keywords are grouped when their meaningful words overlap, after removing common words and simple endings, so “running shoe” and “best running shoes” fall together. Each group is named after its shortest keyword.</p><p>This is word-based (lexical) clustering. It does not know synonyms, so “car insurance” and “auto insurance” stay apart, and it does not compare Google results. Treat the groups as a starting point and merge synonyms by hand.</p>',
     faqs=[('How are keywords grouped?', 'By shared main words, using a similarity score. Plural and -ing forms count as the same word.'), ('Why are synonyms in different groups?', 'The tool compares words, not meanings. Merge groups such as “car” and “auto” yourself.'), ('Does it use search results?', 'No. SERP-based clustering needs paid data; this free tool works from the words alone.'), ('What should I do with the groups?', 'Usually one page targets one group, with the largest keyword as the main topic and the rest as supporting terms.')],
     related=['keyword-combination-generator', 'keyword-density-checker', 'content-similarity-checker', 'seo-checker'])

tool(slug='heading-structure-analyzer', key='headings', cat='onpage', name='Heading Structure Analyzer',
     title='Free H1–H6 Heading Checker & Outline Analyzer',
     desc='See the H1 to H6 outline of any web page and find missing or multiple H1s, skipped levels, empty and duplicate headings. Free heading tag checker.',
     lead='Enter a page address to see its heading outline and the problems that make it harder for readers, screen readers and search engines to follow.',
     feats=['Full H1–H6 outline', 'Missing and multiple H1 detection', 'Skipped levels, empty and duplicate headings', 'CSV download'],
     steps=[('Enter a page', 'Type the address of the page to check.'), ('Read the outline', 'Headings are indented by level.'), ('Fix', 'Work through the problems list.')],
     about='<p>Headings give a page its structure. One H1 should say what the page is about, with H2s for main sections and H3s inside them. Screen-reader users jump between headings, so skipped levels (an H4 straight after an H2) make pages harder to navigate.</p><p>The tool reads the page’s HTML as the server sends it. Headings added later by JavaScript are not included.</p>',
     faqs=[('Can a page have more than one H1?', 'HTML allows it and Google says it is fine, but one clear H1 is easiest for readers and tools. The checker flags multiple H1s as a warning, not an error.'), ('Do headings help SEO?', 'They help search engines understand the topic and structure of a page, and they help readers scan it.'), ('Why is a heading missing?', 'It may be added by JavaScript after the page loads. This tool reads the HTML the server sends.'), ('Are hidden headings counted?', 'Yes, and they are marked as hidden.')],
     related=['meta-tag-checker', 'readability-checker', 'link-analyzer', 'seo-checker'])

tool(slug='redirect-checker', key='redirects', cat='technical', name='Redirect Checker',
     title='Free Redirect Checker: 301, 302 & Redirect Chains',
     desc='Follow every redirect of up to 20 URLs and see each hop’s status code. Finds chains, temporary 302s, HTTPS to HTTP downgrades and www issues.',
     lead='Enter one or more addresses to follow each redirect step by step, with the status code of every hop and the final address.',
     feats=['Every hop with its status code', 'Chain and loop detection', 'http/https and www/non-www variants', 'Up to 20 URLs, CSV export'],
     steps=[('Enter addresses', 'One per line, up to 20.'), ('Check variants', 'Optionally test http:// and www versions too.'), ('Fix chains', 'Make each old address redirect straight to the final one.')],
     about='<p>A 301 or 308 redirect tells search engines a page has moved for good and passes its signals to the new address. A 302 or 307 says the move is temporary. Several redirects in a row (a chain) slow visitors down and waste crawl budget.</p><p>Redirects are followed from our server, up to 8 hops. Redirects done with JavaScript or a meta refresh inside the page are not followed.</p>',
     faqs=[('What is the difference between 301 and 302?', 'A 301 means moved permanently, a 302 means found elsewhere temporarily. Use 301 (or 308) when a page has moved for good.'), ('Is a redirect chain bad?', 'Each extra hop adds delay and Google may stop following long chains. Point old addresses straight at the final page.'), ('Why test http and www versions?', 'Every version of your domain should lead to one preferred address in a single step.'), ('Are JavaScript redirects followed?', 'No, only HTTP redirects. Meta refresh and JavaScript redirects are not followed.')],
     related=['canonical-checker', 'bulk-url-status-checker', 'ssl-checker', 'seo-checker'])

tool(slug='canonical-checker', key='canonical', cat='technical', name='Canonical Tag Checker',
     title='Free Canonical Tag Checker: rel=canonical Validator',
     desc='Check a page’s canonical tag and HTTP Link header: self-referencing, conflicting, relative, in-body or pointing to a redirected or broken URL.',
     lead='Enter a page address to see which URL it asks search engines to index, and whether that canonical URL actually works.',
     feats=['HTML tag and HTTP Link header', 'Conflict and in-body detection', 'Checks the canonical URL answers 200', 'noindex and og:url consistency'],
     steps=[('Enter a page', 'Type the address of the page to check.'), ('Read the result', 'See every canonical found and where it came from.'), ('Fix', 'Point the canonical at the final, working address.')],
     about='<p>The canonical tag (&lt;link rel="canonical"&gt;) tells search engines which address is the main version of a page when the same content is reachable at several URLs, such as with tracking parameters.</p><p>Google treats the canonical as a strong hint. It is ignored when there are conflicting canonicals, when it sits in the &lt;body&gt;, or when the target redirects or is broken.</p>',
     faqs=[('Should every page have a canonical tag?', 'It is good practice. A self-referencing canonical makes the preferred address clear when the page is shared with extra parameters.'), ('What if the canonical points to another page?', 'You are asking Google to index that page instead. That is right for duplicates, but a mistake on pages you want to rank.'), ('Can I use a relative URL?', 'It works, but a full https:// address avoids mistakes.'), ('Should a noindex page have a canonical?', 'Avoid mixing them. noindex says “don’t index this”, a canonical to another page says “index that one instead”.')],
     related=['redirect-checker', 'hreflang-checker', 'meta-tag-checker', 'seo-checker'])

tool(slug='robots-txt-tester', key='robots', cat='technical', name='Robots.txt Tester',
     title='Free Robots.txt Tester & Validator for Googlebot',
     desc='Fetch any robots.txt, test whether a URL is allowed for Googlebot, Bingbot, GPTBot and others using Google’s matching rules, and find syntax errors.',
     lead='Load a site’s robots.txt and test any path against any crawler. Edit the file to try changes safely before you upload them.',
     feats=['Google’s longest-match rules', 'Shows the exact line that decides', 'Googlebot, Bingbot, GPTBot, ClaudeBot and more', 'Syntax checks and editable test copy'],
     steps=[('Load robots.txt', 'Enter a domain to fetch its live file, or type your own rules.'), ('Test a URL', 'Enter a path and choose a crawler.'), ('Try changes', 'Edit the rules; nothing is saved to your site.')],
     about='<p>Rules are matched the way Google documents (RFC 9309): a crawler uses the most specific User-agent group that names it, otherwise the * group. Within the group, the longest matching path wins, and Allow wins a tie. * matches any characters and $ marks the end of the URL.</p><p>robots.txt controls crawling, not indexing. A blocked page can still appear in results if other sites link to it; use a noindex tag to keep a page out of Google.</p>',
     faqs=[('Does robots.txt stop a page being indexed?', 'No. It stops crawling. To keep a page out of results, allow crawling and add a noindex meta tag.'), ('Which rule wins when Allow and Disallow both match?', 'The longest (most specific) path. If they are the same length, Allow wins.'), ('Does Google follow Crawl-delay?', 'No. Bing and Yandex do. Google adjusts its crawl rate automatically.'), ('Can I block AI crawlers?', 'Yes. Add a group such as “User-agent: GPTBot” with “Disallow: /”. Test it here by choosing that crawler.')],
     related=['sitemap-validator', 'canonical-checker', 'redirect-checker', 'seo-checker'])

tool(slug='sitemap-generator', key='sitemap-generator', cat='technical', name='XML Sitemap Generator',
     title='Free XML Sitemap Generator: Crawl Your Site (500 Pages)',
     desc='Crawl your website and build an XML sitemap of up to 500 indexable pages. Skips redirects, errors, noindex and canonicalised pages. Download sitemap.xml.',
     lead='Enter your website to crawl it and build a clean sitemap.xml with only the pages search engines should index.',
     feats=['Crawls up to 500 pages', 'Only indexable pages (200, not noindex, self-canonical)', 'Optional lastmod from server headers', 'Download sitemap.xml'],
     steps=[('Enter your site', 'Type your home page address and choose how many pages to crawl.'), ('Wait for the crawl', 'Pages are found by following links and any existing sitemap.'), ('Upload', 'Download sitemap.xml, upload it to your site root and submit it in Search Console.')],
     about='<p>An XML sitemap lists the pages you want search engines to find. It should include only pages that answer 200, are not set to noindex and are their own canonical version, because listing redirects or blocked pages sends mixed signals.</p><p>The crawler follows robots.txt and links on your site. Pages that nothing links to and that are missing from your current sitemap cannot be found.</p>',
     faqs=[('Where do I put the sitemap?', 'Upload it to your site root (https://your-site/sitemap.xml), add a Sitemap line to robots.txt and submit it in Google Search Console.'), ('Why are some pages left out?', 'Redirects, error pages, non-HTML files, noindex pages and pages that name a different canonical are left out on purpose.'), ('Should I include priority and changefreq?', 'Google ignores both, so they are left out. lastmod is used when it is accurate.'), ('My site has more than 500 pages', 'Most website platforms (WordPress, Shopify, Wix) build a sitemap automatically. Use that, and check it with our sitemap validator.')],
     related=['sitemap-validator', 'robots-txt-tester', 'url-extractor', 'seo-checker'])

tool(slug='sitemap-validator', key='sitemap-validator', cat='technical', name='XML Sitemap Validator',
     title='Free XML Sitemap Validator & Checker',
     desc='Validate an XML sitemap or sitemap index against the sitemaps.org rules: XML errors, namespace, URL format, lastmod dates, duplicates and live URL status.',
     lead='Enter a sitemap address, or just your domain to find it from robots.txt, and check it against the sitemaps.org protocol and Google’s guidelines.',
     feats=['XML and namespace check', 'URL, lastmod, priority and changefreq rules', 'Duplicate and cross-host URLs', 'Live status of the first 50 URLs'],
     steps=[('Enter the sitemap', 'Type its address, or the domain to find it automatically.'), ('Review problems', 'See errors and warnings for the file and each URL.'), ('Check URLs', 'Optionally test that listed pages answer 200 without redirects.')],
     about='<p>A sitemap must be valid XML using the namespace http://www.sitemaps.org/schemas/sitemap/0.9, with at most 50,000 URLs and 50 MB uncompressed. Each &lt;loc&gt; must be a full URL on the same host, and &lt;lastmod&gt; must use the W3C date format.</p><p>Sitemap indexes are recognised; open each listed sitemap to check it. Compressed .xml.gz files cannot be read in this tool.</p>',
     faqs=[('How many URLs can a sitemap have?', 'Up to 50,000 URLs and 50 MB uncompressed. Use a sitemap index for more.'), ('What date format does lastmod use?', 'W3C format, for example 2026-12-19 or 2026-12-19T10:00:00+00:00.'), ('Should sitemap URLs redirect?', 'No. List the final address of each page.'), ('Can I check a sitemap index?', 'Yes. The index is validated and each child sitemap can be opened with one click.')],
     related=['sitemap-generator', 'robots-txt-tester', 'bulk-url-status-checker', 'url-extractor'])

tool(slug='schema-generator', key='schema-generator', cat='onpage', name='Schema Markup Generator',
     title='Free Schema Markup Generator (JSON-LD) for Rich Results',
     desc='Create JSON-LD structured data for Organization, Local Business, Article, Product, FAQ, Breadcrumbs, Event, Person and Website, with a required-field check.',
     lead='Fill in a simple form to create JSON-LD structured data, then paste it into your page. A live check shows which fields Google requires.',
     feats=['9 common schema types', 'Live JSON-LD output', 'Google required-field check', 'Copy-ready <script> tag'],
     steps=[('Choose a type', 'For example Local business or FAQ page.'), ('Fill the form', 'The code and field check update as you type.'), ('Add it to your page', 'Paste the code into the page HTML and test it in Google’s Rich Results Test.')],
     about='<p>Structured data describes a page in a format search engines read reliably. Google uses it for rich results such as star ratings, event dates and breadcrumbs. JSON-LD is the format Google recommends.</p><p>The field check uses the properties Google’s documentation lists as required or recommended. Rich results are never guaranteed: Google decides whether to show them, and the markup must match what visitors see on the page.</p>',
     faqs=[('Where do I paste the code?', 'Anywhere in the page HTML, usually in the <head>. In WordPress, use your SEO plugin’s custom schema field or a header-code plugin.'), ('Will I get rich results?', 'Valid markup makes a page eligible, but Google decides when to show rich results.'), ('Can I use several types on one page?', 'Yes, add one script block per type, or combine them in an @graph.'), ('Does FAQ markup still show in Google?', 'Google now shows FAQ rich results only for well-known government and health sites, but the markup is still valid and other search engines and AI tools read it.')],
     related=['schema-validator', 'meta-tag-checker', 'open-graph-checker', 'seo-checker'])

tool(slug='schema-validator', key='schema-validator', cat='onpage', name='Schema Markup Validator',
     title='Free Schema Markup Validator: Check JSON-LD Structured Data',
     desc='Find and check every JSON-LD block on a page or in pasted code: JSON syntax errors and the required and recommended properties Google lists for rich results.',
     lead='Enter a page address or paste code to find JSON-LD structured data and check it for syntax errors and missing fields.',
     feats=['Finds every JSON-LD block', 'JSON syntax errors', 'Required and recommended Google properties', 'Links to Google’s and Schema.org’s validators'],
     steps=[('Enter a page or paste code', 'Use a live URL, or paste JSON-LD or HTML.'), ('Review each item', 'Missing required properties are shown in red.'), ('Confirm', 'Open the page in Google’s Rich Results Test for the official verdict.')],
     about='<p>The validator parses each &lt;script type="application/ld+json"&gt; block. A syntax error makes search engines ignore the whole block, so those are shown first. Each typed item is then checked against the properties Google documents for that rich result type.</p><p>This is a quick field check, not Google’s official result. Microdata and RDFa are counted but not validated.</p>',
     faqs=[('Is this the same as Google’s Rich Results Test?', 'No. It checks syntax and required fields quickly. Use the link to Google’s test for the official verdict.'), ('Why is my markup ignored?', 'Usually a JSON syntax error, missing required properties, or markup that does not match visible content.'), ('Does it check microdata?', 'It counts microdata and RDFa items but only validates JSON-LD.'), ('What types are checked?', 'Article, Product, Offer, FAQ, Breadcrumbs, Local business (and subtypes), Organization, Event, Recipe, Job posting, Video, Review, Rating, Website, Person and Software apps.')],
     related=['schema-generator', 'open-graph-checker', 'meta-tag-checker', 'seo-checker'])

tool(slug='open-graph-checker', key='open-graph', cat='onpage', name='Open Graph Checker',
     title='Free Open Graph Checker & Social Share Preview',
     desc='Preview how a link looks on Facebook, WhatsApp, LinkedIn and X. Checks og:title, og:image, Twitter card tags and the real size of the share image.',
     lead='Enter a page address to preview its link card on social networks and check every Open Graph and Twitter card tag.',
     feats=['Facebook, WhatsApp, LinkedIn and X previews', 'All og: and twitter: tags', 'Measures the share image in pixels', 'Missing and relative image URL detection'],
     steps=[('Enter a page', 'Type the address you plan to share.'), ('Check previews', 'See how each network would show it.'), ('Fix tags', 'Add missing tags, then refresh the network’s cache.')],
     about='<p>Open Graph tags (og:title, og:description, og:image, og:url) control the title, text and picture shown when a link is shared. X also reads twitter:card. Large previews use a 1.91:1 image, ideally 1200×630 pixels.</p><p>The image size is measured by loading the image in your browser. Networks cache previews, so after changing tags use Facebook’s Sharing Debugger or LinkedIn’s Post Inspector to refresh them.</p>',
     faqs=[('What size should og:image be?', '1200×630 pixels (1.91:1) for large previews, under 8 MB. JPEG or PNG work everywhere.'), ('Why does Facebook still show the old image?', 'Facebook caches previews. Use the Sharing Debugger and click “Scrape again”.'), ('Does X need its own tags?', 'X falls back to Open Graph tags, but needs twitter:card set to summary_large_image for a big image.'), ('Do Open Graph tags help SEO?', 'Not directly, but better link previews get more clicks and shares.')],
     related=['meta-tag-checker', 'favicon-checker', 'image-seo-checker', 'schema-validator'])

tool(slug='favicon-checker', key='favicon', cat='onpage', name='Favicon Checker',
     title='Free Favicon Checker: Google, Apple Touch & Manifest Icons',
     desc='Check that your favicon loads and meets Google’s search rules (square, multiple of 48 px or SVG), plus Apple touch icon and web app manifest icons.',
     lead='Enter your site to find every favicon it declares, see each icon’s real size and check it against Google’s requirements for search results.',
     feats=['Every declared icon plus /favicon.ico', 'Real pixel sizes and file types', 'Google’s 48 px rule', 'Apple touch icon and manifest check'],
     steps=[('Enter your site', 'Type your home page address.'), ('Review icons', 'Each icon shows its size, type and status.'), ('Fix', 'Add a square icon of 48×48 px or larger (or an SVG).')],
     about='<p>Google shows your favicon next to your site name in search results. It asks for a square icon whose size is a multiple of 48 pixels (48×48, 96×96, 144×144…) or an SVG, declared with &lt;link rel="icon"&gt; on the home page and crawlable by Googlebot.</p><p>Icon sizes are measured by loading each file in your browser. It can take Google days or weeks to show a new favicon.</p>',
     faqs=[('What size should a favicon be?', 'For Google, a square multiple of 48 px or an SVG. Many sites use 48×48 plus a 180×180 Apple touch icon and 192 and 512 px manifest icons.'), ('Why does Google not show my favicon?', 'The icon may be missing from the home page, blocked by robots.txt, not square, or Google has not recrawled yet.'), ('Is favicon.ico still needed?', 'Browsers request /favicon.ico by default, so it is good to keep one, but a <link rel="icon"> is what Google looks for.'), ('What is a web app manifest?', 'A JSON file listing icons and colours used when someone adds your site to a phone’s home screen.')],
     related=['open-graph-checker', 'meta-tag-checker', 'image-seo-checker', 'seo-checker'])

tool(slug='image-seo-checker', key='images', cat='onpage', name='Image SEO Checker',
     title='Free Image SEO Checker: Alt Text, File Size & Format',
     desc='Check every image on a page for missing alt text, large files, old formats, missing width and height and generic file names. Real file sizes and pixels.',
     lead='Enter a page address to list its images with alt text, file size, format and real pixel size, and find what slows the page or hides it from image search.',
     feats=['Missing and empty alt text', 'Real file size, format and pixels', 'Oversized and old-format images', 'Missing width/height (layout shift)'],
     steps=[('Enter a page', 'Type the address to check.'), ('Review problems', 'See which images need alt text, compression or resizing.'), ('Fix', 'Compress large files with our image compressor and add descriptive alt text.')],
     about='<p>Alt text describes an image for screen readers and search engines. Informative images need a short description; decorative ones should have alt="". Large images are the most common reason pages load slowly, and width and height attributes stop the layout jumping while images load.</p><p>File sizes come from the image server’s headers, and pixel sizes are measured by loading each image in your browser. The first 60 images are measured.</p>',
     faqs=[('What makes good alt text?', 'A short, specific description of what the image shows, in the context of the page. Do not stuff keywords.'), ('How big should images be?', 'Aim for under 200 KB for most images, and no wider than the largest size they are shown at.'), ('Which format is best?', 'WebP or AVIF are usually 25–50% smaller than JPEG or PNG at the same quality.'), ('Are lazy-loaded images found?', 'Yes, images with data-src or loading="lazy" are included.')],
     related=['image-compressor', 'favicon-checker', 'page-speed-test', 'open-graph-checker'])

tool(slug='ssl-checker', key='ssl', cat='speed', name='SSL Certificate Checker',
     title='Free SSL Certificate Checker: Expiry, Issuer & HTTPS Redirect',
     desc='Check a website’s SSL/TLS certificate: trusted or not, expiry date, issuer, covered domain names, TLS version, chain, HTTPS redirect and HSTS.',
     lead='Enter a domain to inspect its HTTPS certificate and check that visitors are always sent to the secure version.',
     feats=['Trust, expiry and days left', 'Issuer, domain names and key type', 'TLS version and certificate chain', 'http→https redirect and HSTS'],
     steps=[('Enter a domain', 'For example example.com.'), ('Read the result', 'See whether browsers trust the certificate and when it expires.'), ('Fix', 'Renew, add missing names or set up the HTTPS redirect.')],
     about='<p>The checker connects to the site on port 443 from our server and reads the certificate it presents, then checks it the way a browser does: trusted issuer, valid dates and a name that matches the domain. It also checks that http:// redirects to https:// and whether the HSTS header is set.</p><p>Results show what our server sees. Sites behind a CDN such as Cloudflare show the CDN’s certificate, which is what visitors see too.</p>',
     faqs=[('Does HTTPS affect Google rankings?', 'Yes, HTTPS is a light ranking signal, and browsers mark HTTP pages as “Not secure”.'), ('Why does my certificate show a different issuer?', 'If you use Cloudflare or another CDN, visitors see the CDN’s certificate. That is normal.'), ('How often should certificates be renewed?', 'Free Let’s Encrypt certificates last up to 90 days, sometimes less, and usually renew automatically. Others last up to about a year.'), ('What is HSTS?', 'A header that tells browsers to always use HTTPS for your site, even if someone types http://.')],
     related=['redirect-checker', 'mobile-seo-test', 'page-speed-test', 'seo-checker'])

tool(slug='mobile-seo-test', key='mobile', cat='speed', name='Mobile SEO Test',
     title='Free Mobile SEO Test: Viewport, Tap Targets & Phone Preview',
     desc='Test how a page works on phones: viewport tag, zoom blocking, text size, tap targets and content width from Google Lighthouse, with a real mobile screenshot.',
     lead='Enter a page address to see how it renders on a phone and check the problems that make it hard to use on mobile.',
     feats=['Real phone screenshot from Google Lighthouse', 'Viewport and zoom checks', 'Text size, tap target and content width checks', 'Mobile performance, SEO and accessibility scores'],
     steps=[('Enter a page', 'Type the address to test.'), ('Wait for the test', 'Google runs the page on a simulated phone (15–60 seconds).'), ('Fix', 'Work through the failed mobile checks.')],
     about='<p>Google indexes the mobile version of websites, so a page that is hard to use on a phone ranks and converts worse. This tool checks the page’s viewport tag itself, then runs Google Lighthouse on a simulated phone through PageSpeed Insights and shows the failed checks that affect mobile users.</p><p>Google retired its own Mobile-Friendly Test in December 2023; Lighthouse is the tool Google now points to.</p>',
     faqs=[('Is the old Google Mobile-Friendly Test still available?', 'No, Google retired it in December 2023 and recommends Lighthouse, which this tool uses.'), ('What viewport tag should I use?', '<meta name="viewport" content="width=device-width, initial-scale=1">. Do not block zooming.'), ('Why does the test take so long?', 'Google loads the full page on a simulated phone with a slow network, which takes 15 to 60 seconds.'), ('How many tests can I run?', 'Up to 60 per hour per visitor. Results are kept for 6 hours.')],
     related=['page-speed-test', 'ssl-checker', 'image-seo-checker', 'seo-checker'])

tool(slug='page-speed-test', key='page-speed', cat='speed', name='Page Speed Test',
     title='Free Page Speed Test: Core Web Vitals & Lighthouse Scores',
     desc='Test any page with Google PageSpeed Insights: performance, SEO, accessibility and best-practice scores, Core Web Vitals from real Chrome users and a fix plan.',
     lead='Enter a page address to measure its speed on mobile or desktop with Google’s own tools, and get a clear list of what to fix first.',
     feats=['Google Lighthouse scores', 'Core Web Vitals (LCP, INP, CLS) from real users', 'Mobile and desktop', 'Prioritised fixes and ranking guide'],
     steps=[('Enter a page', 'Type the address and choose mobile or desktop.'), ('Wait for the test', 'Google loads the page in a lab test (15–60 seconds).'), ('Fix', 'Start with the largest savings at the top of the list.')],
     about='<p>Results come from Google PageSpeed Insights. Lab scores come from Lighthouse loading the page once under fixed conditions. Field data (Core Web Vitals) comes from real Chrome users over the last 28 days, when Google has enough visits for that page or site.</p><p>Google uses Core Web Vitals as part of its page experience signals. Good thresholds are LCP under 2.5 s, INP under 200 ms and CLS under 0.1.</p>',
     faqs=[('Why is my score different each time?', 'Lab tests vary with server response and network conditions. Look at trends and field data rather than one run.'), ('What are Core Web Vitals?', 'Largest Contentful Paint (loading), Interaction to Next Paint (responsiveness) and Cumulative Layout Shift (visual stability).'), ('Why is there no field data?', 'Google only shows it when enough Chrome users visited the page or site in the last 28 days.'), ('How many tests can I run?', 'Up to 60 per hour per visitor. Results are kept for 6 hours.')],
     related=['mobile-seo-test', 'image-seo-checker', 'image-compressor', 'seo-checker'])

tool(slug='link-analyzer', key='links', cat='links', name='Link Analyzer',
     title='Free Link Analyzer: Internal, External & Nofollow Links',
     desc='List every link on a page: internal and external, nofollow, sponsored and UGC, anchor text, links without text and generic “click here” anchors. Check status.',
     lead='Enter a page address to see every link it contains, how each is marked, its anchor text, and which links are broken.',
     feats=['Internal and external links', 'nofollow, sponsored and UGC', 'Empty and generic anchor text', 'Status check of up to 150 links'],
     steps=[('Enter a page', 'Type the address to analyse.'), ('Review', 'See internal and external links with their anchor text and attributes.'), ('Check status', 'Test links for errors and redirects with one click.')],
     about='<p>Internal links help visitors and search engines find your pages and show which ones matter most. External links point to other sites; rel="nofollow", "sponsored" or "ugc" tell search engines not to pass ranking credit.</p><p>Descriptive anchor text (“red running shoes” rather than “click here”) helps both users and search engines understand the target page. This tool analyses one page; use the SEO Checker to crawl a whole site.</p>',
     faqs=[('What is a nofollow link?', 'A link with rel="nofollow" asks search engines not to pass ranking credit. Use “sponsored” for paid links and “ugc” for user comments.'), ('How many internal links should a page have?', 'There is no fixed number. Link to related pages wherever it helps the reader.'), ('Why do some links show 403?', 'Some sites refuse automated checks. Open those links by hand to confirm.'), ('Can I check a whole site?', 'Yes, use the Website SEO Checker, which crawls up to 500 pages and checks every link.')],
     related=['url-extractor', 'bulk-url-status-checker', 'redirect-checker', 'seo-checker'])

tool(slug='hreflang-checker', key='hreflang', cat='technical', name='Hreflang Checker',
     title='Free Hreflang Checker: Language Codes & Return Links',
     desc='Validate hreflang tags and HTTP headers: language and country codes, self-references, x-default and return links on every alternate page.',
     lead='Enter a page address to check its hreflang annotations and confirm that every language version links back.',
     feats=['ISO language and country code check', 'Self-reference and x-default', 'Return link check on each alternate', 'HTML tags and HTTP Link headers'],
     steps=[('Enter a page', 'Type the address of one language version.'), ('Wait', 'Each alternate page is opened to check its return links.'), ('Fix', 'Add missing return links and correct invalid codes.')],
     about='<p>hreflang tells search engines which language or regional version of a page to show. Each version must list all versions, including itself, and every pair must link both ways, or Google ignores the annotation.</p><p>Codes use an ISO 639-1 language, optionally followed by an ISO 3166-1 country, such as en-GB. A common mistake is en-UK; the United Kingdom code is GB. Up to 20 alternates are checked. hreflang in XML sitemaps is not read.</p>',
     faqs=[('What is x-default?', 'The version to show visitors whose language you do not list, often a language picker or the English page.'), ('Why are return links required?', 'Google only trusts hreflang when both pages confirm the relationship.'), ('Is en-UK correct?', 'No. The country code for the United Kingdom is GB, so use en-GB.'), ('Do I need hreflang for one language?', 'No. It is only for sites with several language or country versions of the same content.')],
     related=['canonical-checker', 'sitemap-validator', 'redirect-checker', 'seo-checker'])

tool(slug='utm-builder', key='utm', cat='marketing', name='UTM Link Builder',
     title='Free UTM Builder: Campaign URL Generator for Google Analytics',
     desc='Build campaign links with utm_source, utm_medium, utm_campaign, utm_term, utm_content and utm_id for Google Analytics 4. Warns about capitals and spaces.',
     lead='Fill in your campaign details to build a tracked link for Google Analytics, with warnings for the mistakes that split your reports.',
     feats=['All GA4 UTM parameters', 'Keeps existing query strings and #fragments', 'Warns about capitals and spaces', 'Runs in your browser'],
     steps=[('Enter the page address', 'The page people should land on.'), ('Describe the campaign', 'Source, medium and campaign name are required.'), ('Copy the link', 'Use it in your ad, email or social post.')],
     about='<p>UTM parameters tell Google Analytics where a visit came from. utm_source is the site or sender (facebook, newsletter), utm_medium is the channel type (cpc, email, social) and utm_campaign names the promotion.</p><p>Values are case-sensitive, so “Facebook” and “facebook” appear as two sources. Use lower case and hyphens or underscores consistently. Never put UTM tags on links between pages of your own site; they overwrite the original source.</p>',
     faqs=[('Which UTM parameters are required?', 'utm_source, utm_medium and utm_campaign. utm_term, utm_content and utm_id are optional.'), ('Should I use UTMs on internal links?', 'No. They restart the session’s source and corrupt your reports.'), ('Are UTMs case-sensitive?', 'Yes. Pick lower case and stick to it.'), ('Is my link stored?', 'No. The link is built in your browser.')],
     related=['keyword-combination-generator', 'redirect-checker', 'open-graph-checker', 'qr-code-generator'])

tool(slug='readability-checker', key='readability', cat='keywords', name='Readability Checker',
     title='Free Readability Checker: Flesch, Grade Level & Long Sentences',
     desc='Score text or any web page with Flesch Reading Ease, Flesch–Kincaid, Gunning Fog, SMOG, Coleman–Liau and ARI, and find sentences that are too long.',
     lead='Paste text or enter a page address to see how easy it is to read, with six standard formulas and a list of long sentences to shorten.',
     feats=['Six standard readability formulas', 'Long sentence finder', 'Reading time and complex word share', 'Text or live page'],
     steps=[('Add text', 'Paste text or enter a web page address.'), ('Read the scores', 'Flesch Reading Ease of 60 or more suits most web pages.'), ('Edit', 'Shorten the long sentences listed.')],
     about='<p>Readability formulas estimate how hard text is from sentence length and word length. Flesch Reading Ease runs from 0 to 100, where higher is easier: 60–70 is plain English. Grade-level formulas give the years of US schooling needed.</p><p>The formulas were designed for English. Syllables are counted with a standard rule set, so scores can differ slightly from other tools. A good score does not replace reading your text aloud.</p>',
     faqs=[('What is a good Flesch score?', '60 or higher for general web content. Specialist content can be lower.'), ('Does readability affect SEO?', 'Not directly, but clear writing keeps readers on the page and helps them act.'), ('Why do tools give different scores?', 'They count syllables and sentences slightly differently.'), ('Does it work for other languages?', 'The formulas are designed for English, so treat other languages as rough guidance only.')],
     related=['keyword-density-checker', 'content-similarity-checker', 'word-counter', 'heading-structure-analyzer'])

tool(slug='content-similarity-checker', key='similarity', cat='keywords', name='Content Similarity Checker',
     title='Free Content Similarity Checker: Compare Two Texts or Pages',
     desc='Compare two texts or web pages to find copied passages and how much wording they share. Useful for duplicate content, rewrites and product descriptions.',
     lead='Paste two texts or enter two page addresses to see how much of the wording is shared and exactly which passages match.',
     feats=['Shared 5-word passages', 'Overlap in both directions', 'Topic similarity (cosine)', 'Text or live pages'],
     steps=[('Add two texts', 'Paste text or enter a page address in each box.'), ('Compare', 'See how much wording is shared.'), ('Rewrite', 'Change the matching passages if both pages should rank.')],
     about='<p>Two measures are shown. Copied wording compares every run of five words; matching runs are merged into the passages listed. Topic similarity compares which words are used and how often, so two articles on the same subject score high even when written differently.</p><p>The tool compares the two texts with each other only. It does not search the web for copies of your content.</p>',
     faqs=[('Is this a plagiarism checker?', 'It compares two texts you supply. It does not search the internet.'), ('How much similarity is a problem?', 'Above about 50% shared wording, search engines usually show only one of the two pages.'), ('Can I compare two URLs?', 'Yes. The main content of each page is extracted and compared.'), ('Is my text stored?', 'No. Comparisons run in your browser.')],
     related=['readability-checker', 'keyword-density-checker', 'canonical-checker', 'keyword-clustering-tool'])

tool(slug='bulk-url-status-checker', key='bulk-status', cat='links', name='Bulk URL Status Checker',
     title='Free Bulk URL Status Code Checker (200 URLs)',
     desc='Check the HTTP status code, redirects, final URL, response time and content type of up to 200 URLs at once. Download the results as CSV.',
     lead='Paste a list of addresses to check them all at once: status code, redirects, final address and response time.',
     feats=['Up to 200 URLs per run', 'Status, redirects and final URL', 'Response time and content type', 'CSV download'],
     steps=[('Paste addresses', 'One per line, up to 200.'), ('Check', 'Four addresses are checked at a time.'), ('Export', 'Download the results as CSV.')],
     about='<p>Each address is requested from our server, following up to 8 redirects. 2xx means it works, 3xx is a redirect, 4xx means not found or not allowed and 5xx is a server error. Some sites refuse automated requests with 403 or 429; open those by hand.</p><p>Use it after a site migration to confirm old addresses redirect, or to check a list of backlinks or sitemap URLs.</p>',
     faqs=[('What do the status codes mean?', '200 OK, 301/308 moved permanently, 302/307 moved temporarily, 404 not found, 410 gone, 5xx server error.'), ('Why do some sites return 403?', 'They block automated requests. The page may work in a browser.'), ('Can I check more than 200?', 'Run the list in batches of 200.'), ('How is response time measured?', 'From our server in India to the site, including redirects.')],
     related=['redirect-checker', 'url-extractor', 'link-analyzer', 'sitemap-validator'])

tool(slug='url-extractor', key='url-extractor', cat='links', name='URL & Sitemap Extractor',
     title='Free URL Extractor: Get All Links From a Page or Sitemap',
     desc='Extract every link from a web page, or every URL from a site’s XML sitemaps (including sitemap indexes). Filter, copy or download as TXT or CSV.',
     lead='Enter a website to pull out every link on the page or every address in its XML sitemaps, ready to filter, copy or download.',
     feats=['Links from a page or URLs from sitemaps', 'Follows sitemap indexes (25 files)', 'Same-site or external filter', 'Copy, TXT or CSV'],
     steps=[('Enter a site', 'Type a page or domain address.'), ('Choose a source', 'Links on the page, or URLs in the XML sitemaps.'), ('Use the list', 'Filter it, copy it, or send it to the bulk status checker.')],
     about='<p>Page mode reads every &lt;a href&gt; in the page HTML and turns relative links into full addresses. Sitemap mode finds sitemaps through robots.txt (or /sitemap.xml) and follows sitemap indexes, up to 25 files and 50,000 URLs.</p><p>Links added by JavaScript after the page loads are not included.</p>',
     faqs=[('Where does it look for sitemaps?', 'In the Sitemap lines of robots.txt, then /sitemap.xml.'), ('Are duplicate links removed?', 'Yes, and #fragments are stripped.'), ('Can it crawl the whole site?', 'For a full crawl use the Website SEO Checker or the sitemap generator.'), ('What can I do with the list?', 'Check status codes in bulk, compare with your sitemap or plan redirects for a migration.')],
     related=['url-link-extract', 'bulk-url-status-checker', 'link-analyzer', 'sitemap-validator'])

tool(slug='url-link-extract', key='url-link-extract', cat='links', name='URL Link Extract',
     title='URL Link Extract: Get Every URL of a Domain',
     desc='Enter a domain and get every URL we can find: XML sitemaps, a live crawl of up to 500 pages, and the Wayback Machine and Common Crawl archives. Free.',
     lead='Type just the domain. We collect its URLs from four real sources at once: its sitemaps, a live crawl of the site, and two public web archives that keep pages even when a firewall blocks crawlers.',
     feats=['Sitemaps + live crawl + 2 web archives', 'Works on Cloudflare sites via the archives', 'Filter by type, source and status', 'Live status check, CSV and TXT'],
     steps=[('Enter the domain', 'For example mydomain.com. No http:// needed.'), ('Wait for the four sources', 'Sitemaps, the live crawl and the archives run at the same time; big sites take up to a minute.'), ('Filter and export', 'Narrow by type or source, check which URLs still work, then copy or download.')],
     about='<p><b>Sitemaps:</b> reads every sitemap listed in robots.txt plus /sitemap.xml, /sitemap_index.xml and /wp-sitemap.xml, following sitemap indexes. <b>Live crawl:</b> opens the homepage and follows internal links like a search engine, up to 500 pages. <b>Wayback Machine</b> and <b>Common Crawl</b> are public archives that saved this site’s pages when they crawled the web; they list URLs even for sites whose firewall now blocks crawlers, and also old pages that were removed.</p><p><b>Cloudflare and other firewalls:</b> if a firewall blocks our live crawler, we say so and still show the URLs from the sitemaps and archives. We never try to get past a site’s protection. Site owners can allow our checker’s IP address 92.249.46.139 to crawl the live site as well.</p>',
     faqs=[('Can it really find every URL?', 'It finds every URL that is in a sitemap, linked from the crawled pages, or saved by the two archives. Pages that are not linked anywhere and were never archived cannot be discovered by any outside tool.'), ('Does it work on sites protected by Cloudflare?', 'Yes, through the sitemaps (when Cloudflare allows them) and the Wayback Machine and Common Crawl archives. The live crawl is skipped when Cloudflare challenges our crawler; the result shows that clearly.'), ('Why are some archive URLs broken?', 'Archives keep pages that were deleted later. Use “Check live status” to see which still work.'), ('Is there a limit?', 'Up to 500 crawled pages and 20,000 URLs from each archive per search. Archive results are cached for 24 hours.')],
     related=['url-extractor', 'bulk-url-status-checker', 'sitemap-generator', 'seo-checker'])

tool(slug='website-status-checker', key='site-status', cat='audit', name='Website Status Checker',
     title='Is It Down? Website Status Checker (Live)',
     desc='Check if a website is online or offline right now from about 15 cities worldwide, see every server IP on a live globe, response times and errors. Free.',
     lead='Find out in seconds whether a website is up or down for everyone or only for you. We open it from cities on every continent and show the servers that answered on a live globe.',
     feats=['Live checks from ~15 cities on 6 continents', 'Online / offline / partly down verdict', 'Server IPs and locations on a 3D globe', 'Response time and error per city'],
     steps=[('Enter the website', 'Type a domain or a full page address.'), ('Watch the globe', 'Each city turns green when the site answers and red when it fails; arcs show which server it reached.'), ('Read the verdict', 'Online everywhere, offline everywhere, or down only in some regions, with the reason for each failure.')],
     about='<p>Each check opens the address from about 15 probes in North and South America, Europe, Asia, Africa and Oceania, run by the free <a href="https://globalping.io" rel="noopener nofollow" target="_blank">Globalping</a> network, plus our own checker in India. A location counts as <b>online</b> when the server sends any answer below HTTP 500; timeouts, refused connections, DNS and TLS failures and 5xx server errors count as <b>offline</b>.</p><p>Server IP addresses come from Google Public DNS and from the address each probe actually reached; their locations come from ipapi.is. Sites behind a CDN such as Cloudflare answer from many data centres with the same IP, so the map shows where that address is registered.</p>',
     faqs=[('Is it down for everyone or just me?', 'If every city shows green, the site is up and the problem is on your side (your connection, DNS or browser). If cities show red, the site really is unreachable from there.'), ('Why is a 403 or 404 counted as online?', 'The server answered, so it is running. A 404 means that page is missing and a 403 means access is refused, but the website itself is online.'), ('How often can I check?', 'The free worldwide network allows a limited number of checks per hour from each internet connection. If you reach it, wait a while or rely on our own checker’s result.'), ('Is the SocialTush status in the menu real?', 'Yes. The dot next to Status is a live check of socialtush.com by our own checker, refreshed every few minutes.')],
     related=['seo-checker', 'ssl-checker', 'redirect-checker', 'page-speed-test'])


SHORT = {
    'meta-tag-checker': 'Meta Title & Description Checker, SERP Preview',
    'keyword-density-checker': 'Keyword Density Checker: 1, 2 & 3-Word Phrases',
    'keyword-combination-generator': 'Free Keyword Combination Generator',
    'keyword-clustering-tool': 'Free Keyword Clustering Tool by Topic',
    'redirect-checker': 'Redirect Checker: 301, 302 & Redirect Chains',
    'canonical-checker': 'Canonical Tag Checker: rel=canonical Validator',
    'robots-txt-tester': 'Robots.txt Tester & Validator for Googlebot',
    'sitemap-generator': 'Free XML Sitemap Generator (Up to 500 Pages)',
    'schema-generator': 'Free Schema Markup Generator (JSON-LD)',
    'schema-validator': 'Free Schema Markup Validator for JSON-LD',
    'favicon-checker': 'Favicon Checker: Google, Apple & Manifest Icons',
    'image-seo-checker': 'Image SEO Checker: Alt Text, Size & Format',
    'ssl-checker': 'SSL Certificate Checker: Expiry & HTTPS',
    'mobile-seo-test': 'Free Mobile SEO Test with Phone Preview',
    'page-speed-test': 'Page Speed Test: Core Web Vitals & Lighthouse',
    'link-analyzer': 'Link Analyzer: Internal, External & Nofollow',
    'hreflang-checker': 'Hreflang Checker: Codes & Return Links',
    'utm-builder': 'Free UTM Builder for Google Analytics 4',
    'readability-checker': 'Readability Checker: Flesch & Grade Level',
    'content-similarity-checker': 'Content Similarity Checker: Compare 2 Texts',
    'url-extractor': 'URL Extractor: All Links From a Page or Sitemap',
}
for t in T:
    if t['slug'] in SHORT: t['title'] = SHORT[t['slug']]
BY = {t['slug']: t for t in T}
ALL_NAMES = {**{t['slug']: t['name'] for t in T}, 'seo-checker': 'Website SEO Checker', 'word-counter': 'Word Counter', 'image-compressor': 'Image Compressor', 'qr-code-generator': 'QR Code Generator'}

# ------------------------------------------------------------------ template pieces
src = (ROOT / 'word-counter.html').read_text(encoding='utf-8')
HEADER = src[src.index('<body>') + len('<body>'):src.index('<main id="main">')]
FOOTER = src[src.index('</main>') + len('</main>'):src.index('<script src="assets/js/tools-common.js')]
HEAD_TAIL = src[src.index('<meta name="theme-color"'):src.index('<link rel="stylesheet" href="assets/css/tools.css')]

def head(title, desc, url, ld, extra_css=''):
    full = title + ' | SocialTush'
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{E(full)}</title>
<meta name="description" content="{E(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="{url}"/>
<meta property="og:type" content="website">
<meta property="og:locale" content="en_US">
<meta property="og:site_name" content="SocialTush">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{E(full)}">
<meta property="og:description" content="{E(desc)}">
<meta property="og:image" content="{OG_IMAGE}">
<meta property="og:image:alt" content="SocialTush logo">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{E(full)}">
<meta name="twitter:description" content="{E(desc)}">
<meta name="twitter:image" content="{OG_IMAGE}">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
{HEAD_TAIL}{extra_css}<link rel="stylesheet" href="assets/css/seo-tools.css?v=5">
<script>document.documentElement.classList.add('js');</script>
</head>
<body>'''

def strip_tags(s): return re.sub(r'<[^>]+>', '', html.unescape(s))

def tool_page(t):
    url = SITE + t['slug']
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'WebApplication', 'name': 'SocialTush ' + t['name'], 'url': url, 'applicationCategory': 'BusinessApplication', 'operatingSystem': 'Any (web browser)',
         'isAccessibleForFree': True, 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'}, 'description': t['desc'], 'featureList': t['feats'],
         'publisher': {'@type': 'Organization', 'name': 'SocialTush', 'url': SITE}},
        {'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE},
            {'@type': 'ListItem', 'position': 2, 'name': 'SEO Tools', 'item': SITE + 'seo-tools'},
            {'@type': 'ListItem', 'position': 3, 'name': t['name'], 'item': url}]},
        {'@type': 'HowTo', 'name': 'How to use the ' + t['name'], 'step': [{'@type': 'HowToStep', 'name': a, 'text': b} for a, b in t['steps']]},
        {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in t['faqs']]}]}
    css = '<link rel="stylesheet" href="assets/css/seo-checker.css?v=9">\n' if t['key'] in ('page-speed', 'mobile') else ''
    rel = ''.join(f'<li><a href="{s}">{E(ALL_NAMES[s])}</a></li>' for s in t['related'])
    steps = ''.join(f'<li><strong>{E(a)}.</strong> {E(b)}</li>' for a, b in t['steps'])
    faqs = '\n'.join(f'<details><summary>{E(q)}</summary><p>{E(a)}</p></details>' for q, a in t['faqs'])
    feats = ''.join(f'<li>{E(f)}</li>' for f in t['feats'])
    return head(t['title'], t['desc'], url, ld, css) + HEADER + f'''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="seo-tools">SEO Tools</a> / {E(t['name'])}</nav>
  <h1>Free {E(t['name'])}</h1>
  <p class="lead" style="margin:0">{E(t['lead'])}</p>
</div></section>

<section class="stt-wrap"><div class="wrap">
  <div class="stt-app" id="tool-root" data-tool="{t['key']}"><noscript><p>This tool needs JavaScript turned on.</p></noscript><p class="stt-muted">Loading the tool…</p></div>
</div></section>

<section class="alt"><div class="wrap prose">
  <h2>What it checks</h2>
  <ul>{feats}</ul>
  <h2>How to use it</h2>
  <ol>{steps}</ol>
  <h2>How it works</h2>
  {t['about']}
  <h2>Frequently asked questions</h2>
  <div class="faq" style="margin:0">{faqs}</div>
  <h2>Related tools</h2>
  <ul class="stt-related">{rel}<li><a href="seo-tools">All free SEO tools</a></li></ul>
</div></section>

</main>''' + FOOTER + f'''<script type="module" src="assets/js/seo-tools.js?v=10"></script>
<script src="assets/js/auth-nav.js?v=3"></script>
<script src="/assets/js/falling-stars.js?v=2" defer></script>
</body>
</html>
'''

def hub_page():
    url = SITE + 'seo-tools'
    items = [dict(slug=t['slug'], href=t['slug'], cat=t['cat'], name=t['name'], blurb=t['desc'].split('. ')[0].rstrip('.') + '.') for t in T]
    items += [dict(slug=e['slug'], href=e.get('href', e['slug']), cat=e['cat'], name=e['name'], blurb=e['blurb']) for e in EXISTING]
    title = 'Free SEO Tools: 28 Checkers, Generators & More'
    desc = 'Free SEO tools with no sign-up: site audit, broken links, meta tags, keyword density, redirects, robots.txt, sitemaps, schema, SSL, page speed and more.'
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'CollectionPage', 'name': 'Free SEO Tools', 'url': url, 'description': desc, 'publisher': {'@type': 'Organization', 'name': 'SocialTush', 'url': SITE}},
        {'@type': 'ItemList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': x['name'], 'url': SITE + x['href']} for i, x in enumerate(items)]},
        {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': 'SEO Tools', 'item': url}]}]}
    cats = ''
    for key, label in CATS:
        group = [x for x in items if x['cat'] == key]
        if not group: continue
        cards = ''.join(f'<li data-q="{E((x["name"] + " " + x["blurb"]).lower())}"><a class="hub-card" href="{x["href"]}"><b>{E(x["name"])}</b><span>{E(x["blurb"])}</span><em>Free · no sign-up</em></a></li>' for x in group)
        cats += f'<section class="hub-cat" data-cat><h2>{E(label)}</h2><ul class="hub-grid">{cards}</ul></section>\n'
    n = len(items)
    return head(title, desc, url, ld).replace(title + ' | SocialTush', title + ' | SocialTush', 1) + HEADER + f'''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / SEO Tools</nav>
  <h1>Free SEO Tools</h1>
  <p class="lead" style="margin:0">{n - 2} free tools, a Chrome extension and an SEO checklist to audit, fix and grow your website’s search traffic. No sign-up, no paywall: every result comes from your real pages, live servers or Google’s own data.</p>
  <div class="hub-search" role="search"><label for="hub-q" class="tl-vh">Search the tools</label><input id="hub-q" type="search" placeholder="Search tools, e.g. sitemap, redirect, schema" autocomplete="off"></div>
</div></section>

<section class="stt-wrap"><div class="wrap">
{cats}<p class="hub-none" id="hub-none" hidden>No tool matches that search. Try the <a href="seo-checker">Website SEO Checker</a>, which covers most checks at once.</p>
</div></section>

<section class="alt"><div class="wrap prose">
  <h2>Fair use</h2>
  <p>The tools are free for everyone. To keep them fast, each visitor can make up to 3,000 page checks and 60 Google speed tests per hour, and bulk tools take up to 200 addresses per run. Text tools run entirely in your browser.</p>
  <h2>Where the data comes from</h2>
  <p>Page checks download the live page through our checker, which only opens public websites. Speed and mobile tests use Google PageSpeed Insights, SSL checks connect to the site directly, and keyword tools work on the text you give them. We do not estimate or invent numbers.</p>
  <h2>Need help fixing what you find?</h2>
  <p>Our team does <a href="services">SEO, websites and content</a> for businesses of every size. <a href="contact-us">Get a quote</a> or <a href="schedule-booking">book a consultation</a>.</p>
</div></section>

</main>''' + FOOTER + '''<script>
(function () {
  var q = document.getElementById('hub-q'), none = document.getElementById('hub-none');
  q.addEventListener('input', function () {
    var v = q.value.trim().toLowerCase(), any = false;
    document.querySelectorAll('[data-cat]').forEach(function (sec) {
      var shown = 0;
      sec.querySelectorAll('li[data-q]').forEach(function (li) { var ok = !v || li.getAttribute('data-q').indexOf(v) !== -1; li.hidden = !ok; if (ok) shown++; });
      sec.hidden = !shown; if (shown) any = true;
    });
    none.hidden = any;
  });
})();
</script>
<script src="assets/js/auth-nav.js?v=3"></script>
<script src="/assets/js/falling-stars.js?v=2" defer></script>
</body>
</html>
'''


# ------------------------------------------------------------------ checklist page
import sys; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from seo_checklists import CHECKLISTS
CK_TOTAL = sum(len(c[3]) for c in CHECKLISTS)

def checklist_page():
    url = SITE + 'seo-checklist'
    n = CK_TOTAL
    title = f'Free SEO Checklist: {n} Steps With Free Tools'
    desc = f'A practical SEO checklist in {len(CHECKLISTS)} parts: technical, on-page, content, speed, local SEO and launches. Tick items off and check each with a free tool.'
    assert len(title + ' | SocialTush') <= 60 and len(desc) <= 160, (len(title), len(desc))
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'WebPage', 'name': 'Free SEO Checklist', 'url': url, 'description': desc, 'publisher': {'@type': 'Organization', 'name': 'SocialTush', 'url': SITE}},
        {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': 'SEO Tools', 'item': SITE + 'seo-tools'}, {'@type': 'ListItem', 'position': 3, 'name': 'SEO Checklist', 'item': url}]},
        {'@type': 'ItemList', 'name': 'SEO checklist', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': it[1]} for i, it in enumerate(x for c in CHECKLISTS for x in c[3])]}]}
    nav = ''.join(f'<li><a href="#{k}">{E(t)} <span class="ck-prog" data-prog="{k}">0/{len(items)}</span></a></li>' for k, t, _, items in CHECKLISTS)
    secs = ''
    for k, t, intro, items in CHECKLISTS:
        lis = ''
        for iid, it, why, tool, lab in items:
            cid = f'ck-{k}-{iid}'
            if tool: act = f'<a class="ck-tool" href="{tool}">Check with the {E(lab)} →</a>'
            elif lab: act = f'<span class="ck-tool muted">Use {E(lab)}</span>'
            else: act = ''
            lis += f'<li class="ck-item"><input type="checkbox" id="{cid}" data-ck="{k}/{iid}"><label for="{cid}"><b>{E(it)}</b><span>{E(why)}</span></label>{act}</li>'
        secs += (f'<section class="ck-list stt-card" id="{k}" data-list="{k}">\n'
                 f'  <div class="ck-head"><h2>{E(t)}</h2><span class="ck-count" data-prog="{k}">0/{len(items)}</span></div>\n'
                 f'  <p class="stt-muted">{E(intro)}</p>\n'
                 f'  <div class="ck-bar" aria-hidden="true"><i data-bar="{k}"></i></div>\n'
                 f'  <ul class="ck-items">{lis}</ul>\n</section>\n')
    body = (
        '<main id="main">\n<section class="page-hero"><div class="wrap">\n'
        '  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="seo-tools">SEO Tools</a> / SEO Checklist</nav>\n'
        '  <h1>Free SEO Checklist</h1>\n'
        f'  <p class="lead" style="margin:0">{n} steps that cover what matters for ranking on Google, each with a free tool to check it. Tick items as you go; your progress is saved in this browser.</p>\n'
        '</div></section>\n\n<section class="stt-wrap"><div class="wrap ck-layout">\n'
        '  <aside class="ck-side stt-card" aria-label="Checklist progress">\n'
        '    <div class="ck-total"><b id="ck-total">0%</b><span>done overall</span></div>\n'
        f'    <ul class="ck-nav">{nav}</ul>\n'
        '    <div class="stt-actions"><button type="button" class="btn btn-ghost" id="ck-print">Print / save PDF</button><button type="button" class="btn btn-ghost" id="ck-reset">Clear ticks</button></div>\n'
        '    <p class="stt-limit" id="ck-status" role="status" aria-live="polite"></p>\n'
        f'  </aside>\n  <div class="ck-main">\n{secs}  </div>\n</div></section>\n\n'
        '<section class="alt"><div class="wrap prose">\n'
        '  <h2>How to use this checklist</h2>\n'
        '  <p>Start with Technical SEO: if Google cannot crawl or index a page, nothing else matters. Then work through on-page and content for your most important pages, and speed and mobile for the whole site. Use the Local SEO list if customers visit you or you serve a town, and the launch list before any redesign or domain move.</p>\n'
        '  <p>To check many items at once, run the <a href="seo-checker">Website SEO Checker</a>: it crawls your site and reports most technical and on-page problems in one go, with a downloadable fix list.</p>\n'
        '  <h2>Privacy</h2><p>Ticks are stored only in your browser (localStorage). Nothing is sent to us.</p>\n'
        '</div></section>\n\n</main>')
    return (head(title, desc, url, ld) + HEADER + body + FOOTER +
            '<script src="assets/js/seo-checklist.js?v=1" defer></script>\n<script src="assets/js/auth-nav.js?v=3"></script>\n'
            '<script src="/assets/js/falling-stars.js?v=2" defer></script>\n</body>\n</html>\n')


# ------------------------------------------------------------------ chrome extension
import shutil, zipfile, json as _json
def build_extension():
    ext = ROOT / 'extension'
    shutil.copyfile(ROOT / 'assets/js/seo-tools-core.js', ext / 'seo-tools-core.js')
    ver = _json.loads((ext / 'manifest.json').read_text(encoding='utf-8'))['version']
    (ROOT / 'downloads').mkdir(exist_ok=True)
    zpath = ROOT / 'downloads' / 'socialtush-seo-extension.zip'
    files = sorted(p for p in ext.rglob('*') if p.is_file() and p.name != 'test.html')
    with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
        for p in files:
            zi = zipfile.ZipInfo(p.relative_to(ext).as_posix(), (2026, 12, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, p.read_bytes())
    return ver, zpath.stat().st_size

def extension_page(ver, size):
    url = SITE + 'seo-chrome-extension'
    title = 'Free SEO Chrome Extension: Check Any Page'
    desc = 'A free Chrome extension that checks the SEO of the page you are on: title, description, headings, canonical, indexing, images, links and schema. No account.'
    assert len(title + ' | SocialTush') <= 60 and 110 <= len(desc) <= 165, (len(title), len(desc))
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'SoftwareApplication', 'name': 'SocialTush SEO Checker for Chrome', 'operatingSystem': 'Windows, macOS, Linux, ChromeOS', 'applicationCategory': 'BrowserApplication', 'softwareVersion': ver, 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'}, 'url': url, 'description': desc},
        {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': 'SEO Tools', 'item': SITE + 'seo-tools'}, {'@type': 'ListItem', 'position': 3, 'name': 'SEO Chrome Extension', 'item': url}]}]}
    kb = max(1, round(size / 1024))
    body = f'''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="seo-tools">SEO Tools</a> / SEO Chrome Extension</nav>
  <h1>Free SEO Chrome Extension</h1>
  <p class="lead" style="margin:0">Click the icon on any web page to see its SEO score, the problems to fix, its tags, heading outline and top keywords. It reads the page you are on and sends nothing anywhere.</p>
</div></section>
<section class="stt-wrap"><div class="wrap">
  <div class="stt-card">
    <h2>Download</h2>
    <p><a class="btn btn-primary" href="downloads/socialtush-seo-extension.zip" download>Download the extension (.zip, {kb} KB)</a> <span class="stt-muted">Version {E(ver)} · for Chrome and other Chromium browsers (Edge, Brave, Opera)</span></p>
    <p class="stt-limit">The extension is not in the Chrome Web Store yet, so it is installed in developer mode (steps below). Chrome may show a reminder that a developer-mode extension is on; that is normal.</p>
  </div>
  <div class="stt-card" style="margin-top:1.1rem">
    <h2>How to install</h2>
    <ol class="stt-steps">
      <li>Download the zip above and unzip it into a folder you will keep (for example Documents\\SocialTush SEO).</li>
      <li>Open <code>chrome://extensions</code> in Chrome (Edge: <code>edge://extensions</code>).</li>
      <li>Turn on <b>Developer mode</b> (top right).</li>
      <li>Click <b>Load unpacked</b> and choose the unzipped folder (the one that holds <code>manifest.json</code>).</li>
      <li>Pin the SocialTush icon from the puzzle-piece menu, open any website and click it.</li>
    </ol>
  </div>
  <div class="stt-card" style="margin-top:1.1rem">
    <h2>What it checks</h2>
    <ul>
      <li><b>Indexing:</b> noindex, conflicting or off-page canonicals, HTTPS.</li>
      <li><b>Title and description:</b> length in characters and pixels, duplicates, missing tags.</li>
      <li><b>Headings:</b> missing or several H1s, skipped levels, full outline.</li>
      <li><b>Mobile and accessibility:</b> viewport, zoom blocking, page language.</li>
      <li><b>Images and links:</b> missing alt text, missing sizes, links without text, internal and external counts.</li>
      <li><b>Social and schema:</b> Open Graph tags, JSON-LD types and syntax errors, hreflang codes.</li>
      <li><b>Content:</b> word count, Flesch readability, top words and phrases.</li>
    </ul>
    <p>For checks that need our servers (speed, mobile screenshot, redirects, whole-site crawl), the popup links to the matching <a href="seo-tools">free SEO tool</a> with the page already filled in.</p>
  </div>
  <div class="stt-card" style="margin-top:1.1rem">
    <h2>Privacy</h2>
    <p>The extension asks for two permissions: <b>activeTab</b> (read the tab you are on, only when you click the icon) and <b>scripting</b> (run the check in that tab). It has no background process, stores nothing, and makes no network requests. Data leaves your computer only if you click a link to a SocialTush tool, which opens that tool in a new tab.</p>
  </div>
</div></section>
</main>'''
    return (head(title, desc, url, ld) + HEADER + body + FOOTER +
            '<script src="assets/js/auth-nav.js?v=3"></script>\n<script src="/assets/js/falling-stars.js?v=2" defer></script>\n</body>\n</html>\n')


# ------------------------------------------------------------------ monitoring page
# Not in the sitemap or hub yet, and noindex, until the backend has been deployed and has sent a real alert.
MONITOR_LIVE = False

def monitor_page():
    url = SITE + 'seo-monitor'
    title = 'Free Website Monitoring: SEO Change Alerts'
    desc = 'Free website monitoring: we check your pages daily and email you when the status, title, description, canonical, noindex, robots.txt or SSL certificate changes.'
    assert len(title + ' | SocialTush') <= 60 and 110 <= len(desc) <= 165, (len(title), len(desc))
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'WebApplication', 'name': 'SocialTush Website Monitoring', 'url': url, 'applicationCategory': 'BusinessApplication', 'operatingSystem': 'Any', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'}, 'description': desc},
        {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': 'SEO Tools', 'item': SITE + 'seo-tools'}, {'@type': 'ListItem', 'position': 3, 'name': 'Website Monitoring', 'item': url}]}]}
    page = head(title, desc, url, ld)
    if not MONITOR_LIVE:
        import re as _re
        page, n = _re.subn(r'<meta name="robots" content="[^"]*">', '<meta name="robots" content="noindex">', page, count=1)
        assert n == 1, 'robots meta not found in head()'
    body = '''<main id="main">
<section class="page-hero"><div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> / <a href="seo-tools">SEO Tools</a> / Website Monitoring</nav>
  <h1>Free Website Monitoring</h1>
  <p class="lead" style="margin:0">Add up to 5 pages. We check them every day (or week) and email you only when something that affects Google changes.</p>
</div></section>
<section class="stt-wrap"><div class="wrap">
  <div id="mon-root"><p class="stt-limit">Loading…</p></div>
  <noscript><p class="stt-err">Monitoring needs JavaScript.</p></noscript>
</div></section>
<section class="alt"><div class="wrap prose">
  <h2>What we watch</h2>
  <ul>
    <li><b>Is the page up?</b> HTTP status and where redirects end. A failure is re-checked before we email you.</li>
    <li><b>Indexing:</b> a noindex tag or X-Robots-Tag header appearing, and robots.txt starting to block the page.</li>
    <li><b>Search snippet:</b> title, meta description and canonical URL changes.</li>
    <li><b>SSL certificate:</b> a warning at 30, 14 and 7 days before it expires, and if it stops being trusted.</li>
    <li><b>robots.txt edits</b> anywhere in the file.</li>
  </ul>
  <h2>What it does not do</h2>
  <p>It does not re-run the full <a href="seo-checker">SEO audit</a> or page speed test, and it checks once a day at most, so it is not a minute-by-minute uptime monitor. If a known firewall (Cloudflare, Sucuri, Wordfence and others) blocks our checker, we skip that check instead of sending a false alarm, show the reason next to the page and try again within an hour. To avoid this, allow our checker&rsquo;s IP address 92.249.46.139.</p>
  <h2>Emails and privacy</h2>
  <p>Alerts go only to your account's confirmed email address, at most one per page per day. Pause or delete a monitor here at any time. Checks run from our server in India and read pages the same way the <a href="seo-checker">SEO Checker</a> does.</p>
</div></section>
</main>'''
    return (page + HEADER + body + FOOTER +
            '<script src="assets/js/auth-config.js?v=3"></script>\n<script type="module" src="assets/js/seo-monitor.js?v=2"></script>\n'
            '<script src="assets/js/auth-nav.js?v=3"></script>\n<script src="/assets/js/falling-stars.js?v=2" defer></script>\n</body>\n</html>\n')

# ------------------------------------------------------------------ write
for t in T:
    assert len(t['title'] + ' | SocialTush') <= 60, (t['slug'], len(t['title']) + 13)
    assert 110 <= len(t['desc']) <= 165, (t['slug'], len(t['desc']))
    for s in t['related']: assert s in ALL_NAMES, s
    (ROOT / (t['slug'] + '.html')).write_text(tool_page(t), encoding='utf-8')
(ROOT / 'seo-tools.html').write_text(hub_page(), encoding='utf-8')
(ROOT / 'seo-checklist.html').write_text(checklist_page(), encoding='utf-8')
_ver, _size = build_extension()
(ROOT / 'seo-chrome-extension.html').write_text(extension_page(_ver, _size), encoding='utf-8')
print('extension', _ver, _size, 'bytes')
(ROOT / 'seo-monitor.html').write_text(monitor_page(), encoding='utf-8')
print('wrote', len(T), 'tools + hub')

# menu: add "All SEO tools" at the top of the Free tools submenu on every page
changed = 0
SKIP = {'_fctest', 'email-templates', 'server', 'tests', 'tools', 'supabase', 'assets', 'extension'}
for p in ROOT.rglob('*.html'):
    if SKIP & set(p.relative_to(ROOT).parts[:-1]): continue
    s = p.read_text(encoding='utf-8')
    if 'id="tools-sub"' not in s or 'seo-tools"><strong>' in s: continue
    sub = s[s.index('id="tools-sub"'):]
    m = re.search(r'href="([^"]*?)seo-checker"', sub[:4000])
    prefix = m.group(1) if m else ''
    link = f'<li><a href="{prefix}seo-tools"><strong>All SEO tools</strong></a></li>'
    s2 = re.sub(r'(<ul class="sub" id="tools-sub">\s*)', lambda m: m.group(1) + link + '\n          ', s, count=1)
    if s2 != s: p.write_text(s2, encoding='utf-8'); changed += 1
print('menu updated on', changed, 'pages')

# menu: add "URL Link Extract" right under "All SEO tools"
changed = 0
for p in ROOT.rglob('*.html'):
    if SKIP & set(p.relative_to(ROOT).parts[:-1]): continue
    s = p.read_text(encoding='utf-8')
    if 'id="tools-sub"' not in s or 'url-link-extract">' in s[s.find('id="tools-sub"'):s.find('id="tools-sub"') + 6000]: continue
    m = re.search(r'(<li><a href="([^"]*?)seo-tools"><strong>All SEO tools</strong></a></li>)', s)
    if not m: continue
    s2 = s.replace(m.group(1), m.group(1) + f'\n          <li><a href="{m.group(2)}url-link-extract">URL Link Extract</a></li>', 1)
    if s2 != s: p.write_text(s2, encoding='utf-8'); changed += 1
print('URL Link Extract menu link added on', changed, 'pages')

# header (between Team and Blog), footer and Free tools menu: live website status + the status checker
changed = 0
for p in ROOT.rglob('*.html'):
    if SKIP & set(p.relative_to(ROOT).parts[:-1]): continue
    s = p.read_text(encoding='utf-8')
    if 'class="menu"' not in s or 'data-st-status' in s: continue
    m = re.search(r'(<ul class="menu"[^>]*>[\s\S]*?<li><a href="([^"]*?)team"[^>]*>Team</a></li>)', s)
    if not m: continue
    pre = m.group(2)
    s2 = s.replace(m.group(1), m.group(1) + f'\n      <li><a href="{pre}website-status-checker?url=socialtush.com" class="st-status-link" data-st-status><span class="st-dot" aria-hidden="true"></span>Status</a></li>', 1)
    s2 = re.sub(r'(<div class="foot-bottom">\s*<span>(?:[^<]|<span[^>]*>[^<]*</span>)*</span>)', lambda mm: mm.group(1) + f'\n      <span><a href="{pre}website-status-checker?url=socialtush.com" class="st-status-foot" data-st-status><span class="st-dot" aria-hidden="true"></span><span data-st-text>Website status</span></a></span>', s2, count=1, flags=re.S)
    mm = re.search(r'(<li><a href="[^"]*?url-link-extract">URL Link Extract</a></li>)', s2)
    if mm: s2 = s2.replace(mm.group(1), mm.group(1) + f'\n          <li><a href="{pre}website-status-checker">Website Status Checker</a></li>', 1)
    s2 = s2.replace('</body>', '<script src="/assets/js/status-dot.js?v=1" defer></script>\n</body>', 1)
    if s2 != s: p.write_text(s2, encoding='utf-8'); changed += 1
print('status indicator added on', changed, 'pages')
for p in ROOT.rglob('*.html'):  # pages built from a template that already had the link still need the script
    if SKIP & set(p.relative_to(ROOT).parts[:-1]): continue
    s = p.read_text(encoding='utf-8')
    if 'data-st-status' in s and 'status-dot.js' not in s:
        p.write_text(s.replace('</body>', '<script src="/assets/js/status-dot.js?v=1" defer></script>\n</body>', 1), encoding='utf-8')
        print('  status script added to', p.name)

# File Compressor (own page, not generated here): menu and footer link right after Image Compressor
changed = 0
for p in ROOT.rglob('*.html'):
    if SKIP & set(p.relative_to(ROOT).parts[:-1]): continue
    s = p.read_text(encoding='utf-8'); s2 = s
    for label, new in (('Image Compressor', 'File Compressor'), ('Image compressor', 'File compressor')):
        cur = ' aria-current="page"' if p.name == 'file-compressor.html' and new == 'File Compressor' else ''
        if f'>{new}</a></li>' in s2: continue
        s2 = re.sub(r'(<li><a href="([^"]*?)image-compressor"[^>]*>' + label + r'</a></li>)', lambda m: m.group(1) + f'<li><a href="{m.group(2)}file-compressor"{cur}>{new}</a></li>', s2, count=1)
    if s2 != s: p.write_text(s2, encoding='utf-8', newline='\n'); changed += 1
print('File Compressor link added on', changed, 'pages')

# sitemap
sm = ROOT / 'sitemap.xml'
x = sm.read_text(encoding='utf-8')
added = 0
for slug in ['seo-tools', 'seo-checklist', 'seo-chrome-extension'] + [t['slug'] for t in T]:
    loc = SITE + slug
    if f'<loc>{loc}</loc>' in x:
        x = re.sub(r'(<loc>' + re.escape(loc) + r'</loc>\s*<lastmod>)[^<]*', r'\g<1>' + TODAY, x)
        continue
    x = x.replace('</urlset>', f'  <url><loc>{loc}</loc><lastmod>{TODAY}</lastmod><priority>{"0.8" if slug == "seo-tools" else "0.7"}</priority></url>\n</urlset>')
    added += 1
sm.write_text(x, encoding='utf-8')
print('sitemap: added', added)

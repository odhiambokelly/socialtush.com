/* SocialTush: the one list of tools used by customer accounts (dashboard, history, usage limits).
 * [page, name, category, what an account may keep, search words]
 *   result = the finished report is kept so it can be opened again
 *   meta   = only what was worked on (a file name count, a domain), never the content
 *   none   = only that the tool was used (passwords, email and IP look-ups, pasted code)
 * After a change run: node supabase/build-accounts.mjs  (writes the same list into supabase/accounts.sql) */
(function (root) {
  'use strict';
  var C = [['seo', 'SEO'], ['checks', 'Website checks'], ['onpage', 'On-page and technical SEO'], ['links', 'Links'], ['content', 'Keywords and content'], ['ai', 'AI tools'], ['files', 'Files and images'], ['everyday', 'Everyday tools'], ['business', 'Business services']];
  var T = [
    ['seo', 'SEO tools: backlinks, rankings, explorer', 'seo', 'meta', 'backlink keyword research serp rank tracking site explorer portfolio brand'],
    ['seo-checker', 'SEO Checker', 'seo', 'result', 'audit broken links meta full site'],
    ['seo-monitor', 'Page monitor', 'seo', 'meta', 'watch changes alerts daily weekly'],
    ['seo-checklist', 'SEO Checklist', 'seo', 'meta', 'steps to do'],
    ['website-status-checker', 'Website Status Checker', 'checks', 'result', 'down uptime online'],
    ['ssl-checker', 'SSL Certificate Checker', 'checks', 'result', 'https tls secure expiry'],
    ['domain-age-checker', 'Domain Age & Availability', 'checks', 'result', 'whois registered available'],
    ['page-speed-test', 'Page Speed Test', 'checks', 'result', 'core web vitals fast slow'],
    ['mobile-seo-test', 'Mobile SEO Test', 'checks', 'result', 'phone responsive'],
    ['favicon-checker', 'Favicon Checker', 'checks', 'result', 'icon'],
    ['ssl-certificate-generator', 'Free SSL Certificate Generator', 'checks', 'meta', 'https csr lets encrypt'],
    ['meta-tag-checker', 'Meta Tag Checker', 'onpage', 'result', 'title description serp preview'],
    ['heading-structure-analyzer', 'Heading Structure Analyzer', 'onpage', 'result', 'h1 h2'],
    ['canonical-checker', 'Canonical Tag Checker', 'onpage', 'result', 'duplicate'],
    ['hreflang-checker', 'Hreflang Checker', 'onpage', 'result', 'language country'],
    ['robots-txt-tester', 'Robots.txt Tester', 'onpage', 'result', 'crawl allow disallow'],
    ['sitemap-generator', 'XML Sitemap Generator', 'onpage', 'result', 'xml urls'],
    ['sitemap-validator', 'XML Sitemap Validator', 'onpage', 'result', 'xml check'],
    ['schema-generator', 'Schema Markup Generator', 'onpage', 'result', 'json-ld structured data'],
    ['schema-validator', 'Schema Markup Validator', 'onpage', 'result', 'json-ld structured data'],
    ['open-graph-checker', 'Open Graph Checker', 'onpage', 'result', 'facebook twitter share preview'],
    ['image-seo-checker', 'Image SEO Checker', 'onpage', 'result', 'alt text'],
    ['link-analyzer', 'Link Analyzer', 'links', 'result', 'internal external nofollow'],
    ['url-link-extract', 'URL Link Extract', 'links', 'result', 'all links of a domain'],
    ['url-extractor', 'URL & Sitemap Extractor', 'links', 'result', 'links page'],
    ['bulk-url-status-checker', 'Bulk URL Status Checker', 'links', 'result', '404 broken'],
    ['redirect-checker', 'Redirect Checker', 'links', 'result', '301 302 chain'],
    ['url-shortener', 'URL Shortener', 'links', 'result', 'short link'],
    ['utm-builder', 'UTM Link Builder', 'links', 'result', 'campaign'],
    ['keyword-density-checker', 'Keyword Density Checker', 'content', 'result', 'frequency'],
    ['keyword-clustering-tool', 'Keyword Clustering Tool', 'content', 'result', 'group'],
    ['keyword-combination-generator', 'Keyword Combination Generator', 'content', 'result', 'mix'],
    ['readability-checker', 'Readability Checker', 'content', 'result', 'flesch'],
    ['content-similarity-checker', 'Content Similarity Checker', 'content', 'result', 'duplicate compare'],
    ['youtube-seo-generator', 'YouTube SEO Generator', 'content', 'result', 'title description tags video'],
    ['ai-ad-generator', 'AI Ad Studio', 'ai', 'result', 'ads facebook instagram tiktok google'],
    ['ai-humanizer', 'AI Humanizer & Summarizer', 'ai', 'result', 'rewrite paraphrase summary'],
    ['ai-image-upscaler', 'AI Image Upscaler', 'ai', 'meta', 'enlarge photo'],
    ['ai-background-remover', 'AI Background Remover', 'ai', 'meta', 'transparent'],
    ['image-compressor', 'Image Compressor', 'files', 'meta', 'reduce size jpg png webp'],
    ['file-compressor', 'File Compressor', 'files', 'meta', 'reduce size pdf word video'],
    ['image-resizer', 'Image Resizer & Cropper', 'files', 'meta', 'crop'],
    ['file-converter', 'File Converter', 'files', 'meta', 'convert format'],
    ['pdf-tools', 'PDF Tools', 'files', 'meta', 'merge split'],
    ['qr-code-generator', 'QR Code Generator', 'files', 'meta', 'qr'],
    ['speed-test', 'Internet Speed Test', 'everyday', 'result', 'wifi mbps ping'],
    ['ip-checker', 'IP Checker', 'everyday', 'none', 'address location vpn'],
    ['email-checker', 'Email Checker', 'everyday', 'none', 'verify'],
    ['password-generator', 'Password Generator', 'everyday', 'none', 'strong'],
    ['word-counter', 'Word Counter', 'everyday', 'none', 'characters'],
    ['json-formatter', 'JSON Formatter', 'everyday', 'none', 'validate'],
    ['html-viewer', 'HTML Viewer', 'everyday', 'none', 'preview'],
    ['code-minifier', 'HTML/CSS/JS Minifier', 'everyday', 'none', 'compress code'],
    ['base64-encoder-decoder', 'Base64 Encoder/Decoder', 'everyday', 'none', 'encode'],
    ['url-encoder-decoder', 'URL Encoder/Decoder', 'everyday', 'none', 'percent'],
    ['color-picker', 'Color Picker & Gradients', 'everyday', 'none', 'hex rgb palette']
  ];
  // these pages promise that nothing is stored, so the customer presses Save (st-track.js)
  var ASK = ['youtube-seo-generator', 'ai-ad-generator', 'ai-humanizer'];
  root.ST_TOOLS = { cats: C, tools: T.map(function (t) { return { id: t[0], name: t[1], cat: t[2], save: t[3], words: t[4], ask: ASK.indexOf(t[0]) >= 0 }; }) };
})(typeof window === 'undefined' ? globalThis : window);

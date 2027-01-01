/* Points the header's user icon at the SocialTush log in / account pages
 * (replaces Site123's built-in "client zone" popup, which only works on Site123). */
(function () {
  'use strict';
  var me = document.currentScript;
  var BASE = new URL(me.getAttribute('src').replace(/assets\/js\/auth-nav\.js.*$/, ''), location.href).href;

  function loggedIn() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.+-auth-token$/.test(k)) {
          var v = JSON.parse(localStorage.getItem(k) || 'null');
          if (v && v.access_token && (!v.expires_at || v.expires_at * 1000 > Date.now() - 7 * 864e5)) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function fix(a) {
    if (a.dataset.stAuth) return;
    var inside = loggedIn();
    var clone = a.cloneNode(true); // drops Site123's click handlers
    clone.classList.remove('client-zone-link');
    clone.classList.add('st-account-link');
    clone.dataset.stAuth = '1';
    clone.removeAttribute('data-close-location');
    clone.href = new URL(inside ? 'dashboard.html' : 'login.html', BASE).href;
    clone.setAttribute('aria-label', inside ? 'My dashboard' : 'Log in or sign up');
    clone.title = inside ? 'My dashboard' : 'Log in / Sign up';
    a.parentNode.replaceChild(clone, a);
  }
  function scan() { document.querySelectorAll('a.client-zone-link').forEach(fix); }

  // Site123 builds the header with JavaScript, so watch for it
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  // Block any delegated Site123 handler that still targets the old popup
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a.st-account-link');
    if (a) { e.stopImmediatePropagation(); }
  }, true);
})();

/* "Free tools" dropdown in the header: tap/click to toggle, Escape or outside click to close. */
(function () {
  function close(except) {
    document.querySelectorAll('.has-sub.open').forEach(function (li) {
      if (li !== except) { li.classList.remove('open'); var b = li.querySelector('.sub-toggle'); if (b) b.setAttribute('aria-expanded', 'false'); }
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.sub-toggle');
    if (b) {
      var li = b.parentNode, open = !li.classList.contains('open');
      close(li); li.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open));
      return;
    }
    if (!(e.target.closest && e.target.closest('.has-sub'))) close(null);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(null); });
})();

/* "Free tools" panel: one grouped list of every tool on every page, with a search box. Works with the
   dropdown toggle above (click / tap / Escape). Links keep the page's own relative path prefix. */
(function () {
  var TOOLS = [
    ['AI tools', [['ai-ad-generator', 'AI Ad Studio', 'ads advert campaign facebook instagram tiktok google marketing'], ['ai-humanizer', 'AI Humanizer & Summarizer', 'rewrite paraphrase summary text'], ['ai-image-upscaler', 'AI Image Upscaler', 'enlarge photo enhance quality'], ['ai-background-remover', 'AI Background Remover', 'remove bg photo transparent'], ['youtube-seo-generator', 'YouTube SEO Generator', 'title description tags video']]],
    ['SEO & websites', [['seo-checker', 'SEO Checker', 'audit broken links meta'], ['website-status-checker', 'Website Status Checker', 'down uptime online is it down'], ['url-shortener', 'URL Shortener', 'short link shorten custom qr bitly tinyurl'], ['url-link-extract', 'URL Link Extract', 'links extractor'], ['html-viewer', 'HTML Viewer', 'preview code'], ['code-minifier', 'HTML/CSS/JS Minifier', 'compress code javascript css']]],
    ['Internet & security', [['domain-age-checker', 'Domain Age & Availability', 'how old whois registered available buy expiry name check'], ['ssl-checker', 'SSL Certificate Checker', 'https tls secure expiry'], ['ssl-certificate-generator', 'Free SSL Certificate Generator', 'https tls csr private key self signed lets encrypt make create'], ['speed-test', 'Internet Speed Test', 'wifi mbps bandwidth download upload ping'], ['ip-checker', 'IP Checker', 'my ip address vpn location'], ['email-checker', 'Email Checker', 'verify validate email address'], ['password-generator', 'Password Generator', 'strong secure random']]],
    ['Images & files', [['image-compressor', 'Image Compressor', 'reduce size jpg png webp photo'], ['file-compressor', 'File Compressor', 'compress reduce size smaller pdf word excel powerpoint docx pptx video mp4 audio mp3 zip'], ['image-resizer', 'Image Resizer & Cropper', 'crop resize photo picture'], ['file-converter', 'File Converter', 'convert format'], ['pdf-tools', 'PDF Tools', 'merge split pdf'], ['qr-code-generator', 'QR Code Generator', 'qr barcode']]],
    ['Text & code', [['word-counter', 'Word Counter', 'characters count words'], ['json-formatter', 'JSON Formatter', 'beautifier validator'], ['base64-encoder-decoder', 'Base64 Encoder/Decoder', 'encode decode'], ['url-encoder-decoder', 'URL Encoder/Decoder', 'encode decode percent'], ['color-picker', 'Color Picker & Gradients', 'colour hex rgb palette']]]
  ];
  var COUNT = TOOLS.reduce(function (n, g) { return n + g[1].length; }, 0);
  function norm(s) { return String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function build(ul) {
    var first = ul.querySelector('a[href]'), href = first ? first.getAttribute('href') : 'seo-tools';
    var prefix = href.replace(/seo-tools\/?$/, '').replace(/[a-z0-9-]+$/, '');
    var here = (location.pathname.replace(/\/+$/, '').split('/').pop() || '').replace(/\.html$/, '');
    var html = '<li><div class="tl-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input type="search" class="tl-q" placeholder="Search ' + COUNT + ' free tools" aria-label="Search free tools" autocomplete="off" enterkeyhint="go"></div><div class="tl-groups">';
    TOOLS.forEach(function (g) {
      html += '<div class="tl-g"><p class="tl-gt">' + esc(g[0]) + '</p><ul>';
      g[1].forEach(function (t) {
        html += '<li data-k="' + esc(norm(t[1] + ' ' + t[2])) + '"><a href="' + esc(prefix + t[0]) + '"' + (here === t[0] ? ' aria-current="page"' : '') + ' data-n="' + esc(t[1]) + '">' + esc(t[1]) + '</a></li>';
      });
      html += '</ul></div>';
    });
    html += '</div><p class="tl-none" hidden>No tool matches that. Try another word.</p>' +
      '<div class="tl-foot"><span>Free, no sign-up</span><a href="' + esc(prefix + 'seo-tools') + '">All tools &rarr;</a></div></li>';
    ul.innerHTML = html; ul.classList.add('tl');
    var q = ul.querySelector('.tl-q'), none = ul.querySelector('.tl-none');
    function filter() {
      var v = norm(q.value), words = v ? v.split(' ') : [], shown = 0;
      ul.querySelectorAll('.tl-g').forEach(function (g) {
        var any = 0;
        g.querySelectorAll('li[data-k]').forEach(function (li) {
          var ok = words.every(function (w) { return li.getAttribute('data-k').indexOf(w) >= 0; });
          li.hidden = !ok; if (ok) { any++; shown++; }
          var a = li.firstChild, n = a.getAttribute('data-n');
          if (ok && v) {
            var i = n.toLowerCase().indexOf(words[0]);
            a.innerHTML = i >= 0 ? esc(n.slice(0, i)) + '<mark>' + esc(n.slice(i, i + words[0].length)) + '</mark>' + esc(n.slice(i + words[0].length)) : esc(n);
          } else a.textContent = n;
        });
        g.hidden = !any;
      });
      none.hidden = shown > 0;
    }
    q.addEventListener('input', filter);
    q.addEventListener('keydown', function (e) {
      var vis = [].filter.call(ul.querySelectorAll('.tl-g li[data-k]'), function (li) { return !li.hidden && !li.parentNode.parentNode.hidden; });
      if (e.key === 'Enter' && vis.length) { e.preventDefault(); location.href = vis[0].firstChild.href; }
      if (e.key === 'ArrowDown' && vis.length) { e.preventDefault(); vis[0].firstChild.focus(); }
    });
    ul.addEventListener('keydown', function (e) {
      if (e.target === q || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      var links = [].filter.call(ul.querySelectorAll('.tl-g li[data-k] a'), function (a) { return a.offsetParent !== null; });
      var i = links.indexOf(e.target); if (i < 0) return;
      e.preventDefault();
      if (e.key === 'ArrowUp' && i === 0) q.focus(); else (links[i + (e.key === 'ArrowDown' ? 1 : -1)] || e.target).focus();
    });
    // keep the desktop panel inside the window
    function place() {
      ul.style.setProperty('--tl-shift', '0px');
      if (window.innerWidth <= 1220) return;
      var r = ul.getBoundingClientRect(), s = 0;
      if (r.left < 12) s = 12 - r.left; else if (r.right > window.innerWidth - 12) s = window.innerWidth - 12 - r.right;
      if (s) ul.style.setProperty('--tl-shift', s + 'px');
    }
    var li = ul.parentNode;
    li.addEventListener('mouseenter', place);
    var btn = li.querySelector('.sub-toggle');
    if (btn) btn.addEventListener('click', function () {
      setTimeout(function () {
        if (!li.classList.contains('open')) return;
        place();
        if (window.innerWidth > 1220) q.focus({ preventScroll: true });
      }, 0);
    });
  }
  function init() { var ul = document.getElementById('tools-sub'); if (ul && !ul.classList.contains('tl')) build(ul); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

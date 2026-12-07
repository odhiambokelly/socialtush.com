/* SocialTush HTML Viewer. Opens HTML files, MHTML web archives, zipped sites and folders, and shows them with their
 * local images, GIFs, CSS, fonts, scripts and media. Everything is read on this device; nothing is uploaded.
 * Pages render in a sandboxed frame with its own origin, so a page you open cannot touch this website or your data. */
(function () {
  'use strict';
  var $ = TL.$;
  var st = $('hv-status'), frame = $('hv-frame'), stageWrap = $('hv-stagewrap'), pageSel = $('hv-page'), report = $('hv-report');
  var store = {};      // key -> { bytes: Uint8Array, type: string }
  var lower = {};      // lowercase key -> key
  var byName = {};     // basename (lowercase) -> [keys]
  var pages = [];      // html keys
  var mode = 'files', current = null, currentSource = '', currentStandalone = '', dataCache = {}, stats = null;
  var SAMPLE_GIF = 'data:image/gif;base64,R0lGODlhMAAwAIEAAAt/fP///wAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAGQAAACwAAAAAMAAwAAAIfgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDigxAkqTIgyVTmjwJQKXLlSBfygwp82XMmjY94szJcefMnj5ddgwqFCjRkkOPIk169KPSADeD0iQ60ifLlj+vClSptavXr2DDih1LtqzZs2jTql3Ltu3AgAAh+QQBGQACACwAAAAAMAAwAIH51Rz///8AAAAAAAAIjQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihQooGSAACMNllxpEmVKljBbioxJ82RImjFtfsRZ02VHnjl9bgTa8ydRmDqHHmWZVONSpkIzPl3Z1OnTqlaXYs0KdCtXnl6/Bk0JoCjZgVSjnl3Ltq3bt3Djyp1Lt67du3jz6r0bEAAh+QQBGQACACwAAAAAMAAwAIH5mnb///8AAAAAAAAIjQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDiiQooGSAACMNllxpEmVKljBbioxJ82RImjFtfsRZ02VHnjl9bgTa8ydRmDqHHmWZVONSpkIzPl3Z1OnTqlaXYs0KdCtXnl6/Bk0JoCjZgVSjnl3Ltq3bt3Djyp1Lt67du3jz6q0bEAAh+QQBGQACACwAAAAAMAAwAIHH5dr///8AAAAAAAAIjgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDijQooGSAACNJllwp4GRKACxjmkQZUqZNlyBtysTpUedNmh197gS6UejPoEZj8tSYVCnRjE1ZLoUadWbPqFOZYn1aNGnWrka/gtUpFqnTlwRXlkXLtq3bt3Djyp1Lt67du3jz6t0LNyAAOw==';
  var MIME = { html: 'text/html', htm: 'text/html', xhtml: 'application/xhtml+xml', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp', apng: 'image/apng',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
    mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
    txt: 'text/plain', xml: 'application/xml', pdf: 'application/pdf', vtt: 'text/vtt' };
  var IMG_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|apng)$/i;

  function ext(k) { var m = /\.([a-z0-9]+)$/i.exec(k.split(/[?#]/)[0]); return m ? m[1].toLowerCase() : ''; }
  function mimeOf(k, fallback) { return fallback || MIME[ext(k)] || 'application/octet-stream'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function b64(bytes) { var s = '', CH = 0x8000; for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH)); return btoa(s); }
  function normKey(p) { return p.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^\/+/, ''); }

  function reset() { store = {}; lower = {}; byName = {}; pages = []; dataCache = {}; current = null; }
  function add(key, bytes, type) {
    key = normKey(key); if (!key || /(^|\/)(__MACOSX|\.DS_Store)/.test(key)) return;
    store[key] = { bytes: bytes, type: type || mimeOf(key) };
    lower[key.toLowerCase()] = key;
    var bn = key.split('/').pop().toLowerCase(); (byName[bn] = byName[bn] || []).push(key);
    if (/\.(html?|xhtml)$/i.test(key) || /text\/html/.test(type || '')) pages.push(key);
  }

  // ------------------------------------------------------------ text decoding
  function decodeText(bytes, charsetHint) {
    var cs = charsetHint;
    if (!cs) {
      if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) cs = 'utf-8';
      else if (bytes[0] === 0xFF && bytes[1] === 0xFE) cs = 'utf-16le';
      else if (bytes[0] === 0xFE && bytes[1] === 0xFF) cs = 'utf-16be';
      else { var head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048)); var m = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head); cs = m ? m[1] : 'utf-8'; }
    }
    try { return new TextDecoder(cs).decode(bytes); } catch (e) { return new TextDecoder('utf-8').decode(bytes); }
  }

  // ------------------------------------------------------------ resolving references
  function isExternal(ref) { return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref) && !/^file:/i.test(ref); }
  /** Find the stored key that a reference points to, relative to the file that contains it. */
  function lookup(ref, fromKey) {
    if (!ref) return null; ref = ref.trim();
    if (/^cid:/i.test(ref)) { var c = 'cid:' + ref.slice(4).replace(/^<|>$/g, ''); return store[c] ? c : null; }
    if (/^https?:/i.test(ref) || /^file:/i.test(ref)) {
      var clean = ref.split('#')[0];
      if (store[clean]) return clean;                       // MHTML parts are keyed by their full URL
      if (/^https?:/i.test(ref)) return null;               // a real web address: let it load from the internet
      ref = ref.replace(/^file:\/\/\/?[a-z]:?/i, '').replace(/^file:\/\//i, '');
    }
    if (isExternal(ref)) return null;
    var base = /^https?:/i.test(fromKey || '') ? fromKey : 'http://local.invalid/' + (fromKey || '');
    var abs; try { abs = new URL(ref, base); } catch (e) { return null; }
    if (/^https?:/i.test(fromKey || '')) { var full = abs.href.split('#')[0]; if (store[full]) return full; var noq = full.split('?')[0]; if (store[noq]) return noq; }
    var path; try { path = decodeURIComponent(abs.pathname); } catch (e) { path = abs.pathname; }
    path = normKey(path);
    if (store[path]) return path;
    if (lower[path.toLowerCase()]) return lower[path.toLowerCase()];
    // folder drops keep the top folder name; try dropping or adding the first segment
    var fromTop = (fromKey || '').split('/')[0];
    if (fromTop && lower[(fromTop + '/' + path).toLowerCase()]) return lower[(fromTop + '/' + path).toLowerCase()];
    var bn = path.split('/').pop().toLowerCase(), cands = byName[bn];
    if (cands && cands.length === 1) return cands[0];
    if (cands && cands.length > 1) { var tail = path.toLowerCase(); var best = cands.filter(function (k) { return k.toLowerCase().slice(-tail.length) === tail; }); if (best.length) return best[0]; return cands[0]; }
    return null;
  }
  function dataUri(key) {
    if (dataCache[key]) return dataCache[key];
    var f = store[key], t = f.type;
    if (/^text\/css/.test(t)) { var css = rewriteCss(decodeText(f.bytes), key); return (dataCache[key] = 'data:text/css;charset=utf-8;base64,' + b64(new TextEncoder().encode(css))); }
    return (dataCache[key] = 'data:' + t + ';base64,' + b64(f.bytes));
  }
  function resolveRef(ref, fromKey, kind) {
    if (!ref || /^(data:|blob:|javascript:|mailto:|tel:|#)/i.test(ref.trim())) return null;
    var k = lookup(ref, fromKey);
    if (k) { stats.found[k] = kind || stats.found[k] || 'file'; return dataUri(k); }
    if (!/^(https?:)?\/\//i.test(ref.trim()) && !/^[a-z][a-z0-9+.-]*:/i.test(ref.trim())) stats.missing[ref.trim()] = 1;
    return null;
  }

  // ------------------------------------------------------------ CSS
  function rewriteCss(css, fromKey, depth) {
    depth = depth || 0;
    css = css.replace(/@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?([^;]*);/gi, function (m, q, ref, media) {
      var k = lookup(ref, fromKey);
      if (!k || depth > 8) return m;
      stats.found[k] = 'stylesheet';
      var inner = rewriteCss(decodeText(store[k].bytes), k, depth + 1);
      return media.trim() ? '@media ' + media.trim() + '{' + inner + '}' : inner;
    });
    return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, function (m, q, ref) {
      var kind = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(ref) ? 'font' : IMG_EXT.test(ref.split(/[?#]/)[0]) ? 'image' : 'file';
      var d = resolveRef(ref, fromKey, kind); return d ? 'url("' + d + '")' : m;
    });
  }

  // ------------------------------------------------------------ HTML
  function rewriteSrcset(v, key) {
    return v.split(/,(?=\s*\S+(?:\s+\d+(?:\.\d+)?[wx])?\s*(?:,|$))/).map(function (part) {
      var m = part.trim().match(/^(\S+)(\s+.*)?$/); if (!m) return part;
      var d = resolveRef(m[1], key, 'image'); return (d || m[1]) + (m[2] || '');
    }).join(', ');
  }
  var NAV_SCRIPT = '<script data-hv>(function(){document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href");' +
    'if(!h||h.charAt(0)==="#"||/^(javascript|mailto|tel|data):/i.test(h))return;if(/^(https?:)?\\/\\//i.test(h)){if(!a.target)a.target="_blank";return;}e.preventDefault();parent.postMessage({hvNav:h},"*");},true);})();<\/script>';

  /** Build a self-contained HTML document for the page at key (or for pasted code when key is null). */
  function buildDoc(source, key) {
    stats = { found: {}, missing: {} };
    var doc = new DOMParser().parseFromString(source, 'text/html');
    var baseEl = doc.querySelector('base[href]'), fromKey = key || '';
    if (baseEl) { var bh = baseEl.getAttribute('href'); if (!/^https?:/i.test(bh)) { try { fromKey = normKey(decodeURIComponent(new URL(bh, 'http://local.invalid/' + (key || '')).pathname)) + 'x'; } catch (e) { /* keep */ } baseEl.remove(); } }
    doc.querySelectorAll('link[href]').forEach(function (l) {
      var rel = (l.getAttribute('rel') || '').toLowerCase(), href = l.getAttribute('href');
      if (/stylesheet/.test(rel)) {
        var k = lookup(href, fromKey);
        if (k) { stats.found[k] = 'stylesheet'; var s = doc.createElement('style'); if (l.media) s.media = l.media; s.textContent = rewriteCss(decodeText(store[k].bytes), k); l.replaceWith(s); }
        else if (!isExternal(href) && !/^(https?:)?\/\//i.test(href)) stats.missing[href] = 1;
      } else if (/icon|preload|image/.test(rel)) { var d = resolveRef(href, fromKey, 'image'); if (d) l.setAttribute('href', d); }
    });
    doc.querySelectorAll('style').forEach(function (s) { s.textContent = rewriteCss(s.textContent, fromKey); });
    doc.querySelectorAll('[style]').forEach(function (el) { el.setAttribute('style', rewriteCss(el.getAttribute('style'), fromKey)); });
    var ATTRS = [['img,input[type=image]', 'src', 'image'], ['script[src]', 'src', 'script'], ['video,audio,source,track,embed', 'src', 'media'], ['video', 'poster', 'image'],
      ['object', 'data', 'media'], ['body,table,td,th', 'background', 'image'], ['image,use,feImage', 'href', 'image'], ['image,use', 'xlink:href', 'image']];
    ATTRS.forEach(function (a) {
      doc.querySelectorAll(a[0]).forEach(function (el) {
        var v = el.getAttribute(a[1]); if (v == null) return;
        if (a[0] === 'use' || el.tagName.toLowerCase() === 'use') { if (v.charAt(0) === '#') return; var parts = v.split('#'), d0 = resolveRef(parts[0], fromKey, 'image'); if (d0) el.setAttribute(a[1], d0 + (parts[1] ? '#' + parts[1] : '')); return; }
        var d = resolveRef(v, fromKey, a[2]); if (d) el.setAttribute(a[1], d);
      });
    });
    doc.querySelectorAll('img[srcset],source[srcset]').forEach(function (el) { el.setAttribute('srcset', rewriteSrcset(el.getAttribute('srcset'), fromKey)); });
    // lazy-loading libraries often keep the real image in data-src
    doc.querySelectorAll('img[data-src],img[data-original],img[data-lazy-src]').forEach(function (el) {
      var v = el.getAttribute('data-src') || el.getAttribute('data-original') || el.getAttribute('data-lazy-src'), d = resolveRef(v, fromKey, 'image');
      if (d && (!el.getAttribute('src') || /^data:image\/(gif|svg)/.test(el.getAttribute('src')) || /placeholder|blank|lazy/i.test(el.getAttribute('src')))) el.setAttribute('src', d);
    });
    doc.querySelectorAll('iframe[src],frame[src]').forEach(function (el) {
      var k = lookup(el.getAttribute('src'), fromKey);
      if (k && pages.indexOf(k) >= 0) { stats.found[k] = 'page'; var saved = stats; var inner = buildDoc(decodeText(store[k].bytes), k).standalone; stats = mergeStats(saved, stats); el.removeAttribute('src'); el.setAttribute('srcdoc', inner); }
    });
    var html = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
    return { standalone: html, preview: html.replace(/<\/body>(?![\s\S]*<\/body>)/i, NAV_SCRIPT + '</body>').replace(/^(?![\s\S]*<\/body>)([\s\S]*)$/, '$1' + NAV_SCRIPT), stats: stats };
  }
  function mergeStats(a, b) { Object.keys(b.found).forEach(function (k) { a.found[k] = b.found[k]; }); Object.keys(b.missing).forEach(function (k) { a.missing[k] = 1; }); return a; }

  // ------------------------------------------------------------ MHTML
  function bytesToLatin1(u) { var s = '', CH = 0x8000; for (var i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH)); return s; }
  function latin1ToBytes(s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; }
  function qpDecode(s) { return latin1ToBytes(s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })); }
  function parseMhtml(bytes) {
    var text = bytesToLatin1(bytes);
    var hEnd = text.search(/\r?\n\r?\n/), head = text.slice(0, hEnd).replace(/\r?\n[ \t]+/g, ' ');
    var bm = /boundary\s*=\s*"?([^";\r\n]+)"?/i.exec(head);
    if (!bm) throw new Error('This MHTML file has no parts (missing boundary).');
    var parts = text.split('--' + bm[1]), main = null;
    parts.forEach(function (p) {
      var i = p.search(/\r?\n\r?\n/); if (i < 0) return;
      var hdr = p.slice(0, i).replace(/\r?\n[ \t]+/g, ' '), body = p.slice(i).replace(/^\r?\n\r?\n/, '').replace(/\r?\n$/, '');
      var get = function (n) { var m = new RegExp('^' + n + ':\\s*(.+)$', 'im').exec(hdr); return m ? m[1].trim() : ''; };
      var type = get('Content-Type'), enc = get('Content-Transfer-Encoding').toLowerCase(), loc = get('Content-Location'), cid = get('Content-ID');
      if (!type && !loc) return;
      var data = enc === 'base64' ? (function () { var b = atob(body.replace(/\s+/g, '')); return latin1ToBytes(b); })() : enc === 'quoted-printable' ? qpDecode(body) : latin1ToBytes(body);
      var mt = type.split(';')[0].trim().toLowerCase(), cs = (/charset\s*=\s*"?([\w-]+)/i.exec(type) || [])[1];
      var key = loc || (cid ? 'cid:' + cid.replace(/^<|>$/g, '') : 'part-' + Math.random());
      if (cs && /^text\//.test(mt)) { data = new TextEncoder().encode(decodeText(data, cs)); }
      add(key, data, mt || mimeOf(key));
      if (cid) add('cid:' + cid.replace(/^<|>$/g, ''), data, mt);
      if (!main && mt === 'text/html') main = key;
    });
    if (!main) throw new Error('No web page was found inside this MHTML file.');
    pages = [main].concat(pages.filter(function (p) { return p !== main && !/^cid:/.test(p); }));
    return main;
  }

  // ------------------------------------------------------------ loading files
  function readAll(files) {
    var total = files.reduce(function (n, f) { return n + f.size; }, 0);
    if (total > 400 * 1048576) return Promise.reject(new Error('That is ' + TL.bytes(total) + '. Please open less than 400 MB at a time.'));
    return Promise.all(files.map(function (f) { return f.arrayBuffer().then(function (b) { return { f: f, b: new Uint8Array(b) }; }); }));
  }
  function load(files) {
    TL.say(st, 'Reading ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '…');
    return readAll(files).then(function (list) {
      reset();
      var mhtMain = null, zips = [];
      list.forEach(function (x) {
        var name = x.f.webkitRelativePath || x.f.name;
        if (/\.(mht|mhtml)$/i.test(name) || /multipart\/related/.test(x.f.type)) { mhtMain = parseMhtml(x.b); return; }
        if (/\.zip$/i.test(name) || /zip/.test(x.f.type)) { zips.push(x); return; }
        add(name, x.b, x.f.type && x.f.type !== 'application/octet-stream' ? x.f.type : mimeOf(name));
      });
      var chain = Promise.resolve();
      if (zips.length) chain = TL.loadScript('assets/vendor/fflate-0.8.2.js', 'fflate').then(function (F) {
        zips.forEach(function (z) {
          var out; try { out = F.unzipSync(z.b); } catch (e) { throw new Error(z.f.name + ' is damaged or is not a ZIP file.'); }
          Object.keys(out).forEach(function (k) { if (!/\/$/.test(k)) add(k, out[k]); });
        });
      });
      return chain.then(function () {
        if (!pages.length) {
          var imgs = Object.keys(store).filter(function (k) { return IMG_EXT.test(k) || /^image\//.test(store[k].type); });
          if (!imgs.length) throw new Error('No HTML page or image was found. Choose .html, .htm, .mhtml, .zip or image files.');
          var g = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Images</title><style>body{font:14px system-ui,sans-serif;margin:16px;background:#f6faf8}div{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}figure{margin:0;background:#fff;border:1px solid #e2ebe8;border-radius:12px;padding:8px}img{width:100%;height:200px;object-fit:contain;background:repeating-conic-gradient(#eef3f1 0 25%,#fff 0 50%) 0 0/16px 16px;border-radius:8px}figcaption{margin-top:6px;word-break:break-all;color:#3d4b4a}</style></head><body><div>' +
            imgs.map(function (k) { return '<figure><img src="' + esc(k) + '" alt=""><figcaption>' + esc(k) + ' · ' + TL.bytes(store[k].bytes.length) + '</figcaption></figure>'; }).join('') + '</div></body></html>';
          add('image-gallery.html', new TextEncoder().encode(g), 'text/html');
        }
        pages.sort(function (a, b) { return rank(a) - rank(b) || a.localeCompare(b); });
        if (mhtMain) pages = [mhtMain].concat(pages.filter(function (p) { return p !== mhtMain; }));
        pageSel.innerHTML = pages.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p.length > 90 ? '…' + p.slice(-88) : p) + '</option>'; }).join('');
        $('hv-pagerow').hidden = pages.length < 2;
        show(pages[0]);
      });
    }).catch(function (e) { TL.say(st, e.message || String(e), 'bad'); });
  }
  function rank(k) { var n = k.split('/').pop().toLowerCase(), d = k.split('/').length; return (/^index\.html?$/.test(n) ? 0 : /^default\.html?$|^home\.html?$/.test(n) ? 1 : 5) + d * 10; }

  function render(result, label) {
    currentStandalone = result.standalone;
    frame.srcdoc = result.preview;
    $('hv-empty').hidden = true; frame.hidden = false;
    var f = result.stats.found, counts = {};
    Object.keys(f).forEach(function (k) { counts[f[k]] = (counts[f[k]] || 0) + 1; });
    var gifs = Object.keys(f).filter(function (k) { return /gif$/i.test(store[k].type) || /\.gif$/i.test(k); }).length;
    var miss = Object.keys(result.stats.missing);
    var bits = []; ['image', 'stylesheet', 'font', 'script', 'media', 'page', 'file'].forEach(function (t) { if (counts[t]) bits.push('<span class="tl-stat"><b>' + counts[t] + '</b> ' + t + (counts[t] > 1 ? 's' : '') + '</span>'); });
    if (gifs) bits.push('<span class="tl-stat"><b>' + gifs + '</b> GIF' + (gifs > 1 ? 's' : '') + '</span>');
    report.innerHTML = '<div class="tl-stats">' + (bits.join('') || '<span class="tl-stat">No local files used</span>') + '</div>' +
      (miss.length ? '<details class="hv-miss"><summary>' + miss.length + ' file' + (miss.length > 1 ? 's' : '') + ' not found. Add them to show everything</summary><ul>' + miss.slice(0, 100).map(function (m) { return '<li class="tl-mono">' + esc(m) + '</li>'; }).join('') + '</ul><p class="f-hint">Tip: open the whole folder (or a ZIP of it) instead of only the .html file.</p></details>' : '');
    TL.say(st, '✓ Showing ' + label + (miss.length ? ' (' + miss.length + ' missing file' + (miss.length > 1 ? 's' : '') + ')' : '') + '.', miss.length ? '' : 'ok');
  }
  function show(key) {
    current = key; pageSel.value = key;
    currentSource = decodeText(store[key].bytes, /charset/.test(store[key].type) ? /charset=([\w-]+)/.exec(store[key].type)[1] : null);
    $('hv-source').value = currentSource;
    render(buildDoc(currentSource, key), key);
  }
  pageSel.addEventListener('change', function () { show(pageSel.value); });
  window.addEventListener('message', function (e) {
    if (e.source !== frame.contentWindow || !e.data || typeof e.data.hvNav !== 'string') return;
    if (mode !== 'files' || !current) return;
    var k = lookup(e.data.hvNav.split('#')[0], current);
    if (k && pages.indexOf(k) >= 0) show(k);
    else if (k) { TL.say(st, 'That link opens a file (' + k + '), not a page.', ''); }
    else TL.say(st, 'The page "' + e.data.hvNav + '" is not in the files you opened.', 'bad');
  });

  // ------------------------------------------------------------ paste mode
  var code = $('hv-code'), live = $('hv-live'), t = 0;
  function runCode() { if (!code.value.trim()) { frame.srcdoc = ''; frame.hidden = true; $('hv-empty').hidden = false; report.innerHTML = ''; TL.say(st, ''); return; } currentSource = code.value; $('hv-source').value = code.value; render(buildDoc(code.value, null), 'your code'); }
  code.addEventListener('input', function () { if (!live.checked) return; clearTimeout(t); t = setTimeout(runCode, 350); });
  $('hv-run').addEventListener('click', runCode);
  $('hv-sample').addEventListener('click', function () {
    code.value = '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>Sample page</title>\n  <style>\n    body { font-family: system-ui, sans-serif; margin: 0; background: #f6faf8; color: #14201f; }\n    header { background: linear-gradient(135deg, #0b7f7c, #f9d51c); color: #fff; padding: 32px; }\n    main { padding: 24px; display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }\n    .card { background: #fff; border-radius: 14px; padding: 16px; box-shadow: 0 6px 20px rgba(0,0,0,.08); }\n    .spin { animation: spin 3s linear infinite; display: inline-block; }\n    @keyframes spin { to { transform: rotate(360deg); } }\n  </style>\n</head>\n<body>\n  <header><h1>Hello from the HTML Viewer 👋</h1><p>Edit this code and the preview updates live.</p></header>\n  <main>\n    <div class="card"><h2>Animated GIF</h2><img src="' + SAMPLE_GIF + '" width="96" height="96" alt="Animated GIF"></div>\n    <div class="card"><h2>CSS animation</h2><span class="spin" style="font-size:48px">⭐</span></div>\n    <div class="card"><h2>JavaScript</h2><button onclick="this.textContent = \'Clicked \' + (++window.n || (window.n = 1)) + \' times\'">Click me</button></div>\n    <div class="card"><h2>SVG</h2><svg width="120" height="80"><circle cx="40" cy="40" r="30" fill="#0b7f7c"/><rect x="70" y="10" width="40" height="60" rx="8" fill="#f99a76"/></svg></div>\n  </main>\n</body>\n</html>';
    runCode();
  });
  $('hv-clearcode').addEventListener('click', function () { code.value = ''; runCode(); code.focus(); });
  $('hv-assets').addEventListener('change', function () {
    var fs = Array.prototype.slice.call(this.files); this.value = '';
    readAll(fs).then(function (list) { list.forEach(function (x) { add(x.f.name, x.b, x.f.type || mimeOf(x.f.name)); }); dataCache = {}; TL.say(st, fs.length + ' file(s) attached. Refer to them by name, e.g. <img src="' + fs[0].name + '">.', 'ok'); $('hv-assetlist').textContent = Object.keys(store).join(', '); if (code.value.trim()) runCode(); });
  });

  // ------------------------------------------------------------ tabs, toolbar
  TL.tabs($('hv-tabs'), function (tab) {
    mode = tab;
    document.querySelectorAll('[data-hvpane]').forEach(function (p) { p.hidden = p.dataset.hvpane !== tab; });
    if (tab === 'code') { if (!code.value) $('hv-sample').click(); else runCode(); } else if (current && store[current]) show(current);
  });
  document.querySelectorAll('[data-w]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-w]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      var w = b.dataset.w; frame.style.width = w === 'full' ? '100%' : w + 'px'; frame.style.maxWidth = '100%';
    });
  });
  $('hv-height').addEventListener('change', function () { frame.style.height = this.value + 'px'; });
  $('hv-js').addEventListener('change', function () {
    frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals' + (this.checked ? ' allow-scripts' : ''));
    if (currentStandalone) frame.srcdoc = frame.srcdoc; // reload with new rules
    TL.say(st, this.checked ? 'JavaScript is on (links between pages work).' : 'JavaScript is off: scripts on the page will not run.', 'ok');
  });
  $('hv-full').addEventListener('click', function () { var el = stageWrap; (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el); });
  $('hv-reload').addEventListener('click', function () { if (mode === 'code') runCode(); else if (current) show(current); });
  $('hv-download').addEventListener('click', function () {
    if (!currentStandalone) return TL.say(st, 'Open a page first.', 'bad');
    var name = (current ? current.split('/').pop().replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '-') : 'page') + '-single-file.html';
    TL.download(currentStandalone, name, 'text/html;charset=utf-8');
    TL.say(st, '✓ Saved ' + name + ' (' + TL.bytes(TL.utf8Len(currentStandalone)) + ') with all images and styles inside.', 'ok');
  });
  $('hv-copysrc').addEventListener('click', function () { TL.copy($('hv-source').value, st); });
  $('hv-print').addEventListener('click', function () {
    if (!currentStandalone) return TL.say(st, 'Open a page first.', 'bad');
    TL.say(st, 'Tip: use your browser\'s print on the downloaded single-file page, or right-click inside the preview and choose Print.', '');
  });
  TL.dropzone($('hv-drop'), $('hv-file'), load);
  $('hv-folder').addEventListener('change', function () { var fs = Array.prototype.slice.call(this.files); this.value = ''; if (fs.length) load(fs); });
  window.HV = { load: load, buildDoc: buildDoc, store: function () { return store; }, pages: function () { return pages.slice(); }, current: function () { return current; } };
})();

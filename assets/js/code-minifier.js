/* SocialTush HTML, CSS & JavaScript Minifier / Beautifier.
 * JavaScript: Terser. CSS: CSSO. Formatting: js-beautify. All loaded from this site and run in the browser. */
(function () {
  'use strict';
  var $ = TL.$;
  var inp = $('cm-in'), out = $('cm-out'), st = $('cm-status'), stats = $('cm-stats');
  var lang = 'html';
  var LIB = {
    terser: ['assets/vendor/misc/terser.min.js', 'Terser'],
    csso: ['assets/vendor/misc/csso.js', 'csso'],
    beautify: ['assets/vendor/misc/beautifier.min.js', 'beautifier']
  };
  function lib(n) { return TL.loadScript(LIB[n][0], LIB[n][1]); }

  // Conservative HTML minifier: keeps <pre>, <textarea>, <script>, <style> content; minifies inline CSS/JS when possible.
  function minifyHtml(src, opts) {
    var keep = [], i = 0;
    var s = src.replace(/<(pre|textarea|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, function (m) { keep.push(m); return '\u0000' + (i++) + '\u0000'; });
    if (opts.comments) s = s.replace(/<!--(?!\[if|<!|>)[\s\S]*?-->/g, '');
    s = s.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').replace(/\s+>/g, '>').trim();
    var jobs = keep.map(function (block) {
      var m = block.match(/^(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)$/i);
      if (!m || !m[3].trim()) return Promise.resolve(block);
      var open = m[1], body = m[3], close = m[4], tag = m[2].toLowerCase();
      if (tag === 'style') return lib('csso').then(function (C) { return open + C.minify(body, { restructure: false }).css + close; }).catch(function () { return block; });
      var type = (open.match(/type\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
      if (type && !/javascript|module|ecmascript/i.test(type)) return Promise.resolve(block);
      return lib('terser').then(function (T) { return T.minify(body, { compress: true, mangle: true, module: /module/i.test(type || '') }); })
        .then(function (r) { return open + (r && r.code != null ? r.code : body) + close; }).catch(function () { return block; });
    });
    return Promise.all(jobs).then(function (blocks) { return s.replace(/\u0000(\d+)\u0000/g, function (_, n) { return blocks[+n]; }); });
  }
  function minify(code) {
    if (lang === 'js') {
      return lib('terser').then(function (T) {
        return T.minify(code, { compress: $('cm-compress').checked, mangle: $('cm-mangle').checked, format: { comments: $('cm-keepcom').checked ? 'some' : false } });
      }).then(function (r) { if (!r || r.code == null) throw new Error('Could not minify this JavaScript.'); return r.code; }, function (e) {
        throw new Error('JavaScript syntax error' + (e && e.line ? ' on line ' + e.line + (e.col != null ? ', column ' + (e.col + 1) : '') : '') + ': ' + (e && e.message || e));
      });
    }
    if (lang === 'css') {
      return lib('csso').then(function (C) {
        try { return C.minify(code, { restructure: $('cm-restructure').checked, comments: $('cm-keepcom').checked ? 'exclamation' : false }).css; }
        catch (e) { throw new Error('CSS error' + (e.line ? ' on line ' + e.line : '') + ': ' + e.message); }
      });
    }
    return minifyHtml(code, { comments: !$('cm-keepcom').checked });
  }
  function beautify(code) {
    return lib('beautify').then(function (B) {
      var o = { indent_size: parseInt($('cm-indent').value, 10) || 2, indent_char: ' ', wrap_line_length: 0, end_with_newline: true, preserve_newlines: true, max_preserve_newlines: 2 };
      if (lang === 'js') return B.js(code, o);
      if (lang === 'css') return B.css(code, o);
      return B.html(code, Object.assign({ extra_liners: [], indent_inner_html: false }, o));
    });
  }
  function run(kind) {
    var code = inp.value;
    if (!code.trim()) { TL.say(st, 'Paste some ' + lang.toUpperCase() + ' first.', 'bad'); return; }
    TL.say(st, 'Working…');
    var before = TL.utf8Len(code);
    (kind === 'min' ? minify(code) : beautify(code)).then(function (r) {
      out.value = r;
      var after = TL.utf8Len(r), pct = before ? Math.round((1 - after / before) * 100) : 0;
      stats.innerHTML = '<span class="tl-stat">Before <b>' + TL.bytes(before) + '</b></span><span class="tl-stat">After <b>' + TL.bytes(after) + '</b></span>' +
        (kind === 'min' ? '<span class="tl-stat">Saved <b>' + Math.max(0, pct) + '%</b></span>' : '') + '<span class="tl-stat"><b>' + r.split('\n').length + '</b> lines</span>';
      TL.say(st, kind === 'min' ? '✓ Minified.' : '✓ Formatted.', 'ok');
    }).catch(function (e) { out.value = ''; stats.innerHTML = ''; TL.say(st, e.message || String(e), 'bad'); });
  }
  var SAMPLES = {
    html: '<!DOCTYPE html>\n<html>\n  <head>\n    <!-- page title -->\n    <title>  My page  </title>\n    <style>\n      body { margin: 0px; color: #ffffff; }\n    </style>\n  </head>\n  <body>\n    <h1>   Hello   world   </h1>\n    <p>\n      Some text.\n    </p>\n    <script>\n      function greet(name) { var message = "Hi " + name; console.log(message); }\n      greet("SocialTush");\n    </script>\n  </body>\n</html>',
    css: '/* Main styles */\nbody {\n  margin: 0px;\n  padding: 0px 0px 0px 0px;\n  color: #ffffff;\n}\n\n.button {\n  background-color: #0b7f7c;\n  border-radius: 10px;\n}\n.button:hover {\n  background-color: #075e5c;\n}',
    js: '// Add two numbers\nfunction addNumbers(firstNumber, secondNumber) {\n  const total = firstNumber + secondNumber;\n  return total;\n}\n\nconst result = addNumbers(2, 3);\nconsole.log("The result is " + result);'
  };
  function setLang(l) {
    lang = l;
    document.querySelectorAll('#cm-lang [role=tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === l)); });
    document.querySelectorAll('[data-for]').forEach(function (el) { el.hidden = el.dataset.for.split(' ').indexOf(l) < 0; });
    $('cm-in-label').firstChild.textContent = l.toUpperCase() + ' input ';
    out.value = ''; stats.innerHTML = ''; TL.say(st, '');
  }
  TL.tabs($('cm-lang'), setLang);
  $('cm-min').addEventListener('click', function () { run('min'); });
  $('cm-pretty').addEventListener('click', function () { run('pretty'); });
  $('cm-copy').addEventListener('click', function () { TL.copy(out.value, st); });
  $('cm-download').addEventListener('click', function () {
    if (!out.value) return TL.say(st, 'Minify or format first.', 'bad');
    var ext = { html: 'html', css: 'css', js: 'js' }[lang], mime = { html: 'text/html', css: 'text/css', js: 'text/javascript' }[lang];
    TL.download(out.value, 'output.' + ext, mime + ';charset=utf-8');
  });
  $('cm-sample').addEventListener('click', function () { inp.value = SAMPLES[lang]; out.value = ''; stats.innerHTML = ''; TL.say(st, 'Sample loaded. Click Minify or Format.'); });
  $('cm-clear').addEventListener('click', function () { inp.value = ''; out.value = ''; stats.innerHTML = ''; TL.say(st, ''); });
  $('cm-file').addEventListener('change', function () {
    var f = this.files[0]; if (!f) return;
    var ext = (f.name.split('.').pop() || '').toLowerCase();
    var map = { htm: 'html', html: 'html', css: 'css', js: 'js', mjs: 'js', cjs: 'js' };
    if (map[ext] && map[ext] !== lang) { setLang(map[ext]); }
    f.text().then(function (t) { inp.value = t; TL.say(st, f.name + ' loaded.', 'ok'); });
    this.value = '';
  });
  setLang('html');
  window.CM = { run: run, setLang: setLang };
})();

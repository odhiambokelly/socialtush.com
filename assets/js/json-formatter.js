/* SocialTush JSON Formatter & Validator. Runs entirely in the browser. */
(function () {
  'use strict';
  var $ = TL.$;
  var inp = $('jf-in'), out = $('jf-out'), st = $('jf-status'), indent = $('jf-indent'), sort = $('jf-sort'), stats = $('jf-stats');

  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === 'object') { var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = sortKeys(v[k]); }); return o; }
    return v;
  }
  function lineCol(text, pos) {
    var before = text.slice(0, pos), lines = before.split('\n');
    return { line: lines.length, col: lines[lines.length - 1].length + 1 };
  }
  /** Parse with a friendly error that includes line and column. */
  function parse(text) {
    try { return { ok: true, value: JSON.parse(text) }; }
    catch (e) {
      var msg = String(e.message || e), line, col, m;
      if ((m = msg.match(/line (\d+) column (\d+)/i))) { line = +m[1]; col = +m[2]; }
      else if ((m = msg.match(/position (\d+)/i))) { var lc = lineCol(text, +m[1]); line = lc.line; col = lc.col; }
      var clean = msg.replace(/^JSON\.parse: /, '').replace(/\s*\(line \d+ column \d+\)/, '').replace(/ in JSON at position \d+/, '').replace(/ at line \d+ column \d+ of the JSON data/, '');
      var hint = '';
      if (/'/.test(text) && !/"/.test(text)) hint = ' Tip: JSON needs double quotes ("), not single quotes.';
      else if (/,\s*[}\]]/.test(text)) hint = ' Tip: remove the trailing comma before } or ].';
      return { ok: false, error: 'Invalid JSON' + (line ? ' on line ' + line + ', column ' + col : '') + ': ' + clean + '.' + hint, line: line };
    }
  }
  function ind() { return indent.value === 'tab' ? '\t' : parseInt(indent.value, 10); }
  function showStats(text, value) {
    var n = 0, depth = 0;
    (function walk(v, d) { n++; depth = Math.max(depth, d); if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k], d + 1); }); })(value, 1);
    stats.innerHTML = '<span class="tl-stat"><b>' + TL.bytes(TL.utf8Len(text)) + '</b> output</span><span class="tl-stat"><b>' + n.toLocaleString() + '</b> values</span><span class="tl-stat"><b>' + depth + '</b> levels deep</span><span class="tl-stat">Type: <b>' + (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value) + '</b></span>';
  }
  function run(mode) {
    var text = inp.value;
    if (!text.trim()) { TL.say(st, 'Paste or type some JSON first.', 'bad'); out.value = ''; stats.innerHTML = ''; return; }
    var r = parse(text);
    if (!r.ok) { inp.classList.add('is-bad'); TL.say(st, r.error, 'bad'); stats.innerHTML = ''; if (r.line) jumpTo(r.line); return; }
    inp.classList.remove('is-bad');
    var v = sort.checked ? sortKeys(r.value) : r.value;
    if (mode === 'validate') { TL.say(st, '✓ Valid JSON.', 'ok'); showStats(text, v); return; }
    out.value = mode === 'minify' ? JSON.stringify(v) : JSON.stringify(v, null, ind());
    TL.say(st, mode === 'minify' ? '✓ Valid JSON, minified.' : '✓ Valid JSON, formatted.', 'ok');
    showStats(out.value, v);
  }
  function jumpTo(line) {
    var lines = inp.value.split('\n'), start = 0;
    for (var i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
    try { inp.focus(); inp.setSelectionRange(start, start + (lines[line - 1] || '').length); } catch (e) { /* ignore */ }
  }
  $('jf-format').addEventListener('click', function () { run('format'); });
  $('jf-minify').addEventListener('click', function () { run('minify'); });
  $('jf-validate').addEventListener('click', function () { run('validate'); });
  $('jf-copy').addEventListener('click', function () { TL.copy(out.value, st); });
  $('jf-download').addEventListener('click', function () { if (!out.value) return TL.say(st, 'Format or minify first.', 'bad'); TL.download(out.value, 'formatted.json', 'application/json'); });
  $('jf-use').addEventListener('click', function () { if (out.value) { inp.value = out.value; TL.say(st, 'Output moved to the input box.', 'ok'); } });
  $('jf-clear').addEventListener('click', function () { inp.value = ''; out.value = ''; stats.innerHTML = ''; inp.classList.remove('is-bad'); TL.say(st, ''); inp.focus(); });
  $('jf-sample').addEventListener('click', function () { inp.value = '{"name":"SocialTush","founded":2018,"services":["SEO","Social media","Websites"],"contact":{"email":"support@socialtush.com","phone":"+254727424569"},"active":true,"rating":4.9,"partner":null}'; run('format'); });
  $('jf-file').addEventListener('change', function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (t) { inp.value = t; run('format'); });
    this.value = '';
  });
  inp.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run('format'); } });
  window.JF = { parse: parse };
})();

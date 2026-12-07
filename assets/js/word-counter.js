/* SocialTush Word & Character Counter. Text never leaves the browser. */
(function () {
  'use strict';
  var $ = TL.$;
  var ta = $('wc-in'), wpm = $('wc-wpm');
  var STOP = ('a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those i you he she we they ' +
    'me him her us them my your his our their not no so do does did have has had will would can could should may might just than then there here what which who whom ' +
    'when where why how all any some each more most other such only own same too very s t into over under about up out also').split(' ');
  var stopSet = {}; STOP.forEach(function (w) { stopSet[w] = 1; });

  function words(t) {
    var seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
    if (seg) { var out = []; for (var it = seg.segment(t)[Symbol.iterator](), s = it.next(); !s.done; s = it.next()) if (s.value.isWordLike) out.push(s.value.segment); return out; }
    return t.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || [];
  }
  function graphemes(t) {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) { var n = 0; for (var it = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)[Symbol.iterator](), s = it.next(); !s.done; s = it.next()) n++; return n; }
    return Array.from(t).length;
  }
  function sentences(t) {
    var parts = t.replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)\./gi, '$1').split(/[.!?…]+(?:["'”’)\]]*)\s+|[.!?…]+["'”’)\]]*$/);
    return parts.filter(function (p) { return /[\p{L}\p{N}]/u.test(p); }).length;
  }
  function syllables(w) {
    w = w.toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    var m = w.match(/[aeiouy]{1,2}/g); return m ? m.length : 1;
  }
  function fmtTime(min) {
    var s = Math.round(min * 60);
    if (s < 60) return s + ' sec';
    var m = Math.floor(s / 60), r = s % 60; return m + ' min' + (r ? ' ' + r + ' sec' : '');
  }
  function analyse(t) {
    var w = words(t), wc = w.length, sc = sentences(t);
    var paras = t.split(/\n\s*\n/).filter(function (p) { return p.trim(); }).length;
    var lines = t ? t.split('\n').length : 0, syl = 0, longest = '';
    w.forEach(function (x) { syl += syllables(x); if (x.length > longest.length) longest = x; });
    var avgLen = wc ? w.join('').length / wc : 0;
    var flesch = wc && sc ? 206.835 - 1.015 * (wc / sc) - 84.6 * (syl / wc) : null;
    return {
      words: wc, chars: graphemes(t), charsNoSpace: graphemes(t.replace(/\s/g, '')), sentences: sc, paragraphs: paras, lines: lines,
      bytes: TL.utf8Len(t), avgWordLen: avgLen, avgSentence: sc ? wc / sc : 0, longest: longest, flesch: flesch,
      unique: Object.keys(w.reduce(function (a, x) { a[x.toLowerCase()] = 1; return a; }, {})).length, list: w
    };
  }
  function grade(f) {
    if (f == null) return '–';
    if (f >= 90) return 'Very easy'; if (f >= 80) return 'Easy'; if (f >= 70) return 'Fairly easy'; if (f >= 60) return 'Standard';
    if (f >= 50) return 'Fairly difficult'; if (f >= 30) return 'Difficult'; return 'Very difficult';
  }
  function esc(s) { return s.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  var LIMITS = [['X (Twitter) post', 280], ['Meta description', 160], ['SMS (1 part)', 160], ['Instagram caption', 2200], ['LinkedIn post', 3000], ['Facebook post', 63206]];
  function render() {
    var r = analyse(ta.value), rate = parseInt(wpm.value, 10) || 238;
    $('wc-words').textContent = r.words.toLocaleString();
    $('wc-chars').textContent = r.chars.toLocaleString();
    $('wc-nospace').textContent = r.charsNoSpace.toLocaleString();
    $('wc-sent').textContent = r.sentences.toLocaleString();
    $('wc-para').textContent = r.paragraphs.toLocaleString();
    $('wc-read').textContent = r.words ? fmtTime(r.words / rate) : '0 sec';
    $('wc-speak').textContent = r.words ? fmtTime(r.words / 150) : '0 sec';
    $('wc-lines').textContent = r.lines.toLocaleString();
    $('wc-unique').textContent = r.unique.toLocaleString();
    $('wc-avgw').textContent = r.avgWordLen.toFixed(1) + ' chars';
    $('wc-avgs').textContent = r.avgSentence.toFixed(1) + ' words';
    $('wc-bytes').textContent = TL.bytes(r.bytes);
    $('wc-longest').textContent = r.longest || '–';
    $('wc-flesch').textContent = r.flesch == null ? '–' : Math.round(Math.max(0, Math.min(100, r.flesch))) + ' (' + grade(r.flesch) + ')';
    $('wc-limits').innerHTML = LIMITS.map(function (l) {
      var over = r.chars > l[1];
      return '<li><span>' + l[0] + '</span><b style="color:' + (over ? '#b42318' : '#0e7a45') + '">' + r.chars.toLocaleString() + ' / ' + l[1].toLocaleString() + (over ? ' (over by ' + (r.chars - l[1]).toLocaleString() + ')' : '') + '</b></li>';
    }).join('');
    var freq = {}, skip = $('wc-stop').checked;
    r.list.forEach(function (x) { var k = x.toLowerCase(); if (k.length < 2 || (skip && stopSet[k]) || /^\d+$/.test(k)) return; freq[k] = (freq[k] || 0) + 1; });
    var top = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a] || a.localeCompare(b); }).slice(0, 10);
    $('wc-kw').innerHTML = top.length ? top.map(function (k) { return '<li><span>' + esc(k) + '</span><b>' + freq[k] + ' × (' + (freq[k] / r.words * 100).toFixed(1) + '%)</b></li>'; }).join('') : '<li><span>Start typing to see your most-used words.</span></li>';
    try { localStorage.setItem('st-wc-text', ta.value.slice(0, 200000)); } catch (e) { /* storage unavailable */ }
  }
  var raf = 0;
  ta.addEventListener('input', function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); });
  wpm.addEventListener('change', render); $('wc-stop').addEventListener('change', render);
  $('wc-clear').addEventListener('click', function () { ta.value = ''; render(); ta.focus(); });
  $('wc-copy').addEventListener('click', function () { TL.copy(ta.value, $('wc-status')); });
  function transform(fn) { var s = ta.selectionStart, e = ta.selectionEnd; if (s !== e) ta.setRangeText(fn(ta.value.slice(s, e)), s, e, 'select'); else ta.value = fn(ta.value); render(); }
  $('wc-upper').addEventListener('click', function () { transform(function (t) { return t.toUpperCase(); }); });
  $('wc-lower').addEventListener('click', function () { transform(function (t) { return t.toLowerCase(); }); });
  $('wc-title').addEventListener('click', function () { transform(function (t) { return t.toLowerCase().replace(/(^|[\s\-("'“‘])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }); });
  $('wc-sentence').addEventListener('click', function () { transform(function (t) { return t.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }); });
  $('wc-spaces').addEventListener('click', function () { transform(function (t) { return t.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }); });
  try { var saved = localStorage.getItem('st-wc-text'); if (saved && !ta.value) ta.value = saved; } catch (e) { /* ignore */ }
  render();
  window.WC = { analyse: analyse };
})();

/* SocialTush YouTube SEO generator UI. Runs entirely in the browser; nothing is sent anywhere. */
(function () {
  'use strict';
  var Y = window.STYouTubeSEO; if (!Y) return;
  var $ = function (id) { return document.getElementById(id); };
  var form = $('yt-form'), out = null;
  var fields = { topic: $('yt-topic'), keyword: $('yt-keyword'), category: $('yt-category'), audience: $('yt-audience'), language: $('yt-language'), channel: $('yt-channel'), timestamps: $('yt-times') };

  Y.CATEGORIES.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; fields.category.appendChild(o); });
  Y.LANGUAGES.forEach(function (l) { var o = document.createElement('option'); o.value = l.code; o.textContent = l.name; fields.language.appendChild(o); });

  function updateCounts() {
    document.querySelectorAll('.yt-count').forEach(function (el) { var f = $(el.dataset.for); el.textContent = f.value.length + ' / ' + f.maxLength; });
  }
  form.addEventListener('input', function (e) { updateCounts(); if (e.target.getAttribute('aria-invalid')) e.target.removeAttribute('aria-invalid'); });
  updateCounts();

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function copyText(text, btn) {
    var done = function () { var t = btn.textContent; btn.textContent = 'Copied'; btn.classList.add('yt-copied'); setTimeout(function () { btn.textContent = t; btn.classList.remove('yt-copied'); }, 1400); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() { var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} ta.remove(); }
  }
  function sectionText(key) {
    if (!out) return '';
    switch (key) {
      case 'titles': return out.titles.map(function (t) { return t.text; }).join('\n');
      case 'description': return $('yt-desc').value;
      case 'tags': return out.tags.join(', ');
      case 'hashtags': return out.hashtags.join(' ');
      case 'keywords': return out.keywords.join('\n');
      case 'ctas': return out.ctas.join('\n');
      case 'chapters': return out.chapters.provided ? out.chapters.text : '';
    }
    return '';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.yt-copy'); if (!b) return;
    var text = b.dataset.text != null ? b.dataset.text : sectionText(b.dataset.copy);
    if (text) copyText(text, b);
  });

  function render(r) {
    out = r;
    $('yt-note').textContent = r.note;
    var ol = $('yt-titles'); ol.textContent = '';
    r.titles.forEach(function (t) {
      var li = el('li'); li.appendChild(el('span', 'yt-t', t.text));
      var len = el('span', 'yt-len ' + t.advice.level, t.length + ' characters · ' + t.advice.text);
      var bar = el('span', 'yt-bar'); var i = el('i'); i.style.width = Math.min(100, t.length) + '%'; bar.appendChild(i); len.appendChild(bar);
      li.appendChild(len);
      var b = el('button', 'hz-btn yt-copy', 'Copy'); b.type = 'button'; b.dataset.text = t.text; b.setAttribute('aria-label', 'Copy title: ' + t.text); li.appendChild(b);
      ol.appendChild(li);
    });
    $('yt-desc').value = r.description; $('yt-desc-count').textContent = r.description.length.toLocaleString();
    var tg = $('yt-tags'); tg.textContent = ''; r.tags.forEach(function (t) { tg.appendChild(el('span', null, t)); }); $('yt-tags-count').textContent = r.tagsLength;
    var hs = $('yt-hash'); hs.textContent = ''; r.hashtags.forEach(function (t) { hs.appendChild(el('span', null, t)); }); $('yt-hash-count').textContent = r.hashtags.length;
    var kw = $('yt-kw'); kw.textContent = ''; r.keywords.forEach(function (t) { kw.appendChild(el('li', null, t)); });
    var ct = $('yt-cta'); ct.textContent = ''; r.ctas.forEach(function (t) { ct.appendChild(el('li', null, t)); });
    var ch = $('yt-ch'); ch.textContent = '';
    var chBtn = document.querySelector('[data-copy="chapters"]');
    if (!r.chapters.provided) {
      ch.appendChild(el('p', 'yt-ch-empty', 'No timestamps entered, so no chapters were made. Add your real timestamps above (one per line, starting at 0:00) to get a chapter list.'));
      chBtn.disabled = true;
    } else {
      ch.appendChild(el('pre', 'yt-ch-out', r.chapters.text)); chBtn.disabled = false;
      if (r.chapters.problems.length) {
        var ul = el('ul', 'yt-ch-problems'); r.chapters.problems.forEach(function (p) { ul.appendChild(el('li', null, p)); });
        ch.appendChild(el('p', 'yt-ch-problems', 'Fix these before publishing, or YouTube will not show chapters:')); ch.appendChild(ul);
      } else ch.appendChild(el('p', 'yt-ch-empty', 'These timestamps meet YouTube’s chapter rules. They are also included in the description.'));
    }
    var ck = $('yt-checks'); ck.textContent = '';
    r.checks.forEach(function (c) { ck.appendChild(el('li', c.pass ? 'pass' : 'fail', c.name)); });
    $('yt-results').hidden = false;
  }

  $('yt-desc').addEventListener('input', function () { $('yt-desc-count').textContent = this.value.length.toLocaleString(); });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var input = {}; Object.keys(fields).forEach(function (k) { input[k] = fields[k].value; });
    var r = Y.generate(input), err = $('yt-errors');
    ['topic', 'keyword', 'category'].forEach(function (k) { fields[k].removeAttribute('aria-invalid'); });
    if (!r.ok) {
      err.textContent = r.errors.join('\n');
      if (input.topic.trim().length < 3) fields.topic.setAttribute('aria-invalid', 'true');
      if (input.keyword.trim().length < 2 || /keyword is very long/.test(r.errors.join(' '))) fields.keyword.setAttribute('aria-invalid', 'true');
      if (!input.category) fields.category.setAttribute('aria-invalid', 'true');
      var first = form.querySelector('[aria-invalid="true"]'); if (first) first.focus();
      return;
    }
    err.textContent = '';
    render(r); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: (r.titles[0] || {}).text, text: 'TITLES\n' + sectionText('titles') + '\n\nDESCRIPTION\n' + sectionText('description') + '\n\nTAGS\n' + sectionText('tags') + '\n\nHASHTAGS\n' + sectionText('hashtags') + '\n\nKEYWORDS\n' + sectionText('keywords') } }));
    $('sec-titles').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('yt-example').addEventListener('click', function () {
    fields.topic.value = 'How to start a vegetable garden on a balcony';
    fields.keyword.value = 'balcony garden'; fields.category.value = 'Howto & Style'; fields.audience.value = 'beginners'; fields.language.value = 'en';
    fields.channel.value = 'Simple gardening tutorials for small spaces.';
    fields.timestamps.value = '0:00 Intro\n0:45 Choosing containers\n3:10 Soil and compost\n6:30 What to plant first';
    updateCounts(); fields.topic.focus();
  });
  $('yt-reset').addEventListener('click', function () {
    form.reset(); updateCounts(); $('yt-errors').textContent = ''; $('yt-results').hidden = true; out = null;
    form.querySelectorAll('[aria-invalid]').forEach(function (f) { f.removeAttribute('aria-invalid'); });
  });

  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type })), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function slug() { return (fields.keyword.value || 'youtube').toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'youtube'; }
  $('yt-dl-txt').addEventListener('click', function () {
    if (!out) return;
    var t = ['TITLE OPTIONS', sectionText('titles'), '', 'DESCRIPTION', sectionText('description'), '', 'TAGS', sectionText('tags'), '', 'HASHTAGS', sectionText('hashtags'), '',
      'KEYWORD IDEAS', sectionText('keywords'), '', 'CHAPTERS', out.chapters.provided ? out.chapters.text : '(No timestamps entered)', '', 'CALLS TO ACTION', sectionText('ctas'), '', out.note, 'Generated with https://socialtush.com/youtube-seo-generator'].join('\n');
    download('youtube-seo-' + slug() + '.txt', t, 'text/plain;charset=utf-8');
  });
  $('yt-dl-json').addEventListener('click', function () {
    if (!out) return;
    var j = { titles: out.titles.map(function (t) { return t.text; }), description: $('yt-desc').value, tags: out.tags, hashtags: out.hashtags, keywords: out.keywords,
      chapters: out.chapters.provided ? out.chapters.items.map(function (c) { return { seconds: c.secs, title: c.title }; }) : [], callsToAction: out.ctas, note: out.note };
    download('youtube-seo-' + slug() + '.json', JSON.stringify(j, null, 2), 'application/json');
  });
})();

/* SocialTush AI Humanizer & Summarizer: page controller.
   The text is processed locally by humanizer-core.js in a Web Worker. It is never uploaded or stored. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var inp = $('hz-in'), out = $('hz-out'), cmp = $('hz-cmp'), status = $('hz-status'), busy = $('hz-busy');
  var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-op]'));
  var last = null, reqId = 0, worker = null, pending = {}, LIMIT_WORDS = 20000, LIMIT_CHARS = 120000;

  // ---- engine: worker first, main thread as a fallback
  function engine(text, opts) {
    return new Promise(function (resolve, reject) {
      if (!worker && window.Worker) {
        try {
          worker = new Worker('assets/js/humanizer-worker.js?v=1');
          worker.onmessage = function (e) { var p = pending[e.data.id]; if (!p) return; delete pending[e.data.id]; e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result); };
          worker.onerror = function () { worker = false; Object.keys(pending).forEach(function (k) { var p = pending[k]; delete pending[k]; runInline(p.text, p.opts).then(p.resolve, p.reject); }); };
        } catch (x) { worker = false; }
      }
      if (worker) { var id = ++reqId; pending[id] = { resolve: resolve, reject: reject, text: text, opts: opts }; worker.postMessage({ id: id, text: text, opts: opts }); }
      else runInline(text, opts).then(resolve, reject);
    });
  }
  function runInline(text, opts) {
    return loadCore().then(function () {
      var r = window.STHumanizer.process(text, opts);
      if (r.ok && opts.op === 'humanize' && text.length + r.text.length < 30000) r.diff = window.STHumanizer.diff(text, r.text);
      return r;
    });
  }
  function loadCore() {
    if (window.STHumanizer) return Promise.resolve();
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = 'assets/js/humanizer-core.js?v=1'; s.onload = res; s.onerror = function () { rej(new Error('The engine could not be loaded. Check your connection and refresh.')); }; document.head.appendChild(s); });
  }

  // ---- counters
  function countWords(t) { return (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length; }
  function updateCounts() {
    var t = inp.value, w = countWords(t), s = (t.match(/[.!?]+(\s|$)/g) || []).length;
    $('hz-c-words').textContent = w.toLocaleString(); $('hz-c-chars').textContent = t.length.toLocaleString(); $('hz-c-sent').textContent = s.toLocaleString();
    $('hz-c-time').textContent = w ? Math.max(1, Math.round(w / 238)) + ' min' : '0 min';
    var over = w > LIMIT_WORDS || t.length > LIMIT_CHARS;
    $('hz-limit').textContent = over ? 'Over the limit of ' + LIMIT_WORDS.toLocaleString() + ' words. Please split the text.' : '';
  }
  function outCounts(t) { $('hz-o-words').textContent = countWords(t).toLocaleString(); $('hz-o-chars').textContent = t.length.toLocaleString(); }

  // ---- options
  function val(name) { var el = document.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ''; }
  var STYLE_HINT = { natural: 'Clear, natural phrasing with varied rhythm.', professional: 'Polished and concise, no contractions.', conversational: 'Relaxed, like talking to a colleague.',
    academic: 'Formal, precise and cautious; citations untouched.', simple: 'Plain everyday words and shorter sentences.', friendly: 'Warm and approachable.', creative: 'More varied rhythm and sentence order.' };
  var STRENGTH_HINT = { light: 'Fixes errors and wordy or robotic phrases; keeps your structure.', medium: 'Also improves flow, vocabulary, transitions and long sentences.', strong: 'Restructures sentences and paragraphs more extensively, keeping the meaning.' };
  function hints() { $('hz-style-hint').textContent = STYLE_HINT[val('style')] || ''; $('hz-strength-hint').textContent = STRENGTH_HINT[val('strength')] || ''; }
  document.addEventListener('change', function (e) { if (e.target.name === 'style' || e.target.name === 'strength') hints(); });

  // ---- results
  var LABEL = { success: 'Done', partial: 'Done, with limits', unchanged: 'No changes needed', failed: 'Not completed' };
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function setStatus(kind, title, lines) {
    status.className = 'hz-status on ' + (kind === 'success' ? 'ok' : kind === 'failed' ? 'bad' : kind);
    status.innerHTML = '<b>' + esc(title) + '</b>' + (lines || []).map(function (l) { return esc(l); }).join('<br>');
  }
  function list(el, items) { el.innerHTML = items.length ? items.join('') : '<li>None</li>'; }
  function show(r, opts, original) {
    last = { r: r, original: original };
    var ok = r.ok && r.status !== 'failed';
    out.textContent = ok ? r.text : '';
    outCounts(ok ? r.text : '');
    var opName = { humanize: 'Humanized', summarize: 'Summarized', humanize_summarize: 'Humanized, then summarized', summarize_humanize: 'Summarized, then humanized' }[opts.op];
    var msgs = (r.messages || []).slice();
    if (ok && r.changedPercent != null && /humanize/.test(opts.op)) msgs.unshift(r.changedPercent + '% of the wording changed' + (r.language && r.language.code === 'en' ? ' · ' + capitalise(r.style) + ' style, ' + r.strength + ' strength' : '') + '.');
    if (ok && opts.op !== 'humanize' && r.selected) msgs.unshift(r.selected + ' of ' + r.totalSentences + ' sentences kept · ' + r.length + ' ' + ({ paragraph: 'paragraph', bullets: 'bullet list', points: 'key points', takeaways: 'key takeaways' })[r.format] + '.');
    setStatus(r.status, (ok ? opName + ': ' : '') + LABEL[r.status], r.error ? [r.error] : msgs);
    // comparison
    if (ok && r.diff) {
      $('hz-cmp-a').innerHTML = '<h3>Original</h3>' + r.diff.filter(function (d) { return d.t !== 'ins'; }).map(function (d) { return d.t === 'del' ? '<del>' + esc(d.v) + '</del>' : esc(d.v); }).join('');
      $('hz-cmp-b').innerHTML = '<h3>Processed</h3>' + r.diff.filter(function (d) { return d.t !== 'del'; }).map(function (d) { return d.t === 'ins' ? '<ins>' + esc(d.v) + '</ins>' : esc(d.v); }).join('');
    } else {
      $('hz-cmp-a').innerHTML = '<h3>Original</h3>' + esc(original);
      $('hz-cmp-b').innerHTML = '<h3>Processed</h3>' + (ok ? esc(r.text) : '');
    }
    // report
    $('hz-report').classList.toggle('on', !!(r.checks || r.changes));
    list($('hz-changes'), (r.changes || []).map(function (c) { return '<li>' + esc(c.label) + '</li>'; }));
    list($('hz-checks'), (r.checks || []).map(function (c) { return '<li class="' + (c.pass ? 'pass' : 'fail') + '">' + esc(c.name) + (c.detail ? '<small>' + esc(c.detail) + '</small>' : '') + '</li>'; }));
    var b = r.before || {}, a = r.after || {};
    $('hz-stats').innerHTML = '<tr><th></th><th>Before</th><th>After</th></tr>' + [['Words', 'words'], ['Sentences', 'sentences'], ['Avg. sentence length', 'avgSentenceLength'], ['Readability (0–100)', 'readability'], ['Reading level', 'readingLevel'], ['Robotic phrases', 'cliches']]
      .map(function (x) { return '<tr><th>' + x[0] + '</th><td>' + (b[x[1]] != null ? b[x[1]] : '–') + '</td><td>' + (ok && a[x[1]] != null ? a[x[1]] : '–') + '</td></tr>'; }).join('');
    ['hz-copy', 'hz-download', 'hz-reuse'].forEach(function (id) { $(id).disabled = !ok; });
    if (window.matchMedia('(max-width: 760px)').matches) $('hz-result-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function capitalise(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // ---- run
  var running = false;
  function run(op) {
    if (running) return;
    var text = inp.value;
    if (!text.trim()) { setStatus('failed', 'Nothing to process', ['Please type or paste some text first.']); inp.focus(); return; }
    var opts = { op: op, style: val('style'), strength: val('strength'), length: val('length'), format: val('format') };
    running = true; buttons.forEach(function (b) { b.disabled = true; }); busy.classList.add('on');
    $('hz-busy-text').textContent = op === 'summarize' ? 'Ranking sentences…' : 'Analysing and rewriting…';
    var t0 = performance.now();
    engine(text, opts).then(function (r) { show(r, opts, text); if (r.ok && r.status !== 'failed') document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: text.trim().slice(0, 80), text: r.text } })); $('hz-time').textContent = 'Processed on your device in ' + Math.max(1, Math.round(performance.now() - t0)) + ' ms.'; },
      function (err) { setStatus('failed', 'Not completed', [err.message || 'Something went wrong. Your text was not changed.']); })
      .then(function () { running = false; buttons.forEach(function (b) { b.disabled = false; }); busy.classList.remove('on'); });
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { run(b.getAttribute('data-op')); }); });
  inp.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run('humanize'); } });
  inp.addEventListener('input', updateCounts);

  // ---- tabs
  Array.prototype.forEach.call(document.querySelectorAll('.hz-tab'), function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('.hz-tab').forEach(function (x) { x.setAttribute('aria-selected', String(x === t)); });
      var c = t.getAttribute('data-view') === 'compare'; cmp.classList.toggle('on', c); out.hidden = c;
    });
  });

  // ---- output actions
  $('hz-copy').addEventListener('click', function () {
    var t = out.textContent; if (!t) return;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { flash('hz-copy', 'Copied'); }, function () {
      var r = document.createRange(); r.selectNodeContents(out); var s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); flash('hz-copy', 'Copied');
    });
  });
  $('hz-download').addEventListener('click', function () {
    var t = out.textContent; if (!t) return;
    var blob = new Blob([t.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'socialtush-' + (last && last.r.op ? last.r.op : 'result') + '-' + new Date().toISOString().slice(0, 10) + '.txt';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  });
  $('hz-reuse').addEventListener('click', function () { if (!out.textContent) return; inp.value = out.textContent; updateCounts(); inp.focus(); flash('hz-reuse', 'Moved to input'); });
  $('hz-clear').addEventListener('click', function () {
    inp.value = ''; out.textContent = ''; outCounts(''); status.className = 'hz-status'; $('hz-report').classList.remove('on'); $('hz-time').textContent = '';
    $('hz-cmp-a').innerHTML = ''; $('hz-cmp-b').innerHTML = ''; ['hz-copy', 'hz-download', 'hz-reuse'].forEach(function (id) { $(id).disabled = true; });
    updateCounts(); inp.focus();
  });
  function flash(id, text) { var b = $(id), o = b.textContent; b.textContent = text; setTimeout(function () { b.textContent = o; }, 1400); }

  updateCounts(); hints();
})();

/* SocialTush File Converter page (also used by every /convert/x-to-y page). Conversion code lives in fc-core.js
 * and the engine files it loads on demand. Files never leave the visitor's device. */
(function () {
  'use strict';
  var FC = window.FC, $ = function (id) { return document.getElementById(id); };
  var app = $('fc-app');
  if (!FC || !app) return;
  var drop = $('fc-drop'), input = $('fc-file'), list = $('fc-list'), results = $('fc-results'), err = $('fc-err');
  var go = $('fc-go'), stopBtn = $('fc-stop'), zipBtn = $('fc-zip'), packSel = $('fc-pack'), allSel = $('fc-all'), status = $('fc-status'), summary = $('fc-summary');
  var search = $('fc-search'), sugg = $('fc-sugg'), hint = $('fc-hint'), dlList = $('fc-downloads'), dlBox = $('fc-dl-box'), recentBox = $('fc-recent');
  var items = [], busy = false, stopped = false, uid = 0, combined = null;
  // ?from=png&to=jpg (old links) or #from=png&to=jpg (one crawlable address for search engines)
  var qs = new URLSearchParams(location.search);
  if (!qs.get('from') && /from=/.test(location.hash)) qs = new URLSearchParams(location.hash.slice(1));
  window.addEventListener('hashchange', function () { if (/from=/.test(location.hash)) location.reload(); });
  var pageFrom = app.getAttribute('data-from') || (qs.get('from') || '').toLowerCase(), pageTo = app.getAttribute('data-to') || '';
  if (pageFrom && !FC.ROUTES[pageFrom]) pageFrom = '';
  var wantTo = pageTo || (qs.get('to') || '').toLowerCase();
  var VIEWABLE = { jpg: 1, png: 1, webp: 1, gif: 1, bmp: 1, svg: 1, ico: 1, avif: 1 };

  function size(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1073741824).toFixed(2) + ' GB'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var label = FC.label;
  function catOf(ext) { return FC.FORMATS[ext] ? FC.FORMATS[ext].cat : ''; }

  // ------------------------------------------------------------------ anonymous usage statistics (formats only, never file names or content)
  var cfg = window.SOCIALTUSH_AUTH || {};
  function track(from, to, ok, ms, bytes, error) {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || navigator.doNotTrack === '1') return;
    var bucket = bytes < 1048576 ? '<1MB' : bytes < 10485760 ? '1-10MB' : bytes < 104857600 ? '10-100MB' : '>100MB';
    try {
      fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/converter_events', {
        method: 'POST', keepalive: true,
        headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ from_fmt: from, to_fmt: to, ok: ok, ms: Math.round(ms), size_bucket: bucket, error: ok ? null : String(error || '').slice(0, 120) })
      }).catch(function () {});
    } catch (e) { /* statistics must never break the tool */ }
  }

  // ------------------------------------------------------------------ recent conversions (format pairs only, kept in this browser)
  function recent() { try { return JSON.parse(localStorage.getItem('st-fc-recent') || '[]'); } catch (e) { return []; } }
  function remember(from, to) {
    var r = recent().filter(function (x) { return !(x.f === from && x.t === to); });
    r.unshift({ f: from, t: to, d: Date.now() });
    try { localStorage.setItem('st-fc-recent', JSON.stringify(r.slice(0, 8))); } catch (e) { /* private mode */ }
    paintRecent();
  }
  function paintRecent() {
    if (!recentBox) return;
    var r = recent(), ul = recentBox.querySelector('ul');
    recentBox.hidden = !r.length;
    ul.textContent = '';
    r.forEach(function (x) {
      if (!FC.ROUTES[x.f] || FC.ROUTES[x.f].indexOf(x.t) < 0) return;
      var li = el('li'), b = el('button', 'fc-chip', label(x.f) + ' → ' + label(x.t));
      b.type = 'button';
      b.addEventListener('click', function () { choose(x.f, x.t); });
      li.appendChild(b); ul.appendChild(li);
    });
  }
  var clearRecent = $('fc-recent-clear');
  if (clearRecent) clearRecent.addEventListener('click', function () { try { localStorage.removeItem('st-fc-recent'); } catch (e) { /* ignore */ } paintRecent(); });

  // ------------------------------------------------------------------ search: "Word to PDF", "mp4 mp3", "convert heic"
  var INDEX = [];
  Object.keys(FC.FORMATS).forEach(function (k) {
    var f = FC.FORMATS[k];
    INDEX.push({ id: k, words: (k + ' ' + f.label + ' ' + f.words).toLowerCase().replace(/[()]/g, ' ') });
  });
  function matchFormat(q) {
    q = q.trim();
    if (!q) return [];
    return INDEX.filter(function (x) { return x.id === q || (' ' + x.words + ' ').indexOf(' ' + q) >= 0; }).map(function (x) { return x.id; });
  }
  function findRoutes(q) {
    q = q.toLowerCase().replace(/^\s*(convert|change|turn|transform)\s+/, '').replace(/\b(file|files|format|online|free)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!q) return [];
    var parts = q.split(/\s+(?:to|into|2|->|→)\s+|\s*(?:->|→)\s*/);
    if (parts.length < 2) { var w = q.split(' '); if (w.length === 2) parts = w; }
    var out = [];
    if (parts.length >= 2) {
      var fs = matchFormat(parts[0]), ts = matchFormat(parts[1]);
      fs.forEach(function (f) { (FC.ROUTES[f] || []).forEach(function (t) { if (ts.indexOf(t) >= 0 || (FC.SPECIAL[t] && ts.indexOf(FC.SPECIAL[t][1]) >= 0)) out.push([f, t]); }); });
    } else {
      var m = matchFormat(parts[0]);
      m.forEach(function (f) { (FC.ROUTES[f] || []).slice(0, 6).forEach(function (t) { out.push([f, t]); }); });
      Object.keys(FC.ROUTES).forEach(function (f) { if (m.indexOf(f) < 0) FC.ROUTES[f].forEach(function (t) { if (m.indexOf(t) >= 0 && out.length < 40) out.push([f, t]); }); });
    }
    return out.slice(0, 10);
  }
  function landing(f, t) { return (window.FC_LANDING || {})[f + '-' + t]; }
  function choose(f, t) {
    wantTo = t; pageFrom = f;
    if (search) search.value = label(f) + ' to ' + label(t);
    if (sugg) { sugg.hidden = true; sugg.textContent = ''; }
    if (hint) hint.textContent = 'Now add your ' + label(f) + ' file' + (f === 'jpg' ? 's' : '(s)') + ' below. They will be converted to ' + label(t) + '.';
    items.forEach(function (it) { if (it.sel && it.info.targets.indexOf(t) >= 0) { it.sel.value = t; it.outs = null; paint(it); } });
    refresh();
    drop.focus();
  }
  function setAccept(f) {
    var exts = [f].concat(Object.keys(aliasesFor(f)));
    input.setAttribute('accept', exts.map(function (e) { return '.' + e; }).join(',') + (f === 'tgz' ? ',.tar.gz' : f === 'tbz2' ? ',.tar.bz2' : f === 'txz' ? ',.tar.xz' : ''));
  }
  function aliasesFor(f) { var o = {}; ({ jpg: ['jpeg', 'jfif'], tiff: ['tif'], heic: ['heif'], md: ['markdown'], html: ['htm'], yaml: ['yml'], mpeg: ['mpg'] }[f] || []).forEach(function (a) { o[a] = 1; }); return o; }
  if (search) {
    var active = -1;
    var showSugg = function () {
      var r = findRoutes(search.value);
      sugg.textContent = ''; active = -1;
      if (!search.value.trim()) { sugg.hidden = true; search.setAttribute('aria-expanded', 'false'); return; }
      if (!r.length) { var li0 = el('li', 'fc-sugg-none', 'No matching conversion. Try "Word to PDF", "MP4 to MP3" or "HEIC to JPG".'); sugg.appendChild(li0); sugg.hidden = false; return; }
      r.forEach(function (p, i) {
        var li = el('li'), b = el('button', null, label(p[0]) + ' to ' + label(p[1]));
        b.type = 'button'; b.id = 'fc-sugg-' + i; b.setAttribute('role', 'option');
        b.addEventListener('click', function () { var url = landing(p[0], p[1]); if (url && !items.length && !pageFrom) location.href = url; else choose(p[0], p[1]); });
        li.appendChild(b); sugg.appendChild(li);
      });
      sugg.hidden = false; search.setAttribute('aria-expanded', 'true');
    };
    search.addEventListener('input', showSugg);
    search.addEventListener('keydown', function (e) {
      var bs = sugg.querySelectorAll('button');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!bs.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length;
        bs[active].focus();
      } else if (e.key === 'Enter') { e.preventDefault(); if (bs.length) bs[0].click(); }
      else if (e.key === 'Escape') { sugg.hidden = true; }
    });
    sugg.addEventListener('keydown', function (e) {
      var bs = Array.prototype.slice.call(sugg.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) search.focus(); else bs[i - 1].focus(); }
      else if (e.key === 'Escape') { sugg.hidden = true; search.focus(); }
    });
    document.addEventListener('click', function (e) { if (!sugg.contains(e.target) && e.target !== search) sugg.hidden = true; });
  }

  // ------------------------------------------------------------------ category filter for the popular list and directory
  Array.prototype.forEach.call(document.querySelectorAll('[data-fc-cat]'), function (b) {
    b.addEventListener('click', function () {
      var c = b.getAttribute('data-fc-cat');
      Array.prototype.forEach.call(document.querySelectorAll('[data-fc-cat]'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      Array.prototype.forEach.call(document.querySelectorAll('[data-cat]'), function (x) { x.hidden = c !== 'all' && x.getAttribute('data-cat') !== c; });
    });
  });

  // ------------------------------------------------------------------ files
  function defaultTarget(info) {
    if (wantTo && info.targets.indexOf(wantTo) >= 0) return wantTo;
    var v = allSel.value;
    if (v && info.targets.indexOf(v) >= 0) return v;
    return info.targets[0];
  }
  function addFiles(files) {
    err.textContent = '';
    var bad = [];
    var adds = Array.prototype.map.call(files, function (f) {
      if (!f.size) { bad.push(f.name + ' is empty.'); return null; }
      var it = { id: ++uid, file: f, info: { ext: FC.extOf(f.name), targets: [] }, outs: null, error: '', pending: true };
      items.push(it); render(it);
      return FC.detect(f).then(function (info) {
        it.info = info; it.error = info.error || ''; it.pending = false;
        it.li.remove(); render(it, true);
      }, function (e) { it.error = 'This file could not be read.'; it.pending = false; paint(it); });
    });
    if (bad.length) err.textContent = bad.join(' ');
    combined = null;
    refresh();
    return Promise.all(adds).then(refresh);
  }
  function render(it, replace) {
    var li = el('li', 'imc-item fc-item');
    li.dataset.id = it.id;
    var thumb = el('div', 'imc-thumb fc-thumb');
    if (!it.pending && !it.error && VIEWABLE[it.info.ext]) {
      var img = new Image(); img.alt = ''; img.loading = 'lazy'; img.src = it.thumbUrl || (it.thumbUrl = URL.createObjectURL(it.file)); thumb.appendChild(img);
    } else thumb.appendChild(el('span', 'fc-ext', (it.info.ext || '?').toUpperCase().slice(0, 4)));
    var body = el('div', 'imc-body');
    body.appendChild(el('p', 'imc-name', it.file.name));
    body.appendChild(el('p', 'imc-meta', size(it.file.size) + (FC.FORMATS[it.info.ext] && !it.pending ? ' · ' + label(it.info.ext) : '')));
    it.sel = null;
    if (!it.error && !it.pending) {
      var row = el('label', 'fc-to');
      row.appendChild(el('span', null, 'Convert to'));
      var sel = el('select');
      sel.setAttribute('aria-label', 'Convert ' + it.file.name + ' to');
      var groups = {};
      it.info.targets.forEach(function (t) {
        var c = FC.SPECIAL[t] ? 'tools' : catOf(t), g = groups[c];
        if (!g) { g = groups[c] = el('optgroup'); g.label = c === 'tools' ? 'Tools' : (FC.CATEGORIES.filter(function (x) { return x[0] === c; })[0] || [c, c])[1]; sel.appendChild(g); }
        var o = el('option', null, label(t)); o.value = t; g.appendChild(o);
      });
      sel.value = defaultTarget(it.info);
      sel.addEventListener('change', function () { it.outs = null; it.error = ''; combined = null; paint(it); refresh(); });
      row.appendChild(sel); body.appendChild(row);
      it.sel = sel;
    }
    it.pw = el('div', 'fc-pw'); it.pw.hidden = true;
    var pwl = el('label', null, 'Password');
    var pwi = el('input'); pwi.type = 'password'; pwi.autocomplete = 'off'; pwi.setAttribute('aria-label', 'Password for ' + it.file.name);
    pwl.appendChild(pwi); it.pw.appendChild(pwl); it.pwInput = pwi;
    var pwb = el('button', 'btn btn-ghost', 'Unlock and convert'); pwb.type = 'button';
    pwb.addEventListener('click', function () { it.password = pwi.value; it.error = ''; startAll([it]); });
    pwi.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); pwb.click(); } });
    it.pw.appendChild(pwb); body.appendChild(it.pw);
    it.st = el('p', 'imc-st'); body.appendChild(it.st);
    it.bar = el('div', 'imc-bar'); it.bar.appendChild(el('span')); it.bar.hidden = true; body.appendChild(it.bar);
    it.acts = el('div', 'imc-acts');
    var rm = el('button', 'imc-rm', '×'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + it.file.name);
    rm.addEventListener('click', function () { if (it.running) return; remove(it); });
    li.appendChild(thumb); li.appendChild(body); li.appendChild(it.acts); li.appendChild(rm);
    it.li = li;
    var next = items[items.indexOf(it) + 1];
    if (replace && next && next.li && next.li.parentNode === list) list.insertBefore(li, next.li); else list.appendChild(li);
    paint(it);
  }
  function setBar(it, p) {
    it.bar.hidden = false;
    var s = it.bar.firstChild;
    if (p == null) { it.bar.classList.add('is-indeterminate'); s.style.width = '40%'; }
    else { it.bar.classList.remove('is-indeterminate'); s.style.width = Math.round(Math.max(2, Math.min(100, p * 100))) + '%'; }
  }
  function paint(it) {
    it.st.className = 'imc-st';
    it.acts.textContent = '';
    it.li.classList.toggle('is-error', !!it.error);
    it.li.classList.toggle('is-done', !!it.outs);
    it.pw.hidden = !it.needPassword;
    if (it.pending) { it.st.textContent = 'Checking the file…'; return; }
    if (it.running) { it.st.textContent = it.stage || 'Converting…'; return; }
    it.bar.hidden = true;
    if (it.error) { it.st.textContent = it.error; it.st.classList.add('bad'); return; }
    if (!it.outs) { it.st.textContent = 'Ready to convert to ' + label(it.sel.value) + (it.inCombined ? ' (added to the combined PDF)' : ''); return; }
    it.st.classList.add('ok');
    var took = it.ms < 1000 ? it.ms + ' ms' : (it.ms / 1000).toFixed(1) + ' s';
    if (it.inCombined) it.st.textContent = 'Added to ' + it.outs[0].name + ' (one PDF with all your images)';
    else if (it.target === 'extract') it.st.textContent = 'Extracted ' + it.outs.length + ' file' + (it.outs.length > 1 ? 's' : '') + ' in ' + took;
    else it.st.textContent = 'Converted to ' + label(it.target) + ' in ' + took + (it.outs.length > 1 ? ' · ' + it.outs.length + ' files' : '');
    var notes = it.outs.map(function (o) { return o.note; }).filter(Boolean);
    if (it.info.note && notes.join(' ').indexOf(it.info.note) < 0) notes.unshift(it.info.note);
    if (it.inCombined) notes = [];
    if (notes.length) { it.st.appendChild(document.createElement('br')); it.st.appendChild(el('span', 'fc-note', notes.join(' '))); }
    if (it.outs.length === 1) {
      var o = it.outs[0]; if (!o.url) o.url = URL.createObjectURL(o.blob);
      var a = el('a', 'btn btn-primary', 'Download (' + size(o.blob.size) + ')'); a.href = o.url; a.download = o.name.split('/').pop();
      it.acts.appendChild(a);
    } else {
      var b = el('button', 'btn btn-primary', 'Download ' + it.outs.length + ' files (ZIP)'); b.type = 'button';
      b.addEventListener('click', function () { downloadZip(it.outs, FC.baseName(it.file.name) + (it.target === 'extract' ? '' : '-' + it.target)); });
      it.acts.appendChild(b);
    }
  }
  function remove(it) {
    items = items.filter(function (x) { return x !== it; });
    if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    (it.outs || []).forEach(function (o) { if (o.url) URL.revokeObjectURL(o.url); });
    it.li.remove();
    combined = null;
    refresh(); paintDownloads();
  }
  function valid() { return items.filter(function (i) { return !i.error && !i.pending; }); }
  function combineOn() { var c = $('o-combine'); return c && c.checked; }
  function pdfImages() { return valid().filter(function (i) { return i.info.cat === 'image' && i.sel && i.sel.value === 'pdf'; }); }

  function refresh() {
    results.hidden = !items.length;
    var v = valid(), todo = v.filter(function (i) { return !i.outs; });
    go.disabled = busy || !todo.length;
    go.textContent = todo.length > 1 ? 'Convert ' + todo.length + ' files' : 'Convert file';
    stopBtn.hidden = !busy;
    var outs = allOutputs().length;
    zipBtn.disabled = busy || outs < 1;
    // "Convert all to": formats that at least two files (or the only file) can become
    var count = {}, cur = allSel.value;
    v.forEach(function (i) { i.info.targets.forEach(function (t) { count[t] = (count[t] || 0) + 1; }); });
    allSel.textContent = '';
    var o0 = el('option', null, 'Choose per file'); o0.value = ''; allSel.appendChild(o0);
    Object.keys(count).sort(function (a, b) { return count[b] - count[a] || label(a).localeCompare(label(b)); }).forEach(function (t) {
      var o = el('option', null, label(t) + (v.length > 1 ? ' (' + count[t] + ' of ' + v.length + ' files)' : '')); o.value = t; allSel.appendChild(o);
    });
    allSel.value = count[cur] ? cur : '';
    allSel.disabled = busy || !v.length;
    // Options that matter for the chosen targets
    var cats = {};
    v.forEach(function (i) { var t = i.sel && i.sel.value; cats[i.info.cat] = 1; if (t) { cats['to-' + (FC.SPECIAL[t] ? 'special' : catOf(t))] = 1; if (i.info.ext === 'pdf' && /png|jpg|pptx/.test(t)) cats.pdfimg = 1; } });
    Array.prototype.forEach.call(document.querySelectorAll('[data-opts]'), function (f) {
      f.hidden = !f.getAttribute('data-opts').split(' ').some(function (k) { return cats[k]; });
    });
    var cb = $('fc-combine-box'); if (cb) cb.hidden = pdfImages().length < 2;
    var errs = items.filter(function (i) { return i.error; }).length, done = v.filter(function (i) { return i.outs; }).length;
    summary.textContent = items.length + ' file' + (items.length > 1 ? 's' : '') + (done ? ' · ' + done + ' converted' : '') + (errs ? ' · ' + errs + ' cannot be converted' : '');
    var dlTitle = $('fc-dl-title'); if (dlTitle) dlTitle.textContent = outs ? 'Downloads (' + outs + ' file' + (outs > 1 ? 's' : '') + ')' : 'Downloads';
  }
  allSel.addEventListener('change', function () {
    var t = allSel.value; if (!t) return;
    wantTo = t;
    valid().forEach(function (i) { if (i.info.targets.indexOf(t) >= 0 && i.sel.value !== t) { i.sel.value = t; i.outs = null; paint(i); } });
    combined = null; refresh();
  });

  function opts(it) {
    var g = function (id) { var e = $(id); return e ? e.value : ''; };
    return {
      quality: +g('o-quality') || 90, page: g('o-page') || 'a4', rotate: +g('o-rotate') || 0, maxSide: +g('o-maxside') || 0, dpi: +g('o-dpi') || 150,
      audioBitrate: +g('o-abr') || 0, sampleRate: +g('o-sr') || 0, channels: +g('o-ch') || 0,
      resolution: +g('o-res') || 0, fps: +g('o-fps') || 0, videoQuality: g('o-vq') || 'medium', trimStart: +g('o-trim-start') || 0, trimEnd: +g('o-trim-end') || 0,
      password: it.password || '',
      onProgress: function (p) { setBar(it, p); }
    };
  }

  function convertOne(it) {
    var t0 = performance.now(), target = it.sel.value;
    it.running = true; it.error = ''; it.needPassword = false; it.outs = null;
    var engine = FC.engineOf(it.info.ext, target);
    it.stage = engine === 'core' ? 'Converting…' : 'Loading the converter… (first time only)';
    setBar(it, null); paint(it);
    var o = opts(it), loaded = false;
    var userProgress = o.onProgress;
    o.onProgress = function (p) { if (!loaded) { loaded = true; it.stage = 'Converting…'; paint(it); } userProgress(p); };
    var timer = setTimeout(function () { if (!loaded) { it.stage = 'Converting…'; paint(it); } }, 1500);
    return FC.convert(it.file, target, o).then(function (outs) {
      clearTimeout(timer);
      if (!outs || !outs.length) throw new Error('The conversion produced no file.');
      outs.forEach(function (x) { if (!x.blob || !x.blob.size) throw new Error('The conversion produced an empty file.'); });
      it.outs = outs; it.target = target; it.ms = Math.round(performance.now() - t0);
      track(it.info.ext, target, true, it.ms, it.file.size);
      remember(it.info.ext, target);
      document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: String(it.info.ext).toUpperCase() + ' to ' + String(target).toUpperCase() } }));
    }, function (e) {
      clearTimeout(timer);
      it.error = stopped ? 'Stopped.' : (e && e.message) || 'The conversion failed.';
      it.needPassword = !!(e && e.needPassword) || /password/i.test(it.error) && /Enter the password|not correct/.test(it.error);
      if (!stopped) track(it.info.ext, target, false, performance.now() - t0, it.file.size, it.error);
    }).then(function () { it.running = false; paint(it); refresh(); paintDownloads(); });
  }

  function startAll(only) {
    if (busy) return;
    var v = only || valid().filter(function (i) { return !i.outs; });
    if (!v.length) return;
    busy = true; stopped = false; err.textContent = '';
    var imgs = !only && combineOn() && pdfImages().length > 1 ? pdfImages().filter(function (i) { return !i.outs; }) : [];
    var rest = v.filter(function (i) { return imgs.indexOf(i) < 0; });
    status.textContent = 'Converting ' + v.length + ' file' + (v.length > 1 ? 's' : '') + '…';
    refresh();
    var chain = Promise.resolve();
    if (imgs.length) {
      chain = chain.then(function () {
        imgs.forEach(function (i) { i.running = true; i.stage = 'Adding to the combined PDF…'; setBar(i, null); paint(i); });
        return FC.combinePdf(imgs.map(function (i) { return i.file; }), opts({})).then(function (o) {
          combined = o;
          imgs.forEach(function (i) { i.running = false; i.inCombined = true; i.outs = [o]; i.target = 'pdf'; i.ms = 0; paint(i); });
          remember('jpg', 'pdf');
        }, function (e) { imgs.forEach(function (i) { i.running = false; i.error = e.message; paint(i); }); });
      });
    }
    rest.forEach(function (it) { chain = chain.then(function () { if (!stopped && items.indexOf(it) >= 0) return convertOne(it); }); });
    chain.then(function () {
      busy = false;
      var ok = v.filter(function (i) { return i.outs; }).length;
      status.textContent = stopped ? 'Stopped.' : ok === v.length ? 'Done. ' + ok + ' file' + (ok > 1 ? 's' : '') + ' converted.' : ok + ' of ' + v.length + ' files converted. See the messages above.';
      refresh(); paintDownloads();
    });
  }

  function allOutputs() {
    var outs = [];
    items.forEach(function (i) { (i.outs || []).forEach(function (o) { if (outs.indexOf(o) < 0) outs.push(o); }); });
    return outs;
  }
  function paintDownloads() {
    if (!dlList) return;
    var outs = allOutputs();
    dlBox.hidden = !outs.length;
    dlList.textContent = '';
    outs.forEach(function (o) {
      if (!o.url) o.url = URL.createObjectURL(o.blob);
      var li = el('li'), a = el('a', null, o.name); a.href = o.url; a.download = o.name.split('/').pop();
      li.appendChild(a); li.appendChild(el('span', 'fc-dl-size', size(o.blob.size)));
      dlList.appendChild(li);
    });
    refresh();
  }
  function uniqueNames(outs) {
    var seen = {};
    return outs.map(function (o) {
      var n = o.name.replace(/^\/+/, ''), k = 2, base = n;
      while (seen[n.toLowerCase()]) n = base.replace(/(\.[^.\/]+)?$/, ' (' + (k++) + ')$1');
      seen[n.toLowerCase()] = 1;
      return { path: n, blob: o.blob };
    });
  }
  function downloadZip(outs, name, format) {
    format = format || 'zip';
    status.textContent = 'Preparing the download…';
    var named = uniqueNames(outs);
    Promise.all(named.map(function (o) { return o.blob.arrayBuffer().then(function (b) { return { path: o.path, data: new Uint8Array(b) }; }); })).then(function (files) {
      if (format === 'zip') {
        var z = {};
        files.forEach(function (f) { z[f.path] = [f.data, { level: /\.(jpe?g|png|gif|webp|avif|mp[34]|m4a|webm|mkv|mov|zip|7z|gz|docx|xlsx|pptx|odt|ods|epub|woff2?)$/i.test(f.path) ? 0 : 6 }]; });
        return { name: name + '.zip', blob: new Blob([window.fflate.zipSync(z)], { type: 'application/zip' }) };
      }
      return FC.loadScript('assets/js/fc-archive.js').then(function () { return FC.engines.archive.pack(files, format, name); });
    }).then(function (o) {
      var a = el('a'); a.href = URL.createObjectURL(o.blob); a.download = o.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      status.textContent = 'Downloaded ' + o.name + ' (' + size(o.blob.size) + ').';
    }, function (e) { status.textContent = 'The download could not be prepared: ' + e.message; });
  }

  // ------------------------------------------------------------------ wiring
  $('fc-browse').addEventListener('click', function () { input.click(); });
  input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
  drop.addEventListener('click', function (e) { if (e.target === drop || e.target.tagName === 'P' || e.target.tagName === 'SVG' || e.target.tagName === 'svg') input.click(); });
  drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove('is-over'); }); });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
  document.addEventListener('paste', function (e) { if (e.clipboardData && e.clipboardData.files.length && !/input|textarea/i.test(document.activeElement.tagName)) addFiles(e.clipboardData.files); });
  go.addEventListener('click', function () { startAll(); });
  stopBtn.addEventListener('click', function () {
    stopped = true; status.textContent = 'Stopping…';
    if (FC.engines.media) FC.engines.media.cancel();
  });
  zipBtn.addEventListener('click', function () { var outs = allOutputs(); if (outs.length) downloadZip(outs, 'converted-files', packSel ? packSel.value : 'zip'); });
  $('fc-clear').addEventListener('click', function () {
    if (busy) return;
    items.slice().forEach(remove);
    combined = null; status.textContent = ''; err.textContent = '';
  });
  Array.prototype.forEach.call(document.querySelectorAll('#fc-opts select, #fc-opts input'), function (x) {
    x.addEventListener('change', function () {
      if (x.id === 'o-quality') $('o-quality-val').textContent = x.value + '%';
      // New settings make earlier results out of date.
      if (busy) return;
      items.forEach(function (i) { if (i.outs) { i.outs = null; i.inCombined = false; paint(i); } });
      combined = null; refresh(); paintDownloads();
    });
    if (x.id === 'o-quality') x.addEventListener('input', function () { $('o-quality-val').textContent = x.value + '%'; });
  });
  paintRecent();
  refresh();

  // Warm up the engine a landing page needs while the visitor picks a file.
  if (pageFrom && pageTo) {
    var eng = FC.engineOf(pageFrom, pageTo);
    var warm = function () { if (eng !== 'core') FC.loadScript('assets/js/fc-' + eng + '.js').catch(function () {}); };
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 4000 }); else setTimeout(warm, 2000);
  }
  window.FCUI = { addFiles: addFiles, startAll: startAll, items: function () { return items; } };
})();

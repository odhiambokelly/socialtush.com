/* SocialTush File Converter page. Conversion code lives in fc-core.js. */
(function () {
  'use strict';
  var FC = window.FC, $ = function (id) { return document.getElementById(id); };
  var MAX = 100 * 1024 * 1024;
  var drop = $('fc-drop'), input = $('fc-file'), list = $('fc-list'), results = $('fc-results'), err = $('fc-err');
  var go = $('fc-go'), zipBtn = $('fc-zip'), allSel = $('fc-all'), status = $('fc-status'), summary = $('fc-summary');
  var quality = $('fc-quality'), qVal = $('fc-quality-val'), page = $('fc-page'), combine = $('fc-combine');
  var items = [], busy = false, uid = 0, combined = null;

  // Preselect a target from the URL, e.g. file-converter.html?to=pdf
  var wantTo = (new URLSearchParams(location.search).get('to') || '').toLowerCase();

  function size(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function label(ext) { return FC.FORMATS[ext] ? FC.FORMATS[ext].label : ext.toUpperCase(); }

  function defaultTarget(info) {
    if (wantTo && info.targets.indexOf(wantTo) >= 0) return wantTo;
    var v = allSel.value;
    if (v && info.targets.indexOf(v) >= 0) return v;
    return info.targets[0];
  }

  function addFiles(files) {
    err.textContent = '';
    var bad = [];
    Array.prototype.forEach.call(files, function (f) {
      if (f.size > MAX) { bad.push(f.name + ' is larger than 100 MB.'); return; }
      if (!f.size) { bad.push(f.name + ' is empty.'); return; }
      var info = FC.detect(f);
      var it = { id: ++uid, file: f, info: info, outs: null, error: info.error || '' };
      items.push(it);
      render(it);
    });
    if (bad.length) err.textContent = bad.join(' ');
    combined = null;
    refresh();
  }

  function render(it) {
    var li = el('li', 'imc-item fc-item' + (it.error ? ' is-error' : ''));
    li.dataset.id = it.id;
    var thumb = el('div', 'imc-thumb fc-thumb');
    if (it.info.kind === 'image' && it.info.ext !== 'avif') {
      var img = new Image(); img.alt = ''; img.src = URL.createObjectURL(it.file); it.thumbUrl = img.src; thumb.appendChild(img);
    } else thumb.appendChild(el('span', 'fc-ext', (it.info.ext || '?').toUpperCase().slice(0, 4)));
    var body = el('div', 'imc-body');
    body.appendChild(el('p', 'imc-name', it.file.name));
    body.appendChild(el('p', 'imc-meta', size(it.file.size) + (it.info.ext && FC.FORMATS[it.info.ext] ? ' · ' + label(it.info.ext) : '')));
    if (!it.error) {
      var row = el('label', 'fc-to');
      row.appendChild(el('span', null, 'Convert to'));
      var sel = el('select');
      sel.setAttribute('aria-label', 'Convert ' + it.file.name + ' to');
      it.info.targets.forEach(function (t) { var o = el('option', null, label(t)); o.value = t; sel.appendChild(o); });
      sel.value = defaultTarget(it.info);
      sel.addEventListener('change', function () { it.outs = null; combined = null; paint(it); refresh(); });
      row.appendChild(sel);
      body.appendChild(row);
      it.sel = sel;
    }
    it.st = el('p', 'imc-st');
    body.appendChild(it.st);
    it.bar = el('div', 'imc-bar'); it.bar.appendChild(el('span')); it.bar.hidden = true;
    body.appendChild(it.bar);
    it.acts = el('div', 'imc-acts');
    var rm = el('button', 'imc-rm', '×'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + it.file.name);
    rm.addEventListener('click', function () { if (busy) return; remove(it); });
    li.appendChild(thumb); li.appendChild(body); li.appendChild(it.acts); li.appendChild(rm);
    it.li = li;
    list.appendChild(li);
    paint(it);
  }

  function paint(it) {
    it.st.className = 'imc-st';
    it.acts.textContent = '';
    if (it.error) { it.st.textContent = it.error; it.st.classList.add('bad'); it.li.classList.add('is-error'); return; }
    it.li.classList.remove('is-error');
    it.li.classList.toggle('is-done', !!it.outs);
    if (!it.outs) { it.st.textContent = 'Ready to convert to ' + label(it.sel.value); return; }
    it.st.classList.add('ok');
    it.st.textContent = 'Converted to ' + label(it.sel.value) + (it.outs.length > 1 ? ' · ' + it.outs.length + ' files' : '');
    var notes = it.outs.map(function (o) { return o.note; }).filter(Boolean);
    if (notes.length) { var n = el('span', 'fc-note', notes.join(' ')); it.st.appendChild(document.createElement('br')); it.st.appendChild(n); }
    it.outs.forEach(function (o) {
      if (!o.url) o.url = URL.createObjectURL(o.blob);
      var a = el('a', 'btn btn-primary', it.outs.length > 1 ? 'Download ' + o.name : 'Download (' + size(o.blob.size) + ')');
      a.href = o.url; a.download = o.name;
      it.acts.appendChild(a);
    });
  }

  function remove(it) {
    items = items.filter(function (x) { return x !== it; });
    if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    (it.outs || []).forEach(function (o) { if (o.url) URL.revokeObjectURL(o.url); });
    it.li.remove();
    combined = null;
    refresh();
  }

  function valid() { return items.filter(function (i) { return !i.error; }); }
  function pdfImages() { return valid().filter(function (i) { return i.info.kind === 'image' && i.sel.value === 'pdf'; }); }

  function refresh() {
    results.hidden = !items.length;
    var v = valid();
    go.disabled = busy || !v.length;
    go.textContent = v.length > 1 ? 'Convert ' + v.length + ' files' : 'Convert file';
    var outs = v.reduce(function (a, i) { return a + (i.outs ? i.outs.length : 0); }, 0) + (combined ? 1 : 0);
    zipBtn.disabled = busy || outs < 2;
    // "Convert all to" lists the formats at least one file can become.
    var seen = {}, cur = allSel.value;
    v.forEach(function (i) { i.info.targets.forEach(function (t) { seen[t] = 1; }); });
    allSel.textContent = '';
    var o0 = el('option', null, 'Choose per file'); o0.value = ''; allSel.appendChild(o0);
    ['pdf', 'jpg', 'png', 'webp', 'ico', 'bmp', 'docx', 'html', 'txt', 'md', 'xlsx', 'csv', 'json', 'xml', 'tsv'].forEach(function (t) {
      if (seen[t]) { var o = el('option', null, label(t)); o.value = t; allSel.appendChild(o); }
    });
    allSel.value = seen[cur] ? cur : '';
    allSel.disabled = !v.length;
    var img = v.filter(function (i) { return i.info.kind === 'image'; });
    $('fc-img-opts').hidden = !img.length;
    $('fc-combine-box').hidden = pdfImages().length < 2;
    var done = v.filter(function (i) { return i.outs || (combined && i.inCombined); }).length;
    summary.textContent = items.length ? items.length + ' file' + (items.length > 1 ? 's' : '') + (done ? ' · ' + done + ' converted' : '') : '';
  }

  allSel.addEventListener('change', function () {
    var t = allSel.value;
    if (!t) return;
    var skipped = 0;
    valid().forEach(function (i) {
      if (i.info.targets.indexOf(t) >= 0) { if (i.sel.value !== t) { i.sel.value = t; i.outs = null; paint(i); } }
      else skipped++;
    });
    combined = null;
    status.textContent = skipped ? skipped + ' file' + (skipped > 1 ? 's' : '') + ' cannot become ' + label(t) + ' and kept their own choice.' : '';
    refresh();
  });
  quality.addEventListener('input', function () { qVal.textContent = quality.value + '%'; });
  [quality, page, combine].forEach(function (c) { c.addEventListener('change', function () { valid().forEach(function (i) { if (i.info.kind === 'image' && i.outs) { i.outs = null; paint(i); } }); combined = null; refresh(); }); });

  function run() {
    if (busy) return;
    var todo = valid();
    if (!todo.length) return;
    busy = true; refresh();
    status.textContent = '';
    var opts = { quality: +quality.value, page: page.value };
    var merge = combine.checked && pdfImages().length > 1;
    var mergeList = merge ? pdfImages() : [];
    var okCount = 0, failCount = 0;
    var chain = todo.reduce(function (p, it) {
      return p.then(function () {
        if (mergeList.indexOf(it) >= 0) return;
        it.li.classList.add('is-working'); it.bar.hidden = false;
        it.st.className = 'imc-st'; it.st.textContent = 'Converting…';
        return FC.convert(it.file, it.sel.value, opts).then(function (outs) {
          (it.outs || []).forEach(function (o) { if (o.url) URL.revokeObjectURL(o.url); });
          it.outs = outs; it.runError = ''; okCount++;
        }, function (e) {
          it.outs = null; failCount++;
          it.st.className = 'imc-st bad'; it.st.textContent = e && e.message ? e.message : 'The file could not be converted.';
          it.runError = it.st.textContent;
        }).then(function () {
          it.li.classList.remove('is-working'); it.bar.hidden = true;
          if (!it.runError) paint(it);
          return new Promise(function (r) { setTimeout(r, 0); });
        });
      });
    }, Promise.resolve());
    if (merge) chain = chain.then(function () {
      mergeList.forEach(function (it) { it.st.className = 'imc-st'; it.st.textContent = 'Adding to the combined PDF…'; it.outs = null; it.acts.textContent = ''; });
      return FC.combinePdf(mergeList.map(function (i) { return i.file; }), opts).then(function (o) {
        if (combined && combined.url) URL.revokeObjectURL(combined.url);
        combined = o; o.url = URL.createObjectURL(o.blob); okCount++;
        valid().forEach(function (it) { it.inCombined = mergeList.indexOf(it) >= 0; });
        mergeList.forEach(function (it) { it.st.className = 'imc-st ok'; it.st.textContent = 'Included in the combined PDF below'; });
      }, function (e) { failCount++; status.textContent = e.message; });
    });
    chain.then(function () {
      busy = false;
      var box = $('fc-combined');
      box.hidden = !combined;
      if (combined) {
        $('fc-combined-meta').textContent = combined.note + ' · ' + size(combined.blob.size);
        var a = $('fc-combined-dl'); a.href = combined.url; a.download = combined.name;
      }
      if (!status.textContent) status.textContent = failCount ? okCount + ' converted, ' + failCount + ' failed.' : 'Done. ' + okCount + (okCount === 1 ? ' file' : ' files') + ' converted.';
      refresh();
    });
  }

  function zipAll() {
    var files = {}, used = {};
    function add(o) {
      return o.blob.arrayBuffer().then(function (b) {
        var n = o.name, base = n.replace(/(\.[^.]+)$/, ''), ext = (/(\.[^.]+)$/.exec(n) || [''])[0], k = 2;
        while (used[n.toLowerCase()]) n = base + ' (' + k++ + ')' + ext;
        used[n.toLowerCase()] = 1;
        files[n] = [new Uint8Array(b), { level: /\.(jpg|png|webp|docx|xlsx|pdf)$/i.test(n) ? 0 : 6 }];
      });
    }
    var outs = [];
    valid().forEach(function (i) { (i.outs || []).forEach(function (o) { outs.push(o); }); });
    if (combined) outs.push(combined);
    zipBtn.disabled = true;
    Promise.all(outs.map(add)).then(function () {
      var z = window.fflate.zipSync(files);
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([z], { type: 'application/zip' }));
      a.download = 'converted-files.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
      refresh();
    });
  }

  go.addEventListener('click', run);
  zipBtn.addEventListener('click', zipAll);
  $('fc-clear').addEventListener('click', function () { if (busy) return; items.slice().forEach(remove); $('fc-combined').hidden = true; status.textContent = ''; err.textContent = ''; });
  $('fc-browse').addEventListener('click', function (e) { e.stopPropagation(); input.click(); });
  drop.addEventListener('click', function () { input.click(); });
  drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('is-over'); }); });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
  // Dropping a file anywhere else on the page should not navigate away from it.
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('drop', function (e) { e.preventDefault(); });
  refresh();
})();

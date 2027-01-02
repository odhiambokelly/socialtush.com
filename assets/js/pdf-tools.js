/* SocialTush PDF Tools: merge, split, organise (rotate / reorder / delete) and compress PDFs.
 * Uses pdf-lib (MIT) to write PDFs and PDF.js (Apache-2.0) to draw page previews. Files never leave this device. */
(function () {
  'use strict';
  var $ = TL.$;
  var abs = function (p) { return new URL(p, document.baseURI).href; };
  function PDFLib() { return TL.loadScript('assets/vendor/pdflib/pdf-lib-1.17.1.min.js', 'PDFLib'); }
  function fflate() { return TL.loadScript('assets/vendor/fflate-0.8.2.js', 'fflate'); }
  var pdfjsP = null;
  function pdfjs() {
    if (!pdfjsP) pdfjsP = import(abs('assets/vendor/pdfjs/pdf.min.mjs')).then(function (m) { m.GlobalWorkerOptions.workerSrc = abs('assets/vendor/pdfjs/pdf.worker.min.mjs'); return m; },
      function () { pdfjsP = null; throw new Error('The PDF viewer could not be downloaded. Check your connection and try again.'); });
    return pdfjsP;
  }
  function bytesOf(f) { return f.arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function isPdf(f) { return /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name); }
  function isImg(f) { return /^image\/(jpeg|png)$/i.test(f.type) || /\.(jpe?g|png)$/i.test(f.name); }
  function base(n) { return (n || 'document').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '-').slice(0, 60) || 'document'; }
  function loadDoc(L, bytes) {
    return L.PDFDocument.load(bytes, { ignoreEncryption: false }).catch(function (e) {
      if (/encrypt/i.test(String(e && e.message))) throw new Error('This PDF is password-protected. Remove the password first, then try again.');
      throw new Error('This file is damaged or is not a valid PDF.');
    });
  }
  function savePdf(doc) { return doc.save({ useObjectStreams: true }); }
  function pdfBlob(bytes) { return new Blob([bytes], { type: 'application/pdf' }); }
  function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = on ? 'Working…' : label; }

  // ---------------------------------------------------------------- tabs
  TL.tabs($('pt-tabs'), function (t) { document.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = p.dataset.pane !== t; }); });

  // ---------------------------------------------------------------- MERGE
  var mFiles = [], mList = $('pt-mlist'), mSt = $('pt-mstatus');
  function renderMerge() {
    mList.innerHTML = mFiles.map(function (f, i) {
      return '<li class="pt-item"><span class="pt-ic">' + (isPdf(f) ? 'PDF' : 'IMG') + '</span><span class="pt-name">' + f.name.replace(/[<>&]/g, '') + ' <small>' + TL.bytes(f.size) + '</small></span>' +
        '<button type="button" class="btn btn-ghost tl-copy" data-up="' + i + '" aria-label="Move up"' + (i ? '' : ' disabled') + '>↑</button>' +
        '<button type="button" class="btn btn-ghost tl-copy" data-down="' + i + '" aria-label="Move down"' + (i < mFiles.length - 1 ? '' : ' disabled') + '>↓</button>' +
        '<button type="button" class="btn btn-ghost tl-copy" data-rm="' + i + '" aria-label="Remove">✕</button></li>';
    }).join('');
    $('pt-merge').disabled = mFiles.length < 1;
    TL.say(mSt, mFiles.length ? mFiles.length + ' file' + (mFiles.length > 1 ? 's' : '') + ' ready. Use ↑ ↓ to set the order.' : '');
  }
  mList.addEventListener('click', function (e) {
    var d = e.target.dataset, t;
    if (d.up) { t = +d.up; mFiles.splice(t - 1, 0, mFiles.splice(t, 1)[0]); }
    else if (d.down) { t = +d.down; mFiles.splice(t + 1, 0, mFiles.splice(t, 1)[0]); }
    else if (d.rm) mFiles.splice(+d.rm, 1); else return;
    renderMerge();
  });
  TL.dropzone($('pt-mdrop'), $('pt-mfile'), function (files) {
    var bad = files.filter(function (f) { return !isPdf(f) && !isImg(f); });
    mFiles = mFiles.concat(files.filter(function (f) { return isPdf(f) || isImg(f); }));
    renderMerge();
    if (bad.length) TL.say(mSt, bad.length + ' file(s) skipped: only PDF, JPG and PNG can be merged.', 'bad');
  });
  $('pt-mclear').addEventListener('click', function () { mFiles = []; renderMerge(); });
  $('pt-merge').addEventListener('click', function () {
    var btn = this; busy(btn, true, 'Merge PDFs');
    PDFLib().then(function (L) {
      return L.PDFDocument.create().then(function (out) {
        var chain = Promise.resolve();
        mFiles.forEach(function (f) {
          chain = chain.then(function () { return bytesOf(f); }).then(function (b) {
            if (isPdf(f)) return loadDoc(L, b).then(function (src) { return out.copyPages(src, src.getPageIndices()); }).then(function (pages) { pages.forEach(function (p) { out.addPage(p); }); })
              .catch(function (e) { throw new Error(f.name + ': ' + e.message); });
            var emb = /png$/i.test(f.type) || /\.png$/i.test(f.name) ? out.embedPng(b) : out.embedJpg(b);
            return emb.then(function (im) {
              var A4 = [595.28, 841.89], land = im.width > im.height, pw = land ? A4[1] : A4[0], ph = land ? A4[0] : A4[1], m = 24;
              var s = Math.min((pw - 2 * m) / im.width, (ph - 2 * m) / im.height, 1), w = im.width * s, h = im.height * s;
              out.addPage([pw, ph]).drawImage(im, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
            }, function () { throw new Error(f.name + ' could not be read as an image.'); });
          });
        });
        return chain.then(function () { return savePdf(out).then(function (bytes) { return { bytes: bytes, pages: out.getPageCount() }; }); });
      });
    }).then(function (r) {
      TL.download(pdfBlob(r.bytes), 'merged.pdf'); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'PDFs merged, ' + r.pages + ' pages' } }));
      TL.say(mSt, '✓ Merged into merged.pdf: ' + r.pages + ' pages, ' + TL.bytes(r.bytes.length) + '.', 'ok');
    }).catch(function (e) { TL.say(mSt, e.message, 'bad'); }).then(function () { busy(btn, false, 'Merge PDFs'); });
  });

  // ---------------------------------------------------------------- SPLIT
  var sFile = null, sCount = 0, sSt = $('pt-sstatus');
  TL.dropzone($('pt-sdrop'), $('pt-sfile'), function (files) {
    var f = files[0]; if (!isPdf(f)) return TL.say(sSt, 'Please choose a PDF file.', 'bad');
    PDFLib().then(function (L) { return bytesOf(f).then(function (b) { return loadDoc(L, b); }); }).then(function (doc) {
      sFile = f; sCount = doc.getPageCount();
      $('pt-sinfo').textContent = f.name + ' · ' + sCount + ' page' + (sCount > 1 ? 's' : '') + ' · ' + TL.bytes(f.size);
      $('pt-sopts').hidden = false; TL.say(sSt, '');
    }).catch(function (e) { TL.say(sSt, e.message, 'bad'); });
  });
  function updSplitMode() { var m = document.querySelector('input[name=pt-smode]:checked').value; $('pt-srange-row').hidden = m !== 'range'; $('pt-sn-row').hidden = m !== 'every'; }
  document.querySelectorAll('input[name=pt-smode]').forEach(function (r) { r.addEventListener('change', updSplitMode); });
  /** "1-3, 5, 8-" → [[0,1,2],[4],[7..n-1]] (zero-based groups). */
  function parseRanges(text, n) {
    var groups = [];
    String(text).split(/[,;]+/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (part) {
      var m = part.match(/^(\d*)\s*(?:-|–|to)\s*(\d*)$/i), a, b;
      if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : n; }
      else if (/^\d+$/.test(part)) { a = b = +part; }
      else throw new Error('"' + part + '" is not a page number or range. Use something like 1-3, 5, 8-10.');
      if (a < 1 || b > n || a > b) throw new Error('"' + part + '" is outside this PDF, which has ' + n + ' pages.');
      var g = []; for (var i = a; i <= b; i++) g.push(i - 1); groups.push(g);
    });
    if (!groups.length) throw new Error('Enter the pages to extract, for example 1-3, 5.');
    return groups;
  }
  $('pt-split').addEventListener('click', function () {
    if (!sFile) return TL.say(sSt, 'Choose a PDF first.', 'bad');
    var btn = this, mode = document.querySelector('input[name=pt-smode]:checked').value, groups;
    try {
      if (mode === 'range') groups = parseRanges($('pt-srange').value, sCount);
      else if (mode === 'every') { var n = Math.max(1, parseInt($('pt-sn').value, 10) || 1); groups = []; for (var i = 0; i < sCount; i += n) { var g = []; for (var j = i; j < Math.min(sCount, i + n); j++) g.push(j); groups.push(g); } }
      else { groups = []; for (var k = 0; k < sCount; k++) groups.push([k]); }
    } catch (e) { return TL.say(sSt, e.message, 'bad'); }
    var single = mode === 'range' && $('pt-sone').checked;
    if (single) groups = [[].concat.apply([], groups)];
    busy(btn, true, 'Split PDF');
    Promise.all([PDFLib(), bytesOf(sFile)]).then(function (r) {
      var L = r[0];
      return loadDoc(L, r[1]).then(function (src) {
        return Promise.all(groups.map(function (g) {
          return L.PDFDocument.create().then(function (d) { return d.copyPages(src, g).then(function (ps) { ps.forEach(function (p) { d.addPage(p); }); return savePdf(d); }); });
        }));
      });
    }).then(function (outs) {
      var b = base(sFile.name);
      var label = function (g) { return g.length === 1 ? 'page-' + (g[0] + 1) : 'pages-' + (g[0] + 1) + '-' + (g[g.length - 1] + 1); };
      if (outs.length === 1) { var nm = b + '-' + label(groups[0]) + '.pdf'; TL.download(pdfBlob(outs[0]), nm); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'PDF pages extracted' } })); TL.say(sSt, '✓ Saved ' + nm + ' (' + TL.bytes(outs[0].length) + ').', 'ok'); return; }
      return fflate().then(function (F) {
        var z = {}; outs.forEach(function (o, i) { z[b + '-' + label(groups[i]) + '.pdf'] = o; });
        var zip = F.zipSync(z, { level: 0 });
        TL.download(new Blob([zip], { type: 'application/zip' }), b + '-split.zip'); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'PDF split into ' + outs.length + ' files' } }));
        TL.say(sSt, '✓ Split into ' + outs.length + ' PDFs, saved together in ' + b + '-split.zip (' + TL.bytes(zip.length) + ').', 'ok');
      });
    }).catch(function (e) { TL.say(sSt, e.message, 'bad'); }).then(function () { busy(btn, false, 'Split PDF'); });
  });

  // ---------------------------------------------------------------- ORGANISE (rotate / reorder / delete)
  var oFile = null, oPages = [], oSt = $('pt-ostatus'), grid = $('pt-ogrid');
  TL.dropzone($('pt-odrop'), $('pt-ofile'), function (files) {
    var f = files[0]; if (!isPdf(f)) return TL.say(oSt, 'Please choose a PDF file.', 'bad');
    TL.say(oSt, 'Loading pages…');
    Promise.all([pdfjs(), bytesOf(f)]).then(function (r) {
      return r[0].getDocument({ data: r[1].slice(), isEvalSupported: false }).promise.catch(function (e) {
        throw new Error(/password/i.test(e && e.name || '') ? 'This PDF is password-protected. Remove the password first.' : 'This file is damaged or is not a valid PDF.');
      });
    }).then(function (pdf) {
      oFile = f; oPages = []; grid.innerHTML = '';
      for (var i = 0; i < pdf.numPages; i++) oPages.push({ src: i, rot: 0, cv: null });
      var chain = Promise.resolve();
      oPages.forEach(function (p, i) {
        chain = chain.then(function () { return pdf.getPage(i + 1); }).then(function (pg) {
          var vp = pg.getViewport({ scale: 1 }), s = 150 / Math.max(vp.width, vp.height), v2 = pg.getViewport({ scale: s * (window.devicePixelRatio > 1 ? 2 : 1) });
          var cv = document.createElement('canvas'); cv.width = Math.ceil(v2.width); cv.height = Math.ceil(v2.height);
          p.cv = cv; return pg.render({ canvasContext: cv.getContext('2d'), viewport: v2 }).promise;
        }).then(function () { if (i % 6 === 5 || i === oPages.length - 1) renderGrid(); });
      });
      $('pt-oopts').hidden = false;
      return chain.then(function () { TL.say(oSt, pdf.numPages + ' pages loaded. Rotate, move or delete pages, then click Save PDF.', 'ok'); });
    }).catch(function (e) { TL.say(oSt, e.message, 'bad'); });
  });
  function renderGrid() {
    grid.innerHTML = '';
    oPages.forEach(function (p, i) {
      var li = document.createElement('li'); li.className = 'pt-page';
      var th = document.createElement('div'); th.className = 'pt-thumb';
      if (p.cv) { var c = p.cv; c.style.transform = 'rotate(' + p.rot + 'deg)'; th.appendChild(c); }
      li.appendChild(th);
      var cap = document.createElement('div'); cap.className = 'pt-cap'; cap.textContent = 'Page ' + (p.src + 1) + (p.rot ? ' · ' + p.rot + '°' : ''); li.appendChild(cap);
      var bar = document.createElement('div'); bar.className = 'pt-pbar';
      bar.innerHTML = '<button type="button" data-a="left" data-i="' + i + '" aria-label="Move earlier"' + (i ? '' : ' disabled') + '>←</button>' +
        '<button type="button" data-a="rot" data-i="' + i + '" aria-label="Rotate 90 degrees">⟳</button>' +
        '<button type="button" data-a="del" data-i="' + i + '" aria-label="Delete page">🗑</button>' +
        '<button type="button" data-a="right" data-i="' + i + '" aria-label="Move later"' + (i < oPages.length - 1 ? '' : ' disabled') + '>→</button>';
      li.appendChild(bar); grid.appendChild(li);
    });
    $('pt-ocount').textContent = oPages.length + ' page' + (oPages.length === 1 ? '' : 's') + ' in the new PDF';
  }
  grid.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; var i = +b.dataset.i, a = b.dataset.a;
    if (a === 'rot') oPages[i].rot = (oPages[i].rot + 90) % 360;
    else if (a === 'del') { if (oPages.length === 1) return TL.say(oSt, 'A PDF needs at least one page.', 'bad'); oPages.splice(i, 1); }
    else if (a === 'left' && i) oPages.splice(i - 1, 0, oPages.splice(i, 1)[0]);
    else if (a === 'right' && i < oPages.length - 1) oPages.splice(i + 1, 0, oPages.splice(i, 1)[0]);
    renderGrid();
  });
  $('pt-orotall').addEventListener('click', function () { oPages.forEach(function (p) { p.rot = (p.rot + 90) % 360; }); renderGrid(); });
  $('pt-oreverse').addEventListener('click', function () { oPages.reverse(); renderGrid(); });
  $('pt-osave').addEventListener('click', function () {
    if (!oFile) return TL.say(oSt, 'Choose a PDF first.', 'bad');
    var btn = this; busy(btn, true, 'Save PDF');
    Promise.all([PDFLib(), bytesOf(oFile)]).then(function (r) {
      var L = r[0];
      return loadDoc(L, r[1]).then(function (src) {
        return L.PDFDocument.create().then(function (out) {
          return out.copyPages(src, oPages.map(function (p) { return p.src; })).then(function (ps) {
            ps.forEach(function (pg, i) { var cur = pg.getRotation().angle || 0; pg.setRotation(L.degrees((cur + oPages[i].rot) % 360)); out.addPage(pg); });
            return savePdf(out);
          });
        });
      });
    }).then(function (bytes) {
      var nm = base(oFile.name) + '-organised.pdf'; TL.download(pdfBlob(bytes), nm); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'PDF pages organised' } }));
      TL.say(oSt, '✓ Saved ' + nm + ' (' + oPages.length + ' pages, ' + TL.bytes(bytes.length) + ').', 'ok');
    }).catch(function (e) { TL.say(oSt, e.message, 'bad'); }).then(function () { busy(btn, false, 'Save PDF'); });
  });

  // ---------------------------------------------------------------- COMPRESS
  var cFile = null, cSt = $('pt-cstatus');
  TL.dropzone($('pt-cdrop'), $('pt-cfile'), function (files) {
    var f = files[0]; if (!isPdf(f)) return TL.say(cSt, 'Please choose a PDF file.', 'bad');
    cFile = f; $('pt-cinfo').textContent = f.name + ' · ' + TL.bytes(f.size); $('pt-copts').hidden = false; TL.say(cSt, '');
  });
  function updLevel() { $('pt-cimgopts').hidden = document.querySelector('input[name=pt-clevel]:checked').value === 'lossless'; }
  document.querySelectorAll('input[name=pt-clevel]').forEach(function (r) { r.addEventListener('change', updLevel); });
  $('pt-compress').addEventListener('click', function () {
    if (!cFile) return TL.say(cSt, 'Choose a PDF first.', 'bad');
    var btn = this, level = document.querySelector('input[name=pt-clevel]:checked').value;
    busy(btn, true, 'Compress PDF');
    var job;
    if (level === 'lossless') {
      job = Promise.all([PDFLib(), bytesOf(cFile)]).then(function (r) {
        return loadDoc(r[0], r[1]).then(function (d) { d.setProducer('SocialTush PDF Tools'); return d.save({ useObjectStreams: true, addDefaultPage: false }); });
      });
    } else {
      var dpi = +$('pt-cdpi').value, qual = +$('pt-cq').value / 100;
      job = Promise.all([pdfjs(), PDFLib(), bytesOf(cFile)]).then(function (r) {
        var lib = r[0], L = r[1];
        return lib.getDocument({ data: r[2].slice(), isEvalSupported: false }).promise.catch(function () { throw new Error('This PDF could not be opened (it may be damaged or password-protected).'); }).then(function (pdf) {
          return L.PDFDocument.create().then(function (out) {
            var chain = Promise.resolve();
            for (var i = 1; i <= pdf.numPages; i++) (function (n) {
              chain = chain.then(function () { TL.say(cSt, 'Compressing page ' + n + ' of ' + pdf.numPages + '…'); return pdf.getPage(n); }).then(function (pg) {
                var base1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: dpi / 72 });
                var cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
                var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
                return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                  return new Promise(function (res) { cv.toBlob(res, 'image/jpeg', qual); });
                }).then(function (b) { return b.arrayBuffer(); }).then(function (buf) { return out.embedJpg(buf); }).then(function (im) {
                  out.addPage([base1.width, base1.height]).drawImage(im, { x: 0, y: 0, width: base1.width, height: base1.height });
                  cv.width = cv.height = 0;
                });
              });
            })(i);
            return chain.then(function () { return out.save({ useObjectStreams: true }); });
          });
        });
      });
    }
    job.then(function (bytes) {
      var saved = cFile.size - bytes.length, pct = Math.round(saved / cFile.size * 100);
      if (saved <= 0) { TL.say(cSt, 'This PDF is already well optimised: the result (' + TL.bytes(bytes.length) + ') was not smaller, so nothing was downloaded. Try a stronger level.', 'bad'); return; }
      var nm = base(cFile.name) + '-compressed.pdf'; TL.download(pdfBlob(bytes), nm); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'PDF compressed' } }));
      TL.say(cSt, '✓ ' + TL.bytes(cFile.size) + ' → ' + TL.bytes(bytes.length) + ' (' + pct + '% smaller). Saved ' + nm + '.', 'ok');
    }).catch(function (e) { TL.say(cSt, e.message || String(e), 'bad'); }).then(function () { busy(btn, false, 'Compress PDF'); });
  });
  $('pt-cq').addEventListener('input', function () { $('pt-cqv').textContent = this.value + '%'; });
  document.querySelectorAll('input[name=pt-clevel]').forEach(function (r) {
    r.addEventListener('change', function () { var p = { medium: [150, 70], strong: [100, 55] }[r.value]; if (p) { $('pt-cdpi').value = p[0]; $('pt-cq').value = p[1]; $('pt-cqv').textContent = p[1] + '%'; } });
  });
  updSplitMode(); updLevel();
  window.PT = { parseRanges: parseRanges };
})();

/* SocialTush File Compressor. Everything runs in the visitor's browser; nothing is uploaded.
 * Each file is routed by its real content (first bytes) to an engine the site already uses:
 *   JPG/PNG/WebP  imgc-worker.js          PDF   pdf-lib: the pictures inside are re-encoded, text is untouched
 *   DOCX/XLSX/... pictures inside + ZIP    ZIP   repacked at the highest level
 *   video/audio/GIF  fc-media.js (FFmpeg)  other  packed into a ZIP
 * Every size shown is the size of the real output file. A result that is not smaller is never offered. */
(function () {
  'use strict';
  var TL = window.TL, FC = window.FC, $ = TL.$;
  var MB = 1048576, LIMIT = 200 * MB, MEDIA_LIMIT = 1024 * MB, UNZIP_LIMIT = 600 * MB;
  var OFFICE = { docx: 1, docm: 1, xlsx: 1, xlsm: 1, pptx: 1, pptm: 1, odt: 1, ods: 1, odp: 1, epub: 1 };
  var VIDEO = { mp4: 1, m4v: 1, mov: 1, avi: 1, mkv: 1, webm: 1, wmv: 1, flv: 1, mpeg: 1, ts: 1, '3gp': 1 };
  var AUDIO = { mp3: 1, wav: 1, aac: 1, m4a: 1, flac: 1, ogg: 1, opus: 1, wma: 1, aiff: 1 };
  var PACKED = /^(heic|avif|rar|7z|gz|bz2|xz|woff|woff2)$/;
  var GOAL = 0.8;
  var LEVELS = {
    light: { q: 85, colours: 0, edge: 0, pdfQ: 0.85, pdfEdge: 0, video: 'high', res: 0, vAudio: 160, audio: 192, gifW: 800, gifFps: 15 },
    // Smart starts at the best quality and steps down only until the file is GOAL smaller; the last step is its quality floor.
    smart: { video: 'medium', res: 1080, vAudio: 128, audio: 192, gifW: 640, gifFps: 12, steps: [
      { q: 85, colours: 0, edge: 0, pdfQ: 0.85, pdfEdge: 2400 }, { q: 75, photo: 1, colours: 256, edge: 0, pdfQ: 0.75, pdfEdge: 2000 }, { q: 65, colours: 256, edge: 0, pdfQ: 0.65, pdfEdge: 1700 }] },
    strong: { q: 50, colours: 128, edge: 1920, pdfQ: 0.5, pdfEdge: 1300, video: 'low', res: 720, vAudio: 96, audio: 64, gifW: 480, gifFps: 10 }
  };

  // ---------------------------------------------------------------- helpers
  function extOf(n) { var m = /\.([A-Za-z0-9]{1,8})$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; }
  function stem(n) { return (n || 'file').replace(/\.[^.]+$/, '') || 'file'; }
  async function bytesOf(f) { return new Uint8Array(await f.arrayBuffer()); }
  function mimeOf(ext, fallback) { return FC.FORMATS[ext] ? FC.FORMATS[ext].mime.split(';')[0] : fallback || 'application/octet-stream'; }

  /** What the file really is, from its content. The name only decides inside a family (e.g. zip -> docx). */
  async function detect(file) {
    var b = new Uint8Array(await file.slice(0, 4100).arrayBuffer()), sig = FC._.sniff(b, file.size), name = extOf(file.name);
    var ext = sig === 'jpg' ? 'jpg' : sig || '';
    if (sig === 'zip') ext = OFFICE[name] || name === 'zip' ? name : 'other';   // .apk, .jar...: repacking would break them
    else if (/^(mp4|m4a|m4v|mov|3gp)$/.test(sig || '')) ext = /^(mp4|m4a|m4v|mov|3gp)$/.test(name) ? name : sig;
    else if (sig === 'asf') ext = name === 'wma' ? 'wma' : 'wmv';
    else if (sig === 'mkv' || sig === 'webm') ext = sig;
    var kind = /^(jpg|png|webp)$/.test(ext) ? 'image' : ext === 'pdf' ? 'pdf' : OFFICE[ext] ? 'office' : ext === 'zip' ? 'zip'
      : VIDEO[ext] ? 'video' : AUDIO[ext] ? 'audio' : ext === 'gif' ? 'gif' : 'other';
    return { kind: kind, ext: kind === 'other' ? name || ext : ext, sig: sig };
  }

  // ---------------------------------------------------------------- images
  var worker = null, workerState = null, waiting = null, seq = 0;
  function post(msg) { return new Promise(function (res) { waiting = { id: msg.id, res: res }; worker.postMessage(msg); }); }
  function newWorker() {
    if (worker) worker.terminate();
    worker = new Worker('assets/js/imgc-worker.js?v=3');
    worker.onmessage = function (e) { if (waiting && e.data.id === waiting.id) { var w = waiting; waiting = null; w.res(e.data); } };
    worker.onerror = function (e) { if (e.preventDefault) e.preventDefault(); if (waiting) { var w = waiting; waiting = null; w.res({ type: 'error', crashed: true, error: 'Your browser ran out of memory on this picture.' }); } };
  }
  function imageEngine() {
    return workerState || (workerState = (async function () {
      try {
        newWorker();
        var r = await Promise.race([post({ type: 'ping', id: 'ping' }), new Promise(function (s) { setTimeout(function () { s({ ok: false }); }, 8000); })]);
        if (r.ok) return true;
      } catch (e) { /* no worker support */ }
      if (worker) worker.terminate();
      worker = null; waiting = null;
      window.pako = { deflate: function (d) { return fflate.zlibSync(d, { level: 6, mem: 8 }); }, inflate: function (d) { return fflate.unzlibSync(d); } };
      await TL.loadScript('assets/vendor/upng-2.1.0.js', 'UPNG');
      await TL.loadScript('assets/js/imgc-core.js?v=3', 'IMGC');
      return false;
    })());
  }
  async function isOpaque(file) {
    var b = await createImageBitmap(file), c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
    var g = c.getContext('2d'); g.drawImage(b, 0, 0); b.close();
    var d = g.getImageData(0, 0, c.width, c.height).data, ok = true;
    for (var i = 3; i < d.length; i += 4) if (d[i] !== 255) { ok = false; break; }
    c.width = c.height = 0; return ok;
  }
  async function shrinkImage(file, lv, format) {
    var opts = { format: format || 'original', quality: format === 'jpeg' ? 85 : lv.q, pngColours: lv.colours, resize: lv.edge ? { mode: 'max', maxEdge: lv.edge } : { mode: 'original' } };
    if (!(await imageEngine())) return window.IMGC.processFile(file, opts);
    var r = await post({ type: 'process', id: ++seq, file: file, opts: opts });
    if (r.crashed) newWorker();
    if (r.type !== 'done') throw new Error(r.error);
    return r.result;
  }
  async function doImage(file, info, lv) {
    if (lv.photo && info.ext === 'png' && await isOpaque(file)) {
      // A photo saved as PNG: JPG is far smaller and looks better than cutting colours. Only used when it reaches the goal.
      var j = await shrinkImage(file, lv, 'jpeg');
      if (j.size <= file.size * (1 - GOAL)) return { blob: j.blob, ext: 'jpg', note: 'This PNG is a photo, so it was saved as JPG. Choose Best quality to keep PNG.' };
    }
    var r = await shrinkImage(file, lv), notes = [];
    if (r.resized) notes.push('Resized from ' + r.originalWidth + ' × ' + r.originalHeight + ' to ' + r.width + ' × ' + r.height + ' px.');
    if (info.ext === 'png') notes.push(lv.colours ? 'Colours reduced to ' + lv.colours + '.' : 'Lossless: every pixel is the same.');
    if (r.notes.some(function (n) { return /Animated/.test(n); })) throw new Error('This is an animated PNG. Compressing it would keep only the first frame, so it was left alone.');
    return { blob: r.blob, ext: info.ext, note: notes.join(' ') };
  }

  // ---------------------------------------------------------------- PDF
  /** Remove EXIF (APP1) so the browser does not rotate a picture that PDF readers show unrotated. */
  function stripExif(b) {
    var parts = [b.subarray(0, 2)], p = 2;
    while (p + 4 <= b.length && b[p] === 0xFF && b[p + 1] !== 0xDA) {
      var len = 2 + (b[p + 2] << 8 | b[p + 3]);
      if (b[p + 1] !== 0xE1) parts.push(b.subarray(p, p + len));
      p += len;
    }
    parts.push(b.subarray(p));
    return new Blob(parts, { type: 'image/jpeg' });
  }
  function jpegParts(b) { // number of colour components from the SOF marker
    var p = 2;
    while (p + 9 < b.length && b[p] === 0xFF) {
      var m = b[p + 1];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return b[p + 9];
      p += 2 + (b[p + 2] << 8 | b[p + 3]);
    }
    return 0;
  }
  /** Undo PNG row filters (PDF Predictor 10-15). */
  function unfilter(d, w, h, n) {
    var bpl = w * n, out = new Uint8Array(bpl * h);
    if (d.length < (bpl + 1) * h) return null;
    for (var y = 0; y < h; y++) {
      var f = d[y * (bpl + 1)], s = y * (bpl + 1) + 1, o = y * bpl;
      for (var x = 0; x < bpl; x++) {
        var a = x >= n ? out[o + x - n] : 0, u = y ? out[o + x - bpl] : 0, c = x >= n && y ? out[o + x - bpl - n] : 0, v = d[s + x];
        if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1;
        else if (f === 4) { var t = a + u - c, pa = Math.abs(t - a), pb = Math.abs(t - u), pc = Math.abs(t - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
        else if (f) return null;
        out[o + x] = v;
      }
    }
    return out;
  }
  function ascii85(b) {
    var out = new Uint8Array(b.length), o = 0, g = [], i, v, n, k;
    for (i = 0; i < b.length; i++) {
      var c = b[i];
      if (c === 126) break;                                                  // ~> ends the data
      if (c === 122 && !g.length) { o += 4; continue; }                      // z = four zero bytes
      if (c < 33 || c > 117) continue;
      g.push(c - 33);
      if (g.length === 5) { v = (((g[0] * 85 + g[1]) * 85 + g[2]) * 85 + g[3]) * 85 + g[4]; out[o++] = v / 16777216; out[o++] = v >>> 16; out[o++] = v >>> 8; out[o++] = v; g = []; }
    }
    if (g.length > 1) {
      n = g.length; while (g.length < 5) g.push(84);
      v = (((g[0] * 85 + g[1]) * 85 + g[2]) * 85 + g[3]) * 85 + g[4];
      for (k = 0; k < n - 1; k++) out[o++] = Math.floor(v / Math.pow(256, 3 - k));
    }
    return out.subarray(0, o);
  }
  function jpegFrom(src, w, h, lv) {
    var k = lv.pdfEdge ? Math.min(1, lv.pdfEdge / Math.max(w, h)) : 1, c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var g = c.getContext('2d'); if (!g) return Promise.resolve(null);
    g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
    return new Promise(function (res) { c.toBlob(res, 'image/jpeg', lv.pdfQ); }).then(function (b) {
      var r = b && { blob: b, w: c.width, h: c.height }; c.width = c.height = 0; return r;
    });
  }
  async function doPdf(file, info, lv, say) {
    var L = await TL.loadScript('assets/vendor/pdflib/pdf-lib-1.17.1.min.js', 'PDFLib'), N = L.PDFName, doc;
    try { doc = await L.PDFDocument.load(await bytesOf(file), { updateMetadata: false }); }
    catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'This PDF is password-protected. Remove the password first.' : 'This PDF could not be opened. It may be damaged.'); }
    var ctx = doc.context, pages = doc.getPageCount();
    var form = doc.catalog.lookup(N.of('AcroForm')), flags = form instanceof L.PDFDict && form.lookup(N.of('SigFlags'));
    if (flags instanceof L.PDFNumber && flags.asNumber() & 1) throw new Error('This PDF is digitally signed. Compressing it would break the signature, so it was left alone.');
    var objs = ctx.enumerateIndirectObjects().filter(function (o) { return o[1] instanceof L.PDFRawStream && o[1].dict.lookup(N.of('Subtype')) === N.of('Image'); });
    var masks = {};
    objs.forEach(function (o) { ['SMask', 'Mask'].forEach(function (k) { var m = o[1].dict.get(N.of(k)); if (m instanceof L.PDFRef) masks[m.toString()] = 1; }); });
    var changed = 0;
    for (var i = 0; i < objs.length; i++) {
      say('Picture ' + (i + 1) + ' of ' + objs.length + '…', i / objs.length);
      try { if (!masks[objs[i][0].toString()] && await shrinkPdfImage(L, ctx, objs[i][0], objs[i][1], lv)) changed++; } catch (e) { /* keep this picture as it is */ }
    }
    say('Saving…', 1);
    var bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    var check = await L.PDFDocument.load(bytes, { updateMetadata: false });
    if (check.getPageCount() !== pages) throw new Error('The compressed PDF failed its page check, so it was not offered.');
    return { blob: new Blob([bytes], { type: 'application/pdf' }), ext: 'pdf', pages: pages,
      note: (changed ? changed + ' picture' + (changed === 1 ? '' : 's') + ' inside made smaller. ' : '') + 'Text stays sharp and selectable.',
      fail: objs.length ? '' : 'This PDF has no pictures inside, so there is little to compress.' };
  }
  async function shrinkPdfImage(L, ctx, ref, st, lv) {
    var N = L.PDFName, d = st.dict, get = function (k) { return d.lookup(N.of(k)); };
    if (get('ImageMask') || get('Decode') || get('Mask') instanceof L.PDFArray) return false;
    var filter = get('Filter'), dp = get('DecodeParms'), old = st.contents, stored = old.length;
    if (filter instanceof L.PDFArray) {                                      // e.g. [/ASCII85Decode /DCTDecode]: undo the outer layers
      var last = filter.size() - 1;
      for (var k = 0; k < last; k++) {
        var f = filter.lookup(k), q = dp instanceof L.PDFArray && dp.lookup(k);
        if (f === N.of('ASCII85Decode')) old = ascii85(old);
        else if (f === N.of('FlateDecode') && !(q instanceof L.PDFDict)) old = fflate.unzlibSync(old);
        else return false;
      }
      if (dp instanceof L.PDFArray) dp = dp.lookup(last);
      filter = last >= 0 ? filter.lookup(last) : null;
    }
    if (!filter) return false;
    var cs = get('ColorSpace'), n = 0;
    if (cs === N.of('DeviceRGB')) n = 3; else if (cs === N.of('DeviceGray')) n = 1;
    else if (cs instanceof L.PDFArray) {
      var fam = cs.lookup(0);
      if (fam === N.of('ICCBased')) n = cs.lookup(1).dict.lookup(N.of('N')).asNumber();
      else if (fam === N.of('CalRGB')) n = 3; else if (fam === N.of('CalGray')) n = 1;
    }
    if (n !== 1 && n !== 3) return false;                                   // CMYK and indexed pictures are left alone
    var w = get('Width').asNumber(), h = get('Height').asNumber(), res;
    if (old.length < 8192 || w * h > 60e6) return false;
    if (filter === N.of('DCTDecode')) {
      if (jpegParts(old) !== n) return false;
      var bmp = await createImageBitmap(stripExif(old), { colorSpaceConversion: 'none' });
      res = await jpegFrom(bmp, bmp.width, bmp.height, lv); bmp.close();
    } else if (filter === N.of('FlateDecode') && lv.pdfEdge) {               // lossless pictures: not at the Light level
      if (get('BitsPerComponent').asNumber() !== 8) return false;
      var raw = fflate.unzlibSync(old);
      var pred = dp instanceof L.PDFDict && dp.lookup(N.of('Predictor')); pred = pred ? pred.asNumber() : 1;
      if (pred >= 10) raw = unfilter(raw, w, h, n); else if (pred !== 1) return false;
      if (!raw || raw.length < w * h * n) return false;
      var px = new Uint8ClampedArray(w * h * 4);
      for (var i = 0, j = 0; i < px.length; i += 4, j += n) { px[i] = raw[j]; px[i + 1] = raw[n === 3 ? j + 1 : j]; px[i + 2] = raw[n === 3 ? j + 2 : j]; px[i + 3] = 255; }
      var c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
      res = await jpegFrom(c, w, h, lv); c.width = c.height = 0;
    } else return false;
    if (!res || res.blob.size > stored * 0.9) return false;
    var dict = d.clone(ctx), set = function (k, v) { dict.set(N.of(k), v); };
    set('Filter', N.of('DCTDecode')); set('Width', L.PDFNumber.of(res.w)); set('Height', L.PDFNumber.of(res.h));
    set('BitsPerComponent', L.PDFNumber.of(8)); set('Length', L.PDFNumber.of(res.blob.size));
    if (n === 1) set('ColorSpace', N.of('DeviceRGB'));                       // the browser always writes 3-colour JPEGs
    dict.delete(N.of('DecodeParms'));
    ctx.assign(ref, L.PDFRawStream.of(dict, await bytesOf(res.blob)));
    return true;
  }

  // ---------------------------------------------------------------- ZIP and Office files (which are ZIPs)
  /** Read the ZIP directory: encryption, dates and permissions, and the unpacked size. */
  function zipDir(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), e = b.length - 22, min = Math.max(0, e - 65535), out = {}, total = 0;
    while (e >= min && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < min) throw new Error('This ZIP file is damaged or incomplete.');
    var n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true);
    if (p === 0xFFFFFFFF || n === 0xFFFF) throw new Error('This ZIP file is too large to repack in a browser.');
    for (var i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('This ZIP file is damaged.');
      var flag = v.getUint16(p + 8, true), t = v.getUint16(p + 12, true), d = v.getUint16(p + 14, true), nl = v.getUint16(p + 28, true);
      if (flag & 1) throw new Error('This file is password-protected, so it cannot be repacked.');
      total += v.getUint32(p + 24, true);
      var name = fflate.strFromU8(b.subarray(p + 46, p + 46 + nl), !(flag & 2048));
      var when = new Date(1980 + (d >> 9), (d >> 5 & 15) - 1, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2);
      out[name] = { os: b[p + 5], attrs: v.getUint32(p + 38, true), mtime: isNaN(when) || when.getFullYear() < 1980 ? new Date(1980, 0, 1, 12) : when };
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    if (total > UNZIP_LIMIT) throw new Error('This file unpacks to ' + TL.bytes(total) + ', too much for a browser to repack.');
    return out;
  }
  function pack(files) { return new Promise(function (res, rej) { fflate.zip(files, function (e, d) { e ? rej(new Error('The file could not be packed.')) : res(d); }); }); }
  async function doZip(file, info, lv, say) {
    var b = await bytesOf(file), dir = zipDir(b), files, office = info.kind === 'office', pics = 0;
    try { files = fflate.unzipSync(b); } catch (e) { throw new Error('This file could not be unpacked. It may be damaged or use an unusual ZIP method.'); }
    var names = Object.keys(files);
    if (office && names.some(function (n) { return /^_xmlsignatures\/|META-INF\/documentsignatures/i.test(n); })) throw new Error('This document is digitally signed. Compressing it would break the signature, so it was left alone.');
    if (office) {
      var imgs = names.filter(function (n) { return /\.(jpe?g|png)$/i.test(n) && files[n].length > 8192; });
      for (var i = 0; i < imgs.length; i++) {
        say('Picture ' + (i + 1) + ' of ' + imgs.length + '…', i / imgs.length);
        try {
          var src = files[imgs[i]], png = src[0] === 0x89, isPng = /\.png$/i.test(imgs[i]);
          if (png !== isPng) continue;
          var r = await shrinkImage(new File([src], isPng ? 'p.png' : 'p.jpg'), { q: lv.q, colours: lv.colours, edge: lv.pdfEdge });
          if (r.size < src.length * 0.95 && !r.notes.some(function (n) { return /Animated/.test(n); })) { files[imgs[i]] = await bytesOf(r.blob); pics++; }
        } catch (e) { /* keep this picture as it is */ }
      }
    }
    say('Packing…', 1);
    var out = {};
    if (files.mimetype) out.mimetype = [files.mimetype, { level: 0, mtime: (dir.mimetype || {}).mtime }]; // must be first and unpacked in ODF/EPUB
    names.forEach(function (n) { if (n !== 'mimetype' || !out.mimetype) out[n] = [files[n], Object.assign({ level: 9, mem: 9 }, dir[n])]; });
    var data = await pack(out);
    return { blob: new Blob([data], { type: mimeOf(info.ext, file.type) }), ext: info.ext,
      note: office ? (pics ? pics + ' picture' + (pics === 1 ? '' : 's') + ' inside made smaller. ' : '') + 'Text and layout are unchanged.' : 'Repacked at the highest level; the files inside are identical.' };
  }
  async function doOther(file, info) {
    var o = {}; o[file.name] = [await bytesOf(file), { level: 9, mem: 9, mtime: new Date(file.lastModified || Date.now()) }];
    return { blob: new Blob([await pack(o)], { type: 'application/zip' }), ext: 'zip', name: file.name + '.zip', note: 'Packed into a ZIP. Unzip it to get the exact original back.',
      fail: PACKED.test(info.sig || '') ? 'This type of file is already compressed, so it cannot be made smaller without damaging it.' : '' };
  }

  // ---------------------------------------------------------------- video, audio, GIF
  function mediaInfo(file) {
    return new Promise(function (res) {
      var v = document.createElement('video'), u = URL.createObjectURL(file), t = setTimeout(done, 6000);
      function done() { clearTimeout(t); var r = { dur: isFinite(v.duration) ? v.duration || 0 : 0, w: v.videoWidth || 0, h: v.videoHeight || 0 }; v.removeAttribute('src'); URL.revokeObjectURL(u); res(r); }
      v.preload = 'metadata'; v.muted = true; v.onloadedmetadata = done; v.onerror = done; v.src = u;
    });
  }
  async function doMedia(file, info, lv, say, level) {
    say('Loading the media engine (first time only, about 31 MB)…');
    if (!FC.engines.media) await FC.loadScript('assets/js/fc-media.js');
    await FC.engines.media.load();
    var m = info.kind === 'gif' ? { dur: 0 } : await mediaInfo(file), opts = { onProgress: function (p) { say('Compressing… ' + Math.round(p * 100) + '%', p); } }, target, note;
    if (info.kind === 'gif') { target = 'gif'; opts.gifWidth = lv.gifW; opts.fps = lv.gifFps; note = 'Up to ' + lv.gifW + ' px wide, ' + lv.gifFps + ' frames per second.'; }
    else if (info.kind === 'video') {
      target = 'mp4'; opts.videoQuality = lv.video; opts.audioBitrate = lv.vAudio;
      // the limit is for the short side, so portrait phone videos are not shrunk twice as much
      if (lv.res) opts.resolution = m.h > m.w && m.w ? Math.round(Math.min(lv.res, m.w) * m.h / m.w) : lv.res;
      note = (info.ext === 'mp4' ? '' : 'Saved as MP4, which plays everywhere. ') + (lv.res ? 'Up to ' + lv.res + 'p.' : 'Same picture size.');
    } else if (level === 'light' && /^(wav|aiff)$/.test(info.ext)) { target = 'flac'; note = 'Saved as FLAC: lossless, the sound is identical.'; }
    else {
      target = /^(mp3|aac|m4a|ogg|opus)$/.test(info.ext) ? info.ext : 'mp3';
      var lossless = /^(wav|aiff|flac)$/.test(info.ext), src = m.dur ? file.size * 8 / m.dur / 1000 : 0;
      if (level === 'smart' && lossless && src) opts.audioBitrate = src * (1 - GOAL) >= 192 ? 192 : src * (1 - GOAL) >= 160 ? 160 : 128;
      else opts.audioBitrate = src && !lossless ? Math.max(level === 'strong' ? 32 : level === 'smart' ? 96 : 128, Math.min(lv.audio, Math.floor(src * 0.75))) : lv.audio; // never below the level's quality floor
      note = (target === info.ext ? '' : 'Saved as ' + target.toUpperCase() + '. ') + opts.audioBitrate + ' kbps.';
    }
    say('Compressing…', 0);
    var r = (await FC.engines.media.convert(file, { ext: info.ext }, target, opts))[0];
    return { blob: r.blob, ext: target, note: note };
  }

  // ---------------------------------------------------------------- one file
  async function compress(file, level, say) {
    say = say || function () {};
    var info = await detect(file), lv = LEVELS[level], media = /^(video|audio|gif)$/.test(info.kind);
    if (!file.size) throw new Error('This file is empty.');
    if (file.size > (media ? MEDIA_LIMIT : LIMIT)) throw new Error('This file is larger than ' + (media ? '1 GB' : '200 MB') + ', the most a browser can safely compress.');
    var fn = { image: doImage, pdf: doPdf, office: doZip, zip: doZip, video: doMedia, audio: doMedia, gif: doMedia, other: doOther }[info.kind];
    var r = null;
    if (lv.steps && /^(image|pdf|office)$/.test(info.kind)) {
      var steps = info.ext === 'png' ? lv.steps.slice(0, 2) : lv.steps;
      for (var i = 0; i < steps.length; i++) {
        var t = await fn(file, info, steps[i], say, level);
        if (!r || t.blob.size < r.blob.size) r = t;
        if (r.blob.size <= file.size * (1 - GOAL)) break;
      }
    } else r = await fn(file, info, lv, say, level);
    r.kind = info.kind; r.size = r.blob.size; r.smaller = r.size < file.size;
    r.name = r.name || stem(file.name) + '-compressed.' + (r.ext === info.ext && extOf(file.name) ? extOf(file.name) : r.ext);
    return r;
  }

  // ---------------------------------------------------------------- page
  var items = [], running = false, stopFlag = false, st = $('fz-status'), list = $('fz-list'), go = $('fz-go');
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function level() { return document.querySelector('input[name=fz-level]:checked').value; }
  function todo() { return items.filter(function (i) { return i.level !== level(); }); }
  function add(files) {
    files.forEach(function (f) {
      var it = { file: f, level: '', result: null }, li = el('li', 'fz-item'), top = el('div', 'fz-top');
      it.li = li; it.info = el('div', 'fz-info', TL.bytes(f.size)); it.bar = el('progress', 'fz-bar'); it.bar.max = 1; it.bar.hidden = true;
      it.bar.setAttribute('aria-label', 'Progress for ' + f.name);
      it.note = el('div', 'fz-note'); it.dl = el('button', 'btn btn-primary', 'Download'); it.dl.type = 'button'; it.dl.hidden = true;
      it.dl.setAttribute('aria-label', 'Download compressed ' + f.name);
      it.dl.addEventListener('click', function () { TL.download(it.result.blob, it.result.name); });
      it.rm = el('button', 'fz-rm', '×'); it.rm.type = 'button'; it.rm.setAttribute('aria-label', 'Remove ' + f.name);
      it.rm.addEventListener('click', function () { if (it.busy) return; items.splice(items.indexOf(it), 1); li.remove(); refresh(); });
      var left = el('div', 'fz-main'); left.append(el('div', 'fz-name', f.name), it.info, it.note, it.bar);
      top.append(left, it.dl, it.rm); li.appendChild(top); list.appendChild(li); items.push(it);
    });
    TL.say(st, ''); refresh();
  }
  function refresh() {
    var n = todo().length, ok = items.filter(function (i) { return i.result; });
    go.disabled = running || !n; go.textContent = running ? 'Compressing…' : n ? 'Compress ' + n + ' file' + (n === 1 ? '' : 's') : 'Compress files';
    $('fz-stop').hidden = !running; $('fz-all').hidden = running || ok.length < 2; $('fz-clear').hidden = running || !items.length;
    document.querySelectorAll('input[name=fz-level]').forEach(function (r) { r.disabled = running; });
  }
  async function runAll() {
    var lv = level(), queue = todo(), before = 0, after = 0, good = 0;
    running = true; stopFlag = false; TL.say(st, ''); refresh();
    for (var i = 0; i < queue.length && !stopFlag; i++) {
      var it = queue[i]; if (items.indexOf(it) < 0) continue;
      it.busy = true; it.result = null; it.dl.hidden = true; it.rm.disabled = true; it.li.className = 'fz-item'; it.bar.hidden = false; it.bar.removeAttribute('value'); it.note.textContent = '';
      it.info.textContent = TL.bytes(it.file.size) + ' · Working…';
      try {
        var r = await compress(it.file, lv, function (m, p) { it.note.textContent = m; if (p == null) it.bar.removeAttribute('value'); else it.bar.value = p; });
        if (stopFlag) throw new Error('Stopped.');
        it.level = lv;
        if (r.smaller) {
          it.result = r; good++; before += it.file.size; after += r.size;
          var pct = (1 - r.size / it.file.size) * 100;
          it.info.textContent = TL.bytes(it.file.size) + ' → ' + TL.bytes(r.size) + ' · ' + (pct < 1 ? 'less than 1' : Math.floor(pct)) + '% smaller';
          it.note.textContent = r.note; it.li.classList.add('ok'); it.dl.hidden = false;
        } else {
          it.info.textContent = TL.bytes(it.file.size) + ' · Already as small as it gets';
          it.note.textContent = r.fail || 'The result was not smaller at this level, so keep your original.' + (lv === 'strong' ? '' : ' A stronger level may help.');
          it.li.classList.add('same');
        }
      } catch (e) {
        it.level = stopFlag ? '' : lv;
        it.info.textContent = TL.bytes(it.file.size) + (stopFlag ? ' · Stopped' : ' · Not compressed');
        it.note.textContent = stopFlag ? '' : (e && e.message) || 'This file could not be compressed.'; if (!stopFlag) it.li.classList.add('bad');
      }
      it.bar.hidden = true; it.busy = false; it.rm.disabled = false;
    }
    running = false; refresh();
    if (good) document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: good + ' file' + (good === 1 ? '' : 's') + ' compressed: ' + TL.bytes(before) + ' → ' + TL.bytes(after) } }));
    if (good) TL.say(st, '✓ ' + good + ' file' + (good === 1 ? '' : 's') + ' compressed: ' + TL.bytes(before) + ' → ' + TL.bytes(after) + ', ' + TL.bytes(before - after) + ' saved.', 'ok');
    else if (!stopFlag) TL.say(st, 'No file could be made smaller at this level. See the reason next to each file.');
  }
  TL.dropzone($('fz-drop'), $('fz-file'), add);
  go.addEventListener('click', runAll);
  $('fz-stop').addEventListener('click', function () {
    stopFlag = true;
    if (FC.engines.media) FC.engines.media.cancel();
    if (waiting && worker) { var w = waiting; waiting = null; newWorker(); w.res({ type: 'error', error: 'Stopped.' }); }
  });
  $('fz-clear').addEventListener('click', function () { items = []; list.textContent = ''; TL.say(st, ''); refresh(); });
  $('fz-all').addEventListener('click', async function () {
    var o = {}, used = {};
    for (var i = 0; i < items.length; i++) {
      var r = items[i].result; if (!r) continue;
      var nm = r.name, k = 2; while (used[nm]) nm = stem(r.name) + '-' + k++ + '.' + extOf(r.name);
      used[nm] = 1; o[nm] = [await bytesOf(r.blob), { level: 0 }];
    }
    TL.download(new Blob([await pack(o)], { type: 'application/zip' }), 'compressed-files.zip');
  });
  document.querySelectorAll('input[name=fz-level]').forEach(function (r) { r.addEventListener('change', refresh); });
  refresh();
  window.FZ = { compress: compress, detect: detect, add: add, items: function () { return items; } };
})();

/* SocialTush AI Background Remover: page controller. Segmentation runs on this device in bgremove-worker.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var MAX_BYTES = 20 * 1024 * 1024, MIN_SIDE = 32, MAX_SIDE = 4096, MAX_PIXELS = 16e6;
  var st = { file: null, bmp: null, url: null, alpha: null, w: 0, h: 0, bgImg: null, outUrl: null, running: false, type: '' };
  var worker = null, renderTimer = null;
  function fmt(b) { return b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B'; }
  function status(kind, t) { var s = $('bg-status'); s.className = 'up-status on ' + kind; s.textContent = t; }
  function sniff(b) {
    b = new Uint8Array(b);
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return null;
  }
  async function readImage(file, label) {
    if (!file || !file.size) throw new Error((label || 'This file') + ' is empty.');
    if (file.size > MAX_BYTES) throw new Error((label || 'This file') + ' is ' + fmt(file.size) + '. The limit is 20 MB.');
    var type = sniff(await file.slice(0, 16).arrayBuffer());
    if (!type) throw new Error((label || 'This file') + ' is not a PNG, JPG or WEBP image (checked from the file content, not the name).');
    var bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { throw new Error('The image could not be read. It may be damaged.'); }
    if (bmp.width < MIN_SIDE || bmp.height < MIN_SIDE) { bmp.close(); throw new Error('The image is too small (' + bmp.width + '×' + bmp.height + '). Use at least 32 pixels per side.'); }
    if (bmp.width > MAX_SIDE || bmp.height > MAX_SIDE || bmp.width * bmp.height > MAX_PIXELS) { bmp.close(); throw new Error('The image is ' + bmp.width + '×' + bmp.height + ' pixels. The limit is 4,096 pixels per side (16 megapixels).'); }
    return { bmp: bmp, type: type };
  }
  function cleanup() {
    clearTimeout(renderTimer);
    if (st.url) URL.revokeObjectURL(st.url); if (st.outUrl) URL.revokeObjectURL(st.outUrl);
    if (st.bmp) st.bmp.close(); if (st.bgImg) st.bgImg.close();
    st = { file: null, bmp: null, url: null, alpha: null, w: 0, h: 0, bgImg: null, outUrl: null, running: false, type: '' };
  }
  function getWorker() {
    if (worker) return worker;
    worker = new Worker('assets/js/bgremove-worker.js?v=1');
    worker.onmessage = onMsg;
    worker.onerror = function (e) { st.running = false; status('bad', 'The AI engine could not start in this browser (' + (e.message || 'worker error') + ').'); $('bg-progress').hidden = true; };
    return worker;
  }
  async function accept(file) {
    if (st.running) return;
    $('bg-result').hidden = true; status('busy', 'Reading the image…');
    var r;
    try { r = await readImage(file); } catch (e) { return status('bad', e.message); }
    cleanup();
    st.file = file; st.bmp = r.bmp; st.type = r.type; st.w = r.bmp.width; st.h = r.bmp.height; st.url = URL.createObjectURL(file);
    $('bg-preview').src = st.url; $('bg-name').textContent = file.name.slice(0, 80);
    $('bg-res').textContent = st.w + ' × ' + st.h; $('bg-size').textContent = fmt(file.size) + ' · ' + r.type.split('/')[1].toUpperCase();
    $('bg-picked').hidden = false; $('bg-drop').classList.add('has');
    run();
  }
  function run() {
    st.running = true; $('bg-progress').hidden = false; $('bg-bar').style.width = '2%';
    status('busy', 'Starting the AI engine…');
    createImageBitmap(st.bmp).then(function (copy) { getWorker().postMessage({ type: 'segment', bitmap: copy }, [copy]); });
  }
  function onMsg(e) {
    var m = e.data;
    if (m.type === 'status') { status('busy', m.text); if (m.progress != null) $('bg-bar').style.width = Math.round(m.progress * 100) + '%'; return; }
    if (m.type === 'error') { st.running = false; $('bg-progress').hidden = true; status('bad', m.text); return; }
    if (m.type === 'done') {
      st.running = false; $('bg-progress').hidden = true;
      if (m.width !== st.w || m.height !== st.h || !m.alpha || m.alpha.length !== st.w * st.h) { status('bad', 'The result did not pass the size check and was discarded. Please try again.'); return; }
      st.alpha = m.alpha;
      var msg = 'Background removed in ' + (m.ms / 1000).toFixed(1) + ' s on your ' + (m.backend === 'webgpu' ? 'GPU' : 'CPU') + '.';
      if (m.coverage < 0.005) { status('warn', 'No clear subject was found in this image, so almost everything became transparent. Try a photo with a distinct main subject.'); }
      else if (m.coverage > 0.97) { status('warn', 'The model could not separate a background in this image (the subject fills almost the whole frame). ' + msg); }
      else status('ok', msg);
      $('bg-stat-subject').textContent = Math.round(m.coverage * 100) + '% of the image';
      $('bg-stat-res').textContent = st.w + ' × ' + st.h + ' (unchanged)';
      document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'Background removed from an image of ' + st.w + ' × ' + st.h } }));
      render(); $('bg-result').hidden = false; $('bg-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  function val(n) { var el = document.querySelector('input[name=' + n + ']:checked'); return el ? el.value : ''; }
  function cutout() {
    var c = new OffscreenCanvas(st.w, st.h), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(st.bmp, 0, 0);
    var img = ctx.getImageData(0, 0, st.w, st.h), d = img.data, a = st.alpha, crisp = val('bg-edge') === 'crisp';
    for (var p = 0, n = st.w * st.h; p < n; p++) {
      var v = a[p];
      if (crisp) { v = (v - 64) * 255 / 128; v = v < 0 ? 0 : v > 255 ? 255 : v; }
      d[p * 4 + 3] = d[p * 4 + 3] * v / 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }
  function compose() {
    var bg = val('bg-bg'), cut = cutout(), out = new OffscreenCanvas(st.w, st.h), ctx = out.getContext('2d');
    if (bg === 'white') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, st.w, st.h); }
    else if (bg === 'color') { ctx.fillStyle = $('bg-color').value; ctx.fillRect(0, 0, st.w, st.h); }
    else if (bg === 'image' && st.bgImg) {
      var s = Math.max(st.w / st.bgImg.width, st.h / st.bgImg.height), bw = st.bgImg.width * s, bh = st.bgImg.height * s;
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(st.bgImg, (st.w - bw) / 2, (st.h - bh) / 2, bw, bh);
    }
    ctx.drawImage(cut, 0, 0);
    return out;
  }
  function render() {
    if (!st.alpha) return;
    clearTimeout(renderTimer);
    $('bg-download').setAttribute('aria-disabled', 'true');
    var forFile = st.file;
    renderTimer = setTimeout(async function () {
      if (!st.alpha || st.file !== forFile) return;    // a new photo was loaded meanwhile
      var bg = val('bg-bg');
      if (bg === 'image' && !st.bgImg) { $('bg-bgfile-wrap').hidden = false; }
      var out = compose();
      var fmtSel = val('bg-format'), type = fmtSel === 'jpeg' ? 'image/jpeg' : fmtSel === 'webp' ? 'image/webp' : 'image/png';
      if (bg === 'transparent' && type === 'image/jpeg') { type = 'image/png'; $('bg-fmt-note').textContent = 'JPG cannot be transparent, so a transparent background is saved as PNG.'; } else $('bg-fmt-note').textContent = '';
      var blob = await out.convertToBlob(type === 'image/png' ? { type: type } : { type: type, quality: 0.92 });
      if (st.file !== forFile) return;
      if (st.outUrl) URL.revokeObjectURL(st.outUrl);
      st.outUrl = URL.createObjectURL(blob);
      $('bg-after').src = st.outUrl; $('bg-before').src = st.url;
      $('bg-cmp').style.aspectRatio = st.w + ' / ' + st.h;
      $('bg-stat-size').textContent = fmt(blob.size) + ' · ' + blob.type.split('/')[1].toUpperCase();
      var a = $('bg-download'), base = st.file.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'image';
      a.href = st.outUrl; a.download = base + (bg === 'transparent' ? '-no-background' : '-new-background') + '.' + (blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1]);
      $('bg-download').textContent = 'Download ' + (blob.type === 'image/jpeg' ? 'JPG' : blob.type.split('/')[1].toUpperCase());
      $('bg-download').removeAttribute('aria-disabled');
    }, 60);
  }
  // slider
  function slide(p) { $('bg-cmp').style.setProperty('--pos', p + '%'); $('bg-range').value = p; }
  $('bg-range').addEventListener('input', function () { slide(this.value); });
  // inputs
  var drop = $('bg-drop'), fi = $('bg-file');
  fi.addEventListener('change', function () { accept(fi.files[0]); fi.value = ''; });
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { accept(e.dataTransfer && e.dataTransfer.files[0]); });
  document.addEventListener('paste', function (e) { var it = Array.prototype.find.call((e.clipboardData || {}).items || [], function (i) { return i.type.indexOf('image/') === 0; }); if (it) accept(it.getAsFile()); });
  document.addEventListener('change', function (e) {
    if (e.target.name === 'bg-bg') { $('bg-color-wrap').hidden = e.target.value !== 'color'; $('bg-bgfile-wrap').hidden = e.target.value !== 'image'; render(); }
    if (e.target.name === 'bg-edge' || e.target.name === 'bg-format') render();
  });
  $('bg-color').addEventListener('input', render);
  $('bg-bgfile').addEventListener('change', async function () {
    var f = this.files[0]; this.value = '';
    try { var r = await readImage(f, 'The background image'); if (st.bgImg) st.bgImg.close(); st.bgImg = r.bmp; $('bg-bgname').textContent = f.name.slice(0, 60); render(); }
    catch (e) { status('bad', e.message); }
  });
  $('bg-reset').addEventListener('click', function () { cleanup(); $('bg-picked').hidden = true; $('bg-result').hidden = true; $('bg-drop').classList.remove('has'); $('bg-status').className = 'up-status'; });
  window.addEventListener('pagehide', function () { cleanup(); if (worker) worker.terminate(); });
  slide(50);
})();

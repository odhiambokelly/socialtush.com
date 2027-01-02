/* SocialTush AI Image Upscaler: page controller. The image is processed on this device by upscaler-worker.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var MAX_BYTES = 20 * 1024 * 1024, MIN_SIDE = 16, MAX_SIDE = 4096;
  var state = { file: null, bitmap: null, origUrl: null, outUrl: null, outBlob: null, gpu: false, running: false, info: null };
  var worker = null, jobId = 0, cancelled = {};

  function fmtBytes(b) { return b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B'; }
  function mp(w, h) { return (w * h / 1e6).toFixed(2) + ' MP'; }
  function limits() {
    var mem = navigator.deviceMemory || 4, low = mem <= 2;
    var base = state.gpu ? { 2: 2.0e6, 4: 1.0e6 } : { 2: 0.6e6, 4: 0.3e6 };
    if (low) { base[2] /= 2; base[4] /= 2; }
    return base;
  }
  function setStatus(kind, text) { var s = $('up-status'); s.className = 'up-status on ' + kind; s.textContent = text; }
  function clearStatus() { $('up-status').className = 'up-status'; $('up-status').textContent = ''; }
  function revoke() { if (state.outUrl) URL.revokeObjectURL(state.outUrl); state.outUrl = null; state.outBlob = null; }
  function cleanupAll() {
    revoke(); if (state.origUrl) URL.revokeObjectURL(state.origUrl); state.origUrl = null;
    if (state.bitmap && state.bitmap.close) state.bitmap.close(); state.bitmap = null; state.file = null; state.info = null;
  }

  function getWorker() {
    if (worker) return worker;
    worker = new Worker('assets/js/upscaler-worker.js?v=1');
    worker.onmessage = onWorker;
    worker.onerror = function (e) { finish(); setStatus('bad', 'The AI engine could not start in this browser (' + (e.message || 'worker error') + '). Please try a current version of Chrome, Edge, Firefox or Safari.'); };
    return worker;
  }
  var forceCpu = /[?&]engine=cpu\b/.test(location.search);
  function probe() { try { getWorker().postMessage({ type: 'probe', preferGpu: !forceCpu }); } catch (e) { setStatus('bad', 'This browser does not support background processing (Web Workers), which the upscaler needs.'); } }

  // ---- validation by real file content, not the name
  function sniff(buf) {
    var b = new Uint8Array(buf);
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return null;
  }
  async function accept(file) {
    if (state.running) return;
    clearStatus(); $('up-result').hidden = true;
    if (!file) return;
    if (!file.size) return setStatus('bad', 'This file is empty.');
    if (file.size > MAX_BYTES) return setStatus('bad', 'This file is ' + fmtBytes(file.size) + '. The limit is 20 MB.');
    var head = await file.slice(0, 16).arrayBuffer();
    var type = sniff(head);
    if (!type) return setStatus('bad', 'This is not a PNG, JPG or WEBP image (checked from the file content, not the name). Please choose another file.');
    var bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { return setStatus('bad', 'The image could not be read. It may be damaged or use an unsupported variant of ' + type.split('/')[1].toUpperCase() + '.'); }
    if (bmp.width < MIN_SIDE || bmp.height < MIN_SIDE) { bmp.close(); return setStatus('bad', 'The image is too small (' + bmp.width + '×' + bmp.height + '). It must be at least 16 pixels on each side.'); }
    if (bmp.width > MAX_SIDE || bmp.height > MAX_SIDE) { bmp.close(); return setStatus('bad', 'The image is ' + bmp.width + '×' + bmp.height + ' pixels. The largest side can be up to 4,096 pixels.'); }
    cleanupAll();
    state.file = file; state.bitmap = bmp; state.origUrl = URL.createObjectURL(file); state.info = { type: type, w: bmp.width, h: bmp.height };
    $('up-preview').src = state.origUrl;
    $('up-filename').textContent = file.name.slice(0, 80);
    $('up-in-res').textContent = bmp.width + ' × ' + bmp.height + ' (' + mp(bmp.width, bmp.height) + ')';
    $('up-in-size').textContent = fmtBytes(file.size) + ' · ' + type.split('/')[1].toUpperCase();
    $('up-picked').hidden = false; $('up-drop').classList.add('has');
    updatePlan();
  }
  function scale() { return +(document.querySelector('input[name=up-scale]:checked') || { value: 2 }).value; }
  function updatePlan() {
    var info = state.info, s = scale(), L = limits(), btn = $('up-go');
    if (!info) { btn.disabled = true; $('up-plan').textContent = ''; return; }
    var px = info.w * info.h, ok = px <= L[s];
    $('up-plan').textContent = ok ? 'Output: ' + info.w * s + ' × ' + info.h * s + ' (' + mp(info.w * s, info.h * s) + '), same aspect ratio.'
      : 'This image is ' + mp(info.w, info.h) + '. On this device ' + s + 'x works up to ' + mp(1, L[s]) + ' of input' + (s === 4 ? '; try 2x' : '') + ', or use a smaller image.';
    $('up-plan').className = 'up-plan' + (ok ? '' : ' warn');
    btn.disabled = !ok;
  }

  // ---- run
  function run() {
    if (!state.bitmap || state.running) return;
    var s = scale(), L = limits();
    if (state.info.w * state.info.h > L[s]) return updatePlan();
    state.running = true; revoke(); $('up-result').hidden = true;
    $('up-go').disabled = true; $('up-cancel').hidden = false; $('up-progress').hidden = false; $('up-bar').style.width = '0%';
    setStatus('busy', 'Starting the AI engine…');
    var id = ++jobId; state.job = id;
    createImageBitmap(state.bitmap).then(function (copy) {
      if (cancelled[id]) { copy.close(); finish(); setStatus('warn', 'Cancelled. Nothing was saved.'); return; }
      getWorker().postMessage({ type: 'upscale', id: id, bitmap: copy, scale: s, noise: val('up-noise'), sharpen: val('up-sharpen'), format: val('up-format'), preferGpu: !forceCpu && state.gpu }, [copy]);
    });
  }
  function val(n) { var el = document.querySelector('input[name=' + n + ']:checked'); return el ? el.value : ''; }
  function finish() { state.running = false; $('up-cancel').hidden = true; $('up-progress').hidden = true; updatePlan(); }
  function onWorker(e) {
    var m = e.data;
    if (m.type === 'probe') { state.gpu = m.gpu; $('up-engine').textContent = m.gpu ? 'GPU acceleration available (WebGPU)' : 'Running on your CPU (WebAssembly)'; updatePlan(); return; }
    if (m.type === 'status') { if (cancelled[state.job]) return; setStatus('busy', m.text); if (m.progress != null) $('up-bar').style.width = Math.round(m.progress * 100) + '%'; return; }
    if (m.type === 'cancelled') { finish(); setStatus('warn', 'Cancelled. Nothing was saved.'); return; }
    if (m.type === 'error') { finish(); setStatus('bad', m.text); return; }
    if (m.type === 'done') {
      finish();
      if (!m.blob || !m.blob.size || m.width !== state.info.w * scale() || m.height !== state.info.h * scale()) { setStatus('bad', 'The result did not pass the size check, so it was discarded. Please try again.'); return; }
      state.outBlob = m.blob; state.outUrl = URL.createObjectURL(m.blob);
      $('up-after').src = state.outUrl; $('up-before').src = state.origUrl;
      $('up-cmp').style.aspectRatio = state.info.w + ' / ' + state.info.h;
      $('up-out-res').textContent = m.width + ' × ' + m.height + ' (' + mp(m.width, m.height) + ')';
      $('up-out-size').textContent = fmtBytes(m.blob.size) + ' · ' + m.mime.split('/')[1].toUpperCase();
      $('up-r-in').textContent = state.info.w + ' × ' + state.info.h; $('up-r-out').textContent = m.width + ' × ' + m.height;
      $('up-r-insize').textContent = fmtBytes(state.file.size); $('up-r-outsize').textContent = fmtBytes(m.blob.size);
      $('up-r-time').textContent = (m.ms / 1000).toFixed(1) + ' s on your ' + (m.backend === 'webgpu' ? 'GPU' : 'CPU');
      document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'Image enlarged to ' + m.width + ' × ' + m.height } }));
      $('up-r-model').textContent = 'Real-ESRGAN general v3 · noise reduction ' + val('up-noise') + (val('up-sharpen') !== 'off' ? ' · sharpening ' + val('up-sharpen') : '') + (m.alpha ? ' · transparency kept' : '');
      var a = $('up-download'), base = state.file.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'image';
      a.href = state.outUrl; a.download = base + '-upscaled-' + scale() + 'x.' + (m.mime === 'image/jpeg' ? 'jpg' : m.mime.split('/')[1]);
      $('up-result').hidden = false; setSlider(50);
      setStatus('ok', 'Done: upscaled ' + scale() + 'x with the AI model in ' + (m.ms / 1000).toFixed(1) + ' seconds.' + (val('up-format') === 'webp' && m.mime !== 'image/webp' ? ' Your browser cannot save WebP, so the image was saved as PNG.' : ''));
      $('up-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // ---- before/after slider
  function setSlider(p) { $('up-cmp').style.setProperty('--pos', p + '%'); $('up-range').value = p; }
  $('up-range').addEventListener('input', function () { setSlider(this.value); });
  $('up-zoom').addEventListener('change', function () { $('up-cmp-wrap').classList.toggle('zoom', this.checked); });

  // ---- inputs
  var drop = $('up-drop'), fileIn = $('up-file');
  fileIn.addEventListener('change', function () { accept(fileIn.files[0]); fileIn.value = ''; });
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; accept(f); });
  document.addEventListener('paste', function (e) { var it = Array.prototype.find.call((e.clipboardData || {}).items || [], function (i) { return i.type.indexOf('image/') === 0; }); if (it) accept(it.getAsFile()); });
  document.addEventListener('change', function (e) { if (e.target.name === 'up-scale') updatePlan(); });
  $('up-go').addEventListener('click', run);
  $('up-cancel').addEventListener('click', function () { if (!state.running) return; cancelled[state.job] = true; setStatus('busy', 'Cancelling…'); if (worker) worker.postMessage({ type: 'cancel', id: state.job }); });
  $('up-reset').addEventListener('click', function () { cleanupAll(); $('up-picked').hidden = true; $('up-result').hidden = true; $('up-drop').classList.remove('has'); clearStatus(); updatePlan(); });
  window.addEventListener('pagehide', function () { cleanupAll(); if (worker) worker.terminate(); });
  probe(); updatePlan();
})();

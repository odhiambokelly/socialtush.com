/* SocialTush Image Resizer & Cropper. Images are processed on this device only. */
(function () {
  'use strict';
  var $ = TL.$;
  var st = $('ir-status'), stage = $('ir-stage'), view = $('ir-view'), box = $('ir-crop'), editor = $('ir-editor');
  var wIn = $('ir-w'), hIn = $('ir-h'), lock = $('ir-lock'), fmt = $('ir-format'), q = $('ir-quality'), qv = $('ir-qval'), bg = $('ir-bg');
  var img = null, fileName = 'image', fileType = 'image/jpeg', rot = 0, flipH = false, flipV = false;
  var src = document.createElement('canvas'); // oriented source
  var crop = { x: 0, y: 0, w: 0, h: 0 }, aspect = null, scale = 1, outLocked = false;

  var PRESETS = [
    ['Free', null], ['Original', 'orig'], ['1:1', 1], ['4:5', 4 / 5], ['3:2', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16],
    ['Instagram post 1080×1080', [1080, 1080]], ['Instagram portrait 1080×1350', [1080, 1350]], ['Story / Reels 1080×1920', [1080, 1920]],
    ['Facebook cover 851×315', [851, 315]], ['Facebook post 1200×630', [1200, 630]], ['X header 1500×500', [1500, 500]],
    ['LinkedIn banner 1584×396', [1584, 396]], ['YouTube thumbnail 1280×720', [1280, 720]], ['WhatsApp / profile 500×500', [500, 500]],
    ['Passport 35×45 mm (413×531)', [413, 531]], ['Website hero 1920×1080', [1920, 1080]]
  ];
  var presetBox = $('ir-presets');
  presetBox.innerHTML = PRESETS.map(function (p, i) { return '<button type="button" data-i="' + i + '" aria-pressed="' + (i === 0) + '">' + p[0] + '</button>'; }).join('');
  presetBox.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !img) return;
    presetBox.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    var v = PRESETS[+b.dataset.i][1];
    if (v === 'orig') { aspect = null; crop = { x: 0, y: 0, w: src.width, h: src.height }; outLocked = false; }
    else if (Array.isArray(v)) { aspect = v[0] / v[1]; fitCrop(); setOut(v[0], v[1]); outLocked = true; }
    else { aspect = v; if (v) fitCrop(); outLocked = false; }
    syncOut(); drawBox();
  });

  function fitCrop() {
    var W = src.width, H = src.height, w = W, h = W / aspect;
    if (h > H) { h = H; w = H * aspect; }
    crop = { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h };
  }
  function setOut(w, h) { wIn.value = Math.max(1, Math.round(w)); hIn.value = Math.max(1, Math.round(h)); }
  function syncOut() { if (!outLocked) setOut(crop.w, crop.h); info(); }
  function info() {
    $('ir-info').textContent = 'Original ' + (img ? img.width + ' × ' + img.height : '–') + ' px · Crop ' + Math.round(crop.w) + ' × ' + Math.round(crop.h) + ' px · Output ' + wIn.value + ' × ' + hIn.value + ' px';
  }

  function orient() {
    var sw = rot % 180 ? img.height : img.width, sh = rot % 180 ? img.width : img.height;
    src.width = sw; src.height = sh;
    var c = src.getContext('2d'); c.save(); c.translate(sw / 2, sh / 2); c.rotate(rot * Math.PI / 180); c.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    c.drawImage(img, -img.width / 2, -img.height / 2); c.restore();
  }
  function layout() {
    if (!img) return;
    var maxW = stage.clientWidth || 800, maxH = Math.min(560, Math.max(260, window.innerHeight * .6));
    scale = Math.min(maxW / src.width, maxH / src.height, 1);
    view.width = Math.round(src.width * scale); view.height = Math.round(src.height * scale);
    view.getContext('2d').drawImage(src, 0, 0, view.width, view.height);
    drawBox();
  }
  function drawBox() {
    var ox = view.offsetLeft, oy = view.offsetTop;
    box.style.left = (ox + crop.x * scale) + 'px'; box.style.top = (oy + crop.y * scale) + 'px';
    box.style.width = (crop.w * scale) + 'px'; box.style.height = (crop.h * scale) + 'px';
    info();
  }
  function reorient(fn) {
    if (!img) return;
    var oldW = src.width, oldH = src.height, rel = { x: crop.x / oldW, y: crop.y / oldH, w: crop.w / oldW, h: crop.h / oldH };
    fn(); orient();
    // keep a full-image crop when nothing was cropped; otherwise reset to a centred crop of the current aspect
    if (rel.w > .999 && rel.h > .999) crop = { x: 0, y: 0, w: src.width, h: src.height };
    else if (aspect) fitCrop(); else crop = { x: 0, y: 0, w: src.width, h: src.height };
    if (!outLocked) syncOut(); layout();
  }
  $('ir-rotl').addEventListener('click', function () { reorient(function () { rot = (rot + 270) % 360; }); });
  $('ir-rotr').addEventListener('click', function () { reorient(function () { rot = (rot + 90) % 360; }); });
  $('ir-fliph').addEventListener('click', function () { reorient(function () { flipH = !flipH; }); });
  $('ir-flipv').addEventListener('click', function () { reorient(function () { flipV = !flipV; }); });
  $('ir-reset').addEventListener('click', function () {
    if (!img) return; rot = 0; flipH = flipV = false; aspect = null; outLocked = false; orient();
    crop = { x: 0, y: 0, w: src.width, h: src.height };
    presetBox.querySelectorAll('button').forEach(function (x, i) { x.setAttribute('aria-pressed', String(i === 0)); });
    syncOut(); layout(); TL.say(st, 'Reset to the original image.', 'ok');
  });

  // ---- crop dragging
  var drag = null;
  box.addEventListener('pointerdown', function (e) {
    e.preventDefault(); box.setPointerCapture(e.pointerId);
    drag = { h: e.target.dataset.h || 'move', sx: e.clientX, sy: e.clientY, c: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } };
  });
  box.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = (e.clientX - drag.sx) / scale, dy = (e.clientY - drag.sy) / scale, c = drag.c, W = src.width, H = src.height, MIN = 8;
    if (drag.h === 'move') {
      crop.x = Math.min(Math.max(0, c.x + dx), W - c.w); crop.y = Math.min(Math.max(0, c.y + dy), H - c.h);
    } else {
      var left = drag.h.indexOf('w') >= 0, top = drag.h.indexOf('n') >= 0;
      var ax = left ? c.x + c.w : c.x, ay = top ? c.y + c.h : c.y; // fixed anchor corner
      var px = (left ? c.x : c.x + c.w) + dx, py = (top ? c.y : c.y + c.h) + dy;
      px = Math.min(Math.max(0, px), W); py = Math.min(Math.max(0, py), H);
      var w = Math.max(MIN, Math.abs(px - ax)), h = Math.max(MIN, Math.abs(py - ay));
      if (aspect) {
        if (w / h > aspect) w = h * aspect; else h = w / aspect;
        var maxW = left ? ax : W - ax, maxH = top ? ay : H - ay;
        if (w > maxW) { w = maxW; h = w / aspect; } if (h > maxH) { h = maxH; w = h * aspect; }
      }
      crop = { x: left ? ax - w : ax, y: top ? ay - h : ay, w: w, h: h };
    }
    if (!outLocked) syncOut(); drawBox();
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) { box.addEventListener(ev, function () { drag = null; }); });

  // ---- output size
  wIn.addEventListener('input', function () { outLocked = true; if (lock.checked && crop.w) hIn.value = Math.max(1, Math.round(wIn.value * crop.h / crop.w)); info(); });
  hIn.addEventListener('input', function () { outLocked = true; if (lock.checked && crop.h) wIn.value = Math.max(1, Math.round(hIn.value * crop.w / crop.h)); info(); });
  document.querySelectorAll('[data-pct]').forEach(function (b) {
    b.addEventListener('click', function () { if (!img) return; var p = +b.dataset.pct / 100; outLocked = true; setOut(crop.w * p, crop.h * p); info(); });
  });
  function updQ() { qv.textContent = q.value + '%'; $('ir-qrow').hidden = fmt.value === 'image/png'; $('ir-bgrow').hidden = fmt.value !== 'image/jpeg'; }
  q.addEventListener('input', updQ); fmt.addEventListener('change', updQ);

  function render() {
    var ow = Math.max(1, Math.min(16384, parseInt(wIn.value, 10) || 1)), oh = Math.max(1, Math.min(16384, parseInt(hIn.value, 10) || 1));
    var out = document.createElement('canvas'); out.width = ow; out.height = oh;
    var ctx = out.getContext('2d');
    if (fmt.value === 'image/jpeg') { ctx.fillStyle = bg.value; ctx.fillRect(0, 0, ow, oh); }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    // step down in halves for big reductions to keep the result sharp
    var from = src, sx = crop.x, sy = crop.y, sw = crop.w, sh = crop.h;
    while (sw / 2 > ow && sh / 2 > oh) {
      var tmp = document.createElement('canvas'); tmp.width = Math.round(sw / 2); tmp.height = Math.round(sh / 2);
      var tc = tmp.getContext('2d'); tc.imageSmoothingQuality = 'high'; tc.drawImage(from, sx, sy, sw, sh, 0, 0, tmp.width, tmp.height);
      from = tmp; sx = 0; sy = 0; sw = tmp.width; sh = tmp.height;
    }
    ctx.drawImage(from, sx, sy, sw, sh, 0, 0, ow, oh);
    return new Promise(function (res, rej) { out.toBlob(function (b) { b ? res({ blob: b, w: ow, h: oh }) : rej(new Error('Your browser could not create this image format. Try JPG or PNG.')); }, fmt.value, q.value / 100); });
  }
  var lastUrl = null;
  $('ir-go').addEventListener('click', function () {
    if (!img) return TL.say(st, 'Choose an image first.', 'bad');
    TL.say(st, 'Creating image…');
    render().then(function (r) {
      if (r.blob.type !== fmt.value) TL.say(st, 'Your browser does not support saving as ' + fmt.value.split('/')[1].toUpperCase() + '; saved as PNG instead.', 'bad');
      var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[r.blob.type] || 'png';
      var name = fileName + '-' + r.w + 'x' + r.h + '.' + ext;
      TL.download(r.blob, name); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'Image resized to ' + r.w + ' × ' + r.h } }));
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      lastUrl = URL.createObjectURL(r.blob); $('ir-result').src = lastUrl; $('ir-resultbox').hidden = false;
      $('ir-resultinfo').textContent = name + ' · ' + TL.bytes(r.blob.size);
      if (r.blob.type === fmt.value) TL.say(st, '✓ Saved ' + name + ' (' + TL.bytes(r.blob.size) + ').', 'ok');
    }).catch(function (e) { TL.say(st, e.message, 'bad'); });
  });

  // ---- load
  function load(f) {
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(f.name)) return TL.say(st, 'Please choose an image (JPG, PNG, WebP, GIF, BMP, AVIF or SVG).', 'bad');
    var url = URL.createObjectURL(f), im = new Image();
    im.onload = function () {
      if (!im.width || !im.height) return TL.say(st, 'That image has no size and cannot be edited.', 'bad');
      img = im; fileName = f.name.replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '-').slice(0, 60) || 'image'; fileType = f.type;
      rot = 0; flipH = flipV = false; aspect = null; outLocked = false; orient();
      crop = { x: 0, y: 0, w: src.width, h: src.height };
      if (/png|webp|gif|svg/.test(fileType)) fmt.value = /webp/.test(fileType) ? 'image/webp' : 'image/png'; else fmt.value = 'image/jpeg';
      updQ();
      presetBox.querySelectorAll('button').forEach(function (x, i) { x.setAttribute('aria-pressed', String(i === 0)); });
      editor.hidden = false; $('ir-resultbox').hidden = true; syncOut(); layout();
      TL.say(st, f.name + ' loaded (' + im.width + ' × ' + im.height + ' px, ' + TL.bytes(f.size) + '). Drag the box to crop.', 'ok');
    };
    im.onerror = function () { TL.say(st, 'This image could not be opened by your browser.', 'bad'); URL.revokeObjectURL(url); };
    im.src = url;
  }
  TL.dropzone($('ir-drop'), $('ir-file'), function (files) { load(files[0]); });
  window.addEventListener('resize', function () { if (img) layout(); });
  updQ();
  window.IR = { load: load, state: function () { return { crop: crop, out: [+wIn.value, +hIn.value], src: [src.width, src.height], rot: rot }; }, render: render };
})();

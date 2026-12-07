/* SocialTush Color Picker & Gradient Generator. Runs in the browser only. */
(function () {
  'use strict';
  var $ = TL.$;
  var st = $('cp-status');

  // ---------- conversions
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function hexToRgb(h) {
    h = String(h).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3,4}$/i.test(h)) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function rgbToHex(c) { return '#' + [c.r, c.g, c.b].map(function (v) { return clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'); }).join(''); }
  function rgbToHsl(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d) {
      s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
    }
    return { h: h, s: s * 100, l: l * 100 };
  }
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    var k = function (n) { return (n + h / 30) % 12; }, a = s * Math.min(l, 1 - l);
    var f = function (n) { return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); };
    return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
  }
  function parseColor(t) {
    t = String(t).trim().toLowerCase(); var m;
    if ((m = t.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/))) return { r: +m[1], g: +m[2], b: +m[3] };
    if ((m = t.match(/^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?/))) return hslToRgb(+m[1], +m[2], +m[3]);
    var hx = hexToRgb(t); if (hx) return hx;
    var probe = document.createElement('span'); probe.style.color = t; if (!probe.style.color) return null;
    document.body.appendChild(probe); var cs = getComputedStyle(probe).color; probe.remove();
    m = cs.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/); return m ? { r: +m[1], g: +m[2], b: +m[3] } : null;
  }
  function lum(c) { var f = function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  function fmtRgb(c) { return 'rgb(' + Math.round(c.r) + ', ' + Math.round(c.g) + ', ' + Math.round(c.b) + ')'; }
  function fmtHsl(c) { var h = rgbToHsl(c); return 'hsl(' + Math.round(h.h) + ', ' + Math.round(h.s) + '%, ' + Math.round(h.l) + '%)'; }
  function fmtCmyk(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255, k = 1 - Math.max(r, g, b);
    if (k >= 1) return 'cmyk(0%, 0%, 0%, 100%)';
    var p = function (v) { return Math.round((1 - v - k) / (1 - k) * 100) + '%'; };
    return 'cmyk(' + p(r) + ', ' + p(g) + ', ' + p(b) + ', ' + Math.round(k * 100) + '%)';
  }
  function palette(c, kind) {
    var h = rgbToHsl(c), mk = function (dh, s, l) { return rgbToHex(hslToRgb(h.h + dh, s == null ? h.s : s, l == null ? h.l : l)); };
    switch (kind) {
      case 'complementary': return [rgbToHex(c), mk(180)];
      case 'analogous': return [mk(-60), mk(-30), rgbToHex(c), mk(30), mk(60)];
      case 'triadic': return [rgbToHex(c), mk(120), mk(240)];
      case 'tetradic': return [rgbToHex(c), mk(90), mk(180), mk(270)];
      case 'split': return [rgbToHex(c), mk(150), mk(210)];
      case 'shades': return [0, 1, 2, 3, 4, 5, 6].map(function (i) { return mk(0, null, h.l * (1 - i / 7)); });
      case 'tints': return [0, 1, 2, 3, 4, 5, 6].map(function (i) { return mk(0, null, h.l + (100 - h.l) * i / 7); });
      default: return [10, 20, 30, 40, 50, 60, 70, 80, 90].map(function (l) { return mk(0, null, l); }).reverse(); // monochrome scale
    }
  }

  // ---------- picker UI
  var picker = $('cp-picker'), hexIn = $('cp-hex'), rgbIn = $('cp-rgb'), hslIn = $('cp-hsl'), cmykOut = $('cp-cmyk'), sw = $('cp-swatch');
  var cur = { r: 11, g: 127, b: 124 };
  function setColor(c, from) {
    cur = { r: clamp(Math.round(c.r), 0, 255), g: clamp(Math.round(c.g), 0, 255), b: clamp(Math.round(c.b), 0, 255) };
    var hex = rgbToHex(cur);
    if (from !== 'picker') picker.value = hex;
    if (from !== 'hex') hexIn.value = hex.toUpperCase();
    if (from !== 'rgb') rgbIn.value = fmtRgb(cur);
    if (from !== 'hsl') hslIn.value = fmtHsl(cur);
    cmykOut.value = fmtCmyk(cur);
    var cw = contrast(cur, { r: 255, g: 255, b: 255 }), cb = contrast(cur, { r: 0, g: 0, b: 0 });
    sw.style.background = hex; sw.style.color = cw >= cb ? '#fff' : '#000'; sw.textContent = hex.toUpperCase();
    var lab = function (r) { return r >= 7 ? 'AAA ✓' : r >= 4.5 ? 'AA ✓' : r >= 3 ? 'AA large only' : 'Fails'; };
    $('cp-cw').style.background = hex; $('cp-cw').textContent = 'White text: ' + cw.toFixed(2) + ':1 ' + lab(cw);
    $('cp-cb').style.background = hex; $('cp-cb').textContent = 'Black text: ' + cb.toFixed(2) + ':1 ' + lab(cb);
    renderPalette();
    try { localStorage.setItem('st-cp-color', hex); } catch (e) { /* ignore */ }
  }
  function bindText(el, kind) {
    el.addEventListener('input', function () { var c = parseColor(el.value); el.classList.toggle('is-bad', !c); if (c) setColor(c, kind); });
    el.addEventListener('blur', function () { // tidy the field text only; re-rendering here would swallow a click on a palette chip
      el.classList.remove('is-bad'); el.value = kind === 'hex' ? rgbToHex(cur).toUpperCase() : kind === 'rgb' ? fmtRgb(cur) : fmtHsl(cur);
    });
  }
  picker.addEventListener('input', function () { setColor(hexToRgb(picker.value), 'picker'); });
  bindText(hexIn, 'hex'); bindText(rgbIn, 'rgb'); bindText(hslIn, 'hsl');
  document.querySelectorAll('[data-copy]').forEach(function (b) { b.addEventListener('click', function () { TL.copy($(b.dataset.copy).value, st); }); });
  var eye = $('cp-eye');
  if ('EyeDropper' in window) {
    eye.addEventListener('click', function () {
      new window.EyeDropper().open().then(function (r) { setColor(hexToRgb(r.sRGBHex)); TL.say(st, 'Picked ' + r.sRGBHex.toUpperCase() + ' from your screen.', 'ok'); }).catch(function () { /* cancelled */ });
    });
  } else { eye.hidden = true; }
  $('cp-random').addEventListener('click', function () { setColor(hslToRgb(Math.random() * 360, 55 + Math.random() * 35, 35 + Math.random() * 30)); });

  // image colour picking
  var imgCv = $('cp-imgcv');
  TL.dropzone($('cp-imgdrop'), $('cp-imgfile'), function (files) {
    var f = files[0]; if (!/^image\//.test(f.type)) return TL.say(st, 'Please choose an image file.', 'bad');
    var url = URL.createObjectURL(f), im = new Image();
    im.onload = function () {
      var max = 640, sc = Math.min(1, max / Math.max(im.width, im.height));
      imgCv.width = Math.round(im.width * sc); imgCv.height = Math.round(im.height * sc);
      imgCv.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, imgCv.width, imgCv.height); imgCv.hidden = false; URL.revokeObjectURL(url);
      TL.say(st, 'Click anywhere on the image to pick a colour.', 'ok');
      dominant();
    };
    im.onerror = function () { TL.say(st, 'That image could not be opened.', 'bad'); };
    im.src = url;
  });
  imgCv.addEventListener('click', function (e) {
    var r = imgCv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) * imgCv.width / r.width), y = Math.floor((e.clientY - r.top) * imgCv.height / r.height);
    var d = imgCv.getContext('2d').getImageData(x, y, 1, 1).data; setColor({ r: d[0], g: d[1], b: d[2] });
    TL.say(st, 'Picked ' + rgbToHex(cur).toUpperCase() + ' from the image.', 'ok');
  });
  function dominant() {
    var d = imgCv.getContext('2d').getImageData(0, 0, imgCv.width, imgCv.height).data, bins = {};
    for (var i = 0; i < d.length; i += 16) { if (d[i + 3] < 128) continue; var k = (d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4); var b = bins[k] || (bins[k] = { n: 0, r: 0, g: 0, b: 0 }); b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; }
    var top = Object.keys(bins).map(function (k) { var b = bins[k]; return { n: b.n, c: { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n } }; }).sort(function (a, b) { return b.n - a.n; });
    var picked = [];
    top.forEach(function (t) { if (picked.length < 6 && picked.every(function (p) { return Math.abs(p.r - t.c.r) + Math.abs(p.g - t.c.g) + Math.abs(p.b - t.c.b) > 60; })) picked.push(t.c); });
    $('cp-imgpal').innerHTML = chips(picked.map(rgbToHex));
  }

  function chips(list) { return list.map(function (h) { return '<button type="button" class="cp-chip" data-hex="' + h + '" title="Use ' + h.toUpperCase() + '"><span style="background:' + h + '"></span><b>' + h.toUpperCase() + '</b></button>'; }).join(''); }
  var palKind = $('cp-palkind');
  function renderPalette() { $('cp-pal').innerHTML = chips(palette(cur, palKind.value)); }
  palKind.addEventListener('change', renderPalette);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.cp-chip'); if (!b) return;
    setColor(hexToRgb(b.dataset.hex)); TL.copy(b.dataset.hex.toUpperCase(), st);
  });
  $('cp-palcopy').addEventListener('click', function () { TL.copy(palette(cur, palKind.value).map(function (h) { return h.toUpperCase(); }).join(', '), st); });
  $('cp-palcss').addEventListener('click', function () {
    TL.copy(':root {\n' + palette(cur, palKind.value).map(function (h, i) { return '  --color-' + (i + 1) + ': ' + h.toUpperCase() + ';'; }).join('\n') + '\n}', st);
  });

  // ---------- gradient
  var gType = $('gr-type'), gAngle = $('gr-angle'), gShape = $('gr-shape'), gPos = $('gr-pos'), stopsBox = $('gr-stops'), gOut = $('gr-css'), gPrev = $('gr-preview');
  var stops = [{ c: '#0b7f7c', p: 0 }, { c: '#f9d51c', p: 100 }];
  function gradientCss() {
    var list = stops.slice().sort(function (a, b) { return a.p - b.p; }).map(function (s) { return s.c + ' ' + s.p + '%'; }).join(', ');
    if (gType.value === 'radial') return 'radial-gradient(' + gShape.value + ' at ' + gPos.value + ', ' + list + ')';
    if (gType.value === 'conic') return 'conic-gradient(from ' + gAngle.value + 'deg at ' + gPos.value + ', ' + list + ')';
    return 'linear-gradient(' + gAngle.value + 'deg, ' + list + ')';
  }
  function renderStops() {
    stopsBox.innerHTML = stops.map(function (s, i) {
      return '<div class="cp-stop"><input type="color" class="tl-color" data-i="' + i + '" data-k="c" value="' + s.c + '" aria-label="Stop ' + (i + 1) + ' colour">' +
        '<input type="range" min="0" max="100" data-i="' + i + '" data-k="p" value="' + s.p + '" aria-label="Stop ' + (i + 1) + ' position"><span class="tl-mono" style="width:3.2em">' + s.p + '%</span>' +
        (stops.length > 2 ? '<button type="button" class="btn btn-ghost tl-copy" data-del="' + i + '" aria-label="Remove stop ' + (i + 1) + '">✕</button>' : '') + '</div>';
    }).join('');
    $('gr-add').disabled = stops.length >= 6;
  }
  function renderGrad() {
    var css = gradientCss();
    gPrev.style.background = css;
    gOut.value = 'background: ' + stops[0].c + ';\nbackground: ' + css + ';';
    $('gr-angle-val').textContent = gAngle.value + '°';
    $('gr-angle-row').hidden = gType.value === 'radial';
    $('gr-shape-row').hidden = gType.value !== 'radial';
    $('gr-pos-row').hidden = gType.value === 'linear';
  }
  stopsBox.addEventListener('input', function (e) {
    var t = e.target, i = +t.dataset.i; if (isNaN(i)) return;
    if (t.dataset.k === 'c') stops[i].c = t.value; else { stops[i].p = +t.value; t.nextElementSibling.textContent = t.value + '%'; }
    renderGrad();
  });
  stopsBox.addEventListener('click', function (e) { var d = e.target.dataset.del; if (d != null) { stops.splice(+d, 1); renderStops(); renderGrad(); } });
  $('gr-add').addEventListener('click', function () {
    var s = stops.slice().sort(function (a, b) { return a.p - b.p; }), gap = 0, at = 50;
    for (var i = 0; i < s.length - 1; i++) if (s[i + 1].p - s[i].p > gap) { gap = s[i + 1].p - s[i].p; at = Math.round(s[i].p + gap / 2); }
    stops.push({ c: rgbToHex(cur), p: at }); renderStops(); renderGrad();
  });
  $('gr-usecur').addEventListener('click', function () { stops[0].c = rgbToHex(cur); stops[stops.length - 1].c = palette(cur, 'complementary')[1]; renderStops(); renderGrad(); });
  $('gr-random').addEventListener('click', function () {
    var h = Math.random() * 360; stops = [{ c: rgbToHex(hslToRgb(h, 75, 55)), p: 0 }, { c: rgbToHex(hslToRgb(h + 60 + Math.random() * 120, 75, 55)), p: 100 }];
    gAngle.value = Math.round(Math.random() * 36) * 10; renderStops(); renderGrad();
  });
  [gType, gAngle, gShape, gPos].forEach(function (el) { el.addEventListener('input', renderGrad); el.addEventListener('change', renderGrad); });
  $('gr-copy').addEventListener('click', function () { TL.copy(gOut.value, st); });
  $('gr-png').addEventListener('click', function () {
    var cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; var ctx = cv.getContext('2d'), g, W = cv.width, H = cv.height;
    var s = stops.slice().sort(function (a, b) { return a.p - b.p; });
    if (gType.value === 'linear') {
      var a = (+gAngle.value - 90) * Math.PI / 180, len = Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a));
      g = ctx.createLinearGradient(W / 2 - Math.cos(a) * len / 2, H / 2 - Math.sin(a) * len / 2, W / 2 + Math.cos(a) * len / 2, H / 2 + Math.sin(a) * len / 2);
    } else {
      var pos = { center: [.5, .5], top: [.5, 0], bottom: [.5, 1], left: [0, .5], right: [1, .5], 'top left': [0, 0], 'top right': [1, 0], 'bottom left': [0, 1], 'bottom right': [1, 1] }[gPos.value] || [.5, .5];
      var cx = pos[0] * W, cy = pos[1] * H;
      if (gType.value === 'conic' && ctx.createConicGradient) g = ctx.createConicGradient((+gAngle.value - 90) * Math.PI / 180, cx, cy);
      else g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy)));
    }
    s.forEach(function (x) { g.addColorStop(x.p / 100, x.c); });
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    cv.toBlob(function (b) { TL.download(b, 'socialtush-gradient.png'); TL.say(st, 'Gradient image saved (1920 × 1080).', 'ok'); }, 'image/png');
  });

  var start = null; try { start = localStorage.getItem('st-cp-color'); } catch (e) { /* ignore */ }
  setColor(hexToRgb(start || '#0b7f7c') || cur);
  renderStops(); renderGrad();
  window.CP = { hexToRgb: hexToRgb, rgbToHex: rgbToHex, rgbToHsl: rgbToHsl, hslToRgb: hslToRgb, contrast: contrast, palette: palette, parseColor: parseColor, setColor: setColor, gradientCss: gradientCss };
})();

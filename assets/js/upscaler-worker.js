/* SocialTush AI Image Upscaler worker.
 * Runs Real-ESRGAN (general v3, BSD-3) with ONNX Runtime Web on the visitor's device, tile by tile.
 * The image never leaves the browser; all buffers are dropped when the job ends. */
'use strict';
var ORT_DIR = '../vendor/ort-1.20.1/';
var MODEL_DIR = '../models/esrgan/';
var MODELS = { low: 'esrgan-x4v3-denoise-low.onnx', medium: 'esrgan-x4v3-denoise-medium.onnx', high: 'esrgan-x4v3-denoise-high.onnx' };
var sessions = {}, backend = null, ortLoaded = false;

function post(type, data) { self.postMessage(Object.assign({ type: type }, data || {})); }

// a real GPU only: software adapters (SwiftShader, llvmpipe) are far slower than the CPU path
async function realGpu() {
  if (!(self.navigator && navigator.gpu)) return false;
  try {
    var adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || adapter.isFallbackAdapter) return false;
    var info = adapter.info || (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo() : {});
    var desc = [info.vendor, info.architecture, info.device, info.description].join(' ').toLowerCase();
    return !/swiftshader|llvmpipe|software|microsoft basic render/.test(desc);
  } catch (e) { return false; }
}
async function loadOrt(preferGpu) {
  if (ortLoaded) return;
  var gpu = preferGpu ? await realGpu() : false;
  importScripts(ORT_DIR + (gpu ? 'ort.webgpu.min.js' : 'ort.wasm.min.js'));
  ort.env.wasm.wasmPaths = new URL(ORT_DIR, self.location.href).href;
  ort.env.wasm.numThreads = 1;          // GitHub Pages cannot send the headers needed for threads
  ort.env.wasm.proxy = false;
  backend = gpu ? 'webgpu' : 'wasm';
  ortLoaded = true;
}
async function session(noise) {
  if (sessions[noise]) return sessions[noise];
  var url = new URL(MODEL_DIR + MODELS[noise], self.location.href).href;
  var opts = { executionProviders: backend === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' };
  try { sessions[noise] = await ort.InferenceSession.create(url, opts); }
  catch (e) {
    if (backend === 'webgpu') { backend = 'wasm'; sessions[noise] = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] }); }
    else throw e;
  }
  return sessions[noise];
}

// unsharp mask on RGBA data (alpha untouched)
function sharpen(img, amount, radius) {
  var w = img.width, h = img.height, d = img.data, n = w * h, tmp = new Float32Array(n), blur = new Float32Array(n);
  var r = Math.max(1, radius | 0);
  for (var c = 0; c < 3; c++) {
    for (var y = 0; y < h; y++) { // horizontal box blur
      var acc = 0, row = y * w;
      for (var x = -r; x <= r; x++) acc += d[(row + Math.min(w - 1, Math.max(0, x))) * 4 + c];
      for (x = 0; x < w; x++) {
        tmp[row + x] = acc / (2 * r + 1);
        acc += d[(row + Math.min(w - 1, x + r + 1)) * 4 + c] - d[(row + Math.max(0, x - r)) * 4 + c];
      }
    }
    for (x = 0; x < w; x++) { // vertical box blur
      acc = 0;
      for (y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (y = 0; y < h; y++) {
        blur[y * w + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    for (var i = 0; i < n; i++) { var v = d[i * 4 + c], s = v + amount * (v - blur[i]); d[i * 4 + c] = s < 0 ? 0 : s > 255 ? 255 : s; }
  }
  return img;
}

async function upscale(job) {
  var t0 = Date.now();
  await loadOrt(job.preferGpu !== false);
  post('status', { text: 'Loading the AI model (' + (backend === 'webgpu' ? 'GPU' : 'CPU') + ')…', backend: backend });
  var sess = await session(job.noise);
  var bmp = job.bitmap, W = bmp.width, H = bmp.height, S = job.scale, TILE = backend === 'webgpu' ? 192 : 96, PAD = 12;
  var src = new OffscreenCanvas(W, H), sctx = src.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(bmp, 0, 0); bmp.close();
  var srcData = sctx.getImageData(0, 0, W, H).data;
  var hasAlpha = false;
  for (var i = 3; i < srcData.length; i += 4) if (srcData[i] < 255) { hasAlpha = true; break; }
  var out = new OffscreenCanvas(W * S, H * S), octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
  var tilesX = Math.ceil(W / TILE), tilesY = Math.ceil(H / TILE), total = tilesX * tilesY, done = 0;
  var tc = new OffscreenCanvas(1, 1), tctx = tc.getContext('2d');
  var tStart = Date.now();
  post('status', { text: 'Enhancing tile 1 of ' + total + '…', progress: 0, backend: backend });
  for (var ty = 0; ty < tilesY; ty++) {
    for (var tx = 0; tx < tilesX; tx++) {
      await new Promise(function (r) { setTimeout(r, 0); });   // let a Cancel message in between tiles
      if (job.cancelled || cancelledIds[job.id]) throw new Error('cancelled');
      var x = tx * TILE, y = ty * TILE, x0 = Math.max(0, x - PAD), y0 = Math.max(0, y - PAD);
      var x1 = Math.min(W, x + TILE + PAD), y1 = Math.min(H, y + TILE + PAD), tw = x1 - x0, th = y1 - y0;
      var input = new Float32Array(3 * tw * th), plane = tw * th;
      for (var yy = 0; yy < th; yy++) for (var xx = 0; xx < tw; xx++) {
        var si = ((y0 + yy) * W + (x0 + xx)) * 4, di = yy * tw + xx;
        input[di] = srcData[si] / 255; input[plane + di] = srcData[si + 1] / 255; input[2 * plane + di] = srcData[si + 2] / 255;
      }
      var res = await sess.run({ input: new ort.Tensor('float32', input, [1, 3, th, tw]) });
      var o = res.output, od = o.data, OW = tw * 4, OH = th * 4, oplane = OW * OH;
      var img = new ImageData(OW, OH), px = img.data;
      for (var p = 0; p < oplane; p++) {
        var r = od[p] * 255, g = od[oplane + p] * 255, b = od[2 * oplane + p] * 255;
        px[p * 4] = r < 0 ? 0 : r > 255 ? 255 : r; px[p * 4 + 1] = g < 0 ? 0 : g > 255 ? 255 : g; px[p * 4 + 2] = b < 0 ? 0 : b > 255 ? 255 : b; px[p * 4 + 3] = 255;
      }
      if (o.dispose) o.dispose();
      // keep only the tile core (the padding hides seams), scaled to the chosen factor
      var cx = (x - x0) * 4, cy = (y - y0) * 4, cw = Math.min(TILE, W - x) * 4, ch = Math.min(TILE, H - y) * 4;
      tc.width = OW; tc.height = OH; tctx.putImageData(img, 0, 0);
      octx.drawImage(tc, cx, cy, cw, ch, x * S, y * S, cw * S / 4, ch * S / 4);
      done++;
      var el = (Date.now() - tStart) / 1000, left = done < total ? Math.round(el / done * (total - done)) : 0;
      post('status', { text: 'Enhancing tile ' + Math.min(done + 1, total) + ' of ' + total + (left ? ' · about ' + (left >= 60 ? Math.floor(left / 60) + ' min ' + (left % 60) + ' s' : left + ' s') + ' left' : '') + '…', progress: done / total, backend: backend });
    }
  }
  srcData = null;
  var final = octx.getImageData(0, 0, W * S, H * S);
  if (hasAlpha) { // transparency: the model works on colour, the alpha mask is resized with high-quality resampling
    var ac = new OffscreenCanvas(W * S, H * S), actx = ac.getContext('2d'); actx.imageSmoothingQuality = 'high';
    var a0 = new OffscreenCanvas(W, H), a0c = a0.getContext('2d'); a0c.drawImage(src, 0, 0);
    actx.drawImage(a0, 0, 0, W * S, H * S);
    var ad = actx.getImageData(0, 0, W * S, H * S).data;
    for (var k = 3; k < final.data.length; k += 4) final.data[k] = ad[k];
  }
  if (job.sharpen && job.sharpen !== 'off') { post('status', { text: 'Sharpening…', progress: 1, backend: backend }); sharpen(final, job.sharpen === 'strong' ? 0.9 : 0.45, S >= 4 ? 2 : 1); }
  octx.putImageData(final, 0, 0); final = null;
  post('status', { text: 'Saving the image…', progress: 1, backend: backend });
  var type = job.format === 'jpeg' ? 'image/jpeg' : job.format === 'webp' ? 'image/webp' : 'image/png';
  var blob = await out.convertToBlob(type === 'image/png' ? { type: type } : { type: type, quality: 0.92 });
  if (blob.type !== type) type = blob.type;    // some browsers cannot write WebP and fall back to PNG
  post('done', { blob: blob, width: W * S, height: H * S, mime: type, ms: Date.now() - t0, backend: backend, alpha: hasAlpha });
}

var current = null, cancelledIds = {};
self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type === 'cancel') { cancelledIds[m.id] = true; if (current && current.id === m.id) current.cancelled = true; return; }
  if (m.type === 'probe') {
    (async function () { post('probe', { gpu: m.preferGpu === false ? false : await realGpu() }); })();
    return;
  }
  if (m.type !== 'upscale') return;
  if (cancelledIds[m.id]) { if (m.bitmap && m.bitmap.close) m.bitmap.close(); post('cancelled', {}); return; }
  current = m;
  upscale(m).catch(function (err) {
    var msg = String(err && err.message || err);
    if (msg === 'cancelled') post('cancelled', {});
    else post('error', { text: /memory|allocation|OOM/i.test(msg) ? 'Your device ran out of memory for this image. Try 2x, or a smaller image.' : 'The AI model could not process this image: ' + msg.slice(0, 200) });
  }).finally(function () { current = null; });
};

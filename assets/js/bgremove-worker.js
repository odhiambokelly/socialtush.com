/* SocialTush AI Background Remover worker.
 * Runs IS-Net (isnet-general-use, Apache-2.0) with ONNX Runtime Web on the visitor's device.
 * Returns an alpha mask at the original resolution. The image never leaves the browser. */
'use strict';
var BASE = self.ST_WORKER_BASE || self.location.href; // set when started from a blob bootstrap (cross-origin isolated pages)
var ORT_DIR = new URL('../vendor/ort-1.20.1/', BASE).href;
var MODEL_PARTS = ['../models/isnet/isnet-general-use-fp16w.onnx.part1', '../models/isnet/isnet-general-use-fp16w.onnx.part2'];
var MODEL_BYTES = 90643730, MODEL_SHA256 = '539c3378eed76ddcbbe24295767869383291b09a39007046462a62445c56c1ef', CACHE = 'st-models-isnet-v1';
var SIZE = 1024, MEAN = [0.485, 0.456, 0.406], STD = [1, 1, 1];
var sess = null, backend = null;
function post(type, d) { self.postMessage(Object.assign({ type: type }, d || {})); }

async function realGpu() {
  if (!(self.navigator && navigator.gpu)) return false;
  try {
    var a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a || a.isFallbackAdapter) return false;
    var info = a.info || (a.requestAdapterInfo ? await a.requestAdapterInfo() : {});
    return !/swiftshader|llvmpipe|software|microsoft basic render/.test([info.vendor, info.architecture, info.device, info.description].join(' ').toLowerCase());
  } catch (e) { return false; }
}
async function hex(buf) { var d = await crypto.subtle.digest('SHA-256', buf); return Array.from(new Uint8Array(d)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
async function fetchModel() {
  var cache = null;
  try { cache = await caches.open(CACHE); var hit = await cache.match('model'); if (hit) { var b = await hit.arrayBuffer(); if (b.byteLength === MODEL_BYTES) return b; } } catch (e) { cache = null; }
  var out = new Uint8Array(MODEL_BYTES), off = 0;
  for (var i = 0; i < MODEL_PARTS.length; i++) {
    var res = await fetch(new URL(MODEL_PARTS[i], BASE).href);
    if (!res.ok) throw new Error('model download failed (HTTP ' + res.status + ')');
    var reader = res.body.getReader();
    while (true) {
      var r = await reader.read(); if (r.done) break;
      if (off + r.value.length > MODEL_BYTES) throw new Error('model file has an unexpected size');
      out.set(r.value, off); off += r.value.length;
      post('status', { text: 'Downloading the AI model (first time only): ' + Math.round(off / MODEL_BYTES * 100) + '% of ' + Math.round(MODEL_BYTES / 1048576) + ' MB…', progress: off / MODEL_BYTES * 0.6 });
    }
  }
  if (off !== MODEL_BYTES) throw new Error('the model download was incomplete');
  post('status', { text: 'Checking the model file…', progress: 0.6 });
  if ((await hex(out.buffer)) !== MODEL_SHA256) throw new Error('the model file failed its integrity check');
  if (cache) { try { await cache.put('model', new Response(out.buffer.slice(0))); } catch (e) { /* storage full: fine, it downloads again next time */ } }
  return out.buffer;
}
async function load() {
  if (sess) return sess;
  var gpu = await realGpu();
  importScripts(ORT_DIR + (gpu ? 'ort.webgpu.min.js' : 'ort.wasm.min.js'));
  ort.env.wasm.wasmPaths = ORT_DIR; ort.env.wasm.numThreads = 1;
  backend = gpu ? 'webgpu' : 'wasm';
  var buf = await fetchModel();
  post('status', { text: 'Starting the AI model on your ' + (gpu ? 'GPU' : 'CPU') + '…', progress: 0.65 });
  try { sess = await ort.InferenceSession.create(buf, { executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' }); }
  catch (e) { if (!gpu) throw e; backend = 'wasm'; sess = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] }); }
  return sess;
}

async function segment(job) {
  var t0 = Date.now();
  var s = await load();
  post('status', { text: 'Detecting the subject…', progress: 0.7 });
  var bmp = job.bitmap, W = bmp.width, H = bmp.height;
  var c = new OffscreenCanvas(SIZE, SIZE), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, SIZE, SIZE); bmp.close();
  var d = ctx.getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, max = 1;
  for (var i = 0; i < d.length; i += 4) { if (d[i] > max) max = d[i]; if (d[i + 1] > max) max = d[i + 1]; if (d[i + 2] > max) max = d[i + 2]; }
  var x = new Float32Array(3 * n);
  for (var p = 0; p < n; p++) for (var ch = 0; ch < 3; ch++) x[ch * n + p] = (d[p * 4 + ch] / max - MEAN[ch]) / STD[ch];
  var feeds = {}; feeds[s.inputNames[0]] = new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]);
  var res = await s.run(feeds), o = res[s.outputNames[0]].data, lo = Infinity, hi = -Infinity;
  for (p = 0; p < n; p++) { if (o[p] < lo) lo = o[p]; if (o[p] > hi) hi = o[p]; }
  var span = hi - lo || 1, m = new ImageData(SIZE, SIZE), md = m.data;
  for (p = 0; p < n; p++) { var v = (o[p] - lo) / span * 255; md[p * 4] = md[p * 4 + 1] = md[p * 4 + 2] = 255; md[p * 4 + 3] = v; }
  Object.keys(res).forEach(function (k) { if (res[k].dispose) res[k].dispose(); });
  // scale the mask back to the original size with high-quality resampling
  post('status', { text: 'Refining the edges…', progress: 0.9 });
  var mc = new OffscreenCanvas(SIZE, SIZE); mc.getContext('2d').putImageData(m, 0, 0);
  var big = new OffscreenCanvas(W, H), bctx = big.getContext('2d', { willReadFrequently: true }); bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(mc, 0, 0, W, H);
  var full = bctx.getImageData(0, 0, W, H).data, alpha = new Uint8ClampedArray(W * H), fg = 0;
  for (p = 0; p < W * H; p++) { alpha[p] = full[p * 4 + 3]; if (alpha[p] > 127) fg++; }
  self.postMessage({ type: 'done', alpha: alpha, width: W, height: H, coverage: fg / (W * H), ms: Date.now() - t0, backend: backend }, [alpha.buffer]);
}
self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type === 'segment') segment(m).catch(function (err) {
    var msg = String(err && err.message || err);
    post('error', { text: /memory|allocation/i.test(msg) ? 'Your device ran out of memory. Try a smaller image or close other tabs.' : 'The background could not be removed: ' + msg.slice(0, 200) });
  });
};

/* SocialTush AI Ad Studio: SD-Turbo background generator (WebGPU only).
 * Model: stabilityai/sd-turbo (Stability AI Community licence) exported to ONNX for ONNX Runtime Web
 * (schmuell/sd-turbo-ort-web). One denoising step at 512 x 512. Runs only on a real GPU; the page never offers it
 * otherwise. The prompt is tokenised on the page with the CLIP tokenizer and sent here as token ids. */
var ORT_DIR = new URL('/assets/vendor/ort-1.20.1/', self.ST_WORKER_BASE || self.location.href).href;
var BASE = 'https://huggingface.co/schmuell/sd-turbo-ort-web/resolve/main/';
var CACHE = 'st-models-sdturbo-v1';
var FILES = { text_encoder: 'text_encoder/model.onnx', unet: 'unet/model.onnx', vae_decoder: 'vae_decoder/model.onnx' };
var SIGMA = 14.6146, VAE_SCALE = 0.18215;
var sess = null;
function post(type, d) { self.postMessage(Object.assign({ type: type }, d || {})); }

async function fetchModel(name, done, total) {
  var url = BASE + FILES[name], cache = await caches.open(CACHE), hit = await cache.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  var res = await fetch(url); if (!res.ok) throw new Error('Could not download ' + name + ' (HTTP ' + res.status + ')');
  var len = +res.headers.get('content-length') || 0, reader = res.body.getReader(), parts = [], got = 0;
  while (true) { var r = await reader.read(); if (r.done) break; parts.push(r.value); got += r.value.length; post('progress', { text: 'Downloading the image model (first time only): ' + Math.round((done + got) / 1e6) + ' of about ' + Math.round(total / 1e6) + ' MB…' }); }
  var buf = new Uint8Array(got), o = 0; parts.forEach(function (p) { buf.set(p, o); o += p.length; });
  if (len && got !== len) throw new Error('The download of ' + name + ' was incomplete.');
  try { await cache.put(url, new Response(buf)); } catch (e) { /* storage full: keep going without caching */ }
  return buf;
}
async function load() {
  if (sess) return sess;
  importScripts(ORT_DIR + 'ort.webgpu.min.js');
  ort.env.wasm.wasmPaths = ORT_DIR; ort.env.wasm.numThreads = 1;
  var opt = function (dims) { return { executionProviders: ['webgpu'], enableMemPattern: false, enableCpuMemArena: false, freeDimensionOverrides: dims, extra: { session: { disable_prepacking: '1', use_device_allocator_for_initializers: '1', use_ort_model_bytes_directly: '1', use_ort_model_bytes_for_initializers: '1' } } }; };
  var sizes = { text_encoder: 681e6, unet: 1733e6, vae_decoder: 99e6 }, total = 2513e6, done = 0, s = {};
  for (var k of ['text_encoder', 'unet', 'vae_decoder']) {
    var bytes = await fetchModel(k, done, total); done += sizes[k];
    post('progress', { text: 'Starting ' + k.replace('_', ' ') + ' on your graphics card…' });
    s[k] = await ort.InferenceSession.create(bytes, opt(k === 'text_encoder' ? { batch_size: 1 } : k === 'unet' ? { batch_size: 1, num_channels: 4, height: 64, width: 64, sequence_length: 77 } : { batch_size: 1, num_channels_latent: 4, height_latent: 64, width_latent: 64 }));
  }
  sess = s; return s;
}
function f16ToF32(u16) { var out = new Float32Array(u16.length); for (var i = 0; i < u16.length; i++) { var h = u16[i], s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff; out[i] = e === 0 ? s * Math.pow(2, -14) * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024); } return out; }
function f32ToF16(f32) { var out = new Uint16Array(f32.length), fv = new Float32Array(1), iv = new Int32Array(fv.buffer); for (var i = 0; i < f32.length; i++) { fv[0] = f32[i]; var x = iv[0], sign = (x >> 16) & 0x8000, m = (x >> 12) & 0x07ff, e = (x >> 23) & 0xff; if (e < 103) { out[i] = sign; continue; } if (e > 142) { out[i] = sign | 0x7c00; continue; } if (e < 113) { m |= 0x0800; out[i] = sign | ((m >> (114 - e)) + ((m >> (113 - e)) & 1)); continue; } out[i] = sign | ((e - 112) << 10) | (m >> 1); out[i] += m & 1; } return out; }
function toF32(t) { return t.type === 'float16' ? f16ToF32(t.data) : t.data; }
function tensorLike(name, s, f32, dims) { // feed float32 unless the model input is float16
  var meta = s.inputMetadata && s.inputMetadata.find ? s.inputMetadata.find(function (m) { return m.name === name; }) : null;
  return meta && meta.type === 'float16' ? new ort.Tensor('float16', f32ToF16(f32), dims) : new ort.Tensor('float32', f32, dims);
}
function randn(n, seed) { var out = new Float32Array(n), s = seed >>> 0 || 1; function r() { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) + 1) / 4294967297; } for (var i = 0; i < n; i += 2) { var u = r(), v = r(), m = Math.sqrt(-2 * Math.log(u)); out[i] = m * Math.cos(2 * Math.PI * v); if (i + 1 < n) out[i + 1] = m * Math.sin(2 * Math.PI * v); } return out; }

self.onmessage = async function (e) {
  var m = e.data; if (m.type !== 'generate') return;
  try {
    if (!self.navigator.gpu) throw new Error('WebGPU is not available in this browser.');
    if (!Array.isArray(m.ids) || m.ids.length !== 77) throw new Error('Invalid prompt tokens.');
    var s = await load(); var t0 = Date.now();
    post('progress', { text: 'Generating the background…' });
    var te = await s.text_encoder.run({ input_ids: new ort.Tensor('int32', Int32Array.from(m.ids), [1, 77]) });
    var hidden = te.last_hidden_state;
    var n = 4 * 64 * 64, lat = randn(n, m.seed || Date.now()); for (var i = 0; i < n; i++) lat[i] *= SIGMA;
    var scaled = new Float32Array(n), k = 1 / Math.sqrt(SIGMA * SIGMA + 1); for (i = 0; i < n; i++) scaled[i] = lat[i] * k;
    var u = await s.unet.run({ sample: tensorLike('sample', s.unet, scaled, [1, 4, 64, 64]), timestep: new ort.Tensor('int64', BigInt64Array.from([999n]), [1]), encoder_hidden_states: hidden });
    var eps = toF32(u.out_sample || u[Object.keys(u)[0]]), den = new Float32Array(n);
    for (i = 0; i < n; i++) den[i] = (lat[i] - SIGMA * eps[i]) / VAE_SCALE;
    var v = await s.vae_decoder.run({ latent_sample: tensorLike('latent_sample', s.vae_decoder, den, [1, 4, 64, 64]) });
    var img = toF32(v.sample || v[Object.keys(v)[0]]), W = 512, H = 512, px = W * H, rgba = new Uint8ClampedArray(px * 4);
    for (i = 0; i < px; i++) { rgba[i * 4] = (img[i] / 2 + 0.5) * 255; rgba[i * 4 + 1] = (img[px + i] / 2 + 0.5) * 255; rgba[i * 4 + 2] = (img[2 * px + i] / 2 + 0.5) * 255; rgba[i * 4 + 3] = 255; }
    var mean = 0; for (i = 0; i < px * 4; i += 4) mean += rgba[i] + rgba[i + 1] + rgba[i + 2]; mean /= px * 3;
    if (!(mean > 2 && mean < 253)) throw new Error('The model produced a blank image. Try again.');
    self.postMessage({ type: 'done', rgba: rgba.buffer, width: W, height: H, ms: Date.now() - t0 }, [rgba.buffer]);
  } catch (err) { post('error', { message: String(err && err.message || err).slice(0, 300) }); }
};

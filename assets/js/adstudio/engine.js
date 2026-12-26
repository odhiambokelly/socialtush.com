/* SocialTush AI Ad Studio: AI provider interface and device check.
 * Providers implement { id, label, device, load(onProgress), generate(messages, opts) -> {text, ms, tokens}, abort() }.
 * The browser provider runs an open-weight model in a Web Worker. A server provider can be added here later
 * without changing the rest of the studio. Requests run one at a time through a queue. */
(function (root) {
  'use strict';
  var FN = 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/adstudio';

  function isMobile() { return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent); }
  async function realGpu() {
    try {
      if (!navigator.gpu) return null;
      var a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!a || a.isFallbackAdapter) return null;
      var i = a.info || (a.requestAdapterInfo ? await a.requestAdapterInfo() : {}) || {};
      var d = ((i.vendor || '') + ' ' + (i.architecture || '') + ' ' + (i.description || '')).toLowerCase();
      if (/swiftshader|llvmpipe|software|microsoft basic/.test(d)) return null;
      return { name: (i.vendor || 'GPU') + (i.architecture ? ' ' + i.architecture : ''), f16: a.features.has('shader-f16'), maxBuffer: a.limits.maxBufferSize };
    } catch (e) { return null; }
  }
  /** Decide whether this device can run the model, and which one. Never starts a download. */
  async function checkDevice(models) {
    var mem = navigator.deviceMemory || null, cores = navigator.hardwareConcurrency || 2, gpu = await realGpu(), mobile = isMobile();
    var est = null; try { est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) {}
    var free = est && est.quota ? (est.quota - (est.usage || 0)) / 1e6 : null;
    var r = { gpu: gpu, memoryGB: mem, cores: cores, mobile: mobile, isolated: !!root.crossOriginIsolated, freeMB: free ? Math.round(free) : null, threads: root.crossOriginIsolated ? Math.max(1, Math.min(8, cores - 1)) : 1 };
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') { r.ok = false; r.reason = 'This browser does not support Web Workers or WebAssembly, which the AI model needs.'; return r; }
    var useGpu = !!(gpu && gpu.f16 && gpu.maxBuffer >= 268435456);
    r.model = useGpu ? models.gpu : models.cpu; r.device = useGpu ? 'webgpu' : 'wasm'; r.deviceClass = useGpu ? 'gpu' : 'cpu';
    if (free != null && free < r.model.mb * 1.6) { r.ok = false; r.reason = 'Not enough free browser storage for the ' + r.model.mb + ' MB model (about ' + Math.round(free) + ' MB available).'; return r; }
    if (!useGpu) {
      if (mem != null && mem < 4) { r.ok = false; r.reason = 'This device reports ' + mem + ' GB of memory. The AI model needs at least 4 GB without a graphics card, so it would likely crash the browser.'; return r; }
      if (mobile && (mem == null || mem < 6)) { r.ok = false; r.reason = 'On phones without WebGPU the model needs at least 6 GB of memory. Try a computer, or a phone with Chrome and WebGPU.'; return r; }
      r.warn = 'No supported graphics card (WebGPU) was found, so the model will run on your processor' + (r.threads > 1 ? ' with ' + r.threads + ' threads' : ' with one thread') + '. Expect slower writing, and close other heavy tabs first: loading uses up to about ' + Math.round(r.model.mb * 3 / 100) / 10 + ' GB of memory.';
    }
    r.ok = true; return r;
  }

  /** Start a worker. On cross-origin isolated pages Chrome refuses worker scripts loaded straight from GitHub Pages
   * (they lack COEP headers), so a tiny same-origin blob bootstraps the real script by absolute URL. */
  function makeWorker(path, isModule) {
    var abs = new URL(path, location.href).href;
    if (!root.crossOriginIsolated) return new Worker(abs, isModule ? { type: 'module' } : undefined);
    var code = isModule ? 'import ' + JSON.stringify(abs) + ';' : 'self.ST_WORKER_BASE = ' + JSON.stringify(abs) + '; importScripts(' + JSON.stringify(abs) + ');';
    var url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    var w = new Worker(url, isModule ? { type: 'module' } : undefined); setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    return w;
  }

  // ---------------------------------------------------------------- browser provider
  function BrowserProvider(model, device) {
    this.id = 'browser'; this.model = model; this.device = device; this.label = model.label + (device === 'webgpu' ? ' on your graphics card' : ' on your processor');
    this.worker = null; this.pending = {}; this.seq = 0; this.loaded = false; this.loadPromise = null; this.dead = null;
  }
  BrowserProvider.prototype._spawn = function () {
    var self = this;
    this.worker = makeWorker('/assets/js/adstudio/llm-worker.js?v=2', true);
    this.worker.onmessage = function (e) {
      var m = e.data;
      if (m.type === 'progress') { if (self.onProgress) self.onProgress(m); return; }
      if (m.type === 'loaded') { self.loaded = true; self.threads = m.threads; if (self._loadRes) self._loadRes(m); return; }
      var p = self.pending[m.id] || (m.type === 'error' && !m.id ? null : null);
      if (m.type === 'error' && !m.id && self._loadRej) { self._loadRej(new Error(m.message)); return; }
      if (!p) return;
      if (m.type === 'token') { if (p.onToken) p.onToken(m.text, m.tokens); }
      else if (m.type === 'done') { delete self.pending[m.id]; p.res(m); }
      else if (m.type === 'error') { delete self.pending[m.id]; p.rej(new Error(m.message)); }
    };
    this.worker.onerror = function (e) {
      self.dead = self.loaded ? 'The AI model stopped unexpectedly' + (e && e.message ? ' (' + e.message + ')' : '') + '. This usually means the device ran out of memory.' : 'The AI engine could not start' + (e && e.message ? ': ' + e.message : '') + '. If this keeps happening, try another browser such as the latest Chrome or Edge.';
      if (self._loadRej) self._loadRej(new Error(self.dead));
      Object.keys(self.pending).forEach(function (k) { self.pending[k].rej(new Error(self.dead)); }); self.pending = {};
      self.loaded = false; self.loadPromise = null;
    };
  };
  BrowserProvider.prototype.load = function (onProgress) {
    var self = this; this.onProgress = onProgress;
    if (this.loaded) return Promise.resolve({ cached: true });
    if (this.loadPromise) return this.loadPromise;
    if (!this.worker || this.dead) { this.dead = null; this._spawn(); }
    this.loadPromise = new Promise(function (res, rej) { self._loadRes = res; self._loadRej = function (e) { self.loadPromise = null; rej(e); }; });
    this.worker.postMessage({ type: 'load', model: this.model.id, dtype: this.model.dtype, device: this.device });
    return this.loadPromise;
  };
  BrowserProvider.prototype.generate = function (messages, opts) {
    var self = this; opts = opts || {};
    if (!this.loaded) return Promise.reject(new Error('Load the AI model first.'));
    var id = ++this.seq;
    return new Promise(function (res, rej) {
      var timer = setTimeout(function () { self.abort(); }, opts.timeoutMs || 600000);
      self.pending[id] = { res: function (m) { clearTimeout(timer); res(m); }, rej: function (e) { clearTimeout(timer); rej(e); }, onToken: opts.onToken };
      self.worker.postMessage({ type: 'generate', id: id, messages: messages, maxTokens: opts.maxTokens || 400, temperature: opts.temperature || 0 });
    });
  };
  BrowserProvider.prototype.abort = function () { if (this.worker) this.worker.postMessage({ type: 'abort' }); };

  // ---------------------------------------------------------------- test provider (local automated tests only)
  function TestProvider(fn) { this.id = 'test'; this.label = 'Test responder (local tests only, not AI)'; this.model = { id: 'test', label: 'test' }; this.device = 'test'; this.fn = fn; this.loaded = false; }
  TestProvider.prototype.load = function () { this.loaded = true; return Promise.resolve({ cached: true }); };
  TestProvider.prototype.generate = function (messages, opts) { var self = this; return new Promise(function (res, rej) { setTimeout(function () { try { var t = self.fn(messages); if (t instanceof Error) throw t; if (opts && opts.onToken) opts.onToken(t, 1); res({ text: t, tokens: t.split(/\s+/).length, ms: 5 }); } catch (e) { rej(e); } }, 10); }); };
  TestProvider.prototype.abort = function () {};

  // ---------------------------------------------------------------- engine with queue
  var Engine = {
    provider: null, queue: Promise.resolve(), running: 0, waiting: 0, listeners: [],
    use: function (model, device) {
      var testFn = root.__ST_TEST_PROVIDER;
      if (typeof testFn === 'function' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) this.provider = new TestProvider(testFn);
      else this.provider = new BrowserProvider(model, device);
      return this.provider;
    },
    ready: function () { return !!(this.provider && this.provider.loaded); },
    on: function (fn) { this.listeners.push(fn); },
    emit: function (s) { this.listeners.forEach(function (f) { try { f(s); } catch (e) {} }); },
    run: function (messages, opts) {
      var self = this; self.waiting++; self.emit({ waiting: self.waiting });
      var job = self.queue.then(function () {
        self.waiting--; self.running = 1; self.emit({ running: 1, waiting: self.waiting });
        return self.provider.generate(messages, opts);
      });
      self.queue = job.catch(function () {}).then(function () { self.running = 0; self.emit({ running: 0, waiting: self.waiting }); });
      return job;
    },
    abort: function () { if (this.provider) this.provider.abort(); }
  };

  function track(feature, ok, ms, err) {
    try {
      var p = Engine.provider; if (p && p.id === 'test') return;
      var body = JSON.stringify({ action: 'event', feature: feature, ok: !!ok, ms: Math.round(ms || 0), model: p ? p.model.id : null, device: p ? (p.device === 'webgpu' ? 'gpu' : 'cpu') : 'none', error: err ? String(err).slice(0, 150) : null });
      fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  async function api(action, body) {
    var res = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: action }, body || {})) });
    var j = await res.json().catch(function () { return {}; });
    if (!res.ok) { var e = new Error(j.error || ('Request failed (' + res.status + ')')); e.status = res.status; throw e; }
    return j;
  }

  root.STAdEngine = { makeWorker: makeWorker, Engine: Engine, checkDevice: checkDevice, realGpu: realGpu, track: track, api: api, FN: FN };
})(typeof self !== 'undefined' ? self : this);

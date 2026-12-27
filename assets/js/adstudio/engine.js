/* SocialTush AI Ad Studio: AI provider interface and device check.
 * Providers implement { id, label, device, load(onProgress), generate(messages, opts) -> {text, ms, tokens}, abort() }.
 * The browser provider runs an open-weight model in a Web Worker. A server provider can be added here later
 * without changing the rest of the studio. Requests run one at a time through a queue. */
(function (root) {
  'use strict';
  var FN = 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/adstudio';

  /** Threads for the model: at most half the processor (and never more than 6), so the browser, the page and
   * other programs keep enough processor time and nothing lags while the AI writes. */
  function gentleThreads(cores) { return Math.max(1, Math.min(6, Math.floor((cores || 4) / 2))); }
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
    var r = { gpu: gpu, memoryGB: mem, cores: cores, mobile: mobile, isolated: !!root.crossOriginIsolated, freeMB: free ? Math.round(free) : null, threads: root.crossOriginIsolated ? gentleThreads(cores) : 1 };
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') { r.ok = false; r.reason = 'This browser does not support Web Workers or WebAssembly, which the AI model needs.'; return r; }
    var useGpu = !!(gpu && gpu.maxBuffer >= 268435456);
    r.model = useGpu ? models.gpu : models.cpu; r.device = useGpu ? 'webgpu' : 'wasm'; r.deviceClass = useGpu ? 'gpu' : 'cpu';
    if (free != null && free < r.model.mb * 1.2) { r.ok = false; r.reason = 'Not enough free browser storage for the ' + r.model.mb + ' MB model (about ' + Math.round(free) + ' MB available).'; return r; }
    if (!useGpu) {
      if (mem != null && mem < 4) { r.ok = false; r.reason = 'This device reports ' + mem + ' GB of memory. The AI model needs at least 4 GB, so it could make the browser unstable.'; return r; }
      // the larger model is offered only with a graphics card: on processor-only computers it needs well over 1 GB
      // of free memory, which an 8 GB computer with other programs open may not have.
      r.warn = 'No supported graphics card (WebGPU) was found, so the model runs on your processor' + (r.threads > 1 ? ' with ' + r.threads + ' threads' : ' with one thread') + '. Close other heavy tabs for the best speed.';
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

  // ---------------------------------------------------------------- browser provider (llama.cpp WebAssembly via wllama)
  // Loads an official GGUF model file. llama.cpp keeps memory close to the file size (measured 1.3x), where
  // ONNX Runtime needed about 4x and froze 8 GB computers. Measured on the real page: +1.1 GB for a 528 MB file on first download. The model file is cached by the browser (OPFS).
  var WL = '/assets/vendor/wllama-4.1.0/';
  function modelUrl(m) { return root.__ST_MODEL_URL && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? root.__ST_MODEL_URL : 'https://huggingface.co/' + m.id + '/resolve/main/' + m.file; }
  function BrowserProvider(model, device) {
    this.id = 'browser'; this.model = model; this.device = device; this.label = model.label + (device === 'webgpu' ? ' on your graphics card' : ' on your processor');
    this.w = null; this.loaded = false; this.loadPromise = null; this.ctrl = null;
  }
  BrowserProvider.prototype.load = function (onProgress) {
    var self = this;
    if (this.loaded) return Promise.resolve({ cached: true });
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async function () {
      await self.lock();
      var mod = await import(WL + 'index.min.js');
      self.w = new mod.Wllama({ default: new URL(WL + 'wasm/wllama.wasm', location.href).href }, { suppressNativeLog: true });
      var threads = root.crossOriginIsolated ? gentleThreads(navigator.hardwareConcurrency) : 1;
      await self.w.loadModelFromUrl(modelUrl(self.model), {
        n_ctx: 4096, n_batch: 256, n_threads: threads, n_gpu_layers: self.device === 'webgpu' ? 99 : 0,
        progressCallback: function (p) { if (onProgress && p && p.total) onProgress({ loaded: p.loaded, total: p.total }); }
      });
      self.loaded = true; self.everLoaded = true; self.threads = threads;
      return { threads: threads, multithread: root.crossOriginIsolated };
    })().catch(function (e) {
      self.loadPromise = null; try { if (self.w) self.w.exit(); } catch (x) {} self.w = null; if (!(e && e.locked)) self.unlock();
      if (e && e.locked) throw e;
      var m = String(e && e.message || e);
      if (/AccessHandle|removeEntry|modifications are not allowed|NoModificationAllowed|Writable stream/i.test(m)) throw new Error('The model file is in use by another SocialTush tab or an unfinished download. Close other AI Ad Studio tabs, reload this page and try again.');
      throw new Error(/memory|alloc|OOM|out of bounds/i.test(m) ? 'The device ran out of memory while starting the model.' : /fetch|network|Failed to load|HTTP/i.test(m) ? 'The model could not be downloaded (' + m.slice(0, 120) + '). Check your connection and try again.' : /quota|space/i.test(m) ? 'Your browser has no storage space left for the model file.' : m.slice(0, 200));
    });
    return this.loadPromise;
  };
  // One copy of the model per browser: every SocialTush tab shares one lock, so two tabs can never load two models
  // (two copies were what ran an 8 GB computer out of memory). The lock is released when the model is unloaded.
  var LOCK = 'socialtush-adstudio-ai';
  BrowserProvider.prototype.lock = function () {
    var self = this;
    if (self.release || !(navigator.locks && navigator.locks.request)) return Promise.resolve();
    return new Promise(function (res, rej) {
      navigator.locks.request(LOCK, { ifAvailable: true }, function (l) {
        if (!l) { var e = new Error('The AI is already running in another SocialTush tab. Close that tab, or leave it for 3 minutes so its AI rests, then try again here.'); e.locked = true; rej(e); return; }
        return new Promise(function (done) { self.release = done; res(); });
      }).catch(rej);
    });
  };
  BrowserProvider.prototype.unlock = function () { if (this.release) { var r = this.release; this.release = null; r(); } };
  BrowserProvider.prototype.generate = async function (messages, opts) {
    opts = opts || {};
    if (!this.loaded) throw new Error('Load the AI model first.');
    var ctrl = new AbortController(), self = this, text = '', tokens = 0, t0 = performance.now(), interrupted = false;
    this.ctrl = ctrl;
    var timer = setTimeout(function () { ctrl.abort(); }, opts.timeoutMs || 600000);
    try {
      await this.w.createChatCompletion({
        messages: messages, max_tokens: opts.maxTokens || 400, temperature: opts.temperature || 0, repeat_penalty: opts.repeatPenalty || 1.0, repeat_last_n: 128, stream: true, abortSignal: ctrl.signal,
        onData: function (c) { var d = c && c.choices && c.choices[0] && c.choices[0].delta && c.choices[0].delta.content; if (d) { text += d; tokens++; if (opts.onToken) opts.onToken(d, tokens); } }
      });
    } catch (e) {
      if (ctrl.signal.aborted || /abort/i.test(String(e && e.name) + String(e && e.message))) interrupted = true; else throw new Error(String(e && e.message || e).slice(0, 200));
    } finally { clearTimeout(timer); if (self.ctrl === ctrl) self.ctrl = null; }
    if (interrupted && !text) throw new Error('Writing was stopped.');
    return { text: text, tokens: tokens, ms: performance.now() - t0, interrupted: interrupted };
  };
  BrowserProvider.prototype.abort = function () { if (this.ctrl) this.ctrl.abort(); };
  /** Free the model's memory. The file stays cached, so the next request restarts it in a few seconds. */
  BrowserProvider.prototype.unload = function () { if (!this.loaded) return false; try { this.w.exit(); } catch (e) {} this.w = null; this.loaded = false; this.loadPromise = null; this.unlock(); return true; };

  // ---------------------------------------------------------------- test provider (local automated tests only)
  function TestProvider(fn) { this.id = 'test'; this.label = 'Test responder (local tests only, not AI)'; this.model = { id: 'test', label: 'test' }; this.device = 'test'; this.fn = fn; this.loaded = false; }
  TestProvider.prototype.load = function () { this.loaded = true; this.everLoaded = true; return Promise.resolve({ cached: true }); };
  TestProvider.prototype.generate = function (messages, opts) { var self = this; return new Promise(function (res, rej) { setTimeout(function () { try { var t = self.fn(messages); if (t instanceof Error) throw t; if (opts && opts.onToken) opts.onToken(t, 1); res({ text: t, tokens: t.split(/\s+/).length, ms: 5 }); } catch (e) { rej(e); } }, 10); }); };
  TestProvider.prototype.abort = function () {};
  TestProvider.prototype.unload = function () { if (!this.loaded) return false; this.loaded = false; return true; };

  // ---------------------------------------------------------------- engine with queue
  var Engine = {
    provider: null, queue: Promise.resolve(), running: 0, waiting: 0, listeners: [],
    use: function (model, device) {
      var testFn = root.__ST_TEST_PROVIDER;
      if (typeof testFn === 'function' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) this.provider = new TestProvider(testFn);
      else this.provider = new BrowserProvider(model, device);
      return this.provider;
    },
    ready: function () { return !!(this.provider && (this.provider.loaded || this.provider.everLoaded)); },
    lastUsed: 0, idleMs: 180000, idleTimer: null,
    /** After a few idle minutes the model is unloaded to give the memory back to the computer. */
    touch: function () {
      var self = this; self.lastUsed = Date.now(); clearTimeout(self.idleTimer);
      self.idleTimer = setTimeout(function () { self.rest(); }, self.idleMs);
    },
    on: function (fn) { this.listeners.push(fn); },
    emit: function (s) { this.listeners.forEach(function (f) { try { f(s); } catch (e) {} }); },
    run: function (messages, opts) {
      var self = this; self.waiting++; self.emit({ waiting: self.waiting });
      var job = self.queue.then(function () {
        self.waiting--; self.running = 1; self.emit({ running: 1, waiting: self.waiting });
        clearTimeout(self.idleTimer);
        var p = self.provider;
        var start = p.loaded ? Promise.resolve() : (self.emit({ reloading: true }), p.load().then(function () { self.emit({ reloaded: true }); }, function (e) { self.emit({ reloadFailed: String(e && e.message || e) }); throw e; }));
        return start.then(function () { return p.generate(messages, opts); });
      });
      self.queue = job.catch(function () {}).then(function () { self.running = 0; self.emit({ running: 0, waiting: self.waiting }); if (!self.waiting) self.touch(); });
      return job;
    },
    abort: function () { if (this.provider) this.provider.abort(); },
    /** Release the model now if it is not writing (used when the tab is hidden for a while). */
    rest: function () { if (!this.running && !this.waiting && this.provider && this.provider.unload && this.provider.unload()) { clearTimeout(this.idleTimer); this.emit({ released: true }); return true; } return false; }
  };
  // a tab left in the background gives its memory back after one minute
  var hidTimer = null;
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', function () {
    clearTimeout(hidTimer);
    if (document.hidden) hidTimer = setTimeout(function () { Engine.rest(); }, Engine.hiddenMs || 60000);
  });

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

  root.STAdEngine = { gentleThreads: gentleThreads, makeWorker: makeWorker, Engine: Engine, checkDevice: checkDevice, realGpu: realGpu, track: track, api: api, FN: FN };
})(typeof self !== 'undefined' ? self : this);

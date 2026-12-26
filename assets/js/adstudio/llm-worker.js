/* SocialTush AI Ad Studio: language model worker.
 * Runs an open-weight instruction model (Qwen2.5 Instruct, Apache-2.0) with Transformers.js / ONNX Runtime Web,
 * entirely on the visitor's device. Model files download once from Hugging Face and are cached by the browser. */
import * as T from '/assets/vendor/transformers-3.7.2/transformers.min.js';

T.env.allowLocalModels = false;
T.env.useBrowserCache = true;
T.env.backends.onnx.wasm.wasmPaths = '/assets/vendor/transformers-3.7.2/';
T.env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;

let gen = null, loadedKey = '', stopper = null, busy = false;

async function load({ model, dtype, device }) {
  const key = model + '|' + dtype + '|' + device;
  if (gen && loadedKey === key) return { cached: true };
  if (gen) { try { await gen.dispose(); } catch (e) {} gen = null; }
  const files = {};
  gen = await T.pipeline('text-generation', model, {
    dtype, device,
    progress_callback: (p) => {
      if (p.status === 'progress' && p.total) { files[p.file] = [p.loaded, p.total]; let a = 0, b = 0; for (const k in files) { a += files[k][0]; b += files[k][1]; } postMessage({ type: 'progress', loaded: a, total: b, file: p.file }); }
    }
  });
  loadedKey = key;
  return { cached: false, threads: T.env.backends.onnx.wasm.numThreads, isolated: self.crossOriginIsolated };
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      const t0 = performance.now();
      const r = await load(m);
      postMessage({ type: 'loaded', ms: performance.now() - t0, ...r });
    } else if (m.type === 'generate') {
      if (!gen) throw new Error('Model not loaded');
      if (busy) throw new Error('The model is busy with another request');
      busy = true;
      stopper = new T.InterruptableStoppingCriteria();
      let text = '', tokens = 0; const t0 = performance.now();
      const streamer = new T.TextStreamer(gen.tokenizer, {
        skip_prompt: true, skip_special_tokens: true,
        callback_function: (s) => { text += s; tokens++; postMessage({ type: 'token', id: m.id, text: s, tokens }); }
      });
      const opts = { max_new_tokens: m.maxTokens || 400, streamer, stopping_criteria: stopper, repetition_penalty: 1.1 };
      if (m.temperature && m.temperature > 0) { opts.do_sample = true; opts.temperature = m.temperature; opts.top_p = 0.9; } else opts.do_sample = false;
      const out = await gen(m.messages, opts);
      const full = out[0].generated_text.at(-1).content;
      busy = false;
      postMessage({ type: 'done', id: m.id, text: full || text, tokens, ms: performance.now() - t0, interrupted: stopper.interrupted });
    } else if (m.type === 'abort') {
      if (stopper) stopper.interrupt();
    }
  } catch (err) {
    busy = false;
    postMessage({ type: 'error', id: m.id, message: String(err && err.message || err) });
  }
};

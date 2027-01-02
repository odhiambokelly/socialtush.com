/* SocialTush /seo: turns short texts into meaning vectors on the visitor's own device (MiniLM, Apache-2.0). Nothing typed is sent anywhere. */
import { env, pipeline } from '/assets/vendor/transformers-3.7.2/transformers.min.js';
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = '/assets/vendor/transformers-3.7.2/';
env.backends.onnx.wasm.numThreads = 1;
let model = null;
self.onmessage = async ({ data }) => {
  try {
    model ||= pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { revision: '751bff37182d3f1213fa05d7196b954e230abad9', dtype: 'q8', device: 'wasm', progress_callback: (p) => { if (p.status === 'progress' && /onnx$/.test(p.file)) self.postMessage({ id: data.id, load: p.progress / 100 }); } });
    const run = await model, out = [];
    for (let i = 0; i < data.texts.length; i += 32) { out.push(...(await run(data.texts.slice(i, i + 32), { pooling: 'mean', normalize: true })).tolist()); self.postMessage({ id: data.id, done: Math.min(data.texts.length, i + 32) / data.texts.length }); }
    self.postMessage({ id: data.id, vectors: out });
  } catch (e) { model = null; self.postMessage({ id: data.id, error: String(e && e.message || e) }); }
};

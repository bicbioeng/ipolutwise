// Runs Meta's MaskFormer (trained on ADE20K-full, 847 scene classes) off the main thread.
// Output: one class id per pixel on a coarse grid. app.js turns classes into materials and colours.
const VER = '4.3.2';
const SEG_ID = 'onnx-community/maskformer-resnet50-ade20k-full';

let T, model, proc, labels, local = false;
const exists = async u => { try { return (await fetch(u, { method: 'HEAD' })).ok; } catch { return false; } };
const say = (type, extra, transfer) => postMessage({ type, ...extra }, transfer || []);

async function lib() {
  if (T) return T;
  const base = new URL('./', self.location.href).href;
  T = (await exists(base + 'lib/transformers.min.js')) ? await import(base + 'lib/transformers.min.js')
    : await import(`https://cdn.jsdelivr.net/npm/@huggingface/transformers@${VER}/dist/transformers.min.js`);
  if (await exists(base + 'models/' + SEG_ID + '/config.json')) {
    T.env.allowLocalModels = true; T.env.allowRemoteModels = false; T.env.localModelPath = base + 'models/'; local = true;
  } else T.env.allowLocalModels = false;
  if (await exists(base + 'ort/ort-wasm-simd-threaded.asyncify.wasm')) T.env.backends.onnx.wasm.wasmPaths = base + 'ort/';
  return T;
}

async function load() {
  await lib();
  const cb = p => { if (p.status === 'progress' && p.total) say('progress', { file: p.file, loaded: p.loaded, total: p.total }); };
  [proc, model] = await Promise.all([
    T.AutoProcessor.from_pretrained(SEG_ID, { progress_callback: cb }),
    T.AutoModelForUniversalSegmentation.from_pretrained(SEG_ID, { dtype: 'q8', device: 'wasm', progress_callback: cb,
      // The bundled copy splits the weights into two files under 25 MB; Hugging Face serves one file.
      ...(local ? { use_external_data_format: 2 } : {}) }),
  ]);
  const id2 = model.config.id2label;
  labels = Object.keys(id2).sort((a, b) => a - b).map(k => id2[k]);
  say('ready', { labels });
}

// size: shortest edge fed to the model (smaller = faster, coarser)
async function segment({ id, image, size }) {
  const t0 = performance.now();
  proc.image_processor.size = { shortest_edge: size, longest_edge: Math.round(size * 1.67) };
  const raw = new T.RawImage(new Uint8ClampedArray(image.data.buffer), image.width, image.height, 4).rgb();
  const inputs = await proc(raw);
  const out = await model(inputs);
  // Find the class logits [1,Q,C+1] and mask logits [1,Q,h,w] whatever the output names are.
  const ts = Object.values(out).filter(t => t?.dims);
  const cls = ts.find(t => t.dims.length === 3), msk = ts.find(t => t.dims.length === 4);
  const [, Q, C1] = cls.dims, [, , mh, mw] = msk.dims, C = C1 - 1;
  // Per query: best real class and its probability (softmax over C+1, last = "no object").
  const qc = new Int32Array(Q), qp = new Float32Array(Q), cd = cls.data;
  for (let q = 0; q < Q; q++) {
    let mx = -Infinity; for (let c = 0; c < C1; c++) mx = Math.max(mx, cd[q * C1 + c]);
    let s = 0, best = -1, bp = 0;
    for (let c = 0; c < C1; c++) s += Math.exp(cd[q * C1 + c] - mx);
    for (let c = 0; c < C; c++) { const p = Math.exp(cd[q * C1 + c] - mx) / s; if (p > bp) { bp = p; best = c; } }
    qc[q] = best; qp[q] = bp;
  }
  // The mask grid covers the padded image; keep the part that holds the real (resized) image.
  const [rh, rw] = inputs.reshaped_input_sizes[0], [, , ph, pw] = inputs.pixel_values.dims;
  const H = Math.max(1, Math.round(mh * rh / ph)), W = Math.max(1, Math.round(mw * rw / pw));
  const map = new Uint16Array(W * H), conf = new Uint8Array(W * H), md = msk.data, plane = mh * mw;
  const keep = []; for (let q = 0; q < Q; q++) if (qp[q] > 0.2) keep.push(q);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let bs = -1, bc = 0xffff; const o = y * mw + x;
    for (const q of keep) { const s = qp[q] / (1 + Math.exp(-md[q * plane + o])); if (s > bs) { bs = s; bc = qc[q]; } }
    map[y * W + x] = bs > 0.1 ? bc : 0xffff; conf[y * W + x] = Math.round(Math.max(0, bs) * 255);
  }
  say('segmentation', { id, map, conf, width: W, height: H, ms: Math.round(performance.now() - t0) }, [map.buffer, conf.buffer]);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') await load();
    else if (data.type === 'segment') await segment(data);
  } catch (err) { say('error', { id: data.id, stage: data.type, message: String(err?.message || err) }); }
};

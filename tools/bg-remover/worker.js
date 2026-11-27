// AI background-removal worker — RMBG-1.4 via transformers.js (ONNX Runtime Web).
// Receives: { type: 'run', id, pixels: ArrayBuffer (RGBA 1024×1024), size, device }
// Sends:    { type: 'progress', ... } | { type: 'ready', device, dtype }
//                    { type: 'result', id, mask: ArrayBuffer (Uint8, size×size), size, ms }
//                    { type: 'error', id, message }

import { AutoModel, Tensor, env } from './vendor/transformers.min.js';

const MODEL_ID = 'briaai/RMBG-1.4';
const MEAN = 0.5; // RMBG-1.4 normalization: (x/255 - 0.5) / 1

// Models: ./models/ first (offline, see download_model.py), then Hugging Face.
// Either way the browser keeps a cached copy after the first load.
env.allowLocalModels = true;
env.allowRemoteModels = true;
env.localModelPath = new URL('./models/', import.meta.url).href;
env.useBrowserCache = true;
// ONNX Runtime wasm files are served locally (no CDN).
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
env.backends.onnx.wasm.proxy = false; // already inside a worker

let session = null;       // { model, device, dtype, inputName, outputName }
let loading = null;       // pending load Promise
let loadingKey = null;

async function resolveDevice(pref) {
  if (pref === 'wasm') return { device: 'wasm', dtype: 'q8' };
  const adapter = 'gpu' in navigator ? await navigator.gpu.requestAdapter().catch(() => null) : null;
  if (!adapter) {
    if (pref === 'webgpu') throw new Error('WebGPU is not available in this browser.');
    return { device: 'wasm', dtype: 'q8' };
  }
  if (adapter.features.has('shader-f16')) return { device: 'webgpu', dtype: 'fp16' };
  // GPU without fp16: in auto mode stay on WASM (avoids downloading the 176 MB fp32 model)
  return pref === 'webgpu' ? { device: 'webgpu', dtype: 'fp32' } : { device: 'wasm', dtype: 'q8' };
}

async function load(pref) {
  const target = await resolveDevice(pref);
  const key = `${target.device}/${target.dtype}`;
  if (session && loadingKey === key) return session;
  if (loading && loadingKey === key) return loading;

  loadingKey = key;
  loading = (async () => {
    await session?.model?.dispose?.();
    session = null;
    const model = await AutoModel.from_pretrained(MODEL_ID, {
      config: { model_type: 'custom' }, // no config.json needed
      device: target.device,
      dtype: target.dtype,
      progress_callback: (p) => {
        if (p.status === 'progress' && /\.onnx$/.test(p.file || '')) {
          postMessage({ type: 'progress', loaded: p.loaded, total: p.total, file: p.file });
        }
      },
    });
    const s = model.sessions?.model;
    session = {
      model,
      ...target,
      inputName: s?.inputNames?.[0] ?? 'input',
      outputName: s?.outputNames?.[0] ?? 'output',
    };
    postMessage({ type: 'ready', device: target.device, dtype: target.dtype });
    return session;
  })();

  try {
    return await loading;
  } catch (err) {
    loadingKey = null;
    throw err;
  } finally {
    loading = null;
  }
}

function toInputTensor(rgba, size) {
  const plane = size * size;
  const data = new Float32Array(3 * plane);
  for (let i = 0, p = 0; p < plane; i += 4, p++) {
    data[p] = rgba[i] / 255 - MEAN;
    data[plane + p] = rgba[i + 1] / 255 - MEAN;
    data[2 * plane + p] = rgba[i + 2] / 255 - MEAN;
  }
  return new Tensor('float32', data, [1, 3, size, size]);
}

function toHalf(t) {
  const src = t.data;
  if (typeof Float16Array !== 'undefined') return new Tensor('float16', Float16Array.from(src), t.dims);
  const out = new Uint16Array(src.length);
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (let i = 0; i < src.length; i++) {
    f[0] = src[i];
    const x = u[0], sign = (x >>> 16) & 0x8000;
    let exp = ((x >>> 23) & 0xff) - 127 + 15, mant = (x >>> 13) & 0x3ff;
    if (exp <= 0) { out[i] = sign; continue; }        // subnormals → 0 (good enough here)
    if (exp >= 31) { out[i] = sign | 0x7c00; continue; }
    out[i] = sign | (exp << 10) | mant;
  }
  return new Tensor('float16', out, t.dims);
}

function halfToFloat(h) {
  const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

/** Model output → Uint8 mask (0-255). Handles fp16 and applies a sigmoid when needed. */
function toMask(output) {
  let data = output.data;
  if (data instanceof Uint16Array) data = Float32Array.from(data, halfToFloat);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < data.length; i++) { const v = data[i]; if (v < min) min = v; if (v > max) max = v; }
  const logits = min < -1e-3 || max > 1 + 1e-3;
  const mask = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const v = logits ? 1 / (1 + Math.exp(-data[i])) : data[i];
    mask[i] = Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  return mask;
}

async function infer(s, input) {
  try {
    return await s.model({ [s.inputName]: input });
  } catch (err) {
    if (s.dtype !== 'fp16') throw err;
    return await s.model({ [s.inputName]: toHalf(input) }); // fp16 model expecting fp16 inputs
  }
}

self.onmessage = async ({ data: msg }) => {
  if (msg.type !== 'run') return;
  const { id, pixels, size, device = 'auto' } = msg;
  try {
    const s = await load(device);
    const t0 = performance.now();
    const outputs = await infer(s, toInputTensor(new Uint8ClampedArray(pixels), size));
    const out = outputs[s.outputName] ?? Object.values(outputs)[0];
    const mask = toMask(out);
    const [h, w] = out.dims.slice(-2);
    postMessage({ type: 'result', id, mask: mask.buffer, width: w, height: h, ms: performance.now() - t0, device: s.device }, [mask.buffer]);
  } catch (err) {
    postMessage({ type: 'error', id, message: err?.message || String(err) });
  }
};

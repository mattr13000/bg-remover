import { attachImageInput } from '../../shared/image-input.js';
import { colorKeyMask, autoSeed } from './color-key.js';
import { fillHoles, removeIsolatedBg, defringe, stampBrush, erodeAlpha } from './mask-ops.js';
import { t, setLang, detectLang } from './i18n.js';

// ---------- Settings ----------
const MAX_PIXELS = 16_000_000; // Safari canvas limit (~16.7 Mpx)
const MAX_SIDE = 8192;
const MODEL_SIZE = 1024;       // RMBG-1.4 input resolution
const LIVE_PIXELS = 4_000_000; // above this, flat-color mode recomputes on slider release only
const OUTPUT_SUFFIX = '-nobg'; // fixed, does not depend on the UI language

// ---------- DOM ----------
const $ = (s) => document.querySelector(s);
const el = {
  drop: $('#drop'), browse: $('#browse'), viewer: $('#viewer'), compare: $('#compare'),
  result: $('#result'), original: $('#original'), divider: $('#divider'),
  busy: $('#busy'), busyText: $('#busyText'), busyProgress: $('#busyProgress'),
  modeButtons: document.querySelectorAll('[data-mode]'), sections: document.querySelectorAll('[data-for]'),
  aiStatus: $('#aiStatus'), device: $('#device'),
  seeds: $('#seeds'), tolerance: $('#tolerance'), softness: $('#softness'), contiguous: $('#contiguous'),
  tolOut: $('#tolOut'), softOut: $('#softOut'),
  trim: $('#trim'), useBg: $('#useBg'), bgColor: $('#bgColor'),
  fillHoles: $('#fillHoles'), removeIsolated: $('#removeIsolated'), defringe: $('#defringe'), defringeOut: $('#defringeOut'), choke: $('#choke'), chokeOut: $('#chokeOut'), toolButtons: document.querySelectorAll('[data-tool]'),
  brushSize: $('#brushSize'), brushOut: $('#brushOut'), undo: $('#undo'), clearEdits: $('#clearEdits'),
  brushCursor: $('#brushCursor'), back: document.querySelector('.back'), langButtons: document.querySelectorAll('[data-lang]'),
  download: $('#download'), copy: $('#copy'), reset: $('#reset'), info: $('#info'), toast: $('#toast'),
};
const resultCtx = el.result.getContext('2d', { willReadFrequently: true });
const originalCtx = el.original.getContext('2d', { willReadFrequently: true });

// ---------- State ----------
const store = {
  get(k, d) { try { return localStorage.getItem('bg-remover:' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bg-remover:' + k, v); } catch { /* storage unavailable */ } },
};
const state = {
  mode: store.get('mode', 'ai'),
  image: null,      // { name, width, height, pixels: ImageData }
  aiMask: null,     // { canvas, ms, device, alpha }
  seeds: [],
  base: null,       // { mode, alpha, info }: raw alpha of the current mode, before touch-ups
  edits: null,      // Uint8Array: 0 = none, 1 = restored with the brush, 2 = erased with the brush
  undo: [],
  ready: false,
  info: null,       // { key, vars } shown next to the image size
  aiStatus: null,   // { key, vars }
  busy: null,       // { key, vars, progress }
  job: 0,
};
el.device.value = store.get('device', 'auto');

// ---------- Inputs ----------
attachImageInput({
  dropZone: el.drop,
  browseButton: el.browse,
  onImage: ({ bitmap, name }) => loadImage(bitmap, name),
  onError: (msg, code, detail) => toast(code ? t('input.' + code, detail) : msg, true),
});

function loadImage(bitmap, name) {
  let { width, height } = bitmap;
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)), MAX_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));

  el.original.width = el.result.width = w;
  el.original.height = el.result.height = h;
  originalCtx.clearRect(0, 0, w, h);
  originalCtx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  state.image = { name, width: w, height: h, pixels: originalCtx.getImageData(0, 0, w, h) };
  state.aiMask = null;
  state.base = null;
  state.edits = new Uint8Array(w * h);
  state.editsDirty = false;
  state.undo = [];
  updateUndoButtons();
  state.seeds = [autoSeed(state.image.pixels.data, w, h)];
  state.job++;

  el.drop.hidden = true;
  el.viewer.hidden = false;
  el.reset.disabled = false;
  setDivider(50);
  if (scale < 1) toast(t('toast.downscaled', { w, h }));
  render();
}

// ---------- Rendering ----------
function render() {
  if (!state.image) return;
  renderSeeds();
  if (state.mode === 'color') renderColor();
  else renderAi();
}

function setReady(ready, info = null) {
  state.ready = ready;
  state.info = info;
  el.download.disabled = el.copy.disabled = !ready;
  renderInfo();
}

function renderInfo() {
  if (!state.image) { el.info.textContent = ''; return; }
  const size = t('info.size', { w: state.image.width, h: state.image.height });
  el.info.textContent = state.info ? `${size} · ${t(state.info.key, state.info.vars)}` : size;
}

function setAiStatus(key, vars) {
  state.aiStatus = key ? { key, vars } : null;
  el.aiStatus.textContent = key ? t(key, vars) : '';
}

function renderColor() {
  const { width, height, pixels } = state.image;
  const t0 = performance.now();
  const mask = colorKeyMask(pixels.data, width, height, state.seeds, {
    tolerance: +el.tolerance.value,
    softness: +el.softness.value,
    contiguous: el.contiguous.checked,
  });
  const d = pixels.data;
  for (let p = 0, i = 3; p < mask.length; p++, i += 4) if (d[i] < mask[p]) mask[p] = d[i];
  state.base = { mode: 'color', alpha: mask, info: { key: 'info.ms', vars: { ms: Math.round(performance.now() - t0) } } };
  finish();
}

// Cache of the slow touch-ups (fill holes, enclosed background, edge fringe) on big images:
// brush strokes and edge trimming re-run applyPost without changing their inputs.
let regionCache = null;

/** Applies touch-ups (holes, enclosed background, fringe, edge trim, brush) to the base alpha and draws the result. */
function applyPost() {
  if (!state.base || state.base.mode !== state.mode) return;
  const { width, height, pixels } = state.image;
  const src = pixels.data;
  const key = [el.fillHoles.checked, el.removeIsolated.checked, el.defringe.value, el.tolerance.value, el.softness.value,
    ...state.seeds.map((s) => `${s.r},${s.g},${s.b}`)].join('|');
  let alpha, rgb;
  if (regionCache && regionCache.base === state.base && regionCache.key === key) {
    alpha = regionCache.alpha.slice();
    rgb = regionCache.rgb;
  } else {
    alpha = state.base.alpha.slice();
    if (el.fillHoles.checked) fillHoles(alpha, width, height, src);
    // after fillHoles: pockets of pure background color go even if fillHoles brought them back
    if (el.removeIsolated.checked) {
      removeIsolatedBg(alpha, width, height, src, state.seeds,
        { tolerance: +el.tolerance.value, softness: +el.softness.value });
    }
    rgb = new Uint8ClampedArray(src);
    defringe(alpha, width, height, src, rgb, +el.defringe.value);
    regionCache = { base: state.base, key, alpha: alpha.slice(), rgb };
  }
  erodeAlpha(alpha, width, height, +el.choke.value);
  const edits = state.edits;
  if (state.editsDirty) {
    for (let p = 0; p < edits.length; p++) {
      if (edits[p] === 1) alpha[p] = src[p * 4 + 3];
      else if (edits[p] === 2) alpha[p] = 0;
    }
  }
  const out = new ImageData(new Uint8ClampedArray(rgb), width, height);
  const d = out.data;
  for (let p = 0, i = 3; p < alpha.length; p++, i += 4) {
    d[i] = alpha[p];
    if (state.editsDirty && edits[p] === 1) { d[i - 3] = src[i - 3]; d[i - 2] = src[i - 2]; d[i - 1] = src[i - 1]; } // restored = original color
  }
  resultCtx.putImageData(out, 0, 0);
}

function finish() {
  applyPost();
  hideBusy();
  setReady(true, state.base.info);
}

function compositeAi() {
  const { width, height } = state.image;
  resultCtx.save();
  resultCtx.globalCompositeOperation = 'copy';
  resultCtx.drawImage(el.original, 0, 0);
  resultCtx.globalCompositeOperation = 'destination-in';
  resultCtx.imageSmoothingEnabled = true;
  resultCtx.imageSmoothingQuality = 'high';
  resultCtx.drawImage(state.aiMask.canvas, 0, 0, width, height);
  resultCtx.restore();
  if (!state.aiMask.alpha) {
    const d = resultCtx.getImageData(0, 0, width, height).data;
    const alpha = new Uint8ClampedArray(width * height);
    for (let p = 0, i = 3; p < alpha.length; p++, i += 4) alpha[p] = d[i];
    state.aiMask.alpha = alpha;
  }
  const engine = state.aiMask.device === 'webgpu' ? 'WebGPU' : 'WASM';
  state.base = { mode: 'ai', alpha: state.aiMask.alpha, info: { key: 'info.ai', vars: { engine, s: (state.aiMask.ms / 1000).toFixed(1) } } };
  finish();
}

async function renderAi() {
  if (state.aiMask) { compositeAi(); return; }
  const job = state.job;
  setReady(false);
  resultCtx.save();
  resultCtx.globalCompositeOperation = 'copy';
  resultCtx.drawImage(el.original, 0, 0); // show the original while waiting for the mask
  resultCtx.restore();
  showBusy('busy.removing');
  try {
    if (state.aiRun?.job !== job) state.aiRun = { job, promise: runModel() };
    const result = await state.aiRun.promise;
    if (job !== state.job || state.mode !== 'ai') return; // image or mode changed meanwhile
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = result.width;
    maskCanvas.height = result.height;
    const img = new ImageData(result.width, result.height);
    const m = new Uint8Array(result.mask);
    for (let p = 0, i = 3; p < m.length; p++, i += 4) img.data[i] = m[p];
    maskCanvas.getContext('2d').putImageData(img, 0, 0);
    state.aiMask = { canvas: maskCanvas, ms: result.ms, device: result.device };
    compositeAi();
  } catch (err) {
    if (state.aiRun?.job === job) state.aiRun = null;
    if (job !== state.job || state.mode !== 'ai') return;
    hideBusy();
    const offline = /fetch|network|404/i.test(err.message);
    if (offline) setAiStatus('ai.offline');
    else setAiStatus('ai.error', { message: err.message });
    toast(t(offline ? 'toast.aiOffline' : 'toast.aiFailed'), true);
  }
}

// ---------- AI worker ----------
let worker = null;
let nextId = 0;
const pending = new Map();
let fellBackToWasm = false;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      const total = data.total || 0;
      if (total) showBusy('busy.downloading', { loaded: Math.round(data.loaded / 1e6), total: Math.round(total / 1e6) }, data.loaded / total);
      else showBusy('busy.downloadingUnknown');
      return;
    }
    if (data.type === 'ready') {
      setAiStatus('ai.ready', { engine: data.device === 'webgpu' ? 'WebGPU' : 'WASM', dtype: data.dtype });
      showBusy('busy.removing');
      return;
    }
    const p = pending.get(data.id);
    if (!p) return;
    pending.delete(data.id);
    data.type === 'result' ? p.resolve(data) : p.reject(new Error(data.message));
  };
  worker.onerror = (e) => {
    const err = new Error(e.message || t('toast.workerCrashed'));
    for (const p of pending.values()) p.reject(err);
    pending.clear();
    worker = null;
  };
  return worker;
}

function sendToWorker(pixels, device) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ type: 'run', id, pixels, size: MODEL_SIZE, device }, [pixels]);
  });
}

function modelInput() {
  // Stretched to 1024×1024, like the model's original pre-processing
  const c = new OffscreenCanvas(MODEL_SIZE, MODEL_SIZE);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(el.original, 0, 0, MODEL_SIZE, MODEL_SIZE);
  return ctx.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data.buffer;
}

async function runModel() {
  const pref = fellBackToWasm ? 'wasm' : el.device.value;
  try {
    return await sendToWorker(modelInput(), pref);
  } catch (err) {
    if (pref !== 'auto') throw err;
    // WebGPU is flaky on some machines: retry on WASM
    console.warn('[bg-remover] WebGPU failed, falling back to WASM:', err);
    fellBackToWasm = true;
    return await sendToWorker(modelInput(), 'wasm');
  }
}

function showBusy(key, vars = {}, progress = null) {
  state.busy = { key, vars, progress };
  el.busy.hidden = false;
  el.busyText.textContent = t(key, vars);
  el.busyProgress.hidden = progress == null;
  if (progress != null) el.busyProgress.value = progress;
}
function hideBusy() { el.busy.hidden = true; state.busy = null; }

// ---------- Mode ----------
function setMode(mode) {
  state.mode = mode;
  store.set('mode', mode);
  el.modeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  el.sections.forEach((s) => { s.hidden = s.dataset.for !== mode; });
  el.compare.classList.toggle('picking', mode === 'color' && tool === 'none');
  render();
}
el.modeButtons.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

el.device.addEventListener('change', () => {
  store.set('device', el.device.value);
  fellBackToWasm = false;
  worker?.terminate();
  worker = null;
  for (const p of pending.values()) p.reject(new Error('Engine changed'));
  pending.clear();
  setAiStatus(null);
  state.aiMask = null;
  state.aiRun = null;
  if (state.mode === 'ai') render();
});

// ---------- Flat color: eyedropper + settings ----------
function imagePoint(e) {
  const r = el.result.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * el.result.width);
  const y = Math.floor(((e.clientY - r.top) / r.height) * el.result.height);
  if (x < 0 || y < 0 || x >= el.result.width || y >= el.result.height) return null;
  return { x, y };
}

function pickColor(e) {
  const pt = imagePoint(e);
  if (!pt) return;
  const { data, width } = state.image.pixels;
  const i = (pt.y * width + pt.x) * 4;
  const seed = { ...pt, r: data[i], g: data[i + 1], b: data[i + 2] };
  state.seeds = e.shiftKey ? [...state.seeds, seed] : [seed];
  render();
}

function renderSeeds() {
  el.seeds.replaceChildren(...state.seeds.map((s, idx) => {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = `rgb(${s.r},${s.g},${s.b})`;
    const label = document.createElement('span');
    label.textContent = s.auto ? t('color.auto') : '#' + [s.r, s.g, s.b].map((v) => v.toString(16).padStart(2, '0')).join('');
    const del = document.createElement('button');
    del.type = 'button';
    del.title = t('color.remove');
    del.textContent = '×';
    del.addEventListener('click', () => { state.seeds.splice(idx, 1); render(); });
    li.append(sw, label, del);
    return li;
  }));
}

let raf = 0;
const scheduleColor = () => {
  if (state.mode !== 'color' || !state.image) return;
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(render);
};
for (const input of [el.tolerance, el.softness]) {
  const out = input === el.tolerance ? el.tolOut : el.softOut;
  input.addEventListener('input', () => {
    out.textContent = input.value;
    if (state.image && state.image.width * state.image.height <= LIVE_PIXELS) scheduleColor();
  });
  input.addEventListener('change', scheduleColor);
}
el.contiguous.addEventListener('change', scheduleColor);

// ---------- Before / after slider ----------
function setDivider(pct) {
  pct = Math.max(0, Math.min(100, pct));
  el.compare.style.setProperty('--pos', pct + '%');
  el.divider.setAttribute('aria-valuenow', String(Math.round(pct)));
}
function pctFromEvent(e) {
  const r = el.compare.getBoundingClientRect();
  return ((e.clientX - r.left) / r.width) * 100;
}
el.divider.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  el.divider.setPointerCapture(e.pointerId);
  const move = (ev) => setDivider(pctFromEvent(ev));
  const up = () => {
    el.divider.removeEventListener('pointermove', move);
    el.divider.removeEventListener('pointerup', up);
    el.divider.removeEventListener('pointercancel', up);
  };
  el.divider.addEventListener('pointermove', move);
  el.divider.addEventListener('pointerup', up);
  el.divider.addEventListener('pointercancel', up);
});
el.divider.addEventListener('keydown', (e) => {
  const cur = parseFloat(el.compare.style.getPropertyValue('--pos')) || 50;
  if (e.key === 'ArrowLeft') setDivider(cur - 5);
  else if (e.key === 'ArrowRight') setDivider(cur + 5);
});
el.compare.addEventListener('pointerdown', (e) => {
  if (!state.image || e.target === el.divider || el.divider.contains(e.target)) return;
  if (tool !== 'none') { startStroke(e); return; }
  if (state.mode === 'color') pickColor(e);
  else setDivider(pctFromEvent(e)); // in AI mode, a click moves the slider
});

// ---------- Touch-ups: fill holes, trim edges, brush ----------
let tool = 'none';
el.fillHoles.checked = store.get('fillHoles', '0') === '1';
el.fillHoles.addEventListener('change', () => {
  store.set('fillHoles', el.fillHoles.checked ? '1' : '0');
  applyPost();
});

el.removeIsolated.checked = store.get('removeIsolated', '1') === '1';
el.removeIsolated.addEventListener('change', () => {
  store.set('removeIsolated', el.removeIsolated.checked ? '1' : '0');
  applyPost();
});

el.defringe.value = store.get('defringe', '2');
el.defringeOut.textContent = el.defringe.value + ' px';
el.defringe.addEventListener('input', () => {
  el.defringeOut.textContent = el.defringe.value + ' px';
  store.set('defringe', el.defringe.value);
  schedulePost();
});

el.choke.value = store.get('choke', '0');
el.chokeOut.textContent = el.choke.value + ' px';
el.choke.addEventListener('input', () => {
  el.chokeOut.textContent = el.choke.value + ' px';
  store.set('choke', el.choke.value);
  schedulePost();
});

function setTool(name) {
  tool = tool === name ? 'none' : name; // clicking the active tool again turns it off
  el.toolButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  el.compare.classList.toggle('brushing', tool !== 'none');
  el.compare.classList.toggle('picking', tool === 'none' && state.mode === 'color');
  if (tool === 'none') el.brushCursor.hidden = true;
}
el.toolButtons.forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
el.brushSize.addEventListener('input', () => {
  el.brushOut.textContent = el.brushSize.value;
  updateBrushCursorSize();
});

function updateBrushCursorSize() {
  const size = +el.brushSize.value;
  el.brushCursor.style.width = el.brushCursor.style.height = size + 'px';
}
updateBrushCursorSize();

function canvasPoint(e) {
  const r = el.result.getBoundingClientRect();
  const k = el.result.width / r.width;
  return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k, left: e.clientX - r.left, top: e.clientY - r.top };
}

el.compare.addEventListener('pointermove', (e) => {
  if (tool === 'none') return;
  const pt = canvasPoint(e);
  el.brushCursor.hidden = false;
  el.brushCursor.style.left = pt.left + 'px';
  el.brushCursor.style.top = pt.top + 'px';
});
el.compare.addEventListener('pointerleave', () => { el.brushCursor.hidden = true; });

let postRaf = 0;
const schedulePost = () => {
  cancelAnimationFrame(postRaf);
  postRaf = requestAnimationFrame(applyPost);
};

function startStroke(e) {
  if (!state.ready) return;
  e.preventDefault();
  el.compare.setPointerCapture(e.pointerId);
  const value = tool === 'keep' ? 1 : 2;
  const stroke = { idx: [], prev: [] };
  const { width, height } = state.image;
  let last = canvasPoint(e);
  const radius = () => (+el.brushSize.value / 2) * last.k;
  stampBrush(state.edits, width, height, last.x, last.y, radius(), value, stroke);
  state.editsDirty = true;
  schedulePost();

  const move = (ev) => {
    const pt = canvasPoint(ev);
    const r = radius();
    // interpolate so fast mouse moves don't leave gaps
    const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, r / 2)));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      stampBrush(state.edits, width, height, last.x + (pt.x - last.x) * f, last.y + (pt.y - last.y) * f, r, value, stroke);
    }
    last = pt;
    schedulePost();
  };
  const up = () => {
    el.compare.removeEventListener('pointermove', move);
    el.compare.removeEventListener('pointerup', up);
    el.compare.removeEventListener('pointercancel', up);
    if (stroke.idx.length) {
      state.undo.push(stroke);
      if (state.undo.length > 50) state.undo.shift();
    }
    updateUndoButtons();
  };
  el.compare.addEventListener('pointermove', move);
  el.compare.addEventListener('pointerup', up);
  el.compare.addEventListener('pointercancel', up);
}

function undoStroke() {
  const stroke = state.undo.pop();
  if (!stroke) return;
  for (let i = stroke.idx.length - 1; i >= 0; i--) state.edits[stroke.idx[i]] = stroke.prev[i];
  updateUndoButtons();
  applyPost();
}

function updateUndoButtons() {
  el.undo.disabled = el.clearEdits.disabled = state.undo.length === 0;
}
el.undo.addEventListener('click', undoStroke);
el.clearEdits.addEventListener('click', () => {
  state.edits?.fill(0);
  state.undo = [];
  state.editsDirty = false;
  updateUndoButtons();
  applyPost();
});

// ---------- Output ----------
function alphaBounds(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function exportCanvas() {
  const { width, height } = state.image;
  const box = (el.trim.checked && alphaBounds(resultCtx, width, height)) || { x: 0, y: 0, w: width, h: height };
  const c = document.createElement('canvas');
  c.width = box.w;
  c.height = box.h;
  const ctx = c.getContext('2d');
  if (el.useBg.checked) {
    ctx.fillStyle = el.bgColor.value;
    ctx.fillRect(0, 0, box.w, box.h);
  }
  ctx.drawImage(el.result, -box.x, -box.y);
  return c;
}

const exportBlob = () => new Promise((resolve, reject) =>
  exportCanvas().toBlob((b) => (b ? resolve(b) : reject(new Error(t('toast.exportFailed')))), 'image/png'));

function outputName() {
  const base = (state.image?.name || 'image').replace(/\.[^.]+$/, '');
  return `${base}${OUTPUT_SUFFIX}.png`;
}

async function download() {
  if (!state.ready) return;
  const blob = await exportBlob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = outputName();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function copy() {
  if (!state.ready) return;
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    toast(t('toast.copyUnavailable'), true);
    return;
  }
  try {
    // Passing the promise directly keeps the user gesture (required by Safari)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportBlob() })]);
    toast(t('toast.copied'));
  } catch (err) {
    toast(t('toast.copyRefused', { message: err.message }), true);
  }
}

el.download.addEventListener('click', download);
el.copy.addEventListener('click', copy);
el.useBg.addEventListener('change', () => syncBgPreview());
el.bgColor.addEventListener('input', () => { el.useBg.checked = true; syncBgPreview(); });
function syncBgPreview() {
  el.compare.classList.toggle('solid-bg', el.useBg.checked);
  el.compare.style.backgroundColor = el.useBg.checked ? el.bgColor.value : '';
}

el.reset.addEventListener('click', () => {
  state.image = null;
  state.aiMask = null;
  state.base = null;
  state.undo = [];
  updateUndoButtons();
  state.job++;
  el.viewer.hidden = true;
  el.drop.hidden = false;
  el.reset.disabled = true;
  hideBusy();
  setReady(false);
});

// Shortcuts: Ctrl/Cmd+C (with no text selected) copies the result, Ctrl/Cmd+S downloads it, Ctrl/Cmd+Z undoes
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey && !e.metaKey && !e.altKey && tool !== 'none' && (e.key === '[' || e.key === ']')) {
    el.brushSize.value = +el.brushSize.value + (e.key === ']' ? 10 : -10);
    el.brushSize.dispatchEvent(new Event('input'));
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !state.ready) return;
  if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undoStroke(); return; }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
  if (typing) return;
  const key = e.key.toLowerCase();
  if (key === 'c' && !e.shiftKey && (window.getSelection()?.isCollapsed ?? true)) { e.preventDefault(); copy(); }
  if (key === 's') { e.preventDefault(); download(); }
});

// ---------- Toast ----------
let toastTimer = 0;
function toast(msg, isError = false) {
  el.toast.textContent = msg;
  el.toast.classList.toggle('error', isError);
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), isError ? 6000 : 2500);
}

// ---------- Language ----------
el.langButtons.forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));
document.addEventListener('langchange', () => {
  renderInfo();
  if (state.aiStatus) el.aiStatus.textContent = t(state.aiStatus.key, state.aiStatus.vars);
  if (state.busy) el.busyText.textContent = t(state.busy.key, state.busy.vars);
  if (state.image) renderSeeds();
});

// Back link only when the tool runs inside the hub (served from a parent folder, e.g. /bg-remover/tools/bg-remover/)
el.back.hidden = location.pathname.startsWith('/tools/bg-remover/');

// ---------- Startup ----------
setLang(detectLang(), { persist: false });
setMode(state.mode);
setReady(false);

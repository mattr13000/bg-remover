// Alpha mask operations (one byte per pixel).

/**
 * Fill holes: any transparent area that doesn't touch the image border
 * (i.e. fully surrounded by the subject) becomes opaque again.
 * Example: yellow shoes on a yellow background, with a black outline.
 * @param {Uint8ClampedArray} alpha  modified in place
 * @param {Uint8ClampedArray} rgba   source pixels (their original alpha is restored)
 */
export function fillHoles(alpha, width, height, rgba, threshold = 128) {
  const n = width * height;
  const outside = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  const push = (p) => {
    if (!outside[p] && alpha[p] < threshold) { outside[p] = 1; stack[top++] = p; }
  };
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1); }
  while (top > 0) {
    const p = stack[--top];
    const x = p % width;
    if (x > 0) push(p - 1);
    if (x < width - 1) push(p + 1);
    if (p >= width) push(p - width);
    if (p < n - width) push(p + width);
  }
  for (let p = 0; p < n; p++) {
    if (alpha[p] < threshold && !outside[p]) alpha[p] = rgba[p * 4 + 3];
  }
  return alpha;
}

/**
 * Stamps a disc into the touch-up layer and records the previous values for undo.
 * @param {Uint8Array} edits  0 = none, 1 = restore, 2 = erase
 * @param {{idx:number[], prev:number[]}} stroke
 */
export function stampBrush(edits, width, height, cx, cy, r, value, stroke) {
  const r2 = r * r;
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(height - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    const span = r2 - dy * dy;
    if (span < 0) continue;
    const dx = Math.sqrt(span);
    const x0 = Math.max(0, Math.floor(cx - dx)), x1 = Math.min(width - 1, Math.ceil(cx + dx) - 1);
    for (let x = x0, p = y * width + x0; x <= x1; x++, p++) {
      if (edits[p] !== value) {
        stroke.idx.push(p);
        stroke.prev.push(edits[p]);
        edits[p] = value;
      }
    }
  }
}

/**
 * Trims the subject edges by `radius` px (erosion = separable min filter).
 * Removes the background-colored fringe stuck to the outline.
 * @param {Uint8ClampedArray} alpha  modified in place
 */
export function erodeAlpha(alpha, width, height, radius) {
  const r = Math.round(radius);
  if (r <= 0) return alpha;
  const tmp = new Uint8ClampedArray(alpha.length);
  // horizontal pass: alpha → tmp
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let m = 255;
      const x0 = Math.max(0, x - r), x1 = Math.min(width - 1, x + r);
      for (let k = x0; k <= x1; k++) { const v = alpha[row + k]; if (v < m) m = v; }
      tmp[row + x] = m;
    }
  }
  // vertical pass: tmp → alpha
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let m = 255;
      const y0 = Math.max(0, y - r), y1 = Math.min(height - 1, y + r);
      for (let k = y0; k <= y1; k++) { const v = tmp[k * width + x]; if (v < m) m = v; }
      alpha[y * width + x] = m;
    }
  }
  return alpha;
}

/**
 * Removes isolated background areas: pockets of the background color that the
 * main removal couldn't reach (e.g. the gap under an arm or between the legs).
 * A pocket is removed only if its AVERAGE color is very close to a seed color, so
 * areas that are merely similar (e.g. yellow shoes on a yellow background) stay.
 * Its anti-aliased rim is faded with the same tolerance/softness ramp as color keying.
 * @param {Uint8ClampedArray} alpha  modified in place
 * @param {Uint8ClampedArray} rgba   source pixels
 * @param {{r:number,g:number,b:number}[]} seeds  background colors
 * @param {{tolerance:number, softness:number, strict?:number, minArea?:number}} opts
 *        tolerance/softness in % (0-100); strict = max average distance, as a fraction of the tolerance
 */
export function removeIsolatedBg(alpha, width, height, rgba, seeds, { tolerance = 12, softness = 6, strict = 0.4, minArea = 16 } = {}) {
  if (!seeds.length) return alpha;
  const MAX_DIST = Math.sqrt(3 * 255 * 255);
  const t = (tolerance / 100) * MAX_DIST;
  const s = (softness / 100) * MAX_DIST;
  const maxMean = t * strict;
  const n = width * height;

  // distance of each pixel to its closest seed color
  const dist = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    let best = Infinity;
    for (const { r, g, b } of seeds) {
      const dr = rgba[i] - r, dg = rgba[i + 1] - g, db = rgba[i + 2] - b;
      const d2 = dr * dr + dg * dg + db * db;
      if (d2 < best) best = d2;
    }
    dist[p] = Math.sqrt(best);
  }
  // 4-connected neighbor k of pixel p (column x), or -1 outside the image
  const neighbor = (p, x, k) =>
    k === 0 ? (x > 0 ? p - 1 : -1)
    : k === 1 ? (x < width - 1 ? p + 1 : -1)
    : k === 2 ? (p >= width ? p - width : -1)
    : (p < n - width ? p + width : -1);
  const ramp = (d) => (d <= t ? 0 : d >= t + s ? 255 : ((d - t) / s) * 255);

  const mark = new Int32Array(n); // component id of each pixel (0 = none)
  const rim = new Int32Array(n);  // last component whose soft rim reached this pixel
  const comp = new Int32Array(n);
  const stack = new Int32Array(n);
  let id = 0;

  for (let start = 0; start < n; start++) {
    if (mark[start] || alpha[start] === 0 || dist[start] > t) continue;
    id++;
    // 1. collect the connected area of background-colored, still visible pixels
    let size = 0, sum = 0, top = 0;
    mark[start] = id; stack[top++] = start;
    while (top > 0) {
      const p = stack[--top];
      comp[size++] = p; sum += dist[p];
      const x = p % width;
      for (let k = 0; k < 4; k++) {
        const q = neighbor(p, x, k);
        if (q < 0 || mark[q] || alpha[q] === 0 || dist[q] > t) continue;
        mark[q] = id; stack[top++] = q;
      }
    }
    if (size < minArea || sum / size > maxMean) continue;

    // 2. clear it, then fade the soft rim around it (pixels within tolerance + softness)
    top = 0;
    for (let j = 0; j < size; j++) { const p = comp[j]; alpha[p] = 0; stack[top++] = p; }
    while (top > 0) {
      const p = stack[--top];
      const x = p % width;
      for (let k = 0; k < 4; k++) {
        const q = neighbor(p, x, k);
        if (q < 0 || mark[q] === id || rim[q] === id || alpha[q] === 0) continue;
        const a = ramp(dist[q]);
        if (a >= 255) continue; // reached the subject's outline
        rim[q] = id;
        if (a < alpha[q]) alpha[q] = a;
        stack[top++] = q;
      }
    }
  }
  return alpha;
}

/**
 * Removes the background-colored fringe (halo) on the subject's outline.
 * Edge pixels are a mix of the subject and the background: each one is "unmixed"
 * against the nearest removed pixel (background color) and the most subject-like
 * pixel slightly deeper inside, which gives its real coverage. Its alpha is lowered
 * to that coverage and the background's share is taken out of its color.
 * @param {Uint8ClampedArray} alpha  modified in place
 * @param {Uint8ClampedArray} src    original RGBA pixels (read only)
 * @param {Uint8ClampedArray} out    RGBA output, its RGB is modified in place
 * @param {number} radius  width of the edge band to clean, in px
 */
export function defringe(alpha, width, height, src, out, radius = 2) {
  const R = Math.round(radius);
  if (R <= 0) return alpha;
  const n = width * height;
  const CLEAR = 8;            // alpha below this counts as removed
  const MIN_CONTRAST = 40;    // skip when subject and background colors are too close to unmix
  const depth = new Uint8Array(n).fill(255); // 4-connected distance to the nearest removed pixel
  const bgSrc = new Int32Array(n).fill(-1);  // that nearest removed pixel
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (let p = 0; p < n; p++) {
    if (alpha[p] < CLEAR) { depth[p] = 0; bgSrc[p] = p; queue[tail++] = p; }
  }
  if (tail === 0 || tail === n) return alpha;
  const maxDepth = R + 2;
  const visit = (q, p, d) => {
    if (depth[q] <= d) return;
    depth[q] = d; bgSrc[q] = bgSrc[p]; queue[tail++] = q;
  };
  while (head < tail) {
    const p = queue[head++];
    const d = depth[p] + 1;
    if (d > maxDepth) continue;
    const x = p % width;
    if (x > 0) visit(p - 1, p, d);
    if (x < width - 1) visit(p + 1, p, d);
    if (p >= width) visit(p - width, p, d);
    if (p < n - width) visit(p + width, p, d);
  }

  const fixes = [];
  for (let p = 0; p < n; p++) {
    const dp = depth[p];
    if (dp === 0 || dp > R) continue;
    const i = p * 4, b = bgSrc[p] * 4;
    const Br = src[b], Bg = src[b + 1], Bb = src[b + 2];
    // subject color: among deeper pixels nearby, the one least like the background
    const x = p % width, y = (p / width) | 0;
    let best = -1, bestD = -1;
    for (let yy = Math.max(0, y - R); yy <= Math.min(height - 1, y + R); yy++) {
      for (let xx = Math.max(0, x - R); xx <= Math.min(width - 1, x + R); xx++) {
        const q = yy * width + xx;
        if (depth[q] <= dp || alpha[q] < 250) continue;
        const j = q * 4;
        const dr = src[j] - Br, dg = src[j + 1] - Bg, db = src[j + 2] - Bb;
        const dd = dr * dr + dg * dg + db * db;
        if (dd > bestD) { bestD = dd; best = j; }
      }
    }
    if (best < 0 || bestD < MIN_CONTRAST * MIN_CONTRAST) continue;
    // coverage = projection of (C - B) on (F - B)
    const vr = src[best] - Br, vg = src[best + 1] - Bg, vb = src[best + 2] - Bb;
    const cr = src[i] - Br, cg = src[i + 1] - Bg, cb = src[i + 2] - Bb;
    const a = Math.min(1, Math.max(0, (cr * vr + cg * vg + cb * vb) / bestD));
    fixes.push(p, a, best);
  }

  // applied afterwards so every pixel was measured on the untouched mask
  for (let k = 0; k < fixes.length; k += 3) {
    const p = fixes[k], a = fixes[k + 1], f = fixes[k + 2];
    const i = p * 4, b = bgSrc[p] * 4;
    const na = Math.round(a * 255);
    if (na < alpha[p]) alpha[p] = na;
    if (a > 0.99) continue;
    // take the background's share out of the color: C = a·F + (1 − a)·B  →  F = (C − (1 − a)·B) / a
    if (a < 0.15) { out[i] = src[f]; out[i + 1] = src[f + 1]; out[i + 2] = src[f + 2]; continue; }
    for (let c = 0; c < 3; c++) out[i + c] = (src[i + c] - (1 - a) * src[b + c]) / a;
  }
  return alpha;
}

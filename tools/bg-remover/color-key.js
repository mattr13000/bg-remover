// Flat-color removal (magic wand).
// Returns an alpha mask as a Uint8ClampedArray (0 = transparent, 255 = opaque), one byte per pixel.

const MAX_DIST = Math.sqrt(3 * 255 * 255); // max RGB distance ≈ 441.7

/**
 * @param {Uint8ClampedArray} rgba  RGBA pixels of the source image
 * @param {number} width
 * @param {number} height
 * @param {{x:number,y:number,r:number,g:number,b:number}[]} seeds  colors to remove (+ starting point)
 * @param {{tolerance:number, softness:number, contiguous:boolean}} opts  tolerance/softness in % (0-100)
 */
export function colorKeyMask(rgba, width, height, seeds, { tolerance = 12, softness = 6, contiguous = true } = {}) {
  const n = width * height;
  const alpha = new Uint8ClampedArray(n).fill(255);
  if (!seeds.length) return alpha;

  const t = (tolerance / 100) * MAX_DIST;
  const s = (softness / 100) * MAX_DIST;
  const t2 = t * t;
  const outer = t + s;
  const outer2 = outer * outer;

  // alpha for a squared distance: 0 within tolerance, linear ramp across the softness band
  const alphaFor = (d2) => {
    if (d2 <= t2) return 0;
    if (d2 >= outer2) return 255;
    return ((Math.sqrt(d2) - t) / s) * 255;
  };

  for (const seed of seeds) {
    const { r, g, b } = seed;
    const dist2 = (i) => {
      const dr = rgba[i] - r, dg = rgba[i + 1] - g, db = rgba[i + 2] - b;
      return dr * dr + dg * dg + db * db;
    };

    if (!contiguous) {
      for (let p = 0, i = 0; p < n; p++, i += 4) {
        const a = alphaFor(dist2(i));
        if (a < alpha[p]) alpha[p] = a;
      }
      continue;
    }

    // 4-connected flood fill from the clicked point
    const sx = Math.min(width - 1, Math.max(0, Math.floor(seed.x)));
    const sy = Math.min(height - 1, Math.max(0, Math.floor(seed.y)));
    const visited = new Uint8Array(n);
    const stack = new Int32Array(n);
    let top = 0;
    const start = sy * width + sx;
    stack[top++] = start;
    visited[start] = 1;

    while (top > 0) {
      const p = stack[--top];
      const a = alphaFor(dist2(p * 4));
      if (a >= 255) continue; // edge: pixel stays opaque, don't spread past it
      if (a < alpha[p]) alpha[p] = a;

      const x = p % width;
      if (x > 0 && !visited[p - 1]) { visited[p - 1] = 1; stack[top++] = p - 1; }
      if (x < width - 1 && !visited[p + 1]) { visited[p + 1] = 1; stack[top++] = p + 1; }
      if (p >= width && !visited[p - width]) { visited[p - width] = 1; stack[top++] = p - width; }
      if (p < n - width && !visited[p + width]) { visited[p + width] = 1; stack[top++] = p + width; }
    }
  }
  return alpha;
}

/** Automatic starting point: the image corner whose color most other corners share (typical plain background). */
export function autoSeed(rgba, width, height) {
  const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]];
  let best = corners[0], bestScore = -1;
  for (const [x, y] of corners) {
    const i = (y * width + x) * 4;
    let score = 0;
    for (const [x2, y2] of corners) {
      const j = (y2 * width + x2) * 4;
      const d = Math.abs(rgba[i] - rgba[j]) + Math.abs(rgba[i + 1] - rgba[j + 1]) + Math.abs(rgba[i + 2] - rgba[j + 2]);
      if (d < 30) score++;
    }
    if (score > bestScore) { best = [x, y]; bestScore = score; }
  }
  const i = (best[1] * width + best[0]) * 4;
  return { x: best[0], y: best[1], r: rgba[i], g: rgba[i + 1], b: rgba[i + 2], auto: true };
}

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

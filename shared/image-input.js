/**
 * shared/image-input.js
 * Common image input for local tools: drag & drop, paste (Ctrl/Cmd+V), file picker.
 *
 * Usage:
 *   import { attachImageInput } from '../../shared/image-input.js';
 *   const detach = attachImageInput({
 *     dropZone: document.querySelector('#drop'),
 *     browseButton: document.querySelector('#browse'),   // optional
 *     onImage: ({ bitmap, blob, name }) => { ... },
 *     onError: (message, code, detail) => { ... },       // optional
 *   });
 *
 * - Paste is listened to on the whole document (ignored while typing in a text field).
 * - Drops are accepted anywhere in the window; dropZone just gets the `is-dragover` class
 *   (and `document.body` gets `is-dragging`) for visual feedback.
 * - EXIF orientation is applied.
 * - Errors come with an English message plus a stable code so the host app can translate them:
 *   'not-image' | 'cors' | 'http' (detail: { status }) | 'not-image-url' | 'heic' | 'decode'.
 */

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico|heic|heif)$/i;

const MESSAGES = {
  'not-image': "What you dropped isn't an image.",
  cors: 'The source site blocks reading this image. Copy the image instead, then paste it here.',
  http: "Couldn't fetch the image (HTTP {status}).",
  'not-image-url': "The dropped link doesn't point to an image.",
  heic: "This browser can't read HEIC. Convert it to JPEG/PNG first (or use Safari).",
  decode: "Couldn't read this image (unsupported format or corrupted file).",
};

export class ImageInputError extends Error {
  constructor(code, detail = {}) {
    super(MESSAGES[code].replace(/\{(\w+)\}/g, (m, k) => (k in detail ? detail[k] : m)));
    this.code = code;
    this.detail = detail;
  }
}

export function attachImageInput({
  dropZone = null,
  browseButton = null,
  onImage,
  onError = (msg) => console.warn(msg),
  accept = 'image/*',
} = {}) {
  if (typeof onImage !== 'function') throw new Error('attachImageInput: onImage is required');

  const fail = (err) => onError(err?.message || String(err), err?.code ?? null, err?.detail ?? {});

  const handle = async (source) => {
    try {
      const { blob, name } = await source;
      const bitmap = await decodeImage(blob);
      onImage({ bitmap, blob, name });
    } catch (err) {
      fail(err);
    }
  };

  // ---------- Browse ----------
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = accept;
  fileInput.hidden = true;
  document.body.appendChild(fileInput);
  const onFileChange = () => {
    const file = fileInput.files?.[0];
    fileInput.value = ''; // allows picking the same file again
    if (file) handle(Promise.resolve({ blob: file, name: file.name }));
  };
  const openPicker = () => fileInput.click();
  fileInput.addEventListener('change', onFileChange);
  browseButton?.addEventListener('click', openPicker);

  // ---------- Paste ----------
  const onPaste = (e) => {
    if (isEditable(e.target)) return;
    const source = fromDataTransfer(e.clipboardData, 'pasted');
    if (!source) return;
    e.preventDefault();
    handle(source);
  };
  document.addEventListener('paste', onPaste);

  // ---------- Drag & drop ----------
  let depth = 0;
  const setDragging = (on) => {
    document.body.classList.toggle('is-dragging', on);
    dropZone?.classList.toggle('is-dragover', on);
  };
  const hasPayload = (e) => {
    const types = Array.from(e.dataTransfer?.types || []);
    return types.includes('Files') || types.includes('text/uri-list') || types.includes('text/html');
  };
  const onDragEnter = (e) => {
    if (!hasPayload(e)) return;
    e.preventDefault();
    if (depth++ === 0) setDragging(true);
  };
  const onDragOver = (e) => {
    if (!hasPayload(e)) return;
    e.preventDefault(); // required, otherwise the browser opens the image
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e) => {
    if (!hasPayload(e)) return;
    if (--depth <= 0) { depth = 0; setDragging(false); }
  };
  const onDrop = (e) => {
    if (!hasPayload(e)) return;
    e.preventDefault();
    depth = 0;
    setDragging(false);
    const source = fromDataTransfer(e.dataTransfer, 'dropped');
    if (source) handle(source);
    else fail(new ImageInputError('not-image'));
  };
  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);

  // ---------- Teardown ----------
  return function detach() {
    fileInput.removeEventListener('change', onFileChange);
    fileInput.remove();
    browseButton?.removeEventListener('click', openPicker);
    document.removeEventListener('paste', onPaste);
    window.removeEventListener('dragenter', onDragEnter);
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onDrop);
    setDragging(false);
  };
}

/**
 * Extracts an image from a DataTransfer (clipboard or drop).
 * Returns a Promise<{blob, name}>, or null if there is nothing usable.
 */
function fromDataTransfer(dt, label) {
  if (!dt) return null;

  // 1. Files (Explorer / Finder, or a copied image)
  for (const file of Array.from(dt.files || [])) {
    if (isImageFile(file)) return Promise.resolve({ blob: file, name: file.name || `image-${label}.png` });
  }
  // 2. Items (some screenshots only show up here)
  for (const item of Array.from(dt.items || [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return Promise.resolve({ blob: file, name: file.name || `image-${label}.png` });
    }
  }
  // 3. URL (image dragged from another web page)
  const url = extractImageUrl(dt);
  if (url) return fetchImage(url);

  return null;
}

function extractImageUrl(dt) {
  const html = dt.getData?.('text/html');
  if (html) {
    const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (m) return m[1];
  }
  const uri = (dt.getData?.('text/uri-list') || '').split('\n').find((l) => l && !l.startsWith('#'));
  if (uri) return uri.trim();
  const text = (dt.getData?.('text/plain') || '').trim();
  if (/^(https?:|data:image\/)/i.test(text) && !/\s/.test(text)) return text;
  return null;
}

async function fetchImage(url) {
  let res;
  try {
    res = await fetch(url, { mode: 'cors' });
  } catch {
    throw new ImageInputError('cors');
  }
  if (!res.ok) throw new ImageInputError('http', { status: res.status });
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) throw new ImageInputError('not-image-url');
  const name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || '') || 'image-web.png';
  return { blob, name };
}

/** Decodes a Blob into an ImageBitmap with EXIF orientation applied. */
export async function decodeImage(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    // Fallback through <img> (SVG and a few exotic formats)
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return await createImageBitmap(img);
    } catch {
      const heic = /hei[cf]/i.test(blob.type) || /\.hei[cf]$/i.test(blob.name || '');
      throw new ImageInputError(heic ? 'heic' : 'decode');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function isImageFile(file) {
  return file.type.startsWith('image/') || (!file.type && IMAGE_EXT.test(file.name));
}

function isEditable(el) {
  if (!el || el === document.body) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    return ['text', 'search', 'url', 'email', 'password', 'number', 'tel'].includes(el.type);
  }
  return false;
}

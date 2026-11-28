// Link with the local server (serve.py + localserver.py).
// - Shows the server version, a "server stopped" banner and a "new version available" banner.
// - Reports an unsaved image (POST /api/busy), so that a newer copy taking over the port, or the hub,
//   asks before stopping this one.
// The files are static: nothing here reloads the page or restarts the server.
// When the tool is served by something else (the hub, any static server), /api/health is missing
// or belongs to another app, and all of this stays silent.
import { t } from './i18n.js';

const API = new URL('../../api/', import.meta.url);   // repo root = where serve.py serves /api/
const el = { banners: document.querySelector('#serverBanners'), version: document.querySelector('#serverVersion') };
let health = null;   // last /api/health seen, null when not served by serve.py
let fails = 0;
let unsaved = false;

function render() {
  if (!health) return;
  const down = fails >= 2;
  const b = [];
  if (down) b.push(`<div class="banner"><span>⚠ ${esc(t('server.down'))}</span></div>`);
  else if (health.update?.available) {
    const link = health.update.url
      ? ` <a class="btn small" href="${esc(health.update.url)}" target="_blank" rel="noopener">${esc(t('server.updateLink'))} ↗</a>` : '';
    b.push(`<div class="banner"><span>${esc(t('server.update'))}</span>${link}</div>`);
  }
  el.banners.innerHTML = b.join('');
  el.version.textContent = t('server.version', { version: health.version });
}

function connect() {
  const es = new EventSource(new URL('events', API));
  es.addEventListener('health', (e) => {
    const restarted = health && JSON.parse(e.data).started !== health.started;
    health = JSON.parse(e.data);
    fails = 0;
    if (restarted && unsaved) postBusy(true);   // a new server forgot it
    render();
  });
  es.onerror = () => {
    es.close();
    fails++;
    render();
    setTimeout(connect, fails === 1 ? 200 : 2000);   // a short cut is not worth a banner
  };
}

function postBusy(busy) {
  fetch(new URL('busy', API), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ busy }), keepalive: true,
  }).catch(() => { /* server stopped: nothing to tell */ });
}

/** The page has (true) or no longer has (false) a result that was neither downloaded nor copied. */
export function setUnsaved(value) {
  value = Boolean(value);
  if (value === unsaved) return;
  unsaved = value;
  if (health) postBusy(value);
}

export async function startServerLink() {
  try {
    const r = await fetch(new URL('health', API), { cache: 'no-store' });
    const h = r.ok ? await r.json() : null;
    if (h?.app !== 'bg-remover') return;
    health = h;
  } catch { return; }
  render();
  connect();
  document.addEventListener('langchange', render);
  // Closing the tab: the image is gone, so it no longer counts as unsaved work
  window.addEventListener('pagehide', () => { if (unsaved) postBusy(false); });
  window.addEventListener('pageshow', (e) => { if (e.persisted && unsaved) postBusy(true); });
  if (unsaved) postBusy(true);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

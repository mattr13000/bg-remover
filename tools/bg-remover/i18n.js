// UI strings (EN / FR) and language handling.
// Language order: saved choice > browser languages (navigator.languages) > English.
// Static HTML uses data-i18n (text), data-i18n-html (trusted markup), data-i18n-title, data-i18n-aria.

const STRINGS = {
  en: {
    'doc.title': 'Background remover — transparent PNG in your browser',
    'app.title': 'Background remover',
    'lang.label': 'Language',
    'mode.label': 'Mode',
    'mode.ai': 'AI',
    'mode.color': 'Flat color',

    'drop.title': 'Drop an image here',
    'drop.paste': 'or paste it with <kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>V</kbd>',
    'drop.browse': 'Browse…',
    'drop.note': 'PNG, JPEG, WebP, GIF, AVIF… Nothing is uploaded.',
    'drop.overlay': 'Drop to load the image',

    'compare.label': 'Before / after',
    'compare.before': 'Before',
    'compare.after': 'After',

    'ai.title': 'AI mode',
    'ai.desc': 'Finds the subject on its own: people, objects, animals.',
    'ai.advanced': 'Advanced',
    'ai.engine': 'Engine',
    'ai.engine.auto': 'Auto',
    'ai.engine.webgpu': 'WebGPU (fast)',
    'ai.engine.wasm': 'WASM (works everywhere)',
    'ai.ready': 'Model ready ({engine}, {dtype}).',
    'ai.offline': 'Model not found: no connection and nothing in ./models/. Run download_model.py once (see README).',
    'ai.error': 'Error: {message}',

    'color.title': 'Flat color',
    'color.desc': 'Click the color to remove. <kbd>Shift</kbd>+click to add another one.',
    'color.tolerance': 'Tolerance',
    'color.softness': 'Softness',
    'color.contiguous': 'Contiguous area only',
    'color.auto': 'auto',
    'color.remove': 'Remove',

    'touch.title': 'Touch-up',
    'touch.removeIsolated': 'Remove enclosed background',
    'touch.removeIsolated.tip': 'Also removes background-colored pockets the subject surrounds (e.g. under an arm, between the legs). Colors that are only close, like yellow shoes, are kept',
    'touch.fillHoles': 'Fill holes',
    'touch.fillHoles.tip': 'Brings back removed areas that the subject fully surrounds (e.g. yellow shoes on a yellow background)',
    'touch.defringe': 'Clean edge fringe',
    'touch.defringe.tip': 'Removes the background color mixed into the outline (halo) without eating into the subject. 0 = off',
    'touch.choke': 'Trim edges',
    'touch.choke.tip': 'Shrinks the subject outline to remove the background-colored fringe',
    'touch.brush': 'Brush',
    'touch.restore': '✚ Restore',
    'touch.erase': '— Erase',
    'touch.size': 'Brush size',
    'touch.undo': 'Undo',
    'touch.clear': 'Clear all',
    'touch.hint': 'While touching up, removed areas stay visible as a ghost. <kbd>[</kbd> <kbd>]</kbd> size.',

    'out.title': 'Output',
    'out.trim': 'Crop to subject',
    'out.bg': 'Background color',
    'out.download': 'Download',
    'out.copy': 'Copy',
    'out.reset': 'New image',
    'out.shortcuts': '<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd> copy · <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>S</kbd> download',

    'info.size': '{w}×{h} px',
    'info.ms': '{ms} ms',
    'info.ai': 'AI {engine} · {s} s',

    'busy.removing': 'Removing background…',
    'busy.downloading': 'Downloading the model… {loaded} / {total} MB',
    'busy.downloadingUnknown': 'Downloading the model…',

    'toast.downscaled': 'Image downscaled to {w}×{h} px (browser limit).',
    'toast.aiOffline': "Couldn't download the AI model. Flat-color mode works without it.",
    'toast.aiFailed': 'AI background removal failed. Try flat-color mode, or change the engine under Advanced.',
    'toast.copyUnavailable': 'Copy is not available here: open the tool through http://localhost.',
    'toast.copied': 'Image copied — paste it anywhere.',
    'toast.copyRefused': 'The browser refused the copy: {message}',
    'toast.exportFailed': 'PNG export failed.',
    'toast.workerCrashed': 'The AI worker crashed (the tool must be served over http://, not opened as file://).',

    'input.not-image': "What you dropped isn't an image.",
    'input.cors': "The source site blocks reading this image. Right-click it → “Copy image”, then press Ctrl/Cmd+V here.",
    'input.http': "Couldn't fetch the image (HTTP {status}).",
    'input.not-image-url': "The dropped link doesn't point to an image.",
    'input.heic': "This browser can't read HEIC. Convert it to JPEG/PNG first (or use Safari).",
    'input.decode': "Couldn't read this image (unsupported format or corrupted file).",

    'server.version': 'Version {version}',
    'server.down': 'The local server has stopped: start it again (start.bat / start.sh) before loading a new image.',
    'server.update': 'A new version of bg-remover is available.',
    'server.updateLink': 'See it',
  },

  fr: {
    'doc.title': 'Détourage — PNG transparent dans ton navigateur',
    'app.title': 'Détourage',
    'lang.label': 'Langue',
    'mode.label': 'Mode',
    'mode.ai': 'IA',
    'mode.color': 'Couleur unie',

    'drop.title': 'Dépose une image ici',
    'drop.paste': 'ou colle-la avec <kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>V</kbd>',
    'drop.browse': 'Parcourir…',
    'drop.note': "PNG, JPEG, WebP, GIF, AVIF… Rien n'est envoyé sur internet.",
    'drop.overlay': "Lâche pour charger l'image",

    'compare.label': 'Avant / après',
    'compare.before': 'Avant',
    'compare.after': 'Après',

    'ai.title': 'Mode IA',
    'ai.desc': 'Détecte le sujet tout seul : personnes, objets, animaux.',
    'ai.advanced': 'Avancé',
    'ai.engine': 'Moteur',
    'ai.engine.auto': 'Auto',
    'ai.engine.webgpu': 'WebGPU (rapide)',
    'ai.engine.wasm': 'WASM (compatible partout)',
    'ai.ready': 'Modèle prêt ({engine}, {dtype}).',
    'ai.offline': 'Modèle introuvable : pas de connexion et rien dans ./models/. Lance download_model.py une fois (voir README).',
    'ai.error': 'Erreur : {message}',

    'color.title': 'Couleur unie',
    'color.desc': 'Clique sur la couleur à supprimer. <kbd>Maj</kbd>+clic pour en ajouter une.',
    'color.tolerance': 'Tolérance',
    'color.softness': 'Adoucissement',
    'color.contiguous': 'Zone contiguë uniquement',
    'color.auto': 'auto',
    'color.remove': 'Retirer',

    'touch.title': 'Retouche',
    'touch.removeIsolated': 'Retirer le fond enfermé',
    'touch.removeIsolated.tip': 'Supprime aussi les poches de la couleur du fond entourées par le sujet (ex. sous un bras, entre les jambes). Les couleurs seulement proches, comme des pieds jaunes, sont gardées',
    'touch.fillHoles': 'Boucher les trous',
    'touch.fillHoles.tip': 'Remet les zones détourées entièrement entourées par le sujet (ex. des pieds jaunes sur fond jaune)',
    'touch.defringe': 'Nettoyer le liseré',
    'touch.defringe.tip': 'Retire la couleur du fond mélangée au contour (halo) sans rogner le sujet. 0 = désactivé',
    'touch.choke': 'Rogner les bords',
    'touch.choke.tip': 'Rétrécit le contour du sujet pour supprimer le liseré de couleur du fond',
    'touch.brush': 'Pinceau',
    'touch.restore': '✚ Restaurer',
    'touch.erase': '— Effacer',
    'touch.size': 'Taille du pinceau',
    'touch.undo': 'Annuler',
    'touch.clear': 'Tout effacer',
    'touch.hint': 'Pendant la retouche, les zones supprimées restent visibles en fantôme. <kbd>[</kbd> <kbd>]</kbd> taille.',

    'out.title': 'Sortie',
    'out.trim': 'Recadrer sur le sujet',
    'out.bg': 'Fond de couleur',
    'out.download': 'Télécharger',
    'out.copy': 'Copier',
    'out.reset': 'Nouvelle image',
    'out.shortcuts': '<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd> copier · <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>S</kbd> télécharger',

    'info.size': '{w}×{h} px',
    'info.ms': '{ms} ms',
    'info.ai': 'IA {engine} · {s} s',

    'busy.removing': 'Détourage…',
    'busy.downloading': 'Téléchargement du modèle… {loaded} / {total} Mo',
    'busy.downloadingUnknown': 'Téléchargement du modèle…',

    'toast.downscaled': 'Image réduite à {w}×{h} px (limite navigateur).',
    'toast.aiOffline': 'Impossible de télécharger le modèle IA. Le mode « Couleur unie » marche sans.',
    'toast.aiFailed': 'Le détourage IA a échoué. Essaie le mode « Couleur unie » ou change le moteur dans « Avancé ».',
    'toast.copyUnavailable': 'Copie indisponible ici : ouvre le tool via http://localhost.',
    'toast.copied': 'Image copiée — colle-la où tu veux.',
    'toast.copyRefused': 'Copie refusée par le navigateur : {message}',
    'toast.exportFailed': "L'export PNG a échoué.",
    'toast.workerCrashed': 'Le worker IA a planté (le tool doit être servi en http://, pas ouvert en file://).',

    'input.not-image': "Ce qui a été déposé n'est pas une image.",
    'input.cors': "Le site d'origine bloque la lecture de cette image. Fais clic droit → « Copier l'image », puis Ctrl/Cmd+V ici.",
    'input.http': "Impossible de récupérer l'image (HTTP {status}).",
    'input.not-image-url': "Le lien déposé ne pointe pas vers une image.",
    'input.heic': "Ce navigateur ne sait pas lire le HEIC. Convertis-la en JPEG/PNG d'abord (ou ouvre le tool dans Safari).",
    'input.decode': "Impossible de lire cette image (format non supporté ou fichier corrompu).",

    'server.version': 'Version {version}',
    'server.down': 'Le serveur local est arrêté : relance-le (start.bat / start.sh) avant de charger une nouvelle image.',
    'server.update': 'Une nouvelle version de bg-remover est disponible.',
    'server.updateLink': 'Voir',
  },
};

export const LANGS = Object.keys(STRINGS);
const STORAGE_KEY = 'bg-remover:lang';
let current = 'en';

function saved() {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

export function detectLang() {
  const s = saved();
  if (s && STRINGS[s]) return s;
  for (const l of navigator.languages || [navigator.language || 'en']) {
    const base = String(l).toLowerCase().split('-')[0];
    if (STRINGS[base]) return base;
  }
  return 'en';
}

export function getLang() { return current; }

/** Translate a key, replacing {placeholders}. Falls back to English, then to the key itself. */
export function t(key, vars = {}) {
  const s = STRINGS[current][key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function applyI18n(root = document) {
  for (const n of root.querySelectorAll('[data-i18n]')) n.textContent = t(n.dataset.i18n);
  for (const n of root.querySelectorAll('[data-i18n-html]')) n.innerHTML = t(n.dataset.i18nHtml); // catalog strings only
  for (const n of root.querySelectorAll('[data-i18n-title]')) n.title = t(n.dataset.i18nTitle);
  for (const n of root.querySelectorAll('[data-i18n-aria]')) n.setAttribute('aria-label', t(n.dataset.i18nAria));
  document.title = t('doc.title');
  document.documentElement.lang = current;
  for (const b of root.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === current));
}

export function setLang(lang, { persist = true } = {}) {
  current = STRINGS[lang] ? lang : 'en';
  if (persist) { try { localStorage.setItem(STORAGE_KEY, current); } catch { /* storage unavailable */ } }
  applyI18n();
  document.dispatchEvent(new CustomEvent('langchange', { detail: current }));
}

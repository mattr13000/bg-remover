# bg-remover

Remove the background of any image in your browser and get a transparent PNG.

Runs 100% locally on Windows, macOS and Linux, and your images never leave your machine. The interface is available in English and French.

![bg-remover screenshot](docs/screenshot.png)

## How to use

1. **Install Python** from [python.org](https://www.python.org/downloads/). On Windows, tick *"Add python.exe to PATH"* during setup. macOS and Linux usually have it already.
2. **Download**: click the green **Code** button, then **Download ZIP**, and unzip it anywhere.
3. **Start**:
   - Windows: double-click `start.bat`.
   - macOS / Linux: open a terminal in the folder and run `./start.sh`.

   Your browser opens the tool. Keep the small window open while you use it, and close it to stop. If the tool is already running, `start.bat` / `start.sh` just opens it again.
4. **Remove a background**:
   1. Paste an image (`Ctrl`/`⌘`+`V`), drag & drop it, or click **Browse…**.
   2. Pick a mode at the top:
      - **AI** for photos (people, objects, animals).
      - **Flat color** for logos, icons and cartoons on a plain background. Click the color you want gone.
   3. If needed, fix things up under **Touch-up**:
      - **Fill holes** brings back parts that were removed by mistake.
      - **Trim edges** removes a colored halo around the subject.
      - **Restore** / **Erase** let you paint by hand.
   4. Click **Download** to save the PNG, or **Copy** to paste it somewhere else.

| Shortcut | Action |
|---|---|
| `Ctrl`/`⌘`+`V` | paste an image |
| `Ctrl`/`⌘`+`C` | copy the result |
| `Ctrl`/`⌘`+`S` | download the PNG |
| `Ctrl`/`⌘`+`Z` | undo the last brush stroke |
| `[` `]` | brush size |

**Good to know**

- **First AI use**: the AI model (~44 MB) is downloaded once, so you need internet that one time. After that, everything works offline.
- **AI struggling on a drawing or a logo?** Switch to **Flat color**. It's often cleaner on cartoons.
- **Language**: the flag at the top right switches between English and French, and your choice is remembered.
- **Updating**: a banner tells you when a new version is out (checked once a day). Download the ZIP again and replace the folder, or run `git pull` if you cloned it, then start the tool again: the new copy replaces the old one by itself.
- **Banner "The local server has stopped"**: the small window was closed. The image on screen is still there, but start the tool again before loading a new one.

## Disclaimer

The AI model ([RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4) by BRIA AI) is licensed for **non-commercial use only**. Make sure you have the right to edit the images you process.

---

# TECHNICAL STUFF

*Everything below is for developers. You don't need any of it to use the tool.*

## Features

- **Input**: clipboard paste, window-wide drag & drop (OS files or images dragged from other web pages), and a file picker. EXIF orientation is applied.
- **AI mode**: RMBG-1.4 through [transformers.js](https://github.com/huggingface/transformers.js) 3.8.1 (ONNX Runtime Web) in a Web Worker.
  - The image is stretched to 1024×1024 and normalized. The model outputs a mask, which is upscaled onto the full-resolution image with `destination-in` compositing.
  - Backend: WebGPU + fp16 when the adapter has `shader-f16`, otherwise WASM + int8. If WebGPU fails, it retries on WASM automatically, and the backend can be forced under *Advanced*.
  - fp16 outputs are decoded by hand, and a sigmoid is applied if the model returns logits.
- **Flat-color mode**: Euclidean RGB distance to each picked color. *Tolerance* sets the full-transparency radius and *Softness* adds a linear alpha ramp beyond it. The mode is either a 4-connected flood fill from the clicked pixel or a global pass. The first color is picked automatically from the image corners.
- **Post-processing**, applied on top of either mode, in this order:
  1. *Fill holes*: flood fill from the border over transparent pixels (alpha < 128). Unreached transparent pixels are restored.
  2. *Trim edges*: separable min filter (erosion) of 0–5 px.
  3. *Brush*: per-pixel keep/erase layer, with per-stroke diffs for undo (last 50 strokes).
- **Output**: PNG download, async clipboard (`ClipboardItem`), crop to the alpha bounding box, optional solid background. The output file is named `<original>-nobg.png`.
- **Limits**: images are capped at ~16 Mpx (Safari canvas limit) and 8192 px per side, and are downscaled with a notice beyond that.

## Requirements

- **Python 3.7+**, standard library only. There is nothing to `pip install` and no venv.
- **A recent browser**: Chrome, Edge, Firefox or Safari.
  - WebGPU is optional and only speeds up the AI mode.
  - HEIC images can only be decoded by Safari.
- **No other external dependencies**, so the tool has no installer.

## Install from git

```bash
git clone https://github.com/mattr13000/bg-remover.git
cd bg-remover
./start.sh            # or start.bat on Windows
```

`start.bat` / `start.sh` call `serve.py`, which takes these options:

```
python serve.py [port] [--port N] [--no-browser] [--replace]
  port, --port N   default 8123
  --no-browser     don't open the browser (--no-open also works)
  --replace        replace an older bg-remover on this port even if a page has an unsaved image
```

If the port is already taken:

- by a bg-remover with the same code: it just opens the page and exits;
- by an older bg-remover: it asks it to stop and takes its place. If a page of the old one has an unsaved image, it asks first in the console, or refuses when there is no console (use `--replace` to force it);
- by a bg-remover from before this mechanism, or another program: it says so and exits.

The server never stops by itself: the tool is static, so a page can stay open as long as you like.

Tests: `python -m unittest discover tests`.

### Fully offline AI model

By default the model is fetched from Hugging Face on first use and cached by the browser (Cache API). To ship it with the folder instead:

```bash
cd tools/bg-remover
python download_model.py          # WASM version, 44 MB
python download_model.py --all    # + WebGPU fp16 version, 88 MB
```

The worker always checks `tools/bg-remover/models/` before going online. Model files are git-ignored.

## Language

- **Strings**: English and French, in `tools/bg-remover/i18n.js`.
  - Static HTML uses `data-i18n`, `data-i18n-html`, `data-i18n-title` and `data-i18n-aria`. Dynamic text goes through `t(key, vars)`.
  - To add a language, add a block to `STRINGS` and a flag button in `index.html`.
- **Detection order**: saved choice (`localStorage`) > `navigator.languages` > English. The tool is static, so there is no server-side OS detection.
- **Generated file names** (`-nobg.png`) don't depend on the UI language.

## Embedding / API

**Run it inside another site or a hub.** Serve the repo folder from any static server that returns real `404`s for missing files. Don't use SPA fallback mode (e.g. `serve -s`): the worker probes `models/` first and expects a 404 when the model isn't there.

**Reuse the image input.** `shared/image-input.js` doesn't depend on the tool. Errors come with a stable code so the host app can translate them.

```js
import { attachImageInput } from '../../shared/image-input.js';

const detach = attachImageInput({
  dropZone: document.querySelector('#drop'),        // gets .is-dragover
  browseButton: document.querySelector('#browse'),
  onImage: ({ bitmap, blob, name }) => { /* … */ },
  onError: (message, code, detail) => { /* code: not-image | cors | http | not-image-url | heic | decode */ },
});
```

**Local server API** (`localserver.py`, shared with the other local tools; only when served by `serve.py`):

| Endpoint | |
|---|---|
| `GET /api/health` | `{app, version, kit, started, pid, port, code_changed, busy, update}` |
| `GET /api/events` | EventSource pushing `health` events (used by the page for the banners) |
| `POST /api/busy` `{"busy": bool}` | a page reports an unsaved image (result neither downloaded nor copied) |
| `POST /api/shutdown`, `POST /api/restart` | stop, or restart with the code on disk |

POST requests must be `application/json`. When the tool is served by something else (a hub, any static server), `/api/health` is missing and the page shows no server banner.

**Theming.** All colors are CSS variables at the top of `style.css` (`--bg`, `--panel`, `--accent`…).

## Security

- **Network exposure**: `serve.py` only listens on `127.0.0.1`.
- **Request checks**: it rejects requests whose `Host` isn't `localhost` / `127.0.0.1` / `[::1]` on its port (DNS-rebinding protection), and any foreign `Origin`. The `POST /api/…` endpoints only accept `application/json`, so another site can't call them without a CORS preflight, which is refused.
- **Files served**: dotfiles (`.git`, `.env`…) are never served, path traversal is blocked, and responses carry `X-Content-Type-Options: nosniff`.
- **What leaves your machine**: images are processed entirely in the browser and never sent anywhere. The only outbound requests are the one-time model download from `huggingface.co`, which doesn't happen at all if the model is in `models/`, and a daily update check: `git ls-remote` on the repo's `origin` if you cloned it (never asks for credentials), or one call to the GitHub API (`api.github.com/repos/mattr13000/bg-remover/commits/HEAD`) if you downloaded the ZIP. Its result is cached in `data/update_check.json`, and nothing is shown when offline.
- **Third-party code**: no CDN, no external fonts. transformers.js and the ONNX Runtime WASM binaries are vendored.

## Project layout

```
bg-remover/
├── start.bat / start.sh    # one-click launch (calls serve.py)
├── serve.py                # local static server: 127.0.0.1, Host/Origin checks, correct MIME types
├── localserver.py          # shared with the other local tools: /api/health, port takeover, update check
├── tests/                  # unit tests of localserver.py
├── data/                   # update-check cache (git-ignored)
├── docs/screenshot.png
├── shared/
│   └── image-input.js      # paste / drop / browse → ImageBitmap (reusable)
└── tools/bg-remover/
    ├── index.html
    ├── app.js              # UI, render pipeline, export
    ├── server-link.js      # server version, banners, unsaved-image signal
    ├── i18n.js             # EN/FR strings, language detection
    ├── worker.js           # AI inference (transformers.js + ONNX Runtime Web)
    ├── color-key.js        # flat-color removal (flood fill / global)
    ├── mask-ops.js         # fill holes, trim edges, brush stamping
    ├── style.css
    ├── download_model.py   # optional: fetch the model for offline use
    ├── models/             # local model files (git-ignored)
    └── vendor/             # transformers.js 3.8.1 + ONNX Runtime WASM (~21 MB)
```

## License

The code in this repository is released under the [MIT License](LICENSE).

| Third-party | License |
|---|---|
| [transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 (`vendor/LICENSE-transformers.txt`) |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | MIT (`vendor/LICENSE-onnxruntime.txt`) |
| [RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4) by BRIA AI | **Non-commercial use only.** Not bundled: it's downloaded at runtime. |

For commercial use, swap `MODEL_ID` in `worker.js` for a model under a permissive license, such as BiRefNet (MIT). The pre-processing may need adjusting.

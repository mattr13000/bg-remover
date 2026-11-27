#!/usr/bin/env python3
"""
Downloads the RMBG-1.4 model into ./models/ so the AI mode works fully offline.
Without it, the model is fetched from Hugging Face on first use and cached by the browser.

    python download_model.py          # WASM version (44 MB), enough everywhere
    python download_model.py --all    # + WebGPU fp16 version (88 MB)

Model license: BRIA RMBG-1.4, non-commercial use only (https://huggingface.co/briaai/RMBG-1.4).
"""
import sys
import urllib.request
from pathlib import Path

REPO = "briaai/RMBG-1.4"
FILES = ["onnx/model_quantized.onnx"]
if "--all" in sys.argv:
    FILES.append("onnx/model_fp16.onnx")

dest_root = Path(__file__).resolve().parent / "models" / REPO

for rel in FILES:
    dest = dest_root / rel
    if dest.exists() and dest.stat().st_size > 0:
        print(f"[ok] already there: {rel}")
        continue
    dest.parent.mkdir(parents=True, exist_ok=True)
    url = f"https://huggingface.co/{REPO}/resolve/main/{rel}"
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"[..] {url}")

    def progress(blocks, block_size, total):
        if total > 0:
            done = min(blocks * block_size, total)
            print(f"\r  {done / 1e6:6.1f} / {total / 1e6:.1f} MB", end="", flush=True)

    urllib.request.urlretrieve(url, tmp, progress)
    tmp.replace(dest)
    print(f"\n[ok] {dest}")

print("Done. The AI mode will load the model from ./models/.")

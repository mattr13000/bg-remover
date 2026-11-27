#!/usr/bin/env python3
"""Minimal local server for bg-remover (Python standard library only).

    python serve.py [port] [--no-open]      default port 8123, opens the browser

Why not plain `python -m http.server`?
- On Windows the registry can map .js/.mjs/.wasm to the wrong MIME types, which breaks
  ES modules and the AI model. This server forces the right ones.
- It only listens on 127.0.0.1, rejects foreign Host headers (DNS rebinding) and foreign
  Origin headers, and never serves dotfiles (.git, .env…).
"""
import http.server
import mimetypes
import sys
import threading
import webbrowser
from functools import partial
from pathlib import Path
from urllib.parse import unquote, urlparse

for ext, typ in {".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
                 ".json": "application/json", ".onnx": "application/octet-stream",
                 ".svg": "image/svg+xml", ".webp": "image/webp", ".md": "text/plain; charset=utf-8"}.items():
    mimetypes.add_type(typ, ext)

HOST = "127.0.0.1"
PORT = 8123


def allowed_hosts():
    return {f"localhost:{PORT}", f"127.0.0.1:{PORT}", f"[::1]:{PORT}"}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **mimetypes.types_map}

    def _guard(self):
        """Returns True if the request may be served, otherwise sends an error."""
        host = (self.headers.get("Host") or "").lower()
        if host not in allowed_hosts():
            self.send_error(403, "Host not allowed")
            return False
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc.lower() not in allowed_hosts():
            self.send_error(403, "Origin not allowed")
            return False
        parts = unquote(urlparse(self.path).path).split("/")
        if any(p.startswith(".") for p in parts if p not in ("", ".", "..")):
            self.send_error(404)
            return False
        return True

    def do_GET(self):
        if self._guard():
            super().do_GET()

    def do_HEAD(self):
        if self._guard():
            super().do_HEAD()

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        # Quiet: only log errors, except the expected 404 when no local model is present
        status = str(args[1]) if len(args) > 1 else ""
        if status.startswith(("4", "5")) and "/models/" not in str(args[0]):
            super().log_message(fmt, *args)


def main():
    global PORT
    args = sys.argv[1:]
    nums = [a for a in args if a.isdigit()]
    PORT = int(nums[0]) if nums else PORT
    root = Path(__file__).resolve().parent
    url = f"http://localhost:{PORT}/tools/bg-remover/"
    try:
        server = http.server.ThreadingHTTPServer((HOST, PORT), partial(Handler, directory=str(root)))
    except OSError:
        print(f"Port {PORT} is already in use. Try: python serve.py {PORT + 1}")
        sys.exit(1)
    print(f"bg-remover running at {url}  (Ctrl+C or close this window to stop)")
    if "--no-open" not in args:
        threading.Timer(0.8, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

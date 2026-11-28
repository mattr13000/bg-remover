#!/usr/bin/env python3
"""Minimal local server for bg-remover (Python standard library only).

    python serve.py [port] [--port N] [--no-browser] [--replace]

    port, --port N   default 8123
    --no-browser     don't open the browser (--no-open is accepted too)
    --replace        replace an older bg-remover on this port even if it has an unsaved image

Why not plain `python -m http.server`?
- On Windows the registry can map .js/.mjs/.wasm to the wrong MIME types, which breaks
  ES modules and the AI model. This server forces the right ones.
- It only listens on 127.0.0.1, rejects foreign Host headers (DNS rebinding) and foreign
  Origin headers, and never serves dotfiles (.git, .env…).
- Through localserver.py it answers /api/health, takes the port over from an older copy of
  itself, and checks once a day whether a newer version exists. It never stops by itself:
  the files are static, so a page can stay open as long as you like.
"""
import argparse
import http.server
import mimetypes
import sys
import threading
import webbrowser
from functools import partial
from pathlib import Path
from urllib.parse import unquote, urlparse

import localserver

for ext, typ in {".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
                 ".json": "application/json", ".onnx": "application/octet-stream",
                 ".svg": "image/svg+xml", ".webp": "image/webp", ".md": "text/plain; charset=utf-8"}.items():
    mimetypes.add_type(typ, ext)

HOST = "127.0.0.1"
PORT = 8123
ROOT = Path(__file__).resolve().parent
LS: localserver.LocalServer   # health, port takeover, update check (set in main)


def allowed_hosts():
    return {f"localhost:{PORT}", f"127.0.0.1:{PORT}", f"[::1]:{PORT}"}


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "bg-remover/1.0"   # lets a newer copy recognize this one on the port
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
        if self._guard() and not LS.route(self):
            super().do_GET()

    def do_HEAD(self):
        if self._guard():
            super().do_HEAD()

    def do_POST(self):
        if self._guard() and not LS.route(self):
            self.send_error(404)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        if not self._headers_buffer or b"Cache-Control" not in b"".join(self._headers_buffer):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        # Quiet: only log errors, except the expected 404 when no local model is present
        status = str(args[1]) if len(args) > 1 else ""
        if status.startswith(("4", "5")) and "/models/" not in str(args[0]):
            super().log_message(fmt, *args)


def parse_args(argv):
    ap = argparse.ArgumentParser(description="bg-remover local server")
    ap.add_argument("port_pos", nargs="?", type=int, metavar="port", help=f"port (default {PORT})")
    ap.add_argument("--port", type=int, help=f"port (default {PORT})")
    ap.add_argument("--no-browser", "--no-open", dest="no_browser", action="store_true",
                    help="don't open the browser")
    ap.add_argument("--replace", action="store_true",
                    help="replace an older bg-remover on this port even if it has an unsaved image")
    args = ap.parse_args(argv)
    args.port = args.port or args.port_pos or PORT
    return args


def main():
    global PORT, LS
    for stream in (sys.stdout, sys.stderr):   # a redirected output on Windows is cp1252: never crash on "…"
        try:
            stream.reconfigure(errors="replace")
        except (AttributeError, ValueError):
            pass
    args = parse_args(sys.argv[1:])
    PORT = args.port
    url = f"http://localhost:{PORT}/tools/bg-remover/"
    open_page = None if args.no_browser else (lambda: webbrowser.open(url))

    # Static files only: never stop by itself (idle_exit=False). "busy" = a page has an unsaved image.
    LS = localserver.LocalServer("bg-remover", ROOT, PORT, idle_exit=False, state_dir=ROOT / "data",
                                 repo="mattr13000/bg-remover")
    LS.claim(open_page=open_page, replace=args.replace)
    try:
        server = localserver.Server((HOST, PORT), partial(Handler, directory=str(ROOT)))   # exclusive port
    except OSError as exc:
        sys.exit(f"Cannot listen on port {PORT}: {exc.strerror or exc}. Try: python serve.py --port {PORT + 1}")
    print(f"bg-remover running at {url}  (version {LS.version}; Ctrl+C or close this window to stop)")
    if open_page:
        threading.Timer(0.8, open_page).start()
    LS.serve(server)


if __name__ == "__main__":
    main()
